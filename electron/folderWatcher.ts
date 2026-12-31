import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { AUDIO_EXTENSIONS } from './protocol.js';
import { parseSingleAudioFile } from './scanner.js';
import type { AudioTrack, FolderWatcherDelta } from './types.js';

// =========================================================================
//  FOLDER WATCHER — BABYSITTING `fs.watch` LIKE A FERAL TODDLER
// =========================================================================
//  Linux inotify watches are a finite kernel resource, and `fs.watch`
//  happily sprays three `change` events per file before a browser download
//  or `cp` even finishes flushing bytes to disk.
//
//  Keep `MAX_WATCHED_DIRS` capped at 256 so pointing the app at `$HOME` by
//  accident doesn't eat every inotify descriptor on the machine and brick
//  VS Code's file watcher for the rest of the session.
// =========================================================================
const MAX_WATCHED_DIRS = 256;
const DEBOUNCE_MS = 1500;

export interface FolderWatcherStatus {
  enabled: boolean;
  watchingCount: number;
  folders: string[];
  lastEventAt: number | null;
  error: string | null;
}

export class LibraryFolderWatcher {
  private enabled = true;
  private folders: string[] = [];
  private watchers = new Map<string, fs.FSWatcher>();
  private pendingPaths = new Set<string>();
  private debounceTimer: NodeJS.Timeout | null = null;
  private lastEventAt: number | null = null;
  private lastError: string | null = null;
  private onDelta: (delta: FolderWatcherDelta) => void;

  constructor(onDelta: (delta: FolderWatcherDelta) => void) {
    this.onDelta = onDelta;
  }

  public getStatus(): FolderWatcherStatus {
    return {
      enabled: this.enabled,
      watchingCount: this.watchers.size,
      folders: [...this.folders],
      lastEventAt: this.lastEventAt,
      error: this.lastError,
    };
  }

  public setEnabled(enabled: boolean): FolderWatcherStatus {
    this.enabled = enabled;
    if (!enabled) {
      this.closeAllWatchers();
      this.clearPending();
    } else {
      void this.rebuildWatchers();
    }
    return this.getStatus();
  }

  public setFolders(folders: string[]): FolderWatcherStatus {
    this.folders = Array.from(new Set(folders.map((f) => path.resolve(f))));
    if (this.enabled) {
      void this.rebuildWatchers();
    } else {
      this.closeAllWatchers();
    }
    return this.getStatus();
  }

  public stop(): void {
    this.closeAllWatchers();
    this.clearPending();
  }

  private clearPending(): void {
    this.pendingPaths.clear();
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private closeAllWatchers(): void {
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close();
      } catch {
        // ignore close failure
      }
    }
    this.watchers.clear();
  }

  private async collectDirs(roots: string[]): Promise<string[]> {
    const dirs: string[] = [];
    const seen = new Set<string>();

    const walk = async (dir: string) => {
      if (dirs.length >= MAX_WATCHED_DIRS) return;
      const resolved = path.resolve(dir);
      if (seen.has(resolved)) return;
      seen.add(resolved);
      dirs.push(resolved);

      let entries: fs.Dirent[];
      try {
        entries = await fsp.readdir(resolved, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (dirs.length >= MAX_WATCHED_DIRS) break;
        if (entry.name.startsWith('.')) continue;
        if (entry.isDirectory()) {
          await walk(path.join(resolved, entry.name));
        }
      }
    };

    for (const root of roots) {
      await walk(root);
    }
    return dirs;
  }

  private attachWatcher(dir: string): void {
    if (this.watchers.has(dir) || this.watchers.size >= MAX_WATCHED_DIRS) return;
    try {
      const watcher = fs.watch(dir, { persistent: false }, (_eventType, filename) => {
        if (!filename) return;
        const name = String(filename);
        if (name.startsWith('.')) return;
        const fullPath = path.join(dir, name);
        const ext = path.extname(name).toLowerCase();

        if (AUDIO_EXTENSIONS.has(ext)) {
          this.enqueuePath(fullPath);
          return;
        }

        // Handle newly dropped subdirectory containing audio files
        if (!ext) {
          void fsp
            .stat(fullPath)
            .then(async (st) => {
              if (!st.isDirectory()) return;
              this.attachWatcher(fullPath);
              const subEntries = await fsp.readdir(fullPath, { withFileTypes: true }).catch(() => []);
              for (const sub of subEntries) {
                if (sub.isFile() && AUDIO_EXTENSIONS.has(path.extname(sub.name).toLowerCase())) {
                  this.enqueuePath(path.join(fullPath, sub.name));
                }
              }
            })
            .catch(() => {});
        }
      });

      // If a watched directory gets unmounted, deleted, or loses permissions,
      // close and evict the dead handle immediately instead of letting it emit
      // phantom errors until the app restarts.
      watcher.on('error', (err) => {
        this.lastError = err.message;
        try {
          watcher.close();
        } catch {
          // ignore
        }
        this.watchers.delete(dir);
      });

      this.watchers.set(dir, watcher);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  private async rebuildWatchers(): Promise<void> {
    this.closeAllWatchers();
    this.lastError = null;
    if (!this.enabled || this.folders.length === 0) return;

    const dirs = await this.collectDirs(this.folders);
    if (!this.enabled) return;
    for (const dir of dirs) {
      this.attachWatcher(dir);
    }
  }

  // Filesystem watchers fire like feral toddlers whenever a file is copied
  // or renamed — three `change` events before a download even finishes.
  // Debounce hard (`DEBOUNCE_MS = 1500`) before triggering a rescan or you
  // will chew SSD I/O alive — and whatever you do, NEVER write cache files
  // inside the watched library root or you build a self-feeding infinite loop.
  private enqueuePath(filePath: string): void {
    this.pendingPaths.add(path.resolve(filePath));
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.flushPending();
    }, DEBOUNCE_MS);
  }

  // Stat each queued path strictly at flush time. Half of them will have
  // vanished (`ENOENT`) because the user renamed a file or cleared a temp
  // `.part` download during the 1500ms settle window — treat those as removals.
  private async flushPending(): Promise<void> {
    if (!this.enabled || this.pendingPaths.size === 0) return;
    const batch = Array.from(this.pendingPaths);
    this.pendingPaths.clear();

    const addedOrUpdated: AudioTrack[] = [];
    const removedPaths: string[] = [];

    for (const filePath of batch) {
      try {
        const st = await fsp.stat(filePath);
        if (st.isFile() && st.size > 0) {
          const parsed = await parseSingleAudioFile(filePath);
          if (parsed) {
            addedOrUpdated.push(parsed);
          }
        }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'ENOENT' || code === 'ENOTDIR') {
          removedPaths.push(filePath);
        }
      }
    }

    if (addedOrUpdated.length > 0 || removedPaths.length > 0) {
      this.lastEventAt = Date.now();
      this.onDelta({
        addedOrUpdated,
        removedPaths,
        timestamp: this.lastEventAt,
      });
    }
  }
}
