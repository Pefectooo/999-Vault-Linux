import { app, BrowserWindow, dialog, ipcMain, nativeImage, Notification, shell } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  registerVaultScheme,
  registerVaultProtocolHandlers,
  setAllowedLibraryRoots,
  allowExtraAudioFile,
  encodeVaultAudioUrl,
  isPathAllowed,
} from './protocol.js';
import {
  setStorageRootDir,
  getVaultDbPath,
  getLyricsDir,
  ensureAppDirs,
  readJsonStore,
  writeJsonStore,
  exportFullBackup,
  restoreFullBackup,
  readLyricsFile,
  writeLyricsFile,
  deleteLyricsFile,
  listLyricsEntries,
  searchLocalLyricsFiles,
} from './storage.js';
import { scanLibraryFolders, cancelActiveScan } from './scanner.js';
import { saveCoverBuffer, resolveCoverFilePath } from './diskCache.js';
import { proxyApiRequest, downloadRemoteCover } from './apiProxy.js';
import { MprisService } from './mpris.js';
import { DiscordRpcClient } from './discordRpc.js';
import { collectMemoryStats, performMemorySweep } from './memorySweeper.js';
import { getWaveformSample, saveComputedWaveformPeaks } from './waveformHelper.js';
import { aiStemsManager, getAiStemsPaths, measureTrackLoudness } from './aiStems.js';
import {
  exportStemZipPack,
  sanitizeZipSegment,
  validateStemFileInRoot,
} from './stemZipExporter.js';
import { LibraryFolderWatcher } from './folderWatcher.js';
import { scanRadioMoodLyricIndex } from './radioMoodScanner.js';
import { parseFile } from 'music-metadata';
import {
  cancelClipVideoExport,
  exportClipKaraokeVideo,
  probeFfmpegCapabilities,
  stopAllClipVideoExports,
} from './clipVideoExporter.js';
import { lyricSyncInstaller } from './lyricSyncInstaller.js';
import { lyricSyncService } from './lyricSyncService.js';
import {
  extractAdaptivePaletteFromPixels,
  FALLBACK_ADAPTIVE_PALETTE,
} from '../src/utils/paletteQuantizer.js';
import type { LyricSyncMode } from '../src/audio/lyricSyncTypes.js';
import type {
  AudioExportFormat,
  AudioTrack,
  ApiProxyRequest,
  BatchRenameRequestItem,
  BatchRenameResultItem,
  ClipCoverResolvePayload,
  ClipCoverResolveResult,
  ClipVideoExportPayload,
  ClipVideoExportResult,
  DiscordStatePayload,
  M3u8ExportInput,
  MprisStatePayload,
  RadioMoodScanResult,
  RadioMoodScanTrackInput,
  StemZipExportPayload,
  StemZipExportResult,
} from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

// =========================================================================
//  ELECTRON MAIN PROCESS — ABANDON SANITY, WELCOME TO LINUX DESKTOPS
// =========================================================================
//  Target environment: Wayland, X11, XWayland, PipeWire, PulseAudio, ALSA,
//  and whatever window manager the user compiled at 2 AM with zero docs.
//
//  Dev A: Why do we need six separate Chromium switches before calling
//         `app.whenReady()`?
//  Dev B: Because Wayland, GPU compositors, and Electron treat startup
//         flags like ancient blood sacrifices. Set them late and Chromium
//         politely ignores you and renders a flickering trapezoid.
//  Dev A: Should we clean up the old ones?
//  Dev B: Remove one and test on X11, Wayland, and a fresh install first.
//         Yeah, didn't think so. Leave them alone.
// =========================================================================

// Configure Linux Wayland/X11 compatibility, uninterrupted audio scheduling & active GC
// WARNING: Keep ALL `appendSwitch` calls strictly BEFORE `app.whenReady()`.
// Calling them afterward does precisely fuck-all and makes you stare at
// `chrome://gpu` wondering why nothing changed for forty bloody minutes.
// Also do NOT drop `disable-background-timer-throttling` unless you enjoy
// audio/lyric timers getting strangled when the window sits on workspace 2.
app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
app.commandLine.appendSwitch('enable-features', 'WaylandWindowDecorations');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('js-flags', '--expose-gc');

registerVaultScheme();

let mainWindow: BrowserWindow | null = null;
const activeExportProcesses = new Set<ChildProcess>();

// Politely SIGTERM any in-flight export helper on quit so we don't leave
// orphaned encoders pegging a CPU core after the window vanishes.
function stopActiveExportProcesses(): void {
  for (const child of Array.from(activeExportProcesses)) {
    try {
      if (!child.killed) {
        child.kill('SIGTERM');
      }
    } catch {
      // ignore teardown errors
    }
    activeExportProcesses.delete(child);
  }
}
let miniWindow: BrowserWindow | null = null;
let latestMiniState: unknown = null;
let isQuitting = false;

const discordRpc = new DiscordRpcClient();
const folderWatcher = new LibraryFolderWatcher((delta) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('library:watcherDelta', delta);
  }
});
const mprisService = new MprisService((cmd) => {
  if (cmd.type === 'raise') {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
    return;
  }
  if (cmd.type === 'quit') {
    isQuitting = true;
    app.quit();
    return;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('mpris:command', cmd);
  }
});

function getAppIconPath(): string {
  return path.join(APP_ROOT, 'assets', 'icon.png');
}

function getPreloadPath(): string {
  return path.join(__dirname, 'preload.cjs');
}

function getRendererUrl(query?: Record<string, string>): { isDev: boolean; url?: string; filePath?: string } {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    const u = new URL(devUrl);
    if (query) {
      for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    }
    return { isDev: true, url: u.toString() };
  }
  return { isDev: false, filePath: path.join(APP_ROOT, 'dist', 'index.html') };
}

function createMainWindow(): void {
  // Dark `backgroundColor` set up front so the app doesn't flashbang the
  // user's retinas with a pure white Chromium rectangle at 3 AM while the
  // renderer bundle finishes waking up.
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 890,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#08090c',
    title: '999 Vault',
    icon: getAppIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      backgroundThrottling: false,
    },
  });

  const target = getRendererUrl();
  if (target.isDev && target.url) {
    void mainWindow.loadURL(target.url);
  } else if (target.filePath) {
    void mainWindow.loadFile(target.filePath);
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    // Strip any preload and enforce strict guest isolation for snippet embeds
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;

    let allowed = false;
    try {
      const parsed = new URL(params.src);
      allowed = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      allowed = false;
    }
    if (!allowed) {
      event.preventDefault();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.close();
      miniWindow = null;
    }
  });
}

function openMiniPlayerWindow(): void {
  if (miniWindow && !miniWindow.isDestroyed()) {
    miniWindow.focus();
    return;
  }

  miniWindow = new BrowserWindow({
    width: 416,
    height: 218,
    minWidth: 360,
    minHeight: 176,
    frame: false,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    backgroundColor: '#0c0d12',
    title: '999 Vault Mini Player',
    icon: getAppIconPath(),
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const target = getRendererUrl({ mode: 'mini' });
  if (target.isDev && target.url) {
    void miniWindow.loadURL(target.url);
  } else if (target.filePath) {
    void miniWindow.loadFile(target.filePath, { query: { mode: 'mini' } });
  }

  miniWindow.webContents.once('did-finish-load', () => {
    if (latestMiniState && miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.webContents.send('mini:state', latestMiniState);
    }
  });

  miniWindow.on('closed', () => {
    miniWindow = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('mini:closed');
    }
  });
}

function registerIpcHandlers(): void {
  // Dialogs
  ipcMain.handle('dialog:pickFolders', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const res = win
      ? await dialog.showOpenDialog(win, {
          title: 'Select Music Library Folder(s)',
          properties: ['openDirectory', 'multiSelections'],
        })
      : await dialog.showOpenDialog({
          title: 'Select Music Library Folder(s)',
          properties: ['openDirectory', 'multiSelections'],
        });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('dialog:pickImageFile', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Choose Cover Art Image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const srcPath = res.filePaths[0];
    const buf = await fs.readFile(srcPath);
    const ext = path.extname(srcPath).replace('.', '').toLowerCase() || 'jpg';
    const cacheKey = await saveCoverBuffer(buf, ext);
    const savedPath = (await resolveCoverFilePath(cacheKey)) ?? srcPath;
    return { cacheKey, mediaUrl: `vault-media://art/${cacheKey}`, filePath: savedPath };
  });

  ipcMain.handle(
    'dialog:saveDroppedCoverImage',
    async (_e, payload: { bytes: Uint8Array; mimeType?: string; fileName?: string }) => {
      if (!payload?.bytes || payload.bytes.byteLength === 0) {
        return null;
      }
      // Enforce a safe 15 MB image ceiling
      if (payload.bytes.byteLength > 15 * 1024 * 1024) {
        throw new Error('Image is larger than 15 MB.');
      }
      const mime = (payload.mimeType ?? '').toLowerCase();
      const rawExt = path.extname(payload.fileName ?? '').replace('.', '').toLowerCase();
      let ext = 'jpg';
      if (mime.includes('png') || rawExt === 'png') ext = 'png';
      else if (mime.includes('webp') || rawExt === 'webp') ext = 'webp';
      else if (mime.includes('gif') || rawExt === 'gif') ext = 'gif';
      else if (mime.includes('jpeg') || mime.includes('jpg') || rawExt === 'jpg' || rawExt === 'jpeg') ext = 'jpg';
      else throw new Error('Unsupported image format. Drop a PNG, JPG, WebP, or GIF image.');

      const buf = Buffer.from(payload.bytes);
      const cacheKey = await saveCoverBuffer(buf, ext);
      const savedPath = (await resolveCoverFilePath(cacheKey)) ?? '';
      return { cacheKey, mediaUrl: `vault-media://art/${cacheKey}`, filePath: savedPath };
    }
  );

  ipcMain.handle('dialog:pickAudioFile', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Select Local Snippet Audio',
      properties: ['openFile'],
      filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'flac', 'm4a', 'ogg', 'aac', 'opus'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const filePath = path.resolve(res.filePaths[0]);
    allowExtraAudioFile(filePath);
    return {
      filePath,
      fileName: path.basename(filePath),
      mediaUrl: encodeVaultAudioUrl(filePath),
    };
  });

  ipcMain.handle('dialog:pickLrcFile', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Import .LRC Lyrics File',
      properties: ['openFile'],
      filters: [{ name: 'Lyrics (.lrc / .txt)', extensions: ['lrc', 'txt'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const content = await fs.readFile(res.filePaths[0], 'utf8');
    return { filePath: res.filePaths[0], content };
  });

  ipcMain.handle('dialog:saveLrcFile', async (_e, defaultName: string, content: string) => {
    const safeName = defaultName.replace(/[/\\?%*:|"<>]/g, '_');
    const res = await dialog.showSaveDialog({
      title: 'Export .LRC Lyrics File',
      defaultPath: safeName.endsWith('.lrc') ? safeName : `${safeName}.lrc`,
      filters: [{ name: 'LRC Lyrics', extensions: ['lrc'] }],
    });
    if (res.canceled || !res.filePath) return null;
    await fs.writeFile(res.filePath, content, 'utf8');
    return res.filePath;
  });

  ipcMain.handle('dialog:saveWavFile', async (_e, defaultName: string, wavBytes: Uint8Array) => {
    const safeName = defaultName.replace(/[/\\?%*:|"<>]/g, '_');
    const res = await dialog.showSaveDialog({
      title: 'Export Studio FX WAV Mix',
      defaultPath: safeName.toLowerCase().endsWith('.wav') ? safeName : `${safeName}.wav`,
      filters: [{ name: 'WAV Audio', extensions: ['wav'] }],
    });
    if (res.canceled || !res.filePath) return null;
    await fs.writeFile(res.filePath, Buffer.from(wavBytes));
    return res.filePath;
  });

  ipcMain.handle(
    'dialog:saveAudioFile',
    async (_e, defaultName: string, wavBytes: Uint8Array, format: AudioExportFormat) => {
      const wantFlac = format === 'flac';
      const wantMp3 = format === 'mp3';
      const safeBase = (defaultName.replace(/[/\\?%*:|"<>]/g, '_') || '999-vault-export').replace(
        /\.(wav|flac|mp3)$/i,
        ''
      );
      const ext = wantFlac ? 'flac' : wantMp3 ? 'mp3' : 'wav';
      const res = await dialog.showSaveDialog({
        title: wantFlac
          ? 'Export Lossless FLAC Audio'
          : wantMp3
            ? 'Export MP3 320 kbps Audio'
            : 'Export 16-bit WAV Audio',
        defaultPath: `${safeBase}.${ext}`,
        filters: wantFlac
          ? [
              { name: 'FLAC Lossless Audio', extensions: ['flac'] },
              { name: 'MP3 320 kbps Audio', extensions: ['mp3'] },
              { name: 'WAV Audio', extensions: ['wav'] },
            ]
          : wantMp3
            ? [
                { name: 'MP3 320 kbps Audio', extensions: ['mp3'] },
                { name: 'FLAC Lossless Audio', extensions: ['flac'] },
                { name: 'WAV Audio', extensions: ['wav'] },
              ]
            : [{ name: 'WAV Audio', extensions: ['wav'] }],
      });
      if (res.canceled || !res.filePath) return null;

      const outputPath = res.filePath;
      const lowerOut = outputPath.toLowerCase();
      const targetExt = lowerOut.endsWith('.wav')
        ? 'wav'
        : lowerOut.endsWith('.mp3')
          ? 'mp3'
          : lowerOut.endsWith('.flac')
            ? 'flac'
            : ext;

      if (targetExt === 'wav') {
        await fs.writeFile(outputPath, Buffer.from(wavBytes));
        return outputPath;
      }

      const tmpWav = path.join(os.tmpdir(), `999-vault-export-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
      try {
        await fs.writeFile(tmpWav, Buffer.from(wavBytes));
        const ffmpegArgs =
          targetExt === 'mp3'
            ? ['-y', '-hide_banner', '-loglevel', 'error', '-i', tmpWav, '-c:a', 'libmp3lame', '-b:a', '320k', outputPath]
            : ['-y', '-hide_banner', '-loglevel', 'error', '-i', tmpWav, '-c:a', 'flac', '-compression_level', '5', outputPath];

        const encodedOk = await new Promise<boolean>((resolve) => {
          let settled = false;
          const child = spawn('ffmpeg', ffmpegArgs, { shell: false, stdio: 'ignore' });
          activeExportProcesses.add(child);
          const finish = (ok: boolean) => {
            activeExportProcesses.delete(child);
            if (!settled) {
              settled = true;
              resolve(ok);
            }
          };
          const timer = setTimeout(() => {
            try {
              child.kill('SIGKILL');
            } catch {
              // ignore
            }
            finish(false);
          }, 120000);
          child.on('error', () => {
            clearTimeout(timer);
            finish(false);
          });
          child.on('close', (code) => {
            clearTimeout(timer);
            finish(code === 0);
          });
        });
        if (encodedOk) {
          return outputPath;
        }
        // Automatic fallback to WAV if ffmpeg or codec is unavailable
        const fallbackWav = outputPath.replace(/\.(flac|mp3)$/i, '.wav');
        await fs.writeFile(fallbackWav, Buffer.from(wavBytes));
        return fallbackWav;
      } finally {
        await fs.rm(tmpWav, { force: true }).catch(() => {});
      }
    }
  );

  ipcMain.handle('audio:measureLoudness', async (_e, filePath: string) => {
    return measureTrackLoudness(filePath);
  });

  ipcMain.handle('dialog:pickM3u8File', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Import .M3U8 Playlist',
      properties: ['openFile'],
      filters: [{ name: 'M3U8 Playlist', extensions: ['m3u8', 'm3u'] }],
    });
    if (res.canceled || !res.filePaths[0]) {
      return { name: '', paths: [], cancelled: true };
    }
    const filePath = res.filePaths[0];
    const dir = path.dirname(filePath);
    const raw = await fs.readFile(filePath, 'utf8');
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));
    const paths = lines.map((line) => {
      let cleaned = line;
      if (cleaned.startsWith('file://')) {
        try {
          cleaned = decodeURIComponent(new URL(cleaned).pathname);
        } catch {
          cleaned = cleaned.replace(/^file:\/\//, '');
        }
      }
      return path.isAbsolute(cleaned) ? cleaned : path.resolve(dir, cleaned);
    });
    return { name: path.basename(filePath, path.extname(filePath)), paths, cancelled: false };
  });

  ipcMain.handle('dialog:saveM3u8File', async (_e, payload: M3u8ExportInput) => {
    const safe = payload.name.replace(/[/\\?%*:|"<>]/g, '_') || 'playlist';
    const res = await dialog.showSaveDialog({
      title: 'Export .M3U8 Playlist',
      defaultPath: `${safe}.m3u8`,
      filters: [{ name: 'M3U8 Playlist', extensions: ['m3u8'] }],
    });
    if (res.canceled || !res.filePath) return null;
    const lines = ['#EXTM3U', `#PLAYLIST:${payload.name}`];
    for (const t of payload.tracks) {
      lines.push(`#EXTINF:${Math.round(t.duration || -1)},${t.artist} - ${t.title}`);
      lines.push(t.filePath);
    }
    await fs.writeFile(res.filePath, `${lines.join('\n')}\n`, 'utf8');
    return res.filePath;
  });

  // Storage & Library
  ipcMain.handle('storage:read', async (_e, name: string, fallback: unknown) => {
    return readJsonStore(name, fallback);
  });

  ipcMain.handle('storage:write', async (_e, name: string, data: unknown) => {
    if (name === 'library' && data && typeof data === 'object' && 'folders' in data) {
      const folders = (data as { folders?: string[] }).folders;
      if (Array.isArray(folders)) setAllowedLibraryRoots(folders);
    }
    await writeJsonStore(name, data);
    return true;
  });

  ipcMain.handle('storage:getDbPath', () => getVaultDbPath());

  ipcMain.handle('backup:export', async () => {
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const res = await dialog.showSaveDialog({
        title: 'Export 999 Vault Backup',
        defaultPath: `999-vault-backup-${stamp}.json`,
        filters: [{ name: 'JSON Backup', extensions: ['json'] }],
      });
      if (res.canceled || !res.filePath) return { ok: false, cancelled: true };
      const bundle = await exportFullBackup();
      await fs.writeFile(res.filePath, JSON.stringify(bundle, null, 2), 'utf8');
      return { ok: true, filePath: res.filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('backup:restore', async () => {
    try {
      const res = await dialog.showOpenDialog({
        title: 'Restore 999 Vault Backup',
        properties: ['openFile'],
        filters: [{ name: 'JSON Backup', extensions: ['json'] }],
      });
      if (res.canceled || !res.filePaths[0]) return { ok: false, cancelled: true };
      const raw = await fs.readFile(res.filePaths[0], 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      const result = await restoreFullBackup(parsed);
      if (result.ok && result.folders.length > 0) {
        setAllowedLibraryRoots(result.folders);
      }
      return {
        ok: result.ok,
        storesRestored: result.storesRestored,
        lyricsRestored: result.lyricsRestored,
        error: result.error,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('backup:pickFile', async () => {
    try {
      const res = await dialog.showOpenDialog({
        title: 'Select 999 Vault Backup (.json)',
        properties: ['openFile'],
        filters: [{ name: 'JSON Backup', extensions: ['json'] }],
      });
      if (res.canceled || !res.filePaths[0]) return { ok: false, cancelled: true };
      const raw = await fs.readFile(res.filePaths[0], 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      return { ok: true, filePath: res.filePaths[0], data: parsed };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('backup:applyBundle', async (_e, bundle: unknown) => {
    try {
      const result = await restoreFullBackup(bundle);
      if (result.ok && result.folders.length > 0) {
        setAllowedLibraryRoots(result.folders);
      }
      return {
        ok: result.ok,
        storesRestored: result.storesRestored,
        lyricsRestored: result.lyricsRestored,
        error: result.error,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(
    'notifications:trackChange',
    async (
      _e,
      payload: { title: string; artist: string; era?: string | null; artCacheKey?: string | null }
    ) => {
      if (!Notification.isSupported()) return false;
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused() && !mainWindow.isMinimized()) {
        return false;
      }
      try {
        let iconPath = getAppIconPath();
        if (payload.artCacheKey) {
          const resolved = await resolveCoverFilePath(payload.artCacheKey);
          if (resolved) iconPath = resolved;
        }
        const icon = nativeImage.createFromPath(iconPath);
        const body = payload.era ? `${payload.artist} · ${payload.era}` : payload.artist;
        const notif = new Notification({
          title: payload.title,
          body,
          silent: true,
          icon: icon.isEmpty() ? undefined : icon,
        });
        notif.on('click', () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          }
        });
        notif.show();
        return true;
      } catch {
        return false;
      }
    }
  );

  ipcMain.handle('library:setFolders', async (_e, folders: string[]) => {
    setAllowedLibraryRoots(folders);
    folderWatcher.setFolders(folders);
    return true;
  });

  ipcMain.handle('library:setWatcherEnabled', async (_e, enabled: boolean) => {
    return folderWatcher.setEnabled(Boolean(enabled));
  });

  ipcMain.handle('library:watcherStatus', () => {
    return folderWatcher.getStatus();
  });

  ipcMain.handle('library:allowExtraAudio', async (_e, filePath: string) => {
    allowExtraAudioFile(filePath);
    return encodeVaultAudioUrl(path.resolve(filePath));
  });

  ipcMain.handle('scanner:scan', async (event, roots: string[], existingTracks: AudioTrack[]) => {
    setAllowedLibraryRoots(roots);
    folderWatcher.setFolders(roots);
    return scanLibraryFolders(roots, existingTracks, event.sender);
  });

  ipcMain.handle('scanner:cancel', () => {
    cancelActiveScan();
  });

  // Lyrics persistence
  ipcMain.handle('lyrics:read', async (_e, trackId: string, sidecarPath?: string | null) => {
    return readLyricsFile(trackId, sidecarPath);
  });

  ipcMain.handle(
    'lyrics:write',
    async (_e, trackId: string, content: string, sidecarTargetPath?: string | null) => {
      return writeLyricsFile(trackId, content, sidecarTargetPath);
    }
  );

  ipcMain.handle('lyrics:delete', async (_e, trackId: string) => {
    await deleteLyricsFile(trackId);
    return true;
  });

  ipcMain.handle('lyrics:list', async () => {
    return listLyricsEntries();
  });

  ipcMain.handle(
    'lyrics:searchLocal',
    async (
      _e,
      query: string,
      sidecarEntries?: Array<{ trackId: string; lrcPath: string }>,
      limit?: number
    ) => {
      return searchLocalLyricsFiles(query, sidecarEntries ?? [], limit ?? 40);
    }
  );

  // Shell helpers
  ipcMain.handle('shell:showInFolder', (_e, filePath: string) => {
    shell.showItemInFolder(path.resolve(filePath));
  });

  ipcMain.handle('shell:trashItem', async (_e, filePath: string) => {
    await shell.trashItem(path.resolve(filePath));
    return true;
  });

  ipcMain.handle('shell:openExternal', async (_e, url: string) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle(
    'files:batchRename',
    async (_e, items: BatchRenameRequestItem[]): Promise<BatchRenameResultItem[]> => {
      const results: BatchRenameResultItem[] = [];
      if (!Array.isArray(items) || items.length === 0) return results;

      const libDoc = await readJsonStore<{ folders?: string[] }>('library', { folders: [] });
      const roots = (Array.isArray(libDoc?.folders) ? libDoc.folders : []).map((f) => path.resolve(f));

      const isWithinAllowedRoots = (candidatePath: string): boolean => {
        if (roots.length === 0) return true;
        const resolved = path.resolve(candidatePath);
        return roots.some((root) => resolved === root || resolved.startsWith(root + path.sep));
      };

      for (const item of items) {
        const oldPath = path.resolve(String(item.sourcePath || ''));
        const safeBase = path.basename(String(item.targetFileName || '').trim());
        if (!oldPath || !safeBase || safeBase === '.' || safeBase === '..' || /[/\\]/.test(safeBase)) {
          results.push({ trackId: item.trackId, ok: false, oldPath, error: 'Invalid target filename' });
          continue;
        }
        if (!isWithinAllowedRoots(oldPath)) {
          results.push({ trackId: item.trackId, ok: false, oldPath, error: 'Source outside scanned library folders' });
          continue;
        }

        const dir = path.dirname(oldPath);
        const newPath = path.join(dir, safeBase);

        if (newPath === oldPath) {
          results.push({
            trackId: item.trackId,
            ok: true,
            oldPath,
            newPath,
            newFileName: safeBase,
            newLrcPath: item.sidecarLrcPath ?? null,
          });
          continue;
        }

        try {
          // Ensure destination does not already exist (unless case-only rename on case-insensitive FS)
          const caseOnlyChange = oldPath.toLowerCase() === newPath.toLowerCase();
          if (!caseOnlyChange) {
            try {
              await fs.access(newPath);
              results.push({
                trackId: item.trackId,
                ok: false,
                oldPath,
                error: 'Target file already exists',
              });
              continue;
            } catch {
              // Good — destination does not exist
            }
          }

          await fs.rename(oldPath, newPath);
          allowExtraAudioFile(newPath);

          let newLrcPath: string | null = item.sidecarLrcPath ?? null;
          if (item.sidecarLrcPath) {
            const oldLrc = path.resolve(item.sidecarLrcPath);
            if (isWithinAllowedRoots(oldLrc)) {
              const targetStem = path.parse(safeBase).name;
              const candidateLrc = path.join(path.dirname(oldLrc), `${targetStem}.lrc`);
              if (candidateLrc !== oldLrc) {
                try {
                  await fs.access(oldLrc);
                  let lrcTargetExists = false;
                  try {
                    await fs.access(candidateLrc);
                    lrcTargetExists = candidateLrc.toLowerCase() !== oldLrc.toLowerCase();
                  } catch {
                    lrcTargetExists = false;
                  }
                  if (!lrcTargetExists) {
                    await fs.rename(oldLrc, candidateLrc);
                    newLrcPath = candidateLrc;
                  }
                } catch {
                  // Ignore missing sidecar on disk
                }
              }
            }
          }

          results.push({
            trackId: item.trackId,
            ok: true,
            oldPath,
            newPath,
            newFileName: safeBase,
            newLrcPath,
          });
        } catch (err) {
          results.push({
            trackId: item.trackId,
            ok: false,
            oldPath,
            error: err instanceof Error ? err.message : 'Rename failed',
          });
        }
      }

      return results;
    }
  );

  // Network proxy & covers
  ipcMain.handle('api:proxy', async (_e, req: ApiProxyRequest) => {
    return proxyApiRequest(req);
  });

  ipcMain.handle('cover:download', async (_e, url: string) => {
    return downloadRemoteCover(url);
  });

  // Waveform peak helper
  ipcMain.handle('waveform:sample', async (_e, trackId: string, filePath: string, mtimeMs: number) => {
    return getWaveformSample(trackId, filePath, mtimeMs);
  });

  ipcMain.handle('waveform:savePeaks', async (_e, trackId: string, mtimeMs: number, peaks: number[]) => {
    await saveComputedWaveformPeaks(trackId, mtimeMs, peaks);
    return true;
  });

  // MPRIS2
  ipcMain.handle('mpris:update', async (_e, state: MprisStatePayload) => {
    await mprisService.updateState(state);
    return mprisService.getStatus();
  });

  ipcMain.handle('mpris:setEnabled', async (_e, enabled: boolean) => {
    await mprisService.setEnabled(enabled);
    return mprisService.getStatus();
  });

  ipcMain.handle('mpris:status', () => mprisService.getStatus());

  // Discord Rich Presence
  ipcMain.handle('discord:update', async (_e, state: DiscordStatePayload) => {
    return discordRpc.syncState(state);
  });

  ipcMain.handle('discord:reconnect', async () => {
    return discordRpc.reconnect();
  });

  ipcMain.handle('discord:status', () => discordRpc.getStatus());

  // Memory telemetry & GC sweep
  ipcMain.handle('memory:stats', () => collectMemoryStats());
  ipcMain.handle('memory:sweep', () => performMemorySweep());

  // Mini-player window
  ipcMain.handle('mini:open', () => {
    openMiniPlayerWindow();
    return true;
  });

  ipcMain.handle('mini:close', () => {
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.close();
      miniWindow = null;
    }
    return true;
  });

  ipcMain.handle('mini:toggle', () => {
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.close();
      miniWindow = null;
      return false;
    }
    openMiniPlayerWindow();
    return true;
  });

  ipcMain.handle('mini:restoreMain', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.close();
      miniWindow = null;
    }
  });

  ipcMain.on('mini:syncState', (_e, state: unknown) => {
    latestMiniState = state;
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.webContents.send('mini:state', state);
    }
  });

  ipcMain.on('mini:command', (_e, cmd: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('mini:command', cmd);
    }
  });

  // AI Vocal Isolator (Mel-Band RoFormer / BS-RoFormer)
  ipcMain.handle('stems:getStatus', () => aiStemsManager.getStatus());

  ipcMain.handle('stems:installEngine', (event) => aiStemsManager.installEngine(event.sender));

  ipcMain.handle('stems:downloadModel', (event, modelFilename?: string) =>
    aiStemsManager.downloadModel(event.sender, modelFilename)
  );

  ipcMain.handle(
    'stems:setConfig',
    (_e, patch: { selectedModel?: string; cacheLimitGb?: number; performanceMode?: 'fast' | 'balanced' | 'studio' }) =>
      aiStemsManager.setConfig(patch)
  );

  ipcMain.handle('stems:clearCache', () => aiStemsManager.clearCache());

  ipcMain.handle(
    'stems:checkCached',
    (
      _e,
      filePath: string,
      fileSize: number,
      mtimeMs: number,
      modelFilename?: string,
      performanceMode?: 'fast' | 'balanced' | 'studio'
    ) => aiStemsManager.checkCachedStems(filePath, fileSize, mtimeMs, modelFilename, performanceMode)
  );

  ipcMain.handle(
    'stems:separate',
    (
      event,
      payload: {
        trackId: string;
        filePath: string;
        fileSize: number;
        mtimeMs: number;
        modelFilename?: string;
        performanceMode?: 'fast' | 'balanced' | 'studio';
        trackTitle?: string;
        trackArtist?: string;
      }
    ) => aiStemsManager.separateTrack(event.sender, payload)
  );

  ipcMain.handle(
    'stems:dereverb',
    (
      event,
      payload: {
        trackId: string;
        trackHash: string;
        vocalsPath: string;
        performanceMode?: 'fast' | 'balanced' | 'studio';
      }
    ) => aiStemsManager.dereverbVocals(event.sender, payload)
  );

  ipcMain.handle('stems:listCacheEntries', () => aiStemsManager.listCacheEntries());

  ipcMain.handle('stems:deleteCacheEntry', (_e, trackHash: string) => aiStemsManager.deleteCacheEntry(trackHash));

  ipcMain.handle('stems:cancel', (_e, trackId?: string) => aiStemsManager.cancelSeparation(trackId));

  ipcMain.handle('stems:exportStem', async (_e, sourceStemPath: string, defaultName: string) => {
    const resolvedSrc = path.resolve(sourceStemPath);
    const cacheRoot = path.resolve(getAiStemsPaths().cacheDir);
    if (!resolvedSrc.startsWith(cacheRoot + path.sep)) {
      throw new Error('Forbidden stem export path');
    }
    const ext = path.extname(resolvedSrc).replace('.', '').toLowerCase() || 'flac';
    const safeName = defaultName.replace(/[/\\?%*:|"<>]/g, '_') || '999-vault-stem';
    const targetName = safeName.toLowerCase().endsWith(`.${ext}`) ? safeName : `${safeName}.${ext}`;
    const res = await dialog.showSaveDialog({
      title: 'Export Isolated AI Stem',
      defaultPath: targetName,
      filters: [{ name: `${ext.toUpperCase()} Audio`, extensions: [ext] }],
    });
    if (res.canceled || !res.filePath) return null;
    await fs.copyFile(resolvedSrc, res.filePath);
    return res.filePath;
  });

  ipcMain.handle(
    'stems:exportZip',
    async (_e, payload: StemZipExportPayload): Promise<StemZipExportResult> => {
      if (
        !payload ||
        typeof payload !== 'object' ||
        typeof payload.vocalsPath !== 'string' ||
        typeof payload.instrumentalPath !== 'string'
      ) {
        throw new Error('Invalid stem ZIP export payload.');
      }

      const cacheRoot = getAiStemsPaths().cacheDir;
      // Validate required stems canonically before opening the Save dialog
      await validateStemFileInRoot(payload.vocalsPath, cacheRoot);
      await validateStemFileInRoot(payload.instrumentalPath, cacheRoot);

      const safeTitle = sanitizeZipSegment(payload.trackTitle || '999 Vault Track', '999 Vault Track');
      const defaultPath = `${safeTitle} - Stems.zip`;
      const res = await dialog.showSaveDialog({
        title: 'Export AI Stems Pack (.zip)',
        defaultPath,
        filters: [{ name: 'ZIP Archive', extensions: ['zip'] }],
      });
      if (res.canceled || !res.filePath) {
        return {
          cancelled: true,
          filePath: null,
          fileCount: 0,
          totalBytes: 0,
          includedFiles: [],
          includedDryVocals: false,
          includedLyrics: false,
        };
      }

      const destZipPath = res.filePath.toLowerCase().endsWith('.zip')
        ? res.filePath
        : `${res.filePath}.zip`;
      const written = await exportStemZipPack({
        destZipPath,
        stemsCacheRoot: cacheRoot,
        lyricsDir: getLyricsDir(),
        isAllowedLibraryPath: isPathAllowed,
        trackId: typeof payload.trackId === 'string' ? payload.trackId : '',
        trackTitle: typeof payload.trackTitle === 'string' ? payload.trackTitle : '999 Vault Track',
        trackArtist: payload.trackArtist ?? null,
        eraName: payload.eraName ?? null,
        bpm: payload.bpm ?? null,
        musicalKey: payload.musicalKey ?? null,
        performanceMode: payload.performanceMode ?? null,
        vocalsPath: payload.vocalsPath,
        instrumentalPath: payload.instrumentalPath,
        dryVocalsPath: payload.dryVocalsPath ?? null,
        sidecarLrcPath: payload.sidecarLrcPath ?? null,
      });

      return {
        cancelled: false,
        ...written,
      };
    }
  );

  // Mood Radio — async read-only lyric feature scanner & disk cache
  ipcMain.handle(
    'radio:scanMoodIndex',
    async (event, tracks: RadioMoodScanTrackInput[]): Promise<RadioMoodScanResult> => {
      const safeTracks = Array.isArray(tracks) ? tracks : [];
      return scanRadioMoodLyricIndex({
        tracks: safeTracks,
        lyricsDir: getLyricsDir(),
        allowPathFn: isPathAllowed,
        onProgress: (progress) => {
          if (!event.sender.isDestroyed()) {
            event.sender.send('radio:moodScanProgress', progress);
          }
        },
      });
    }
  );

  // AI Word-Sync (MMS-300M CTC Forced Aligner)
  const forwardSyncProgress = (ev: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('lyricsSync:progress', ev);
    }
  };

  ipcMain.handle('lyricsSync:getEnvironment', () =>
    lyricSyncInstaller.getEnvironment({
      warmWorkerLoaded: lyricSyncService.isWarmWorkerLoaded(),
    })
  );

  ipcMain.handle(
    'lyricsSync:installEngine',
    (_e, opts?: { backend?: 'auto' | 'rocm' | 'cpu'; modelId?: string }) =>
      lyricSyncInstaller.installEngine({
        backend: opts?.backend,
        modelId: opts?.modelId,
        onProgress: forwardSyncProgress,
      })
  );

  ipcMain.handle('lyricsSync:downloadModel', (_e, modelId: string) =>
    lyricSyncInstaller.downloadModel(String(modelId || ''), forwardSyncProgress)
  );

  ipcMain.handle('lyricsSync:setActiveModel', (_e, modelId: string) => {
    const ok = lyricSyncInstaller.setActiveModelId(String(modelId || ''));
    return { ok };
  });

  ipcMain.handle('lyricsSync:deleteModel', (_e, modelId: string) =>
    lyricSyncInstaller.deleteModel(String(modelId || ''))
  );

  ipcMain.handle('lyricsSync:uninstallEngine', () => {
    lyricSyncService.unloadWorker();
    return lyricSyncInstaller.uninstallEngine();
  });

  ipcMain.handle('lyricsSync:cancelJob', () => lyricSyncInstaller.cancelActiveJob());

  ipcMain.handle('lyricsSync:clearCache', () => lyricSyncService.clearCache());
  ipcMain.handle(
    'lyricsSync:deleteWordSyncCache',
    (_e, trackKey: string, scope?: 'hybrid' | 'mms' | 'all') =>
      lyricSyncService.deleteWordSyncCache(String(trackKey || ''), scope ?? 'all')
  );

  ipcMain.handle(
    'lyricsSync:getCached',
    (
      _e,
      trackId: string,
      lrcHash?: string,
      filter?: { modelId?: string; mode?: LyricSyncMode; engineId?: 'mms_300m' | 'whisper_v3_hybrid' }
    ) =>
      lyricSyncService.getCached(
        String(trackId || ''),
        typeof lrcHash === 'string' ? lrcHash : undefined,
        undefined,
        filter
      )
  );

  ipcMain.handle(
    'lyricsSync:getProvenance',
    (_e, trackIds?: string[]) =>
      lyricSyncService.getProvenanceSummary({
        trackIds: Array.isArray(trackIds) ? trackIds.map(String) : undefined,
      })
  );

  ipcMain.handle(
    'lyricsSync:getEngineAvailability',
    (_e, forceRefresh?: boolean) =>
      lyricSyncService.getEngineAvailability({ forceRefresh: Boolean(forceRefresh) })
  );

  ipcMain.handle('lyricsSync:installHybridModels', () =>
    lyricSyncService.downloadHybridModels(forwardSyncProgress)
  );

  ipcMain.handle(
    'lyricsSync:getTrackEngines',
    (
      _e,
      trackId: string,
      opts?: { lrcHash?: string; preferredEngine?: 'mms_300m' | 'whisper_v3_hybrid' }
    ) =>
      lyricSyncService.getTrackEngineEntries(String(trackId || ''), opts)
  );

  ipcMain.handle(
    'lyricsSync:alignTrack',
    (
      _e,
      payload: {
        trackId: string;
        engineId?: 'mms_300m' | 'whisper_v3_hybrid';
        language?: 'en' | 'auto';
        mode?: LyricSyncMode;
        priorityMs?: number;
        force?: boolean;
        forceRegenerate?: boolean;
        isPreCache?: boolean;
        idleVramUnloadSec?: 0 | 90 | 300;
        preferRawVocals?: boolean;
        audioSourcePreference?: 'auto' | 'full_mix';
        allowDowngradeToFullMix?: boolean;
      }
    ) =>
      lyricSyncService.alignTrack({
        trackId: String(payload?.trackId || ''),
        engineId: payload?.engineId,
        language: payload?.language,
        mode: payload?.mode,
        priorityMs: payload?.priorityMs,
        force: payload?.force,
        forceRegenerate: payload?.forceRegenerate,
        isPreCache: payload?.isPreCache,
        idleVramUnloadSec: payload?.idleVramUnloadSec,
        preferRawVocals: payload?.preferRawVocals,
        audioSourcePreference: payload?.audioSourcePreference,
        allowDowngradeToFullMix: payload?.allowDowngradeToFullMix,
        onProgress: forwardSyncProgress,
      })
  );

  ipcMain.handle('lyricsSync:cancelAlign', () => lyricSyncService.cancelAlign());

  ipcMain.handle('lyricsSync:unloadWorker', () => lyricSyncService.unloadWorker());

  ipcMain.handle(
    'lyricsSync:enqueueBatch',
    (
      _e,
      payload: {
        trackIds: string[];
        engineId?: 'mms_300m' | 'whisper_v3_hybrid';
        language?: 'en' | 'auto';
        mode?: LyricSyncMode;
        force?: boolean;
        idleVramUnloadSec?: 0 | 90 | 300;
        preferRawVocals?: boolean;
        allowDowngradeToFullMix?: boolean;
        label?: string;
      }
    ) =>
      lyricSyncService.enqueueBatchAlignment({
        trackIds: Array.isArray(payload?.trackIds) ? payload.trackIds.map(String) : [],
        engineId: payload?.engineId,
        language: payload?.language,
        mode: payload?.mode,
        force: Boolean(payload?.force),
        idleVramUnloadSec: payload?.idleVramUnloadSec,
        preferRawVocals: payload?.preferRawVocals,
        allowDowngradeToFullMix: payload?.allowDowngradeToFullMix,
        label: typeof payload?.label === 'string' ? payload.label : undefined,
        onProgress: forwardSyncProgress,
      })
  );

  ipcMain.handle('lyricsSync:cancelBatch', () => lyricSyncService.cancelBatchAlignment());

  ipcMain.handle('lyricsSync:clearCompletedBatch', () => lyricSyncService.clearCompletedBatch());

  ipcMain.handle('lyricsSync:getBatchStatus', () => lyricSyncService.getBatchStatus());

  // Clip Maker — shared main-process cover resolver & palette quantizer
  async function resolveClipCoverAsset(payload: ClipCoverResolvePayload): Promise<ClipCoverResolveResult> {
    let resolvedCoverPath: string | null = null;
    let source: ClipCoverResolveResult['source'] = 'none';
    let resolvedAudioPath: string | null = null;
    let imageBuffer: Buffer | null = null;
    const warnings: string[] = [];

    if (
      payload.trackFilePath &&
      typeof payload.trackFilePath === 'string' &&
      isPathAllowed(payload.trackFilePath)
    ) {
      resolvedAudioPath = payload.trackFilePath;
    }

    const tryResolveUrl = async (rawUrl: string): Promise<void> => {
      if (resolvedCoverPath || !rawUrl) return;
      const trimmed = rawUrl.trim();
      if (!trimmed) return;
      if (trimmed.startsWith('vault-media://art/') || trimmed.startsWith('vault-audio://art/')) {
        try {
          const parsed = new URL(trimmed);
          const key = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
          if (key) {
            const p = await resolveCoverFilePath(key);
            if (p) {
              resolvedCoverPath = p;
              source = 'cacheKey';
            }
          }
          const tp = parsed.searchParams.get('trackPath');
          if (!resolvedAudioPath && tp && isPathAllowed(tp)) {
            resolvedAudioPath = tp;
          }
        } catch {
          // ignore malformed protocol URL
        }
      } else if (trimmed.startsWith('vault-media://proxy')) {
        try {
          const parsed = new URL(trimmed);
          const remoteUrl = parsed.searchParams.get('url');
          if (remoteUrl && remoteUrl.startsWith('https://')) {
            const dl = await downloadRemoteCover(remoteUrl);
            if (dl.filePath) {
              resolvedCoverPath = dl.filePath;
              source = 'remote';
            }
          }
        } catch (err) {
          warnings.push(err instanceof Error ? err.message : 'Remote proxy cover failed');
        }
      } else if (trimmed.startsWith('https://')) {
        try {
          const dl = await downloadRemoteCover(trimmed);
          if (dl.filePath) {
            resolvedCoverPath = dl.filePath;
            source = 'remote';
          }
        } catch (err) {
          warnings.push(err instanceof Error ? err.message : 'Remote cover download failed');
        }
      } else if (trimmed.startsWith('file://')) {
        try {
          const localPath = decodeURIComponent(new URL(trimmed).pathname);
          if (localPath && isPathAllowed(localPath)) {
            resolvedCoverPath = localPath;
            source = 'local';
          }
        } catch {
          // ignore malformed file URL
        }
      } else if (trimmed.startsWith('data:image/')) {
        const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(trimmed);
        if (m && m[2]) {
          const buf = Buffer.from(m[2], 'base64');
          if (buf.length > 0 && buf.length <= 24 * 1024 * 1024) {
            const ext = m[1].includes('png') ? 'png' : m[1].includes('webp') ? 'webp' : 'jpg';
            const cacheKey = await saveCoverBuffer(buf, ext, `clip_data_${Date.now()}`);
            const p = await resolveCoverFilePath(cacheKey);
            if (p) {
              resolvedCoverPath = p;
              imageBuffer = buf;
              source = 'cacheKey';
            }
          }
        }
      }
    };

    if (payload.artCacheKey && typeof payload.artCacheKey === 'string') {
      const p = await resolveCoverFilePath(payload.artCacheKey);
      if (p) {
        resolvedCoverPath = p;
        source = 'cacheKey';
      }
    }

    if (!resolvedCoverPath && payload.coverUrl) {
      await tryResolveUrl(payload.coverUrl);
    }

    if (!resolvedCoverPath && Array.isArray(payload.coverUrls)) {
      for (const candidate of payload.coverUrls) {
        if (typeof candidate === 'string') {
          await tryResolveUrl(candidate);
          if (resolvedCoverPath) break;
        }
      }
    }

    if (
      !resolvedCoverPath &&
      payload.coverFilePath &&
      typeof payload.coverFilePath === 'string' &&
      isPathAllowed(payload.coverFilePath)
    ) {
      resolvedCoverPath = payload.coverFilePath;
      source = 'local';
    }

    // Fallback: extract embedded cover directly from the audio file via music-metadata
    if (!resolvedCoverPath && resolvedAudioPath) {
      try {
        const meta = await parseFile(resolvedAudioPath, { skipCovers: false });
        const pic = meta.common.picture?.[0];
        if (pic?.data && pic.data.length > 0) {
          const fmt = (pic.format || '').toLowerCase();
          const ext = fmt.includes('png') ? 'png' : fmt.includes('webp') ? 'webp' : 'jpg';
          const buf = Buffer.from(pic.data);
          const cacheKey = await saveCoverBuffer(buf, ext, `embedded_${Date.now()}`);
          const p = await resolveCoverFilePath(cacheKey);
          if (p) {
            resolvedCoverPath = p;
            imageBuffer = buf;
            source = 'embedded';
          }
        }
      } catch (err) {
        warnings.push(err instanceof Error ? err.message : 'Embedded cover read failed');
      }
    }

    if (!resolvedCoverPath) {
      return {
        loaded: false,
        dataUrl: null,
        filePath: null,
        source: 'none',
        palette: FALLBACK_ADAPTIVE_PALETTE,
        warning: warnings[0] || 'No cover artwork found — using animated fallback backdrop.',
      };
    }

    try {
      const buf = imageBuffer ?? (await fs.readFile(resolvedCoverPath));
      const img = nativeImage.createFromBuffer(buf);
      if (img.isEmpty()) {
        return {
          loaded: false,
          dataUrl: null,
          filePath: null,
          source: 'none',
          palette: FALLBACK_ADAPTIVE_PALETTE,
          warning: 'Cover artwork could not be decoded — using animated fallback backdrop.',
        };
      }
      const thumb = img.resize({ width: 96, height: 96 });
      const size = thumb.getSize();
      const bitmap = thumb.toBitmap(); // BGRA on Linux x64 little-endian
      const palette = extractAdaptivePaletteFromPixels(bitmap, size.width, size.height, true);
      const previewImg = img.getSize().width > 1024 ? img.resize({ width: 1024 }) : img;
      const dataUrl = `data:image/png;base64,${previewImg.toPNG().toString('base64')}`;
      return {
        loaded: true,
        dataUrl,
        filePath: resolvedCoverPath,
        source,
        palette,
      };
    } catch (err) {
      return {
        loaded: false,
        dataUrl: null,
        filePath: null,
        source: 'none',
        palette: FALLBACK_ADAPTIVE_PALETTE,
        warning: err instanceof Error ? err.message : 'Failed reading cover artwork.',
      };
    }
  }

  // Clip Maker — MP4 karaoke video exporter (ffmpeg + libass + VAAPI/libx264)
  ipcMain.handle('clip:getVideoCapabilities', () => probeFfmpegCapabilities());

  ipcMain.handle(
    'clip:resolveCover',
    async (_e, payload: ClipCoverResolvePayload): Promise<ClipCoverResolveResult> => {
      if (!payload || typeof payload !== 'object') {
        return { loaded: false, source: 'none', palette: FALLBACK_ADAPTIVE_PALETTE, warning: 'Invalid cover request' };
      }
      return resolveClipCoverAsset(payload);
    }
  );

  ipcMain.handle(
    'clip:exportVideo',
    async (event, payload: ClipVideoExportPayload): Promise<ClipVideoExportResult> => {
      if (!payload || typeof payload !== 'object') {
        return { ok: false, error: 'Invalid clip video export payload.' };
      }

      const safeBase =
        String(payload.defaultName || '999-vault-clip')
          .replace(/[/\\?%*:|"<>]/g, '_')
          .replace(/\.mp4$/i, '')
          .trim() || '999-vault-clip';

      const dialogRes = await dialog.showSaveDialog({
        title: 'Export Karaoke Clip Video (.mp4)',
        defaultPath: `${safeBase}.mp4`,
        filters: [{ name: 'MP4 Video (H.264 / AAC)', extensions: ['mp4'] }],
      });

      if (dialogRes.canceled || !dialogRes.filePath) {
        return { ok: false, cancelled: true };
      }

      const outputPath = dialogRes.filePath.toLowerCase().endsWith('.mp4')
        ? dialogRes.filePath
        : `${dialogRes.filePath}.mp4`;

      const resolvedCover = await resolveClipCoverAsset({
        artCacheKey: payload.artCacheKey,
        coverUrl: payload.coverUrl,
        coverFilePath: payload.coverFilePath,
        trackFilePath: payload.trackFilePath,
      });

      const resolvedSourceAudioPath =
        payload.trackFilePath &&
        typeof payload.trackFilePath === 'string' &&
        isPathAllowed(payload.trackFilePath)
          ? payload.trackFilePath
          : null;

      const safeCoverDataUrl =
        typeof payload.coverDataUrl === 'string' &&
        payload.coverDataUrl.startsWith('data:image/') &&
        payload.coverDataUrl.length <= 32 * 1024 * 1024
          ? payload.coverDataUrl
          : resolvedCover.loaded && resolvedCover.dataUrl
            ? resolvedCover.dataUrl
            : null;

      const rawBytes =
        payload.wavBytes instanceof Uint8Array
          ? payload.wavBytes
          : new Uint8Array(payload.wavBytes as ArrayBufferLike);

      const hasAssEvents = Boolean(
        payload.assContent &&
        typeof payload.assContent === 'string' &&
        payload.assContent.includes('Dialogue:')
      );

      return exportClipKaraokeVideo({
        jobId: payload.jobId,
        wavBytes: rawBytes,
        outputPath,
        durationSec: payload.durationSec,
        aspect: payload.aspect,
        fps: payload.fps,
        lineCount: payload.lineCount === 5 ? 5 : 3,
        animationMode: payload.animationMode,
        assContent: payload.assContent,
        hasAssEvents,
        hasLyrics: payload.hasLyrics,
        hasMetadata: payload.hasMetadata,
        coverImagePath: resolvedCover.loaded ? resolvedCover.filePath ?? null : null,
        coverDataUrl: safeCoverDataUrl,
        sourceAudioPath: resolvedSourceAudioPath,
        showHeader: Boolean(payload.showHeader),
        showWaveform: Boolean(payload.showWaveform),
        layoutHasCover: payload.layoutHasCover,
        animatedBackdrop: payload.animatedBackdrop !== false,
        accentHex: payload.waveformAccentHex || resolvedCover.palette?.vibrant,
        fontFilePath: typeof payload.fontFilePath === 'string' ? payload.fontFilePath : null,
        preferVaapi: payload.preferVaapi !== false,
        onProgress: (progress) => {
          if (!event.sender.isDestroyed()) {
            event.sender.send('clip:videoProgress', progress);
          }
        },
      });
    }
  );

  ipcMain.handle('clip:cancelVideo', (_e, jobId: string) => {
    if (typeof jobId !== 'string' || !jobId) return false;
    return cancelClipVideoExport(jobId);
  });
}

// Single-instance lock
// Because launching two copies of the player at once means two audio
// engines screaming over each other, two MPRIS services fighting over D-Bus,
// two RPC sockets fighting for custody of Discord, and two scanners thrashing
// the exact same cache file into confetti.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  // User clicked the desktop icon again — surface the living window instead
  // of spawning a twin that loses its single-instance lock and sulks off.
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  // Order matters here: hydrate `allowedLibraryRoots` and custom snippet
  // paths BEFORE registering protocol handlers or creating the window, so
  // the renderer's very first `vault-audio://` request doesn't catch a 403.
  void app.whenReady().then(async () => {
    setStorageRootDir(app.getPath('userData'));
    await ensureAppDirs();

    // Hydrate allowed library folders from persisted store before protocol requests
    const lib = await readJsonStore<{ folders?: string[]; tracks?: AudioTrack[] }>('library', {});
    const savedSettings = await readJsonStore<{ general?: { folderWatcherEnabled?: boolean } }>('settings', {});
    const watcherOn = savedSettings.general?.folderWatcherEnabled !== false;
    folderWatcher.setEnabled(watcherOn);
    if (Array.isArray(lib.folders)) {
      setAllowedLibraryRoots(lib.folders);
      folderWatcher.setFolders(lib.folders);
    }
    if (Array.isArray(lib.tracks)) {
      for (const t of lib.tracks) {
        if (Array.isArray(t.customSnippets)) {
          for (const s of t.customSnippets) {
            if (s.localPath) allowExtraAudioFile(s.localPath);
          }
        }
      }
    }

    registerVaultProtocolHandlers();
    registerIpcHandlers();
    createMainWindow();
    void mprisService.start();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  // =========================================================================
  //  SUBPROCESS TEARDOWN — LEAVE NO ZOMBIES BEHIND
  // =========================================================================
  //  Tear down watchers, export helpers, AI workers, MPRIS D-Bus, and Discord
  //  RPC cleanly on exit. Linux task managers never forget an orphaned helper
  //  quietly munching CPU in the background after you swore you closed the app.
  // =========================================================================
  const teardownAllSubprocesses = () => {
    folderWatcher.stop();
    stopActiveExportProcesses();
    stopAllClipVideoExports();
    aiStemsManager.stopAllWorkers();
    lyricSyncService.shutdownAll();
    mprisService.stop();
    discordRpc.disconnect();
  };

  process.once('SIGINT', () => {
    isQuitting = true;
    teardownAllSubprocesses();
    process.exit(0);
  });

  process.once('SIGTERM', () => {
    isQuitting = true;
    teardownAllSubprocesses();
    process.exit(0);
  });

  // Hard-mute the renderer before tearing down windows so PipeWire doesn't
  // emit a parting quarter-second audio pop while Chromium kills the graph.
  app.on('before-quit', () => {
    isQuitting = true;
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.setAudioMuted(true);
      } catch {
        // ignore audio mute errors during teardown
      }
    }
    teardownAllSubprocesses();
  });

  app.on('window-all-closed', () => {
    if (isQuitting || process.platform !== 'darwin') {
      app.quit();
    }
  });
}
