import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi, afterEach } from 'vitest';

import {
  buildAlignmentCacheKey,
  buildLyricSyncCacheFilename,
  computeBaseLrcHash,
  resolveKaraokeSyncDisplayStatus,
  type AlignedLine,
  type BatchAlignmentState,
  type WordSyncProgressEvent,
} from '../audio/lyricSyncTypes';
import {
  buildVocabSetFromJson,
  expandNumberToWords,
  isNonVocalOrSectionLine,
  prepareLineForAlignment,
  tokenizeLinePreservingAll,
} from '../audio/lyricAlignNormalize';
import {
  mergeAlignedWindowsZeroJitter,
  postprocessAlignedWindow,
  resolveActiveWordTiming,
  shiftAlignedLineRigid,
} from '../audio/lyricSyncPostprocess';
import { parseLrc } from '../utils/lrcParser';
import {
  assertContainedInRoot,
  downloadFileHardened,
  getWordSyncPaths,
  lyricSyncInstaller,
  writeEngineManifestAtomic,
  readEngineManifest,
} from '../../electron/lyricSyncInstaller';
import { LyricSyncService } from '../../electron/lyricSyncService';
import {
  getGpuLockOwner,
  releaseGpuLock,
  resetGpuLockForTests,
  tryAcquireGpuLock,
} from '../../electron/gpuLock';
import { useLyricSyncStore } from '../stores/useLyricSyncStore';
import { vaultApi } from '../utils/vaultBridge';
import type { AudioTrack } from '../../electron/types';

function sha256(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function makeFakeTrack(id = 'trk_mula'): AudioTrack {
  return {
    id,
    filePath: `/tmp/${id}.mp3`,
    fileName: `${id}.mp3`,
    folderPath: '/tmp',
    title: 'Mula',
    artist: 'Juice WRLD',
    album: 'Vault',
    year: null,
    duration: 180,
    codec: 'MP3',
    bitrate: 320,
    sampleRate: 48000,
    channels: 2,
    lossless: false,
    fileSize: 4096,
    mtimeMs: 1000,
    embeddedCoverKey: null,
    customCoverKey: null,
    customCoverUrl: null,
    coverCandidates: [],
    lrcPath: null,
    hasSyncedLyrics: true,
    juicewrldId: null,
    juicewrldUrl: null,
    eraCode: null,
    eraName: null,
    projectName: null,
    status: null,
    statusLabel: null,
    altTitles: [],
    producers: [],
    engineers: [],
    recordedDate: null,
    releasedDate: null,
    surfacedDate: null,
    bpm: null,
    musicalKey: null,
    quality: null,
    location: null,
    notes: [],
    snippetCount: 0,
    customSnippets: [],
    autoTaggedAt: null,
    addedAt: 1000,
    playCount: 0,
    lastPlayedAt: null,
  };
}

class StubWorkerProcess extends EventEmitter {
  public stdin = new PassThrough();
  public stdout = new PassThrough();
  public stderr = new PassThrough();
  public pid = 99991;
  public exitCode: number | null = null;
  public killed = false;
  public kill(sig?: NodeJS.Signals | number): boolean {
    this.killed = true;
    this.exitCode = sig === 'SIGKILL' ? 137 : 0;
    queueMicrotask(() => this.emit('close', this.exitCode));
    return true;
  }
}

async function createTempServer(
  handler: http.RequestListener
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

afterEach(() => {
  resetGpuLockForTests();
  vi.useRealTimers();
});

describe('Wave 4 — Path Containment & Hardened Downloader / Installer', () => {
  it('assertContainedInRoot blocks prefix-collision siblings and escapes', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-contain-'));
    try {
      const root = path.join(base, 'root');
      const sibling = path.join(base, 'root-evil');
      await fs.mkdir(root, { recursive: true });
      await fs.mkdir(sibling, { recursive: true });

      const okPath = path.join(root, 'model.safetensors');
      expect(await assertContainedInRoot(okPath, root)).toBe(okPath);

      await expect(assertContainedInRoot(path.join(sibling, 'bad.bin'), root)).rejects.toThrow();
      await expect(assertContainedInRoot(path.join(root, '..', 'root-evil', 'x'), root)).rejects.toThrow();
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('downloadFileHardened rejects disallowed hosts and disallowed redirects', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-dl-allow-'));
    const srv = await createTempServer((req, res) => {
      if (req.url === '/redir-bad') {
        res.writeHead(302, { Location: 'https://evil.example/payload.bin' });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end('ok');
    });
    try {
      await expect(
        downloadFileHardened({
          url: `${srv.url}/file`,
          destPath: path.join(tmp, 'file'),
          allowedRootDir: tmp,
        })
      ).rejects.toThrow(/Disallowed download URL/i);

      await expect(
        downloadFileHardened({
          url: `${srv.url}/redir-bad`,
          destPath: path.join(tmp, 'file'),
          allowedRootDir: tmp,
          urlAllowlistFn: (u) => u.startsWith(srv.url),
          maxRetries: 0,
        })
      ).rejects.toThrow(/Disallowed|redirect/i);
    } finally {
      await srv.close();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('downloadFileHardened supports 206 Range resume, 200 restart, 416 recovery, 429 retry, and SHA-256 verification', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-dl-http-'));
    const payload = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!!');
    const digest = sha256(payload);
    let sawRangeHeader = '';
    let attempts429 = 0;

    const srv = await createTempServer((req, res) => {
      if (req.url === '/resume-206') {
        const range = req.headers.range;
        if (range) {
          sawRangeHeader = String(range);
          const m = /bytes=(\d+)-/.exec(sawRangeHeader);
          const start = m ? parseInt(m[1]!, 10) : 0;
          const slice = payload.subarray(start);
          res.writeHead(206, {
            'Content-Type': 'application/octet-stream',
            'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
            'Content-Length': String(slice.length),
          });
          res.end(slice);
          return;
        }
        res.writeHead(200, { 'Content-Length': String(payload.length) });
        res.end(payload);
        return;
      }

      if (req.url === '/restart-200') {
        res.writeHead(200, { 'Content-Length': String(payload.length) });
        res.end(payload);
        return;
      }

      if (req.url === '/recover-416') {
        if (req.headers.range) {
          res.writeHead(416, { 'Content-Range': `bytes */${payload.length}` });
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Length': String(payload.length) });
        res.end(payload);
        return;
      }

      if (req.url === '/retry-429') {
        attempts429 += 1;
        if (attempts429 === 1) {
          res.writeHead(429, { 'Retry-After': '1' });
          res.end('rate limited');
          return;
        }
        res.writeHead(200, { 'Content-Length': String(payload.length) });
        res.end(payload);
        return;
      }

      if (req.url === '/loop-redir') {
        res.writeHead(302, { Location: `${srv.url}/loop-redir` });
        res.end();
        return;
      }

      res.writeHead(404);
      res.end();
    });

    try {
      const allowLocal = (u: string) => u.startsWith(srv.url);

      // 1. 206 Range resume
      const dest1 = path.join(tmp, 'r206.bin');
      await fs.writeFile(`${dest1}.part`, payload.subarray(0, 12));
      const res1 = await downloadFileHardened({
        url: `${srv.url}/resume-206`,
        destPath: dest1,
        allowedRootDir: tmp,
        expectedSizeBytes: payload.length,
        expectedSha256: digest,
        urlAllowlistFn: allowLocal,
      });
      expect(sawRangeHeader).toBe('bytes=12-');
      expect(res1.sha256).toBe(digest);
      expect(await fs.readFile(dest1)).toEqual(payload);

      // 2. Server ignores Range and sends 200 -> restart cleanly
      const dest2 = path.join(tmp, 'r200.bin');
      await fs.writeFile(`${dest2}.part`, Buffer.from('garbage-prefix'));
      const res2 = await downloadFileHardened({
        url: `${srv.url}/restart-200`,
        destPath: dest2,
        allowedRootDir: tmp,
        expectedSizeBytes: payload.length,
        expectedSha256: digest,
        urlAllowlistFn: allowLocal,
      });
      expect(res2.sha256).toBe(digest);
      expect(await fs.readFile(dest2)).toEqual(payload);

      // 3. 416 oversized .part -> deletes .part & restarts once cleanly
      const dest3 = path.join(tmp, 'r416.bin');
      await fs.writeFile(`${dest3}.part`, Buffer.alloc(payload.length + 50, 0x41));
      const res3 = await downloadFileHardened({
        url: `${srv.url}/recover-416`,
        destPath: dest3,
        allowedRootDir: tmp,
        expectedSizeBytes: payload.length,
        expectedSha256: digest,
        urlAllowlistFn: allowLocal,
      });
      expect(res3.sha256).toBe(digest);
      expect(await fs.readFile(dest3)).toEqual(payload);

      // 4. 429 Retry-After honored
      const dest4 = path.join(tmp, 'r429.bin');
      const res4 = await downloadFileHardened({
        url: `${srv.url}/retry-429`,
        destPath: dest4,
        allowedRootDir: tmp,
        expectedSizeBytes: payload.length,
        expectedSha256: digest,
        urlAllowlistFn: allowLocal,
      });
      expect(attempts429).toBe(2);
      expect(res4.sha256).toBe(digest);

      // 5. SHA-256 mismatch rejected and deletes bad file/.part
      const dest5 = path.join(tmp, 'badsha.bin');
      await expect(
        downloadFileHardened({
          url: `${srv.url}/restart-200`,
          destPath: dest5,
          allowedRootDir: tmp,
          expectedSizeBytes: payload.length,
          expectedSha256: '0'.repeat(64),
          urlAllowlistFn: allowLocal,
          maxRetries: 0,
        })
      ).rejects.toThrow(/SHA-256|checksum|mismatch/i);
      await expect(fs.stat(dest5)).rejects.toThrow();

      // 6. Max redirects exceeded
      await expect(
        downloadFileHardened({
          url: `${srv.url}/loop-redir`,
          destPath: path.join(tmp, 'loop.bin'),
          allowedRootDir: tmp,
          urlAllowlistFn: allowLocal,
          maxRedirects: 3,
          maxRetries: 0,
        })
      ).rejects.toThrow(/redirect/i);

      // 7. Cancellation deletes .part
      const dest6 = path.join(tmp, 'cancel.bin');
      await fs.writeFile(`${dest6}.part`, Buffer.from('partial'));
      const ac = new AbortController();
      ac.abort();
      await expect(
        downloadFileHardened({
          url: `${srv.url}/resume-206`,
          destPath: dest6,
          allowedRootDir: tmp,
          urlAllowlistFn: allowLocal,
          signal: ac.signal,
        })
      ).rejects.toThrow(/cancel|abort/i);
      await expect(fs.stat(`${dest6}.part`)).rejects.toThrow();
    } finally {
      await srv.close();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('manifest writes atomically and uninstallEngine NEVER touches sibling AI Stems venv', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-uninstall-'));
    try {
      const paths = getWordSyncPaths({
        configDir: tmp,
        cacheDir: path.join(tmp, 'cache'),
        aiStemsVenvDir: path.join(tmp, 'venv'),
      });
      await fs.mkdir(paths.aiStemsVenvDir, { recursive: true });
      await fs.mkdir(paths.venvDir, { recursive: true });
      await fs.mkdir(paths.modelsDir, { recursive: true });
      const aiStemsMarker = path.join(paths.aiStemsVenvDir, 'KEEP_ME');
      await fs.writeFile(aiStemsMarker, 'untouched');

      await writeEngineManifestAtomic(paths.manifestPath, paths.configDir, {
        engineVersion: 1,
        backend: 'cpu',
        gpuActive: false,
        gpuName: null,
        runtimeLabel: 'CPU',
        pythonVersion: '3.12.16',
        selfTestOk: true,
        installedAt: Date.now(),
        activeModelId: 'mms-300m-1130-forced-aligner',
      });
      const readBack = await readEngineManifest(paths.manifestPath);
      expect(readBack?.selfTestOk).toBe(true);

      await lyricSyncInstaller.uninstallEngine(paths);
      expect(await fs.readFile(aiStemsMarker, 'utf8')).toBe('untouched');
      await expect(fs.stat(paths.venvDir)).rejects.toThrow();
      await expect(fs.stat(paths.modelsDir)).rejects.toThrow();
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});

describe('Wave 4 — Mula Normalization, Post-Processing & Timing Contracts', () => {
  it('handles digits, initialisms, contractions, slang, ad-libs, sections & multi-timestamp LRCs', () => {
    const rawMula = [
      '[Verse 1]',
      '[00:42.94]Shit changed',
      "[00:44.78]Y'know?",
      "[00:46.72][01:56.26]90210, ho, two weeks before tour, I'm on bool mode (Uh)",
      "[01:06.12][02:15.86]AP on my wrist, gon' flex 'til I'm in the 'burb 'cause I'm GOAT",
      '[Chorus]',
    ].join('\n');

    const parsed = parseLrc(rawMula, 'sidecar');
    expect(parsed.lines.length).toBeGreaterThanOrEqual(6);
    expect(isNonVocalOrSectionLine('[Chorus]')).toBe(true);
    expect(isNonVocalOrSectionLine('[Verse 1]')).toBe(true);
    expect(expandNumberToWords('90210').length).toBeGreaterThanOrEqual(3);

    const vocab = buildVocabSetFromJson({ a: 4, b: 5, c: 6, "'": 7, y: 8, k: 9, n: 10, o: 11, w: 12 });
    const line90210 = prepareLineForAlignment(
      0,
      "90210, ho, two weeks before tour, I'm on bool mode (Uh)",
      46720,
      51180,
      vocab
    );
    expect(line90210.skipped).toBe(false);
    expect(line90210.tokens.some((t) => t.originalText === '(Uh)' && t.isAdlib)).toBe(true);

    const tokens = tokenizeLinePreservingAll("AP Y'know? gon' 'til 'cause 'burb (Uh)");
    expect(tokens.length).toBe(7);
    expect(tokens[6]?.isAdlib).toBe(true);

    // Base LRC hash excludes timestamps
    const hashA = computeBaseLrcHash([{ text: 'Shit changed' }, { text: "Y'know?" }]);
    const hashB = computeBaseLrcHash([{ text: 'Shit changed' }, { text: "Y'know?" }]);
    expect(hashA).toBe(hashB);
    expect(buildLyricSyncCacheFilename('trk/bad id', hashA)).toMatch(/^trk_bad_id-[a-f0-9]{12}\.json$/);
  });

  it('trims speechEndMs cleanly with adaptive RMS, enforces onset guard, runaway cap & fallback reasons', () => {
    const baseByIdx = new Map([
      [0, { index: 0, text: 'Shit changed', startMs: 42940, endMs: 44780 }],
      [1, { index: 1, text: "Y'know?", startMs: 44780, endMs: 46720 }],
      [2, { index: 2, text: 'Too many words', startMs: 46720, endMs: 56000 }],
    ]);
    const nextStartByIdx = new Map<number, number | null>([
      [0, 44780],
      [1, 46720],
      [2, null],
    ]);

    // 10ms RMS array starting at 42940ms: voiced until 43600ms, then silence (-65 dB)
    const rmsDb: number[] = [];
    for (let t = 42940; t <= 47000; t += 10) {
      if (t < 43180) rmsDb.push(-65); // 240ms dead silence -> onset guard
      else if (t <= 43600) rmsDb.push(-16); // voiced speech
      else rmsDb.push(-65); // sustained silence tail
    }

    const processed = postprocessAlignedWindow(
      {
        rmsStartMs: 42940,
        rmsHopMs: 10,
        rmsDb,
        lines: [
          {
            lineIndex: 0,
            startMs: 42940,
            endMs: 43950,
            words: [
              { wordIndex: 0, startMs: 42940, endMs: 43380, confidence: 0.92 },
              { wordIndex: 1, startMs: 43400, endMs: 43950, confidence: 0.9 },
            ],
          },
          {
            lineIndex: 1,
            startMs: 44780,
            endMs: 45100,
            words: [{ wordIndex: 0, startMs: 44780, endMs: 45100, confidence: 0.08 }],
          },
          {
            lineIndex: 2,
            startMs: 46720,
            endMs: 56000,
            overflow: true,
            words: [],
          },
        ],
      },
      baseByIdx,
      nextStartByIdx,
      180000
    );

    const line0 = processed.find((l) => l.lineIndex === 0)!;
    expect(line0.source).toBe('aligned');
    // Onset guard advanced word 0 start past initial dead silence
    expect(line0.words[0]!.startMs).toBeGreaterThanOrEqual(43170);
    // Tail trim pulled speechEndMs down near lastVoiced (43600) + 40ms
    expect(line0.speechEndMs).toBeLessThan(43800);

    const line1 = processed.find((l) => l.lineIndex === 1)!;
    expect(line1.source).toBe('fallback_linear');
    expect(line1.warning).toBe('low_confidence');

    const line2 = processed.find((l) => l.lineIndex === 2)!;
    expect(line2.source).toBe('fallback_linear');
    expect(line2.warning).toBe('token_overflow');
  });

  it('resolveActiveWordTiming applies negative wordLeadMs & divides by playbackRate exactly ONCE', () => {
    const sampleLine: AlignedLine = {
      lineIndex: 0,
      lrcStartMs: 10000,
      startMs: 10000,
      endMs: 13000,
      speechEndMs: 12000,
      confidence: 0.92,
      source: 'aligned',
      words: [
        { text: 'Hello', startMs: 10000, endMs: 10800, confidence: 0.95 },
        { text: 'world', startMs: 10800, endMs: 12000, confidence: 0.9 },
      ],
    };

    // Source clock (live KaraokeViewer / LyricsPanel): NO playbackRate division
    const live = resolveActiveWordTiming(sampleLine, {
      globalOffsetMs: 100,
      wordLeadMs: -30,
      retimeDeltaMs: 50,
      playbackRate: 0.8,
      isWallClock: false,
    });
    expect(live.words[0]!.startMs).toBe(10120); // 10000 + 100 - 30 + 50

    // Wall clock (Clip Maker MP4 at S+R 0.8x): subtract clipStart, apply offsets, divide ONCE by 0.8
    const clip = resolveActiveWordTiming(sampleLine, {
      globalOffsetMs: 0,
      wordLeadMs: -30,
      retimeDeltaMs: 0,
      clipStartSourceMs: 9000,
      playbackRate: 0.8,
      isWallClock: true,
    });
    // (10000 - 30 - 9000) / 0.8 = 970 / 0.8 = 1212.5 -> 1213ms
    expect(clip.words[0]!.startMs).toBe(1213);

    // Rigid shift preserves internal word spacing
    const shifted = shiftAlignedLineRigid(sampleLine, 250);
    expect(shifted.words[0]!.startMs).toBe(10250);
    expect(shifted.words[1]!.endMs - shifted.words[0]!.startMs).toBe(2000);

    // Zero-jitter merge refuses to overwrite active/past lines <= currentTimeMs + 500
    const merged = mergeAlignedWindowsZeroJitter(
      [sampleLine],
      [{ ...sampleLine, startMs: 10400, speechEndMs: 12400 }],
      10000,
      500
    );
    expect(merged[0]!.startMs).toBe(10000);
  });
});

describe('Wave 4 — Stub JSONL Worker Lifecycle, gpuLock, Idle Unload & Store Persistence', () => {
  it('streams split-chunk JSONL, strips rmsDb from cache, reuses warm worker, releases gpuLock & unloads on idle', async () => {
    vi.useFakeTimers();
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-svc-'));
    const svc = new LyricSyncService();
    let spawnCount = 0;
    let lastStub: StubWorkerProcess | null = null;

    svc.setCustomSpawnerForTests(() => {
      spawnCount += 1;
      const stub = new StubWorkerProcess();
      lastStub = stub;
      let inBuf = '';
      stub.stdin.on('data', (chunk: Buffer) => {
        inBuf += chunk.toString('utf8');
        const lines = inBuf.split(/\r?\n/);
        inBuf = lines.pop() ?? '';
        for (const ln of lines) {
          if (!ln.trim()) continue;
          const cmd = JSON.parse(ln) as { cmd: string; requestId?: string };
          if (cmd.cmd === 'align' && cmd.requestId) {
            const winMsg = JSON.stringify({
              type: 'window_done',
              requestId: cmd.requestId,
              windowIndex: 0,
              totalWindows: 1,
              progress: 100,
              rmsStartMs: 1000,
              rmsHopMs: 10,
              rmsDb: [-15, -14, -65, -65, -65],
              lines: [
                {
                  lineIndex: 0,
                  startMs: 1000,
                  endMs: 1800,
                  words: [
                    { wordIndex: 0, startMs: 1000, endMs: 1400, confidence: 0.88 },
                    { wordIndex: 1, startMs: 1400, endMs: 1800, confidence: 0.88 },
                  ],
                },
              ],
            });
            // Split JSONL message across TWO chunks to prove line buffering works
            const mid = Math.floor(winMsg.length / 2);
            stub.stdout.write(winMsg.slice(0, mid));
            queueMicrotask(() => {
              stub.stdout.write(`${winMsg.slice(mid)}\n`);
              stub.stdout.write(
                JSON.stringify({
                  type: 'done',
                  requestId: cmd.requestId,
                  durationMs: 5000,
                }) + '\n'
              );
            });
          }
        }
      });
      queueMicrotask(() => stub.stdout.write(JSON.stringify({ type: 'ready', device: 'cpu' }) + '\n'));
      return stub as unknown as ChildProcess;
    });

    try {
      const paths = getWordSyncPaths({ configDir: tmp, cacheDir: path.join(tmp, 'cache') });
      const track = makeFakeTrack('trk_svc');
      const rawLrc = '[00:01.00]Shit changed\n[00:03.50]New bar';

      // Cold run
      const r1 = await svc.alignTrack(
        { trackId: track.id, force: true, idleVramUnloadSec: 90 },
        {
          pathsOverride: paths,
          resolvedTrackOverride: { track, rawLrc, audioPath: '/tmp/fake.wav', audioSource: 'vocals_dry' },
        }
      );
      expect(r1.ok).toBe(true);
      expect(spawnCount).toBe(1);
      expect(getGpuLockOwner()).toBeNull(); // released unconditionally in finally!

      // Verify zero rmsDb persisted in cache JSON on disk
      const cacheFiles = await fs.readdir(paths.cacheDir);
      expect(cacheFiles.length).toBe(1);
      const savedJson = await fs.readFile(path.join(paths.cacheDir, cacheFiles[0]!), 'utf8');
      expect(savedJson.includes('rmsDb')).toBe(false);

      // Warm reuse (spawnCount stays 1!)
      const r2 = await svc.alignTrack(
        { trackId: track.id, force: true, idleVramUnloadSec: 90 },
        {
          pathsOverride: paths,
          resolvedTrackOverride: { track, rawLrc, audioPath: '/tmp/fake.wav', audioSource: 'vocals_dry' },
        }
      );
      expect(r2.ok).toBe(true);
      expect(spawnCount).toBe(1);
      expect(svc.isWarmWorkerLoaded()).toBe(true);

      // Fake timer idle VRAM unload after 90s
      vi.advanceTimersByTime(90_000);
      expect(svc.isWarmWorkerLoaded()).toBe(false);
      expect((lastStub as StubWorkerProcess | null)?.killed).toBe(true);
      expect(getGpuLockOwner()).toBeNull();
    } finally {
      svc.shutdownAll();
      vi.useRealTimers();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('gpuLock mutex enforces exclusivity across ai-stems, word-sync, and video-export', () => {
    expect(tryAcquireGpuLock('ai-stems', 't1')).toBe(true);
    expect(getGpuLockOwner()).toBe('ai-stems');
    expect(tryAcquireGpuLock('word-sync', 't2')).toBe(false);
    expect(tryAcquireGpuLock('video-export', 't3')).toBe(false);
    releaseGpuLock('word-sync', 't2'); // wrong owner cannot release
    expect(getGpuLockOwner()).toBe('ai-stems');
    releaseGpuLock('ai-stems', 't1');
    expect(getGpuLockOwner()).toBeNull();
  });

  it('python word_aligner --watchdog-test exits cleanly on stdin EOF and terminates on SIGTERM', async () => {
    const waitReady = (proc: ChildProcess) =>
      new Promise<void>((resolve, reject) => {
        let buf = '';
        const onData = (chunk: Buffer) => {
          buf += chunk.toString('utf8');
          if (buf.includes('"ready"')) {
            proc.stdout?.off('data', onData);
            resolve();
          }
        };
        proc.stdout?.on('data', onData);
        proc.once('error', reject);
        proc.once('exit', (code) => reject(new Error(`Exited early with code ${code}`)));
      });

    const proc = spawn('python3', ['python/word_aligner.py', '--watchdog-test'], {
      cwd: process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    await waitReady(proc);
    const exitCode = await new Promise<number | null>((resolve) => {
      proc.once('exit', (code) => resolve(code));
      proc.stdin?.end();
    });
    expect(exitCode).toBe(0);

    const proc2 = spawn('python3', ['python/word_aligner.py', '--watchdog-test'], {
      cwd: process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    await waitReady(proc2);
    const sigTermResult = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
      proc2.once('exit', (code, signal) => resolve({ code, signal }));
      proc2.kill('SIGTERM');
    });
    expect(sigTermResult.signal === 'SIGTERM' || sigTermResult.code !== null).toBe(true);
  });

  it('useLyricSyncStore retains download progress and logs outside Settings component lifecycle', () => {
    useLyricSyncStore.setState({
      setupProgress: {
        kind: 'download',
        status: 'downloading',
        percent: 42,
        downloadedBytes: 500_000_000,
        totalBytes: 1_200_000_000,
        stageLabel: 'Downloading model.safetensors…',
      },
      setupLogs: ['stage 1 ok'],
    });
    // Simulate closing/reopening Settings by reading fresh store state directly
    const snap = useLyricSyncStore.getState();
    expect(snap.setupProgress?.percent).toBe(42);
    expect(snap.setupProgress?.downloadedBytes).toBe(500_000_000);
    expect(snap.setupLogs).toContain('stage 1 ok');
  });
});

describe('Wave 5 — First-Click Toggle Reliability, Batch Queue, gpuLock Auto-Resume & Live Status', () => {
  function attachControllableStubSpawner(
    svc: LyricSyncService,
    opts?: { delayMs?: number; onAlignStart?: (requestId: string) => void }
  ): { getSpawnCount: () => number; getAlignCount: () => number } {
    let spawnCount = 0;
    let alignCount = 0;
    svc.setCustomSpawnerForTests(() => {
      spawnCount += 1;
      const stub = new StubWorkerProcess();
      let inBuf = '';
      stub.stdin.on('data', (chunk: Buffer) => {
        inBuf += chunk.toString('utf8');
        const lines = inBuf.split(/\r?\n/);
        inBuf = lines.pop() ?? '';
        for (const ln of lines) {
          if (!ln.trim()) continue;
          const cmd = JSON.parse(ln) as { cmd: string; requestId?: string };
          if (cmd.cmd === 'align' && cmd.requestId) {
            alignCount += 1;
            const reqId = cmd.requestId;
            opts?.onAlignStart?.(reqId);
            const emitDone = () => {
              if (stub.killed) return;
              stub.stdout.write(
                JSON.stringify({
                  type: 'window_done',
                  requestId: reqId,
                  windowIndex: 0,
                  totalWindows: 1,
                  progress: 100,
                  rmsStartMs: 1000,
                  rmsHopMs: 10,
                  rmsDb: [-16, -15, -62, -64],
                  lines: [
                    {
                      lineIndex: 0,
                      startMs: 1000,
                      endMs: 1800,
                      words: [
                        { wordIndex: 0, startMs: 1000, endMs: 1400, confidence: 0.91 },
                        { wordIndex: 1, startMs: 1400, endMs: 1800, confidence: 0.89 },
                      ],
                    },
                  ],
                }) + '\n'
              );
              stub.stdout.write(
                JSON.stringify({
                  type: 'done',
                  requestId: reqId,
                  durationMs: 4000,
                }) + '\n'
              );
            };
            if (opts?.delayMs && opts.delayMs > 0) {
              setTimeout(emitDone, opts.delayMs);
            } else {
              queueMicrotask(emitDone);
            }
          }
        }
      });
      queueMicrotask(() => stub.stdout.write(JSON.stringify({ type: 'ready', device: 'cpu' }) + '\n'));
      return stub as unknown as ChildProcess;
    });
    return {
      getSpawnCount: () => spawnCount,
      getAlignCount: () => alignCount,
    };
  }

  it('deduplicates concurrent identical alignTrack requests without cancelling or respawning', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-w5-dedup-'));
    const svc = new LyricSyncService();
    const counters = attachControllableStubSpawner(svc, { delayMs: 25 });
    try {
      const paths = getWordSyncPaths({ configDir: tmp, cacheDir: path.join(tmp, 'cache') });
      const track = makeFakeTrack('trk_dedup');
      const rawLrc = '[00:01.00]Shit changed\n[00:03.20]All night';
      const events1: WordSyncProgressEvent[] = [];
      const events2: WordSyncProgressEvent[] = [];

      const [r1, r2] = await Promise.all([
        svc.alignTrack(
          { trackId: track.id, mode: 'balanced', onProgress: (e) => events1.push(e) },
          {
            pathsOverride: paths,
            resolvedTrackOverride: { track, rawLrc, audioPath: '/tmp/dedup.wav', audioSource: 'vocals_dry' },
          }
        ),
        svc.alignTrack(
          { trackId: track.id, mode: 'balanced', onProgress: (e) => events2.push(e) },
          {
            pathsOverride: paths,
            resolvedTrackOverride: { track, rawLrc, audioPath: '/tmp/dedup.wav', audioSource: 'vocals_dry' },
          }
        ),
      ]);

      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      expect(r1.cancelled).toBeFalsy();
      expect(r2.cancelled).toBeFalsy();
      expect(counters.getSpawnCount()).toBe(1);
      expect(counters.getAlignCount()).toBe(1);
      expect(events1.some((e) => e.status === 'done')).toBe(true);
      expect(events2.some((e) => e.status === 'done')).toBe(true);
      expect(getGpuLockOwner()).toBeNull();
    } finally {
      svc.shutdownAll();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('queues interactive alignment when gpuLock is held and auto-resumes upon release', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-w5-gpulock-'));
    const svc = new LyricSyncService();
    const counters = attachControllableStubSpawner(svc, { delayMs: 5 });
    try {
      const paths = getWordSyncPaths({ configDir: tmp, cacheDir: path.join(tmp, 'cache') });
      const track = makeFakeTrack('trk_gpu_wait');
      const rawLrc = '[00:01.00]Shit changed\n[00:03.20]All night';
      const events: WordSyncProgressEvent[] = [];

      expect(tryAcquireGpuLock('ai-stems', 'stem-job-1')).toBe(true);

      const alignPromise = svc.alignTrack(
        { trackId: track.id, mode: 'balanced', onProgress: (e) => events.push(e) },
        {
          pathsOverride: paths,
          resolvedTrackOverride: { track, rawLrc, audioPath: '/tmp/wait.wav', audioSource: 'vocals_dry' },
        }
      );

      // Give event loop a tick so alignTrack enters queued wait
      await new Promise((r) => setTimeout(r, 20));
      expect(events.some((e) => e.status === 'queued' && e.gpuLockOwner === 'ai-stems')).toBe(true);
      expect(counters.getAlignCount()).toBe(0);

      // Release gpuLock -> alignment MUST resume automatically without re-clicking!
      releaseGpuLock('ai-stems', 'stem-job-1');
      const res = await alignPromise;

      expect(res.ok).toBe(true);
      expect(counters.getSpawnCount()).toBe(1);
      expect(counters.getAlignCount()).toBe(1);
      expect(getGpuLockOwner()).toBeNull();
    } finally {
      releaseGpuLock('ai-stems', 'stem-job-1');
      svc.shutdownAll();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('runs sequential batch queue skipping cached tracks, reusing warm worker, preserving .lrc files, and pausing/resuming on gpuLock', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-w5-batch-'));
    const svc = new LyricSyncService();
    const counters = attachControllableStubSpawner(svc, { delayMs: 10 });
    try {
      const paths = getWordSyncPaths({ configDir: tmp, cacheDir: path.join(tmp, 'cache') });
      const lrcDiskPath = path.join(tmp, 'track1.lrc');
      const rawLrc1 = '[00:01.00]First bar\n[00:03.20]Second bar';
      const rawLrc2 = '[00:01.00]Third bar\n[00:03.20]Fourth bar';
      const rawLrc3 = '[00:01.00]Fifth bar\n[00:03.20]Sixth bar';
      await fs.writeFile(lrcDiskPath, rawLrc1, 'utf8');

      const tracks: Record<string, { track: AudioTrack; rawLrc: string; audioPath: string; audioSource: 'vocals_dry' }> = {
        trk_b1: { track: { ...makeFakeTrack('trk_b1'), title: 'Track One', lrcPath: lrcDiskPath }, rawLrc: rawLrc1, audioPath: '/tmp/b1.wav', audioSource: 'vocals_dry' },
        trk_b2: { track: { ...makeFakeTrack('trk_b2'), title: 'Track Two' }, rawLrc: rawLrc2, audioPath: '/tmp/b2.wav', audioSource: 'vocals_dry' },
        trk_b3: { track: { ...makeFakeTrack('trk_b3'), title: 'Track Three' }, rawLrc: rawLrc3, audioPath: '/tmp/b3.wav', audioSource: 'vocals_dry' },
      };

      // Pre-populate cache for trk_b1 so batch skips it
      const preRes = await svc.alignTrack(
        { trackId: 'trk_b1', mode: 'balanced' },
        { pathsOverride: paths, resolvedTrackOverride: tracks.trk_b1 }
      );
      expect(preRes.ok).toBe(true);
      expect(counters.getSpawnCount()).toBe(1);
      expect(counters.getAlignCount()).toBe(1);

      // Hold gpuLock as video-export before batch starts so we also verify batch pause + auto-resume
      expect(tryAcquireGpuLock('video-export', 'mp4-job-1')).toBe(true);

      const snapshots: BatchAlignmentState[] = [];
      const enq = await svc.enqueueBatchAlignment(
        {
          trackIds: ['trk_b1', 'trk_b2', 'trk_b3', 'trk_b2'], // includes duplicate trk_b2
          mode: 'balanced',
          label: 'Test Queue',
          onProgress: (ev) => {
            if (ev.kind === 'batch' && ev.batchState) snapshots.push(ev.batchState);
          },
        },
        {
          pathsOverride: paths,
          resolveTrackOverride: async (id) => tracks[id] ?? null,
        }
      );

      expect(enq.ok).toBe(true);
      expect(enq.enqueued).toBe(3);

      // Wait briefly until batch skips trk_b1 (cache) and pauses for video-export on trk_b2
      await new Promise((r) => setTimeout(r, 40));
      const midState = svc.getBatchStatus();
      expect(midState.pausedForGpu).toBe(true);
      expect(midState.gpuOwner).toBe('video-export');
      expect(midState.skippedCached).toBe(1);

      // Release gpuLock -> batch resumes and completes trk_b2 + trk_b3 reusing the SAME warm worker
      releaseGpuLock('video-export', 'mp4-job-1');
      await svc.waitForBatchIdle();

      const finalState = svc.getBatchStatus();
      expect(finalState.active).toBe(false);
      expect(finalState.total).toBe(3);
      expect(finalState.completed).toBe(3);
      expect(finalState.skippedCached).toBe(1);
      expect(finalState.failed).toBe(0);
      expect(finalState.items.find((i) => i.trackId === 'trk_b1')?.status).toBe('cached');
      expect(finalState.items.find((i) => i.trackId === 'trk_b2')?.status).toBe('done');
      expect(finalState.items.find((i) => i.trackId === 'trk_b3')?.status).toBe('done');
      // Warm worker reused across pre-run + batch tracks (still 1 spawn!)
      expect(counters.getSpawnCount()).toBe(1);
      // Only 3 actual worker alignments total: pre-run trk_b1 + batch trk_b2 + batch trk_b3
      expect(counters.getAlignCount()).toBe(3);
      // Original .lrc file on disk untouched byte-for-byte
      expect(await fs.readFile(lrcDiskPath, 'utf8')).toBe(rawLrc1);
      expect(snapshots.some((s) => s.pausedForGpu)).toBe(true);
    } finally {
      releaseGpuLock('video-export', 'mp4-job-1');
      svc.shutdownAll();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('cancelBatchAlignment stops remaining batch items cleanly', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-w5-cancel-'));
    const svc = new LyricSyncService();
    attachControllableStubSpawner(svc, { delayMs: 80 });
    try {
      const paths = getWordSyncPaths({ configDir: tmp, cacheDir: path.join(tmp, 'cache') });
      const rawLrc = '[00:01.00]Bar one\n[00:03.20]Bar two';
      await svc.enqueueBatchAlignment(
        { trackIds: ['trk_c1', 'trk_c2', 'trk_c3'], mode: 'balanced' },
        {
          pathsOverride: paths,
          resolveTrackOverride: async (id) => ({
            track: makeFakeTrack(id),
            rawLrc,
            audioPath: `/tmp/${id}.wav`,
            audioSource: 'vocals_dry',
          }),
        }
      );

      await new Promise((r) => setTimeout(r, 20));
      const cancelled = svc.cancelBatchAlignment();
      expect(cancelled).toBe(true);
      await svc.waitForBatchIdle();

      const st = svc.getBatchStatus();
      expect(st.active).toBe(false);
      expect(st.items.some((i) => i.status === 'cancelled')).toBe(true);
      expect(getGpuLockOwner()).toBeNull();
    } finally {
      svc.shutdownAll();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('resolveKaraokeSyncDisplayStatus reflects real AI state accurately and prevents cross-track badge leaks', () => {
    const key = buildAlignmentCacheKey({
      trackId: 'trk_a',
      audioSource: 'vocals_dry',
      modelId: 'mms-300m-1130-forced-aligner',
      alignmentMode: 'balanced',
      lrcHash: 'abcdef123456',
    });
    expect(key).toBe('trk_a|vocals_dry|mms-300m-1130-forced-aligner|balanced|abcdef123456');

    const makeTrackState = (
      overrides: Partial<import('../audio/lyricSyncTypes').TrackAlignmentState> & {
        trackId: string;
        status: import('../audio/lyricSyncTypes').TrackAlignmentState['status'];
      }
    ): import('../audio/lyricSyncTypes').TrackAlignmentState => ({
      cacheKey: 'k',
      percent: 0,
      stageLabel: null,
      error: null,
      reason: null,
      updatedAt: Date.now(),
      ...overrides,
    });

    // 1. Active cached AI Word-Sync -> header shows "AI Word-Sync" + model/mode/source detail
    const activeCached = resolveKaraokeSyncDisplayStatus({
      trackId: 'trk_a',
      effectiveSyncMode: 'ai',
      hasLyrics: true,
      hasSyncedLyrics: true,
      hasNativeWordSync: false,
      engineReady: true,
      aiActive: true,
      aiFromCache: true,
      cacheEntry: {
        modelId: 'mms-300m-1130-forced-aligner',
        mode: 'balanced',
        audioSource: 'vocals_dry',
        avgConfidence: 0.91,
      },
      trackState: makeTrackState({
        trackId: 'trk_a',
        status: 'cached',
        percent: 100,
      }),
    });
    expect(activeCached.headerLabel).toBe('AI Word-Sync');
    expect(activeCached.headerDetail).toBe('MMS-300M • Balanced • vocals_dry');
    expect(activeCached.pillLabel).toBe('AI Active (Cached)');
    expect(activeCached.pillTone).toBe('active');

    // 2. Aligning in progress -> does NOT falsely claim AI Word-Sync in header before active
    const aligning = resolveKaraokeSyncDisplayStatus({
      trackId: 'trk_a',
      effectiveSyncMode: 'ai',
      hasLyrics: true,
      hasSyncedLyrics: true,
      hasNativeWordSync: false,
      engineReady: true,
      aiActive: false,
      aiFromCache: false,
      trackState: makeTrackState({
        trackId: 'trk_a',
        status: 'aligning',
        percent: 45,
        stageLabel: 'Aligning window 2/4…',
      }),
    });
    expect(aligning.headerLabel).toBe('Standard LRC');
    expect(aligning.pillLabel).toBe('Aligning… 45%');
    expect(aligning.isSpinning).toBe(true);

    // 3. Queued waiting for GPU
    const queuedGpu = resolveKaraokeSyncDisplayStatus({
      trackId: 'trk_a',
      effectiveSyncMode: 'ai',
      hasLyrics: true,
      hasSyncedLyrics: true,
      hasNativeWordSync: false,
      engineReady: true,
      aiActive: false,
      aiFromCache: false,
      trackState: makeTrackState({
        trackId: 'trk_a',
        status: 'queued',
        waitingForGpuOwner: 'ai-stems',
      }),
    });
    expect(queuedGpu.pillLabel).toBe('Queued (Waiting for GPU)');
    expect(queuedGpu.pillTone).toBe('queued');
    expect(queuedGpu.headerDetail).toContain('AI Stems');

    // 4. Error fallback with Retry affordance
    const errored = resolveKaraokeSyncDisplayStatus({
      trackId: 'trk_a',
      effectiveSyncMode: 'ai',
      hasLyrics: true,
      hasSyncedLyrics: true,
      hasNativeWordSync: false,
      engineReady: true,
      aiActive: false,
      aiFromCache: false,
      trackState: makeTrackState({
        trackId: 'trk_a',
        status: 'error',
        error: 'Worker exited unexpectedly',
      }),
    });
    expect(errored.pillLabel).toBe('Fallback: Standard LRC');
    expect(errored.showRetry).toBe(true);
    expect(errored.tooltip).toContain('Worker exited unexpectedly');

    // 5. Switched to Standard LRC
    const standardOff = resolveKaraokeSyncDisplayStatus({
      trackId: 'trk_a',
      effectiveSyncMode: 'standard',
      hasLyrics: true,
      hasSyncedLyrics: true,
      hasNativeWordSync: false,
      engineReady: true,
      aiActive: false,
      aiFromCache: false,
    });
    expect(standardOff.headerLabel).toBe('Standard LRC');
    expect(standardOff.pillLabel).toBe('Off (Standard LRC)');

    // 6. Cross-track leak guard: trackState for trk_a MUST be ignored when rendering trk_b!
    const noLeak = resolveKaraokeSyncDisplayStatus({
      trackId: 'trk_b',
      effectiveSyncMode: 'ai',
      hasLyrics: true,
      hasSyncedLyrics: true,
      hasNativeWordSync: false,
      engineReady: true,
      aiActive: false,
      aiFromCache: false,
      trackState: makeTrackState({
        trackId: 'trk_a',
        status: 'error',
        error: 'Error from Track A',
      }),
    });
    expect(noLeak.pillTone).not.toBe('fallback');
    expect(noLeak.tooltip).not.toContain('Error from Track A');
  });

  it('useLyricSyncStore switchTrackSyncMode triggers alignment on first click, records errors, and recovers on retry', async () => {
    const mockEntry: import('../audio/lyricSyncTypes').LyricSyncCacheEntry = {
      version: 1,
      trackId: 'trk_store_1',
      modelId: 'mms-300m-1130-forced-aligner',
      mode: 'balanced',
      audioSource: 'vocals_dry',
      lrcHash: '112233445566',
      createdAt: Date.now(),
      durationMs: 180000,
      avgConfidence: 0.92,
      alignedLineCount: 1,
      fallbackLineCount: 0,
      skippedLineCount: 0,
      lines: [
        {
          lineIndex: 0,
          lrcStartMs: 1000,
          startMs: 1000,
          endMs: 2000,
          speechEndMs: 1900,
          confidence: 0.92,
          source: 'aligned',
          words: [{ text: 'Hello', startMs: 1000, endMs: 1900, confidence: 0.92 }],
        },
      ],
    };

    let attempt = 0;
    const getCachedSpy = vi.spyOn(vaultApi.lyricsSync, 'getCached').mockResolvedValue(null);
    const alignSpy = vi.spyOn(vaultApi.lyricsSync, 'alignTrack').mockImplementation(async () => {
      attempt += 1;
      if (attempt === 1) {
        return { ok: false, error: 'Simulated transient worker failure' };
      }
      return { ok: true, entry: mockEntry };
    });

    useLyricSyncStore.setState({
      env: {
        installed: true,
        ready: true,
        engineVersion: 1,
        manifestVersion: 1,
        selfTestOk: true,
        backend: 'cpu',
        gpuActive: false,
        gpuName: null,
        runtimeLabel: 'CPU',
        pythonVersion: '3.12',
        ffmpegFound: true,
        venvDir: '/tmp/v',
        modelsDir: '/tmp/m',
        cacheDir: '/tmp/c',
        activeModelId: 'mms-300m-1130-forced-aligner',
        activeModelReady: true,
        models: [],
        cacheTrackCount: 0,
        cacheBytes: 0,
        warmWorkerLoaded: false,
        gpuLockOwner: null,
        canFallbackToCpu: false,
        aiStemsVenvDetected: false,
        aiStemsPythonVersion: null,
        aiStemsTorchVersion: null,
        error: null,
      },
      trackStateByTrack: {},
      cacheByTrack: {},
      trackSyncModeOverride: {},
    });

    try {
      // First click switches mode to 'ai' AND immediately triggers alignment
      const r1 = await useLyricSyncStore.getState().switchTrackSyncMode('trk_store_1', 'ai', {
        lrcHash: '112233445566',
      });
      expect(useLyricSyncStore.getState().getEffectiveSyncMode('trk_store_1')).toBe('ai');
      expect(alignSpy).toHaveBeenCalledTimes(1);
      expect(r1?.ok).toBe(false);
      expect(useLyricSyncStore.getState().trackStateByTrack['trk_store_1']?.status).toBe('error');
      expect(useLyricSyncStore.getState().trackStateByTrack['trk_store_1']?.error).toContain(
        'Simulated transient worker failure'
      );

      // Single-click retry (force: true) recovers cleanly to 'ready'
      const r2 = await useLyricSyncStore.getState().ensureTrackAligned('trk_store_1', {
        force: true,
        lrcHash: '112233445566',
      });
      expect(r2.ok).toBe(true);
      expect(alignSpy).toHaveBeenCalledTimes(2);
      expect(useLyricSyncStore.getState().trackStateByTrack['trk_store_1']?.status).toBe('ready');
      expect(useLyricSyncStore.getState().cacheByTrack['trk_store_1']?.trackId).toBe('trk_store_1');
    } finally {
      getCachedSpy.mockRestore();
      alignSpy.mockRestore();
    }
  });
});
