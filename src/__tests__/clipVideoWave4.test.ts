import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  compileClipAssSubtitles,
  wrapBalanced,
  wrapLyricLine,
} from '../audio/clipAssCompiler';
import { rectContains, rectsOverlap } from '../audio/karaokeVideoLayout';
import { encodePcmChannelsToWav } from '../audio/wavExporter';
import { computeBaseLrcHash, type LyricSyncCacheEntry } from '../audio/lyricSyncTypes';
import {
  buildClipFiltergraphSpec,
  exportClipKaraokeVideo,
  probeFfmpegCapabilities,
} from '../../electron/clipVideoExporter';

describe('Wave 4 Part B — wrapBalanced, \\q2, layoutHasCover Lock & AI Word-Sync ASS Parity', () => {
  it('wraps all 5 real Time Zones lines without awkward breaks or 1/2-word orphan stubs', () => {
    const timeZonesLines = [
      'Living in two different time zones, uh',
      'Spent all that money and got me a check',
      'They tried to pull up and shoot at our set',
      'We put them boys in the dirt, what a mess',
      "Like, bitch, what? I'm fresher than Downy",
    ];

    for (const line of timeZonesLines) {
      const rows = wrapBalanced(line.split(/\s+/), {
        maxWidthPx: 1060,
        fontSize: 64,
        fontName: 'Liberation Sans Narrow',
        bold: true,
        transform: 'uppercase',
      });
      // Every word preserved — zero truncation
      expect(rows.flat().join(' ')).toBe(line);

      if (rows.length >= 2) {
        const lastRow = rows[rows.length - 1]!;
        const lastText = lastRow.join(' ');
        // No 1-word orphans or tiny 2-word stubs like "UH", "A CHECK", "OUR SET", "A MESS"
        expect(lastRow.length, `Orphan on "${line}" -> ${JSON.stringify(rows)}`).toBeGreaterThanOrEqual(2);
        expect(
          lastText.length,
          `Stub on "${line}" -> ${JSON.stringify(rows)}`
        ).toBeGreaterThan(7);
        // Never leave weak connectors dangling at end of row 0
        const firstRowEnd = rows[0]![rows[0]!.length - 1]!.toLowerCase().replace(/[^a-z']/g, '');
        expect(['like', 'a', 'the', 'our', 'my', 'fresher']).not.toContain(firstRowEnd);
      }
    }

    // Sanity check wrapper convenience helper
    expect(wrapLyricLine("Like, bitch, what? I'm fresher than Downy", 33).length).toBeGreaterThanOrEqual(1);
  });

  it('emits explicit \\q2 on every Dialogue event, defaults to 3 lines, and locks spectrum geometry via layoutHasCover', () => {
    const lrc = [
      '[00:00.20]Living in two different time zones, uh',
      '[00:02.00]Spent all that money and got me a check',
      '[00:03.80]They tried to pull up and shoot at our set',
    ].join('\n');

    const compiled = compileClipAssSubtitles({
      rawLrc: lrc,
      startSec: 0,
      endSec: 5,
      aspect: '16:9',
      stylePreset: 'active',
      includeLyrics: true,
      showHeader: true,
      showSpectrum: true,
      hasCover: true,
      trackTitle: 'Time Zones',
      trackArtist: 'Juice WRLD',
    });

    const dialogueLines = compiled.assContent
      .split(/\r?\n/)
      .filter((ln) => ln.startsWith('Dialogue:'));
    expect(dialogueLines.length).toBeGreaterThan(5);
    for (const d of dialogueLines) {
      expect(d.includes('\\q2'), `Missing \\q2 on: ${d}`).toBe(true);
    }

    // layoutHasCover: true keeps spectrumBarsBox strictly inside spectrumBox & below headerBox even when hasCover is false!
    const specNoCoverLocked = buildClipFiltergraphSpec({
      aspect: '16:9',
      fps: 60,
      durationSec: 4,
      lineCount: 3,
      hasCover: false,
      layoutHasCover: true,
      animatedBackdrop: true,
      showHeader: true,
      showWaveform: true,
      hasLyrics: true,
      hasMetadata: true,
      hasAss: true,
      accentHex: '#84CC16',
    });
    expect(specNoCoverLocked.layout.coverBox).not.toBeNull();
    expect(rectContains(specNoCoverLocked.layout.spectrumBox, specNoCoverLocked.layout.spectrumBarsBox, 8)).toBe(true);
    expect(rectsOverlap(specNoCoverLocked.layout.headerBox, specNoCoverLocked.layout.spectrumBox, 20)).toBe(false);
    // ZERO infinite loop=-1 anywhere in filtergraph!
    expect(specNoCoverLocked.filtergraph.includes('loop=-1')).toBe(false);
  });

  it('applies AI Word-Sync cache with single S+R 0.88x division, mid-line clamp, negative wordLeadMs & resting relax', () => {
    const rawLrc = '[00:10.00]Shit changed\n[00:12.50]New bar';
    const baseHash = computeBaseLrcHash([{ text: 'Shit changed' }, { text: 'New bar' }]);
    const aiEntry: LyricSyncCacheEntry = {
      version: 1,
      trackId: 'trk_tz',
      lrcHash: baseHash,
      modelId: 'mms-300m-1130-forced-aligner',
      mode: 'balanced',
      audioSource: 'vocals_dry',
      createdAt: Date.now(),
      durationMs: 20000,
      lines: [
        {
          lineIndex: 0,
          lrcStartMs: 10000,
          startMs: 10000,
          endMs: 12500,
          speechEndMs: 11200, // rests for 1.3s until 12.5s!
          confidence: 0.94,
          source: 'aligned',
          words: [
            { text: 'Shit', startMs: 10000, endMs: 10600, confidence: 0.94 },
            { text: 'changed', startMs: 10600, endMs: 11200, confidence: 0.93 },
          ],
        },
        {
          lineIndex: 1,
          lrcStartMs: 12500,
          startMs: 12500,
          endMs: 14500,
          speechEndMs: 13800,
          confidence: 0.9,
          source: 'aligned',
          words: [
            { text: 'New', startMs: 12500, endMs: 13000, confidence: 0.9 },
            { text: 'bar', startMs: 13000, endMs: 13800, confidence: 0.9 },
          ],
        },
      ],
      avgConfidence: 0.92,
      alignedLineCount: 2,
      fallbackLineCount: 0,
      skippedLineCount: 0,
    };

    const compiled = compileClipAssSubtitles({
      rawLrc,
      startSec: 10.3, // mid-line start clamps first word cleanly >= 0
      endSec: 14.5,
      playbackRate: 0.88,
      wordLeadMs: -30,
      retimeDeltasMs: { 0: 100 },
      aiWordSync: aiEntry,
      aspect: '16:9',
      lineCount: 3,
      animationMode: 'word',
      stylePreset: 'active',
      includeLyrics: true,
      showHeader: true,
      showSpectrum: true,
      hasCover: true,
      trackTitle: 'Mula',
      trackArtist: 'Juice WRLD',
    });

    expect(compiled.wordSynced).toBe(true);
    expect(compiled.outputDurationSec).toBeCloseTo((14.5 - 10.3) / 0.88, 2);
    // Resting relax tag emitted for line 0 after speechEndSec
    expect(compiled.assContent).toContain('\\alpha&H22&');
    expect(compiled.assContent).toContain('\\1a&HD4&\\3a&HE2&');
  });
});

describe('Wave 4 Part B — Real Headless FFmpeg 6.1.1 60fps Animated Backdrop & Cover MP4 Renders', () => {
  it('renders 16:9 green dataUrl cover, local-path cover, no-cover animated fallback & 9:16 cleanly with zero leaks', async () => {
    const caps = await probeFfmpegCapabilities(true);
    expect(caps.ffmpegAvailable).toBe(true);
    expect(caps.ffprobeAvailable).toBe(true);

    // 4.0s dynamic stereo WAV
    const sr = 48000;
    const durationSec = 4.0;
    const frames = sr * durationSec;
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      const t = i / sr;
      const env = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3.1 * t);
      const sig = env * (0.28 * Math.sin(2 * Math.PI * 110 * t) + 0.2 * Math.sin(2 * Math.PI * 660 * t));
      left[i] = sig;
      right[i] = sig;
    }
    const wavBytes = encodePcmChannelsToWav([left, right], sr);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), '999-vault-w4-mp4-'));
    try {
      // Vivid green cover PNG
      const greenCoverPath = path.join(tmpDir, 'green_cover.png');
      const gen = spawnSync('ffmpeg', [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'color=c=0x84CC16:s=256x256:d=0.1',
        '-frames:v', '1', greenCoverPath,
      ]);
      expect(gen.status).toBe(0);
      const greenDataUrl = `data:image/png;base64,${(await fs.readFile(greenCoverPath)).toString('base64')}`;

      const lrc = [
        '[00:00.20]Living in two different time zones, uh',
        '[00:01.70]Spent all that money and got me a check',
        '[00:03.10]They tried to pull up and shoot at our set',
      ].join('\n');

      const compiled169 = compileClipAssSubtitles({
        rawLrc: lrc,
        startSec: 0,
        endSec: durationSec,
        aspect: '16:9',
        lineCount: 3,
        animationMode: 'pop',
        stylePreset: 'active',
        activeKaraoke: {
          adaptiveColor: true,
          visualMode: 'pop',
          textTransform: 'uppercase',
          alignment: 'center',
          glowIntensity: 0.85,
        },
        adaptivePalette: {
          vibrant: '#84CC16',
          dominant: '#65A30D',
          glow: 'rgba(132, 204, 22, 0.44)',
        },
        installedFonts: caps.installedFonts,
        installedFontFiles: caps.installedFontFiles,
        includeLyrics: true,
        showHeader: true,
        showSpectrum: true,
        hasCover: true,
        trackTitle: 'Time Zones',
        trackArtist: 'Juice WRLD',
        metadata: {
          statusLabel: 'Leaked',
          eraCode: 'DRFL',
          recordedDate: 'May 2019',
          producers: ['Nick Mira'],
        },
      });

      // 1. 16:9 60fps with green dataUrl cover + animated backdrop
      const outGreen = path.join(tmpDir, 'w4_169_green.mp4');
      const resGreen = await exportClipKaraokeVideo({
        jobId: 'w4-169-green',
        wavBytes,
        outputPath: outGreen,
        durationSec,
        aspect: '16:9',
        fps: 60,
        lineCount: 3,
        animationMode: 'pop',
        assContent: compiled169.assContent,
        hasAssEvents: compiled169.hasEvents,
        hasLyrics: compiled169.hasLyricsEvents,
        hasMetadata: compiled169.hasMetadataBlock,
        coverDataUrl: greenDataUrl,
        layoutHasCover: true,
        animatedBackdrop: true,
        showHeader: true,
        showWaveform: true,
        accentHex: compiled169.style.accentHex,
        fontFilePath: compiled169.style.resolvedVideoStyle.fontFilePath,
        preferVaapi: false,
      });
      expect(resGreen.ok, resGreen.error).toBe(true);
      expect(resGreen.coverLoaded).toBe(true);

      // Extract two backdrop frames (t=0.3s and t=2.8s) to prove animated backdrop moves & green cover renders
      const frameW = 1920;
      const frameH = 1080;
      const frameBytes = frameW * frameH * 3;
      const readFrame = (file: string, ts: string): Buffer => {
        const raw = spawnSync(
          'ffmpeg',
          [
            '-hide_banner', '-loglevel', 'error',
            '-ss', ts, '-i', file,
            '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
          ],
          { maxBuffer: frameBytes + 65536 }
        );
        expect(raw.status).toBe(0);
        return raw.stdout as Buffer;
      };

      const f1 = readFrame(outGreen, '0.30');
      const f2 = readFrame(outGreen, '2.80');
      const cb = compiled169.layout.coverBox!;
      const coverCenterP = ((cb.y + Math.round(cb.height / 2)) * frameW + (cb.x + Math.round(cb.width / 2))) * 3;
      expect(f2[coverCenterP + 1]!).toBeGreaterThan(175); // vivid green cover interior

      // Measure real outer backdrop motion delta (top-left margin outside cover/header/lyrics)
      let bgDeltaSum = 0;
      let bgSamples = 0;
      for (let y = 16; y < 120; y += 2) {
        for (let x = 16; x < 110; x += 2) {
          const p = (y * frameW + x) * 3;
          bgDeltaSum += Math.abs(f1[p]! - f2[p]!) + Math.abs(f1[p + 1]! - f2[p + 1]!) + Math.abs(f1[p + 2]! - f2[p + 2]!);
          bgSamples += 3;
        }
      }
      expect(bgDeltaSum / Math.max(1, bgSamples)).toBeGreaterThan(0.25);

      // 2. 16:9 local file path cover sanity render
      const outLocal = path.join(tmpDir, 'w4_169_local.mp4');
      const resLocal = await exportClipKaraokeVideo({
        jobId: 'w4-169-local',
        wavBytes,
        outputPath: outLocal,
        durationSec,
        aspect: '16:9',
        fps: 60,
        lineCount: 3,
        assContent: compiled169.assContent,
        hasAssEvents: compiled169.hasEvents,
        hasLyrics: compiled169.hasLyricsEvents,
        hasMetadata: compiled169.hasMetadataBlock,
        coverImagePath: greenCoverPath,
        layoutHasCover: true,
        animatedBackdrop: true,
        showHeader: true,
        showWaveform: true,
        accentHex: '#84CC16',
        preferVaapi: false,
      });
      expect(resLocal.ok, resLocal.error).toBe(true);
      expect(resLocal.coverLoaded).toBe(true);

      // 3. No-cover animated fallback (layoutHasCover: true keeps spectrum in place; aura drifts!)
      const outNoCover = path.join(tmpDir, 'w4_169_nocover.mp4');
      const resNoCover = await exportClipKaraokeVideo({
        jobId: 'w4-169-nocover',
        wavBytes,
        outputPath: outNoCover,
        durationSec,
        aspect: '16:9',
        fps: 60,
        lineCount: 3,
        assContent: compiled169.assContent,
        hasAssEvents: compiled169.hasEvents,
        hasLyrics: compiled169.hasLyricsEvents,
        hasMetadata: compiled169.hasMetadataBlock,
        coverImagePath: null,
        coverDataUrl: null,
        layoutHasCover: true,
        animatedBackdrop: true,
        showHeader: true,
        showWaveform: true,
        accentHex: '#84CC16',
        preferVaapi: false,
      });
      expect(resNoCover.ok, resNoCover.error).toBe(true);
      expect(resNoCover.coverLoaded).toBe(false);
      const nf1 = readFrame(outNoCover, '0.25');
      const nf2 = readFrame(outNoCover, '2.75');
      let ncDelta = 0;
      let ncSamples = 0;
      for (let y = 120; y < 500; y += 8) {
        for (let x = 140; x < 560; x += 8) {
          const p = (y * frameW + x) * 3;
          ncDelta += Math.abs(nf1[p]! - nf2[p]!) + Math.abs(nf1[p + 1]! - nf2[p + 1]!) + Math.abs(nf1[p + 2]! - nf2[p + 2]!);
          ncSamples += 3;
        }
      }
      expect(ncDelta / Math.max(1, ncSamples)).toBeGreaterThan(0.2);

      // 4. 9:16 sanity render
      const compiled916 = compileClipAssSubtitles({
        rawLrc: lrc,
        startSec: 0,
        endSec: durationSec,
        aspect: '9:16',
        lineCount: 3,
        stylePreset: 'active',
        includeLyrics: true,
        showHeader: true,
        showSpectrum: true,
        hasCover: true,
        trackTitle: 'Time Zones',
        trackArtist: 'Juice WRLD',
      });
      const out916 = path.join(tmpDir, 'w4_916.mp4');
      const res916 = await exportClipKaraokeVideo({
        jobId: 'w4-916',
        wavBytes,
        outputPath: out916,
        durationSec,
        aspect: '9:16',
        fps: 30,
        lineCount: 3,
        assContent: compiled916.assContent,
        hasAssEvents: compiled916.hasEvents,
        hasLyrics: compiled916.hasLyricsEvents,
        coverImagePath: greenCoverPath,
        layoutHasCover: compiled916.layout.coverBox !== null,
        animatedBackdrop: true,
        showHeader: true,
        showWaveform: true,
        accentHex: '#84CC16',
        preferVaapi: false,
      });
      expect(res916.ok, res916.error).toBe(true);
      expect(res916.width).toBe(1080);
      expect(res916.height).toBe(1920);

      // Zero leftover .part.mp4 files
      const files = await fs.readdir(tmpDir);
      expect(files.filter((f) => f.endsWith('.part.mp4'))).toHaveLength(0);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 60000);
});
