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
  computeAlignmentDiagnostics,
  computeBaseLrcHash,
  formatAudioSourceShortName,
  resolveAlignmentAudioSource,
  resolveKaraokeSyncDisplayStatus,
  sanitizeAiWordSyncSettings,
  type AlignedLine,
  type BatchAlignmentState,
  type WordSyncProgressEvent,
} from '../audio/lyricSyncTypes';
import {
  buildKaraokeTrackIdentity,
  computeKaraokeCullWindow,
  estimateSyllables,
  formatPacingTooltip,
  isKaraokeBreakCulled,
  isKaraokeLineCulled,
  paceAlignedLyrics,
  shouldResetKaraokeScrollTrack,
} from '../audio/wordTimingPacer';
import {
  applyAiWordSyncToTimeline,
  evaluateKaraokeFrame,
  prepareKaraokeTimeline,
} from '../utils/karaokeTiming';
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
import {
  LyricSyncService,
  readCacheEntry,
  writeCacheEntryAtomic,
} from '../../electron/lyricSyncService';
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
    expect(activeCached.headerDetail).toBe('MMS-300M • Balanced • Raw Vocals');
    expect(activeCached.pillLabel).toBe('AI · MMS · RAW');
    expect(activeCached.sourceBadge).toBe('RAW');
    expect(activeCached.sourceTone).toBe('raw');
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

// Torture chamber for the Aligner Babysitter: NaN bombs, 17ms flashbang
// words, 5-second beat-drop drags, skewed 80/20 bars, fake uniform
// fallbacks, 2-second chorus holds, and fast double-time triplets.
// If you tweak a threshold in `wordTimingPacer.ts` and these turn red,
// congratulations — the tests just saved your arse from shipping garbage.
describe('Wave 6 — Word/Line Timing Pacer, Offscreen Culling, Frame Evaluation & Hook Safety', () => {
  function makeLine(
    lineIndex: number,
    startMs: number,
    endMs: number,
    words: Array<{ text: string; startMs: number; endMs: number; confidence?: number; isAdlib?: boolean; isPunctuation?: boolean }>,
    extra?: Partial<AlignedLine>
  ): AlignedLine {
    return {
      lineIndex,
      lrcStartMs: startMs,
      startMs,
      endMs,
      speechEndMs: extra?.speechEndMs ?? endMs,
      confidence: extra?.confidence ?? 0.85,
      source: extra?.source ?? 'aligned',
      words: words.map((w) => ({
        text: w.text,
        startMs: w.startMs,
        endMs: w.endMs,
        confidence: w.confidence ?? 0.85,
        ...(w.isAdlib !== undefined ? { isAdlib: w.isAdlib } : {}),
        ...(w.isPunctuation !== undefined ? { isPunctuation: w.isPunctuation } : {}),
      })),
      ...(extra?.warning ? { warning: extra.warning } : {}),
    };
  }

  it('estimates syllables accurately across English, hip-hop slang, -in reductions, compounds, numbers, and pure punctuation', () => {
    expect(estimateSyllables('...')).toBe(0);
    expect(estimateSyllables('—')).toBe(0);
    expect(estimateSyllables('?')).toBe(0);
    expect(estimateSyllables('')).toBe(0);

    expect(estimateSyllables("I'm")).toBe(1);
    expect(estimateSyllables("don't")).toBe(1);
    expect(estimateSyllables("ain't")).toBe(1);
    expect(estimateSyllables("gon'")).toBe(1);
    expect(estimateSyllables("'cause")).toBe(1);
    expect(estimateSyllables('yeah')).toBe(1);
    expect(estimateSyllables('ooh')).toBe(1);
    expect(estimateSyllables('ayy')).toBe(1);
    expect(estimateSyllables('uh')).toBe(1);

    expect(estimateSyllables('gonna')).toBe(2);
    expect(estimateSyllables('tryna')).toBe(2);
    expect(estimateSyllables('wanna')).toBe(2);
    expect(estimateSyllables('imma')).toBe(2);
    expect(estimateSyllables("runnin'")).toBe(2);
    expect(estimateSyllables("trippin'")).toBe(2);

    expect(estimateSyllables('cigarettes')).toBe(3);
    expect(estimateSyllables('fast-paced')).toBe(2);
    expect(estimateSyllables('999')).toBe(3);
    expect(estimateSyllables('24/7')).toBe(4);
  });

  it('handles empty lines, single-word lines, ad-libs, and punctuation tokens cleanly', () => {
    const input: AlignedLine[] = [
      makeLine(0, 1000, 1000, [], { source: 'skipped_nonvocal' }),
      makeLine(1, 2000, 2600, [
        { text: 'Yeah', startMs: 2000, endMs: 2550 },
        { text: '...', startMs: 2550, endMs: 2580, isPunctuation: true },
      ]),
      makeLine(2, 3000, 4200, [
        { text: 'Smoke', startMs: 3000, endMs: 3400 },
        { text: 'out', startMs: 3420, endMs: 3750 },
        { text: '(Uh)', startMs: 3800, endMs: 4100, isAdlib: true },
      ]),
    ];

    const res = paceAlignedLyrics(input, { mode: 'balanced' });
    expect(res.lines.length).toBe(3);
    expect(res.lines[0]!.words.length).toBe(0);
    // Punctuation token re-attached cleanly at previous spoken word end without overlap
    expect(res.lines[1]!.words[1]!.startMs).toBe(res.lines[1]!.words[0]!.endMs);
    expect(res.lines[2]!.words[2]!.isAdlib).toBe(true);
  });

  it('expands ultra-short rushed words safely without overlaps while preserving dense double-time triplets', () => {
    // Line 0: ultra-short 20ms word with adjacent empty gap
    const rushed = makeLine(0, 1000, 2600, [
      { text: 'Smoke', startMs: 1000, endMs: 1020 }, // 20ms rushed!
      { text: 'cigarettes', startMs: 1300, endMs: 1950 },
      { text: 'tonight', startMs: 2000, endMs: 2500 },
    ]);
    // Line 1: legitimate fast double-time triplet (3 words in 240ms -> 80ms each)
    const triplet = makeLine(1, 3000, 3260, [
      { text: 'run', startMs: 3000, endMs: 3080, confidence: 0.9 },
      { text: 'it', startMs: 3080, endMs: 3160, confidence: 0.9 },
      { text: 'up', startMs: 3160, endMs: 3240, confidence: 0.9 },
    ]);
    const next = makeLine(2, 3300, 4200, [
      { text: 'yeah', startMs: 3300, endMs: 3900 },
    ]);

    const res = paceAlignedLyrics([rushed, triplet, next], { mode: 'balanced' });
    const w0 = res.lines[0]!.words[0]!;
    expect(w0.endMs - w0.startMs).toBeGreaterThanOrEqual(98); // expanded into gap
    expect(w0.endMs).toBeLessThanOrEqual(res.lines[0]!.words[1]!.startMs);
    expect(res.stats.expandedShortWords).toBeGreaterThanOrEqual(1);

    // Double-time triplet stays crisp & non-overlapping with line 2
    const tWords = res.lines[1]!.words;
    expect(tWords[0]!.endMs - tWords[0]!.startMs).toBeGreaterThanOrEqual(65);
    expect(tWords[0]!.endMs - tWords[0]!.startMs).toBeLessThanOrEqual(110);
    expect(res.lines[1]!.endMs).toBeLessThanOrEqual(res.lines[2]!.startMs);
  });

  it('preserves 1-2 word melodic chorus holds and trims dragged 5s line endings cleanly into resting state', () => {
    // Line 0: genuine 1-word melodic chorus hold (2.6s) -> preserved
    const hold = makeLine(0, 1000, 3600, [
      { text: 'Forever', startMs: 1000, endMs: 3600, confidence: 0.92 },
    ]);
    // Line 1: normal bar whose last word drags for 5.0s across an instrumental gap
    const draggedEnd = makeLine(1, 5000, 11000, [
      { text: 'I', startMs: 5000, endMs: 5250 },
      { text: 'smoke', startMs: 5250, endMs: 5650 },
      { text: 'my', startMs: 5650, endMs: 5900 },
      { text: 'pain', startMs: 5900, endMs: 10900 }, // 5000ms dragged tail!
    ]);
    const nextBar = makeLine(2, 12000, 14000, [
      { text: 'away', startMs: 12000, endMs: 12900 },
    ]);

    const res = paceAlignedLyrics([hold, draggedEnd, nextBar], { mode: 'balanced' });
    // Melodic hold preserved without false trimming
    expect(res.lines[0]!.words[0]!.endMs - res.lines[0]!.words[0]!.startMs).toBe(2600);
    expect(res.lines[0]!.timingFlags ?? []).not.toContain('line_too_slow');

    // Dragged ending trimmed cleanly
    const l1 = res.lines[1]!;
    const lastW = l1.words[3]!;
    expect(lastW.endMs - lastW.startMs).toBeLessThanOrEqual(1200);
    expect(l1.speechEndMs).toBe(lastW.endMs);
    expect(l1.timingFlags).toContain('trimmed_line_end');
    expect(l1.rawEndMs).toBe(11000);
    expect(res.stats.trimmedLineEnds).toBeGreaterThanOrEqual(1);
  });

  it('repairs skewed whole lines while preserving genuine high-confidence internal clause pauses', () => {
    // Line 0: skewed (one word eats 75% while 3 words are starved < 50ms)
    const skewed = makeLine(0, 1000, 4200, [
      { text: 'I', startMs: 1000, endMs: 1040, confidence: 0.45 },
      { text: 'cannot', startMs: 1040, endMs: 1080, confidence: 0.45 },
      { text: 'feel', startMs: 1080, endMs: 1120, confidence: 0.45 },
      { text: 'nothing', startMs: 1120, endMs: 3900, confidence: 0.45 },
    ]);

    // Line 1: genuine high-confidence clause pause (700ms gap between "wait" and "hold")
    const clausePause = makeLine(1, 5000, 7400, [
      { text: 'Stop', startMs: 5000, endMs: 5320, confidence: 0.92 },
      { text: 'wait', startMs: 5340, endMs: 5700, confidence: 0.94 },
      { text: 'hold', startMs: 6400, endMs: 6820, confidence: 0.93 },
      { text: 'on', startMs: 6840, endMs: 7200, confidence: 0.91 },
    ]);

    const res = paceAlignedLyrics([skewed, clausePause], { mode: 'balanced' });
    expect(res.lines[0]!.timingFlags).toContain('line_skewed_words');
    expect(res.lines[0]!.words[0]!.endMs - res.lines[0]!.words[0]!.startMs).toBeGreaterThan(100);
    expect(res.lines[0]!.words[3]!.endMs - res.lines[0]!.words[3]!.startMs).toBeLessThan(1600);

    // High-confidence clause pause remains intact (~700ms)
    const gap = res.lines[1]!.words[2]!.startMs - res.lines[1]!.words[1]!.endMs;
    expect(gap).toBeGreaterThanOrEqual(650);
  });

  it('repairs smeared 10s whole lines, expands compressed 300ms lines into slack, and flags uniform fallbacks', () => {
    // Line 0: smeared 10s line (6 words stretched over 10,000ms)
    const smeared = makeLine(0, 1000, 11000, [
      { text: 'I', startMs: 1000, endMs: 2200, confidence: 0.45 },
      { text: 'been', startMs: 2500, endMs: 4100, confidence: 0.45 },
      { text: 'smoking', startMs: 4500, endMs: 6400, confidence: 0.45 },
      { text: 'all', startMs: 6800, endMs: 8200, confidence: 0.45 },
      { text: 'night', startMs: 8500, endMs: 9700, confidence: 0.45 },
      { text: 'long', startMs: 9900, endMs: 11000, confidence: 0.45 },
    ]);

    // Line 1: compressed 300ms line WITH plenty of free slack before Line 2 (15000ms)
    const compressedWithSlack = makeLine(1, 12000, 12300, [
      { text: 'Tryna', startMs: 12000, endMs: 12050 },
      { text: 'find', startMs: 12050, endMs: 12100 },
      { text: 'my', startMs: 12100, endMs: 12150 },
      { text: 'way', startMs: 12150, endMs: 12200 },
      { text: 'back', startMs: 12200, endMs: 12250 },
      { text: 'home', startMs: 12250, endMs: 12300 },
    ]);

    // Line 2: compressed 300ms line WITHOUT slack (Line 3 starts at 15310ms)
    const compressedNoSlack = makeLine(2, 15000, 15300, [
      { text: 'Every', startMs: 15000, endMs: 15050 },
      { text: 'single', startMs: 15050, endMs: 15100 },
      { text: 'day', startMs: 15100, endMs: 15150 },
      { text: 'I', startMs: 15150, endMs: 15200 },
      { text: 'pray', startMs: 15200, endMs: 15250 },
      { text: 'now', startMs: 15250, endMs: 15300 },
    ]);

    // Line 3: uniform fallback (equal 400ms slices across varied syllables, 0 gaps)
    const uniformFallback = makeLine(3, 15310, 16910, [
      { text: 'I', startMs: 15310, endMs: 15710, confidence: 0.4 },
      { text: 'cigarettes', startMs: 15710, endMs: 16110, confidence: 0.4 },
      { text: 'in', startMs: 16110, endMs: 16510, confidence: 0.4 },
      { text: 'forever', startMs: 16510, endMs: 16910, confidence: 0.4 },
    ]);

    const res = paceAlignedLyrics(
      [smeared, compressedWithSlack, compressedNoSlack, uniformFallback],
      { mode: 'balanced' }
    );

    // Smeared line compacted & speechEndMs pulled in cleanly
    expect(res.lines[0]!.timingFlags).toContain('line_too_slow');
    expect(res.lines[0]!.speechEndMs).toBeLessThan(6500);

    // Compressed with slack expanded into free space
    expect(res.lines[1]!.timingFlags).toContain('line_too_fast');
    expect(res.lines[1]!.endMs).toBeGreaterThan(13000);
    expect(res.lines[1]!.endMs).toBeLessThanOrEqual(15000 - 40);

    // Compressed without slack stays non-overlapping and flagged
    expect(res.lines[2]!.timingFlags).toContain('line_too_fast');
    expect(res.lines[2]!.endMs).toBeLessThanOrEqual(res.lines[3]!.startMs);

    // Uniform fallback flagged & gently syllable-weighted ("cigarettes" > "I")
    expect(res.lines[3]!.timingFlags).toContain('line_uniform_fallback');
    const iDur = res.lines[3]!.words[0]!.endMs - res.lines[3]!.words[0]!.startMs;
    const cigDur = res.lines[3]!.words[1]!.endMs - res.lines[3]!.words[1]!.startMs;
    expect(cigDur).toBeGreaterThan(iDur);
  });

  // Trust but verify: prove `Raw Aligner` doesn't mutate the input array
  // and prove manual `retimeDeltas` always beat the auto-pacer in court.
  it('sanitizes malformed NaN/Infinity/negative/overlapping inputs and stays strictly immutable in raw & balanced modes', () => {
    const badInput: AlignedLine[] = [
      makeLine(0, -500, Number.NaN, [
        { text: 'Broken', startMs: Number.NaN, endMs: -10, confidence: Number.NaN },
        { text: 'times', startMs: 5000, endMs: 4000, confidence: 2.5 },
        { text: 'overlap', startMs: 4500, endMs: Number.POSITIVE_INFINITY, confidence: -1 },
      ]),
      makeLine(1, 3000, 4200, [
        { text: 'Next', startMs: 3000, endMs: 3500 },
        { text: 'bar', startMs: 3400, endMs: 4000 },
      ]),
    ];

    const snapshotBefore = JSON.stringify(badInput, (_k, v) =>
      typeof v === 'number' && !Number.isFinite(v) ? String(v) : v
    );

    const balanced = paceAlignedLyrics(badInput, { mode: 'balanced' });
    expect(balanced.stats.sanitizedItems).toBeGreaterThan(0);
    for (let i = 0; i < balanced.lines.length; i++) {
      const ln = balanced.lines[i]!;
      expect(Number.isFinite(ln.startMs)).toBe(true);
      expect(Number.isFinite(ln.endMs)).toBe(true);
      expect(ln.startMs).toBeGreaterThanOrEqual(0);
      expect(ln.endMs).toBeGreaterThanOrEqual(ln.startMs);
      if (i > 0) {
        expect(balanced.lines[i - 1]!.endMs).toBeLessThanOrEqual(ln.startMs);
      }
      for (let wi = 0; wi < ln.words.length; wi++) {
        const w = ln.words[wi]!;
        expect(Number.isFinite(w.startMs)).toBe(true);
        expect(Number.isFinite(w.endMs)).toBe(true);
        expect(w.endMs).toBeGreaterThan(w.startMs);
        if (wi > 0) {
          expect(w.startMs).toBeGreaterThanOrEqual(ln.words[wi - 1]!.endMs);
        }
      }
    }

    // Raw mode returns untouched values and never mutates input
    const cleanInput = [
      Object.freeze({
        ...makeLine(0, 1000, 6000, [
          { text: 'Raw', startMs: 1000, endMs: 1020 },
          { text: 'tail', startMs: 1020, endMs: 6000 },
        ]),
      }),
    ];
    const rawRes = paceAlignedLyrics(cleanInput, { mode: 'raw' });
    expect(rawRes.lines[0]!.words[0]!.endMs).toBe(1020);
    expect(rawRes.lines[0]!.words[1]!.endMs).toBe(6000);
    expect(rawRes.stats.repairedLines).toBe(0);
    expect(formatPacingTooltip(rawRes.stats)).toContain('Raw Aligner');

    const snapshotAfter = JSON.stringify(badInput, (_k, v) =>
      typeof v === 'number' && !Number.isFinite(v) ? String(v) : v
    );
    expect(snapshotAfter).toBe(snapshotBefore);
  });

  it('hydrates legacy settings safely, preserves retimeDeltas order after pacing, and keeps trailing streaming lines conservative', () => {
    // Legacy persisted settings without timingPacingMode default to 'balanced'
    const legacy = sanitizeAiWordSyncSettings({ defaultSyncMode: 'ai', alignmentMode: 'precision' });
    expect(legacy.timingPacingMode).toBe('balanced');
    expect(sanitizeAiWordSyncSettings({ timingPacingMode: 'raw' }).timingPacingMode).toBe('raw');

    // Streaming: line 0 (completed with successor) gets trimmed; trailing line 1 stays conservative/uncapped
    const streamLines = [
      makeLine(0, 1000, 7000, [
        { text: 'Done', startMs: 1000, endMs: 1400 },
        { text: 'tail', startMs: 1400, endMs: 6900 },
      ]),
      makeLine(1, 7500, 13000, [
        { text: 'Streaming', startMs: 7500, endMs: 12900 },
      ]),
    ];
    const streamRes = paceAlignedLyrics(streamLines, { mode: 'balanced', isStreaming: true });
    expect(streamRes.lines[0]!.words[1]!.endMs).toBeLessThan(3500);
    expect(streamRes.lines[1]!.words[0]!.endMs).toBe(12900); // untouched while trailing in-flight!

    // Exact pipeline order: activeAiLines -> paceAlignedLyrics -> applyAiWordSyncToTimeline(retimeDeltas)
    const baseTimeline = prepareKaraokeTimeline([
      { index: 0, startMs: 1000, endMs: 7500, text: 'Done tail' },
      { index: 1, startMs: 7500, endMs: 13000, text: 'Streaming' },
    ]);
    const paced = paceAlignedLyrics(streamLines, { mode: 'balanced' });
    const withRetime = applyAiWordSyncToTimeline(baseTimeline, paced.lines, {
      wordLeadMs: 0,
      retimeDeltasMs: { 0: 250 },
    });
    expect(withRetime.lines[0]!.words[0]!.startMs).toBe(paced.lines[0]!.words[0]!.startMs + 250);
    expect(withRetime.lines[0]!.speechEndMs).toBe(paced.lines[0]!.speechEndMs + 250);
  });

  it('computes geometry-preserving offscreen cull windows and protects userScrolled, intro, and active breaks', () => {
    // 300-line track focused at line 150 on a 900px viewport (~50px line height)
    const win = computeKaraokeCullWindow({
      lineCount: 300,
      focusLineIndex: 150,
      userScrolled: false,
      containerH: 900,
      approxLineH: 50,
    });
    expect(win.cullEnabled).toBe(true);
    expect(win.cullRadius).toBeGreaterThanOrEqual(16);
    expect(isKaraokeLineCulled(150, win)).toBe(false);
    expect(isKaraokeLineCulled(150 - win.cullRadius, win)).toBe(false);
    expect(isKaraokeLineCulled(150 + win.cullRadius, win)).toBe(false);
    expect(isKaraokeLineCulled(0, win)).toBe(true);
    expect(isKaraokeLineCulled(299, win)).toBe(true);

    // Active break is NEVER culled even if far away; inactive distant break IS culled
    expect(isKaraokeBreakCulled(10, 'gap-10', null, false, win)).toBe(true);
    expect(isKaraokeBreakCulled(10, 'gap-10', 'gap-10', false, win)).toBe(false);
    expect(isKaraokeBreakCulled(150, 'gap-150', null, false, win)).toBe(false);

    // Intro (focusLineIndex < 0): keeps >= 28 top lines visible and culls far below fold
    const introWin = computeKaraokeCullWindow({
      lineCount: 300,
      focusLineIndex: -1,
      userScrolled: false,
      containerH: 800,
      approxLineH: 50,
    });
    expect(introWin.visibleStart).toBe(0);
    expect(introWin.visibleEnd).toBeGreaterThanOrEqual(27);
    expect(isKaraokeLineCulled(0, introWin)).toBe(false);
    expect(isKaraokeLineCulled(250, introWin)).toBe(true);
    expect(isKaraokeBreakCulled(-1, 'intro', null, false, introWin)).toBe(false);

    // userScrolled === true: NEVER culls ANY line or break
    const scrolledWin = computeKaraokeCullWindow({
      lineCount: 300,
      focusLineIndex: 150,
      userScrolled: true,
      containerH: 900,
      approxLineH: 50,
    });
    expect(scrolledWin.cullEnabled).toBe(false);
    expect(isKaraokeLineCulled(0, scrolledWin)).toBe(false);
    expect(isKaraokeLineCulled(299, scrolledWin)).toBe(false);
    expect(isKaraokeBreakCulled(10, 'gap-10', null, true, scrolledWin)).toBe(false);
  });

  // Yes, we literally wrote a static test to stop anyone from putting a
  // `useMemo` below an early return ever again. Shame is a weak teacher;
  // failing CI in 200ms is much more persuasive.
  it('evaluates inter-word gaps, resting tails, playback rates, track identity, and Rules-of-Hooks invariants cleanly', async () => {
    const baseTimeline = prepareKaraokeTimeline([
      { index: 0, startMs: 1000, endMs: 8000, text: 'Smoke pain' },
      { index: 1, startMs: 8000, endMs: 10000, text: 'Next bar' },
    ]);
    const paced = paceAlignedLyrics([
      makeLine(0, 1000, 7000, [
        { text: 'Smoke', startMs: 1000, endMs: 1400 },
        { text: 'pain', startMs: 1900, endMs: 6800 }, // 500ms inter-word gap + dragged ending!
      ]),
      makeLine(1, 8000, 9200, [
        { text: 'Next', startMs: 8000, endMs: 8500 },
        { text: 'bar', startMs: 8500, endMs: 9000 },
      ]),
    ]);
    const timeline = applyAiWordSyncToTimeline(baseTimeline, paced.lines, { wordLeadMs: 0 });

    // Inside inter-word gap (1650ms between "Smoke" end 1400ms and "pain" start 1900ms):
    // word 0 holds cleanly at wordProgress = 1 and inInterWordGap = true (zero snap-back to 0!)
    const gapFrame = evaluateKaraokeFrame(timeline, 1650);
    expect(gapFrame.activeLineIndex).toBe(0);
    expect(gapFrame.wordIndex).toBe(0);
    expect(gapFrame.wordProgress).toBe(1);
    expect(gapFrame.inInterWordGap).toBe(true);

    // Immediately after trimmed speechEndMs (2420ms) before any break starts: clean resting state
    const restFrame = evaluateKaraokeFrame(timeline, 2700);
    expect(restFrame.activeLineIndex).toBe(0);
    expect(restFrame.isRestingAfterSpeech).toBe(true);
    expect(restFrame.lineProgress).toBe(1);
    expect(restFrame.wordProgress).toBe(1);

    // Deeper into the 5.5s silent gap (4500ms): instrumental break activates cleanly with line complete
    const breakFrame = evaluateKaraokeFrame(timeline, 4500);
    expect(breakFrame.activeBreakId).toBe('gap-0');
    expect(breakFrame.lineProgress).toBe(1);
    expect(breakFrame.wordProgress).toBe(1);

    // Same-track identity helper prevents scroll-Y hard reset on Balanced <-> Raw toggles
    const idA = buildKaraokeTrackIdentity('trk_1', 'abc123def456', true);
    const idASame = buildKaraokeTrackIdentity('trk_1', 'abc123def456', true);
    const idB = buildKaraokeTrackIdentity('trk_2', 'abc123def456', true);
    expect(shouldResetKaraokeScrollTrack(idA, idASame)).toBe(false);
    expect(shouldResetKaraokeScrollTrack(idA, idB)).toBe(true);

    // Rules-of-Hooks static regression guard (React error #310 protection)
    const viewerSrc = await fs.readFile(path.join(process.cwd(), 'src/components/KaraokeViewer.tsx'), 'utf8');
    const panelSrc = await fs.readFile(path.join(process.cwd(), 'src/components/LyricsPanel.tsx'), 'utf8');
    expect(viewerSrc.indexOf('annotationsByLineIdx')).toBeGreaterThan(-1);
    expect(viewerSrc.indexOf('annotationsByLineIdx')).toBeLessThan(
      viewerSrc.indexOf('if (!karaokeOpen) return null;')
    );
    expect(panelSrc.indexOf('upNextEntries')).toBeGreaterThan(-1);
    expect(panelSrc.indexOf('upNextEntries')).toBeLessThan(
      panelSrc.indexOf("if (position === 'hidden') return null;")
    );
  });
});

describe('Wave 7 — Audio Source Provenance, Safe Upgrade & Raw-Vocal Audit', () => {
  it('resolves legacy cache entries without audio source honestly to unknown', () => {
    const legacyEntry = {
      audioSource: undefined as unknown as import('../audio/lyricSyncTypes').LyricAudioSource,
    };
    expect(resolveAlignmentAudioSource(legacyEntry)).toBe('unknown');
    expect(formatAudioSourceShortName(undefined)).toBe('unknown');

    const status = resolveKaraokeSyncDisplayStatus({
      trackId: 'trk_legacy',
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
        audioSource: undefined as unknown as import('../audio/lyricSyncTypes').LyricAudioSource,
        avgConfidence: 0.32,
        fallbackLineCount: 2,
      },
    });
    expect(status.pillLabel).toBe('AI · MMS · ?');
    expect(status.sourceBadge).toBe('?');
    expect(status.sourceTone).toBe('unknown');
    expect(status.tooltip).toContain('Unknown (legacy cache)');
    expect(status.tooltip).toContain('Fallback lines: 2');
    expect(status.tooltip).toContain('raw acoustic probability');
  });

  it('persists alignmentAudioSource, creates single .prev.json backup, and preserves full_mix on empty/failed write', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-w7-prov-'));
    try {
      const baseLine: AlignedLine = {
        lineIndex: 0,
        lrcStartMs: 1000,
        startMs: 1020,
        endMs: 2400,
        speechEndMs: 2300,
        confidence: 0.62,
        source: 'aligned',
        words: [{ text: 'Remember', startMs: 1020, endMs: 1500, confidence: 0.75 }],
      };

      const fullMixEntry: import('../audio/lyricSyncTypes').LyricSyncCacheEntry = {
        version: 1,
        trackId: 'trk_prov',
        lrcHash: 'aabbccddeeff',
        modelId: 'mms-300m-1130-forced-aligner',
        mode: 'balanced',
        audioSource: 'bandpass_mix',
        createdAt: 1000,
        durationMs: 3000,
        lines: [baseLine],
        avgConfidence: 0.62,
        alignedLineCount: 1,
        fallbackLineCount: 0,
        skippedLineCount: 0,
      };

      const destPath = await writeCacheEntryAtomic(tmp, fullMixEntry);
      const originalRaw = await fs.readFile(destPath, 'utf8');
      const parsedMix = await readCacheEntry(tmp, 'trk_prov', 'aabbccddeeff');
      expect(parsedMix?.alignmentAudioSource).toBe('full_mix');
      expect(parsedMix?.alignmentAudioDetail).toBe('full_mix');

      // Failed/empty write must NEVER touch existing full_mix cache file
      await expect(
        writeCacheEntryAtomic(tmp, { ...fullMixEntry, audioSource: 'vocals_dry', lines: [] })
      ).rejects.toThrow(/empty/i);
      expect(await fs.readFile(destPath, 'utf8')).toBe(originalRaw);

      // Successful upgrade to raw_vocals replaces atomically and writes single .prev.json backup
      await writeCacheEntryAtomic(tmp, {
        ...fullMixEntry,
        audioSource: 'vocals_dry',
        alignmentAudioSource: 'raw_vocals',
        alignmentAudioDetail: 'ai_stem_vocals',
        createdAt: 2000,
      });
      const upgraded = await readCacheEntry(tmp, 'trk_prov', 'aabbccddeeff');
      expect(upgraded?.alignmentAudioSource).toBe('raw_vocals');
      expect(upgraded?.alignmentAudioDetail).toBe('ai_stem_vocals');

      const prevPath = path.join(tmp, `${buildLyricSyncCacheFilename('trk_prov', 'aabbccddeeff').replace(/\.json$/, '')}.prev.json`);
      const backupRaw = await fs.readFile(prevPath, 'utf8');
      expect(JSON.parse(backupRaw).alignmentAudioSource).toBe('full_mix');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('blocks silent raw_vocals -> full_mix downgrade unless explicitly allowed', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-w7-guard-'));
    const svc = new LyricSyncService();
    svc.setCustomSpawnerForTests(() => {
      const ee = new EventEmitter() as unknown as ChildProcess;
      const stdout = new PassThrough();
      const stderr = new PassThrough();
      const stdin = new PassThrough();
      (ee as unknown as Record<string, unknown>).stdout = stdout;
      (ee as unknown as Record<string, unknown>).stderr = stderr;
      (ee as unknown as Record<string, unknown>).stdin = stdin;
      (ee as unknown as Record<string, unknown>).pid = undefined;
      (ee as unknown as Record<string, unknown>).exitCode = null;
      (ee as unknown as Record<string, unknown>).killed = false;
      (ee as unknown as Record<string, unknown>).kill = () => {
        (ee as unknown as Record<string, unknown>).killed = true;
        return true;
      };
      setImmediate(() => {
        stdout.write(JSON.stringify({ type: 'ready', device: 'cpu', backend: 'cpu' }) + '\n');
      });
      let buf = '';
      stdin.on('data', (chunk: Buffer) => {
        buf += chunk.toString('utf8');
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        for (const ln of lines) {
          if (!ln.trim()) continue;
          const cmd = JSON.parse(ln) as { cmd?: string; requestId?: string; lines?: Array<{ lineIndex: number; lrcStartMs: number; lrcEndMs: number; tokens?: Array<{ index: number; originalText: string; isPunctuation: boolean }> }> };
          if (cmd.cmd === 'align' && cmd.requestId) {
            const alignedLines = (cmd.lines ?? []).map((pl) => ({
              lineIndex: pl.lineIndex,
              startMs: pl.lrcStartMs,
              endMs: pl.lrcEndMs,
              words: (pl.tokens ?? [])
                .filter((t) => !t.isPunctuation)
                .map((t, i) => ({
                  wordIndex: t.index,
                  text: t.originalText,
                  startMs: pl.lrcStartMs + i * 250,
                  endMs: pl.lrcStartMs + (i + 1) * 250,
                  confidence: 0.72,
                })),
            }));
            setImmediate(() => {
              stdout.write(
                JSON.stringify({
                  type: 'window_done',
                  requestId: cmd.requestId,
                  windowIndex: 0,
                  totalWindows: 1,
                  progress: 100,
                  lines: alignedLines,
                }) + '\n'
              );
              stdout.write(
                JSON.stringify({
                  type: 'done',
                  requestId: cmd.requestId,
                  totalWindows: 1,
                  durationMs: 10000,
                }) + '\n'
              );
            });
          }
        }
      });
      return ee;
    });
    try {
      const paths = getWordSyncPaths({ configDir: tmp, cacheDir: path.join(tmp, 'cache') });
      const rawLrc = '[00:01.00]Remember me\n[00:03.20]Hold on';
      const track = makeFakeTrack('trk_guard');

      // Initial Raw Vocals alignment succeeds
      const r1 = await svc.alignTrack(
        { trackId: track.id, mode: 'balanced' },
        {
          pathsOverride: paths,
          resolvedTrackOverride: {
            track,
            rawLrc,
            audioPath: '/tmp/trk_guard_vocals.flac',
            audioSource: 'vocals_dry',
          },
        }
      );
      expect(r1.ok).toBe(true);
      expect(r1.entry?.alignmentAudioSource).toBe('raw_vocals');

      // Forced Full Mix run without explicit allowDowngradeToFullMix is blocked!
      const r2 = await svc.alignTrack(
        { trackId: track.id, mode: 'balanced', force: true },
        {
          pathsOverride: paths,
          resolvedTrackOverride: {
            track,
            rawLrc,
            audioPath: '/tmp/trk_guard_mix.mp3',
            audioSource: 'bandpass_mix',
          },
        }
      );
      expect(r2.ok).toBe(false);
      expect(r2.downgradeBlocked).toBe(true);

      const hash = computeBaseLrcHash(parseLrc(rawLrc, 'sidecar').lines);
      const stillRaw = await readCacheEntry(paths.cacheDir, track.id, hash);
      expect(stillRaw?.alignmentAudioSource).toBe('raw_vocals');

      // Explicit allowDowngradeToFullMix permits replacement
      const r3 = await svc.alignTrack(
        { trackId: track.id, mode: 'balanced', force: true, allowDowngradeToFullMix: true },
        {
          pathsOverride: paths,
          resolvedTrackOverride: {
            track,
            rawLrc,
            audioPath: '/tmp/trk_guard_mix.mp3',
            audioSource: 'bandpass_mix',
          },
        }
      );
      expect(r3.ok).toBe(true);
      expect(r3.entry?.alignmentAudioSource).toBe('full_mix');
    } finally {
      svc.shutdownAll();
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('computes honest reliableWordRatio excluding isAdlib and punctuation without mutating raw confidence', () => {
    const lines: AlignedLine[] = [
      {
        lineIndex: 0,
        lrcStartMs: 1000,
        startMs: 1000,
        endMs: 4000,
        speechEndMs: 3200,
        confidence: 0.474,
        source: 'aligned',
        words: [
          { text: 'on', startMs: 1000, endMs: 1300, confidence: 0.82 },
          { text: 'me', startMs: 1300, endMs: 1600, confidence: 0.637 },
          { text: 'I', startMs: 1600, endMs: 1660, confidence: 0.01 },
          { text: '—', startMs: 1660, endMs: 1660, confidence: 1, isPunctuation: true },
          { text: '(Oh)', startMs: 3200, endMs: 4000, confidence: 0.002, isAdlib: true },
        ],
      },
    ];
    const diag = computeAlignmentDiagnostics(lines);
    // Non-adlib, non-punctuation words: on (0.82), me (0.637), I (0.01) => 2/3 reliable >= 0.35
    expect(diag.reliableWordRatio).toBeCloseTo(0.667, 2);
    expect(diag.avgConfidence).toBe(0.474);
    expect(lines[0]!.words[2]!.confidence).toBe(0.01); // raw probability untouched!
    expect(lines[0]!.words[4]!.confidence).toBe(0.002); // adlib untouched!
  });

  it('clamps extreme raw-vocal pre-roll grab across lrcStartMs and preserves scroll identity across upgrades', () => {
    const baseLines = new Map([
      [9, { index: 9, text: 'Posted on the block', startMs: 29020, endMs: 31500 }],
    ]);
    const nextMap = new Map([[9, 31800]]);
    const processed = postprocessAlignedWindow(
      {
        audioSource: 'vocals_dry',
        rmsStartMs: 28000,
        rmsHopMs: 10,
        rmsDb: new Array(400).fill(-22),
        lines: [
          {
            lineIndex: 9,
            startMs: 28429,
            endMs: 31200,
            words: [
              { wordIndex: 0, text: 'Posted', startMs: 28429, endMs: 29210, confidence: 0.208 },
              { wordIndex: 1, text: 'on', startMs: 29210, endMs: 29400, confidence: 0.5 },
              { wordIndex: 2, text: 'the', startMs: 29400, endMs: 29550, confidence: 0.1 },
              { wordIndex: 3, text: 'block', startMs: 29550, endMs: 30100, confidence: 0.6 },
            ],
          },
        ],
      },
      baseLines,
      nextMap,
      60000
    );
    expect(processed.length).toBe(1);
    expect(processed[0]!.words[0]!.startMs).toBeGreaterThanOrEqual(28900);
    expect(processed[0]!.words[0]!.confidence).toBe(0.208);

    // Track identity key stays identical across full_mix -> raw_vocals upgrade so scroll never resets
    const idBefore = buildKaraokeTrackIdentity('trk_9', 'hash999', true);
    const idAfter = buildKaraokeTrackIdentity('trk_9', 'hash999', true);
    expect(shouldResetKaraokeScrollTrack(idBefore, idAfter)).toBe(false);
  });
});

describe('Wave 8 — Dual-Engine Hybrid & A/B Comparison', () => {
  it('defaults legacy cache entries to mms_300m and formats engine badges & stage counts', async () => {
    const types = await import('../audio/lyricSyncTypes');
    expect(types.resolveAlignmentEngine(undefined)).toBe('mms_300m');
    expect(types.resolveAlignmentEngine({ alignmentEngine: 'whisper_v3_hybrid', modelId: 'whisper-large-v3' })).toBe('whisper_v3_hybrid');
    expect(types.formatAlignmentEngineShortTag('mms_300m')).toBe('MMS');
    expect(types.formatAlignmentEngineShortTag('whisper_v3_hybrid')).toBe('HYB');

    const hybStatus = resolveKaraokeSyncDisplayStatus({
      trackId: 'trk_hyb',
      effectiveSyncMode: 'ai',
      hasLyrics: true,
      hasSyncedLyrics: true,
      hasNativeWordSync: false,
      engineReady: true,
      aiActive: true,
      aiFromCache: true,
      cacheEntry: {
        alignmentEngine: 'whisper_v3_hybrid',
        modelId: 'mms-300m-1130-forced-aligner',
        mode: 'balanced',
        audioSource: 'vocals_dry',
        alignmentAudioSource: 'raw_vocals',
        avgConfidence: 0.61,
        stageCounts: { ctcMms: 0, whisperCtcRefined: 8, whisperDtw: 2, fallbackLinear: 1 },
      },
    });
    expect(hybStatus.pillLabel).toBe('AI · HYB · RAW');
    expect(hybStatus.tooltip).toContain('Whisper v3 Hybrid');
    expect(hybStatus.tooltip).toContain('8 CTC');
    expect(hybStatus.tooltip).toContain('2 Whisper');
  });

  it('isolates mms_300m and whisper_v3_hybrid cache files and preserves .prev.json backup', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-w8-dual-'));
    try {
      const mmsName = buildLyricSyncCacheFilename('trk_dual', 'deadbeef1234', 'mms_300m');
      const hybName = buildLyricSyncCacheFilename('trk_dual', 'deadbeef1234', 'whisper_v3_hybrid');
      expect(mmsName).not.toBe(hybName);
      expect(hybName).toContain('.whisper_v3_hybrid.json');

      const makeEntry = (
        eng: 'mms_300m' | 'whisper_v3_hybrid',
        startMs: number,
        stage: 'ctc_mms' | 'whisper_ctc_refined'
      ): import('../audio/lyricSyncTypes').LyricSyncCacheEntry => ({
        version: 1,
        trackId: 'trk_dual',
        lrcHash: 'deadbeef1234',
        alignmentEngine: eng,
        modelId: 'mms-300m-1130-forced-aligner',
        mode: 'balanced',
        audioSource: 'vocals_dry',
        alignmentAudioSource: 'raw_vocals',
        createdAt: 1000,
        durationMs: 4000,
        lines: [
          {
            lineIndex: 0,
            lrcStartMs: 1000,
            startMs,
            endMs: startMs + 1200,
            speechEndMs: startMs + 1100,
            confidence: 0.72,
            source: 'aligned',
            alignmentStage: stage,
            words: [{ text: 'Yeah', startMs, endMs: startMs + 400, confidence: 0.72 }],
          },
        ],
        avgConfidence: 0.72,
        alignedLineCount: 1,
        fallbackLineCount: 0,
        skippedLineCount: 0,
      });

      const mmsPath = await writeCacheEntryAtomic(tmp, makeEntry('mms_300m', 1020, 'ctc_mms'));
      const mmsRaw = await fs.readFile(mmsPath, 'utf8');
      await writeCacheEntryAtomic(tmp, makeEntry('whisper_v3_hybrid', 1080, 'whisper_ctc_refined'));

      // Legacy mms_300m cache untouched
      expect(await fs.readFile(mmsPath, 'utf8')).toBe(mmsRaw);
      const readMms = await readCacheEntry(tmp, 'trk_dual', 'deadbeef1234', 'mms_300m');
      const readHyb = await readCacheEntry(tmp, 'trk_dual', 'deadbeef1234', 'whisper_v3_hybrid');
      expect(readMms?.alignmentEngine).toBe('mms_300m');
      expect(readMms?.lines[0]?.startMs).toBe(1020);
      expect(readHyb?.alignmentEngine).toBe('whisper_v3_hybrid');
      expect(readHyb?.lines[0]?.startMs).toBe(1080);

      // Upgrading whisper_v3_hybrid writes its own .whisper_v3_hybrid.prev.json
      await writeCacheEntryAtomic(tmp, makeEntry('whisper_v3_hybrid', 1050, 'whisper_ctc_refined'));
      const hybPrev = path.join(tmp, hybName.replace(/\.json$/, '.prev.json'));
      const prevParsed = JSON.parse(await fs.readFile(hybPrev, 'utf8'));
      expect(prevParsed.lines[0].startMs).toBe(1080);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('preserves aligned_whisper / whisper_dtw lines through postprocess and pacer', () => {
    const baseLines = new Map([
      [0, { index: 0, text: 'I remember that night', startMs: 1000, endMs: 3000 }],
    ]);
    const nextMap = new Map([[0, 3200]]);
    const processed = postprocessAlignedWindow(
      {
        audioSource: 'vocals_dry',
        rmsStartMs: 500,
        rmsHopMs: 10,
        rmsDb: new Array(350).fill(-20),
        lines: [
          {
            lineIndex: 0,
            startMs: 1020,
            endMs: 2600,
            lineSource: 'aligned_whisper',
            alignmentStage: 'whisper_dtw',
            words: [
              { wordIndex: 0, text: 'I', startMs: 1020, endMs: 1120, confidence: 0.05, whisperProb: 0.91 },
              { wordIndex: 1, text: 'remember', startMs: 1130, endMs: 1700, confidence: 0.08, whisperProb: 0.88 },
              { wordIndex: 2, text: 'that', startMs: 1710, endMs: 1920, confidence: 0.04, whisperProb: 0.82 },
              { wordIndex: 3, text: 'night', startMs: 1930, endMs: 2500, confidence: 0.06, whisperProb: 0.86 },
            ],
          },
        ],
      },
      baseLines,
      nextMap,
      5000
    );
    expect(processed.length).toBe(1);
    expect(processed[0]!.source).toBe('aligned_whisper');
    expect(processed[0]!.alignmentStage).toBe('whisper_dtw');
    expect(processed[0]!.words[0]!.whisperProb).toBe(0.91);

    const paced = paceAlignedLyrics(processed, { mode: 'balanced' });
    expect(paced.lines[0]!.source).toBe('aligned_whisper');
    expect(paced.lines[0]!.alignmentStage).toBe('whisper_dtw');
  });

  it('compares engine alignments accurately and flags apples-to-oranges & LRC mismatches', async () => {
    const { compareEngineAlignments, computeLrcFingerprint } = await import('../audio/lyricSyncCompare');
    const fpA = computeLrcFingerprint([
      { text: 'line one', startMs: 1000 },
      { text: 'line two', startMs: 3000 },
    ]);
    const fpB = computeLrcFingerprint([
      { text: 'line one', startMs: 1000 },
      { text: 'DIFFERENT', startMs: 3000 },
    ]);
    expect(fpA).not.toBe(fpB);

    const mms: import('../audio/lyricSyncTypes').LyricSyncCacheEntry = {
      version: 1,
      trackId: 'trk_cmp',
      lrcHash: '111122223333',
      alignmentEngine: 'mms_300m',
      modelId: 'mms-300m-1130-forced-aligner',
      mode: 'balanced',
      audioSource: 'bandpass_mix',
      alignmentAudioSource: 'full_mix',
      lrcFingerprint: fpA,
      createdAt: 1,
      durationMs: 10000,
      avgConfidence: 0.4,
      alignedLineCount: 2,
      fallbackLineCount: 1,
      skippedLineCount: 0,
      lines: [
        {
          lineIndex: 0,
          lrcStartMs: 1000,
          startMs: 1000,
          endMs: 2500,
          speechEndMs: 2400,
          confidence: 0.5,
          source: 'aligned',
          alignmentStage: 'ctc_mms',
          words: [{ text: 'one', startMs: 1000, endMs: 1500, confidence: 0.5 }],
        },
        {
          lineIndex: 1,
          lrcStartMs: 3000,
          startMs: 3000,
          endMs: 4500,
          speechEndMs: 4500,
          confidence: 0.05,
          source: 'fallback_linear',
          alignmentStage: 'fallback_linear',
          words: [{ text: 'two', startMs: 3000, endMs: 4500, confidence: 0.05 }],
        },
        {
          lineIndex: 2,
          lrcStartMs: 5000,
          startMs: 5000,
          endMs: 6500,
          speechEndMs: 6400,
          confidence: 0.4,
          source: 'aligned',
          alignmentStage: 'ctc_mms',
          words: [{ text: 'three', startMs: 5000, endMs: 5600, confidence: 0.4 }],
        },
      ],
    };

    const hyb: import('../audio/lyricSyncTypes').LyricSyncCacheEntry = {
      ...mms,
      alignmentEngine: 'whisper_v3_hybrid',
      audioSource: 'vocals_dry',
      alignmentAudioSource: 'raw_vocals',
      lrcFingerprint: fpB,
      lines: [
        { ...mms.lines[0]!, startMs: 1320, alignmentStage: 'whisper_ctc_refined' },
        { ...mms.lines[1]!, startMs: 3050, source: 'aligned_whisper', alignmentStage: 'whisper_dtw' },
        {
          ...mms.lines[2]!,
          words: [{ text: 'DIFFERENT', startMs: 5050, endMs: 5600, confidence: 0.6 }],
        },
      ],
    };

    const cmp = compareEngineAlignments(mms, hyb);
    expect(cmp.isApplesToOrangesAudioSource).toBe(true);
    expect(cmp.hasLrcMismatch).toBe(true);
    expect(cmp.linesOver250ms).toBe(1);
    expect(cmp.lines.find((l) => l.lineIndex === 0)?.category).toBe('both_aligned');
    expect(cmp.lines.find((l) => l.lineIndex === 1)?.category).toBe('mms_fallback_only');
    expect(cmp.lines.find((l) => l.lineIndex === 2)?.category).toBe('text_mismatch');
  });

  it('keeps AiWordSyncCompareModal Rules-of-Hooks safe (no hooks after early return)', async () => {
    const src = await fs.readFile(
      path.resolve(process.cwd(), 'src/components/AiWordSyncCompareModal.tsx'),
      'utf8'
    );
    const earlyReturnIdx = src.indexOf('if (!compareModalTrackId) return null;');
    expect(earlyReturnIdx).toBeGreaterThan(-1);
    const afterReturn = src.slice(earlyReturnIdx);
    expect(afterReturn).not.toMatch(/\buse(State|Memo|Effect|Callback|Ref)\s*\(/);
  });
});

describe('Wave 8.1 — Hybrid Download Online Env, Error Reset & Worker Teardown', () => {
  it('passes HF_HUB_OFFLINE=0 during downloadHybridModels and resets progress on premature exit', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-w81-dl-'));
    try {
      const svc = new LyricSyncService();
      const capturedEnvs: NodeJS.ProcessEnv[] = [];
      svc.setCustomSpawnerForTests((_args, env) => {
        capturedEnvs.push({ ...env });
        const ee = new EventEmitter() as unknown as ChildProcess;
        const stdout = new PassThrough();
        const stderr = new PassThrough();
        const stdin = new PassThrough();
        (ee as unknown as Record<string, unknown>).stdout = stdout;
        (ee as unknown as Record<string, unknown>).stderr = stderr;
        (ee as unknown as Record<string, unknown>).stdin = stdin;
        (ee as unknown as Record<string, unknown>).pid = undefined;
        (ee as unknown as Record<string, unknown>).exitCode = null;
        (ee as unknown as Record<string, unknown>).killed = false;
        (ee as unknown as Record<string, unknown>).kill = () => true;

        setTimeout(() => {
          stdout.write(JSON.stringify({ type: 'progress', percent: 55, stageLabel: 'Downloading...' }) + '\n');
          stdout.end();
          // Premature exit 0 WITHOUT download_ok must NOT look successful or hang at 55%
          ee.emit('close', 0, null);
        }, 10);
        return ee;
      });

      const events: import('../audio/lyricSyncTypes').WordSyncProgressEvent[] = [];
      const res = await svc.downloadHybridModels(
        (ev) => events.push(ev),
        {
          configDir: tmp,
          venvDir: path.join(tmp, 'venv'),
          venvPython: path.join(tmp, 'venv/bin/python'),
          modelsDir: path.join(tmp, 'models'),
          cacheDir: path.join(tmp, 'cache'),
          manifestPath: path.join(tmp, 'manifest.json'),
          aiStemsVenvDir: path.join(tmp, 'ai-stems-venv'),
        }
      );

      expect(capturedEnvs.length).toBe(1);
      expect(capturedEnvs[0]!.HF_HUB_OFFLINE).toBe('0');
      expect(capturedEnvs[0]!.TRANSFORMERS_OFFLINE).toBe('0');
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/before reporting completion/i);
      const last = events[events.length - 1]!;
      expect(last.status).toBe('error');
      expect(last.percent).toBe(0);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('tears down whisper_v3_hybrid worker immediately on error while keeping alignment spawn offline', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-w81-teardown-'));
    try {
      const audioPath = path.join(tmp, 'song.mp3');
      await fs.writeFile(audioPath, 'fake');
      const svc = new LyricSyncService();
      let spawnedEnv: NodeJS.ProcessEnv | null = null;
      let sawUnload = false;
      const unloadSpy = vi.spyOn(svc, 'unloadWorker');

      svc.setCustomSpawnerForTests((_args, env) => {
        spawnedEnv = { ...env };
        const ee = new EventEmitter() as unknown as ChildProcess;
        const stdout = new PassThrough();
        const stderr = new PassThrough();
        const stdin = new PassThrough();
        (ee as unknown as Record<string, unknown>).stdout = stdout;
        (ee as unknown as Record<string, unknown>).stderr = stderr;
        (ee as unknown as Record<string, unknown>).stdin = stdin;
        (ee as unknown as Record<string, unknown>).pid = undefined;
        (ee as unknown as Record<string, unknown>).exitCode = null;
        (ee as unknown as Record<string, unknown>).killed = false;
        (ee as unknown as Record<string, unknown>).kill = () => {
          (ee as unknown as Record<string, unknown>).killed = true;
          (ee as unknown as Record<string, unknown>).exitCode = 0;
          return true;
        };

        stdin.on('data', (chunk: Buffer) => {
          const lines = chunk.toString('utf8').split(/\r?\n/).filter(Boolean);
          for (const ln of lines) {
            const msg = JSON.parse(ln) as { cmd?: string; requestId?: string };
            if (msg.cmd === 'unload') {
              sawUnload = true;
            }
            if (msg.cmd === 'align') {
              stdout.write(
                JSON.stringify({
                  type: 'error',
                  requestId: msg.requestId,
                  engineId: 'whisper_v3_hybrid',
                  error: 'simulated stage1 failure',
                }) + '\n'
              );
            }
          }
        });
        setTimeout(() => {
          stdout.write(JSON.stringify({ type: 'ready', engineId: 'whisper_v3_hybrid', device: 'cpu' }) + '\n');
        }, 5);
        return ee;
      });

      const res = await svc.alignTrack(
        {
          trackId: 'trk_w81',
          engineId: 'whisper_v3_hybrid',
          mode: 'balanced',
          force: true,
        },
        {
          pathsOverride: {
            configDir: tmp,
            venvDir: path.join(tmp, 'venv'),
            venvPython: path.join(tmp, 'venv/bin/python'),
            modelsDir: path.join(tmp, 'models'),
            cacheDir: path.join(tmp, 'cache'),
            manifestPath: path.join(tmp, 'manifest.json'),
            aiStemsVenvDir: path.join(tmp, 'ai-stems-venv'),
          },
          resolvedTrackOverride: {
            track: {
              id: 'trk_w81',
              title: 'Test Song',
              artist: 'Juice WRLD',
              album: 'Vault',
              duration: 30,
              filePath: audioPath,
              fileName: 'song.mp3',
              fileSize: 4,
              format: 'mp3',
              bitrate: 320,
              sampleRate: 44100,
              hasCover: false,
              coverUrl: null,
              hasLyrics: true,
              addedAt: 0,
              playCount: 0,
              liked: false,
            } as unknown as import('../../electron/types').AudioTrack,
            rawLrc: '[00:01.00] Hello world\n[00:03.00] Second line',
            audioPath,
            audioSource: 'vocals_dry',
            vocabJson: null,
          },
        }
      );

      expect(res.ok).toBe(false);
      expect(spawnedEnv).not.toBeNull();
      expect(spawnedEnv!.HF_HUB_OFFLINE).toBe('1');
      expect(spawnedEnv!.TRANSFORMERS_OFFLINE).toBe('1');
      expect(unloadSpy).toHaveBeenCalled();
      expect(sawUnload).toBe(true);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});



