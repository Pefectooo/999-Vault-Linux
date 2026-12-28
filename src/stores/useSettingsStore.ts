import { create } from 'zustand';
import { vaultApi } from '../utils/vaultBridge';
import { runRendererMemorySweep } from '../utils/memoryManager';
import { audioEngine } from '../audio/AudioEngine';
import type { AutoTagDiffItem, BatchJobState, MemoryStats, SweepResult } from '../types';

interface SettingsState {
  geniusToken: string;
  mprisEnabled: boolean;
  mprisStatus: { active: boolean; busName: string; error: string | null };
  discordEnabled: boolean;
  discordClientId: string;
  discordStatus: { connected: boolean; socketPath: string | null; clientId: string; error: string | null };
  outputDeviceId: string;
  writeSidecarLrc: boolean;
  desktopNotifications: boolean;
  silenceTrimmerEnabled: boolean;
  folderWatcherEnabled: boolean;
  watcherStatus: { enabled: boolean; watchingCount: number; folders: string[]; lastEventAt: number | null; error: string | null };
  resumeSessionOnLaunch: boolean;
  autoPlayOnResume: boolean;
  autoBackupEnabled: boolean;
  backupReminderDays: 0 | 7 | 14 | 30;
  lastBackupAt: number | null;
  dbPath: string;
  gcIntervalMinutes: number;
  memoryStats: MemoryStats | null;
  lastSweepResult: SweepResult | null;
  batchJob: BatchJobState;

  hydrate: () => Promise<void>;
  persist: () => Promise<void>;
  setGeniusToken: (token: string) => void;
  setMprisEnabled: (enabled: boolean) => Promise<void>;
  setDiscordConfig: (enabled: boolean, clientId?: string) => void;
  setDiscordStatus: (status: { connected: boolean; socketPath: string | null; clientId: string; error: string | null }) => void;
  reconnectDiscord: () => Promise<{ connected: boolean; socketPath: string | null; clientId: string; error: string | null }>;
  setOutputDevice: (deviceId: string) => Promise<void>;
  setWriteSidecarLrc: (write: boolean) => void;
  setDesktopNotifications: (enabled: boolean) => void;
  setSilenceTrimmerEnabled: (enabled: boolean) => void;
  setFolderWatcherEnabled: (enabled: boolean) => Promise<void>;
  setResumeSessionOnLaunch: (enabled: boolean) => void;
  setAutoPlayOnResume: (enabled: boolean) => void;
  setAutoBackupEnabled: (enabled: boolean) => void;
  setBackupReminderDays: (days: 0 | 7 | 14 | 30) => void;
  markBackupCompleted: (timestamp?: number) => void;
  refreshWatcherStatus: () => Promise<void>;
  setGcIntervalMinutes: (minutes: number) => void;
  refreshIntegrationStatuses: () => Promise<void>;
  refreshMemoryStats: () => Promise<void>;
  cleanRamNow: (aggressive?: boolean) => Promise<SweepResult>;
  updateBatchJob: (patch: Partial<BatchJobState>) => void;
  togglePreviewItemApply: (trackId: string) => void;
  setAllPreviewItemsApply: (apply: boolean) => void;
  resetBatchJob: () => void;
}

const IDLE_JOB: BatchJobState = {
  kind: 'idle',
  running: false,
  paused: false,
  total: 0,
  done: 0,
  matched: 0,
  failed: 0,
  currentLabel: '',
  message: '',
  previewItems: [],
};

export const useSettingsStore = create<SettingsState>((set, get) => ({
  geniusToken: '',
  mprisEnabled: true,
  mprisStatus: { active: false, busName: 'org.mpris.MediaPlayer2.vault999', error: null },
  discordEnabled: false,
  discordClientId: '1320000000000000999',
  discordStatus: { connected: false, socketPath: null, clientId: '1320000000000000999', error: null },
  outputDeviceId: '',
  writeSidecarLrc: true,
  desktopNotifications: false,
  silenceTrimmerEnabled: false,
  folderWatcherEnabled: true,
  watcherStatus: { enabled: false, watchingCount: 0, folders: [], lastEventAt: null, error: null },
  resumeSessionOnLaunch: true,
  autoPlayOnResume: false,
  autoBackupEnabled: true,
  backupReminderDays: 14,
  lastBackupAt: null,
  dbPath: '~/.config/999-vault-linux/vault-db.json',
  gcIntervalMinutes: 10,
  memoryStats: null,
  lastSweepResult: null,
  batchJob: { ...IDLE_JOB },

  hydrate: async () => {
    const saved = await vaultApi.storage.read<{
      general?: {
        geniusToken?: string;
        mprisEnabled?: boolean;
        discordEnabled?: boolean;
        discordClientId?: string;
        outputDeviceId?: string;
        writeSidecarLrc?: boolean;
        desktopNotifications?: boolean;
        silenceTrimmerEnabled?: boolean;
        folderWatcherEnabled?: boolean;
        resumeSessionOnLaunch?: boolean;
        autoPlayOnResume?: boolean;
        autoBackupEnabled?: boolean;
        backupReminderDays?: 0 | 7 | 14 | 30;
        lastBackupAt?: number | null;
        gcIntervalMinutes?: number;
      };
    }>('settings', {});
    const g = saved.general;
    const dbPath = await vaultApi.storage.getDbPath().catch(() => '~/.config/999-vault-linux/vault-db.json');
    if (g) {
      const trimmerOn = Boolean(g.silenceTrimmerEnabled);
      audioEngine.setSilenceTrimmerEnabled(trimmerOn);
      const validDays: Array<0 | 7 | 14 | 30> = [0, 7, 14, 30];
      const reminderDays = validDays.includes(g.backupReminderDays as 0 | 7 | 14 | 30)
        ? (g.backupReminderDays as 0 | 7 | 14 | 30)
        : 14;
      set({
        geniusToken: g.geniusToken ?? '',
        mprisEnabled: g.mprisEnabled ?? true,
        discordEnabled: g.discordEnabled ?? false,
        discordClientId: g.discordClientId ?? '1320000000000000999',
        outputDeviceId: g.outputDeviceId ?? '',
        writeSidecarLrc: g.writeSidecarLrc ?? true,
        desktopNotifications: Boolean(g.desktopNotifications),
        silenceTrimmerEnabled: trimmerOn,
        folderWatcherEnabled: g.folderWatcherEnabled ?? true,
        resumeSessionOnLaunch: g.resumeSessionOnLaunch ?? true,
        autoPlayOnResume: Boolean(g.autoPlayOnResume),
        autoBackupEnabled: g.autoBackupEnabled ?? true,
        backupReminderDays: reminderDays,
        lastBackupAt: typeof g.lastBackupAt === 'number' ? g.lastBackupAt : null,
        gcIntervalMinutes: typeof g.gcIntervalMinutes === 'number' ? g.gcIntervalMinutes : 10,
        dbPath,
      });
      if (g.outputDeviceId) {
        void audioEngine.setOutputDevice(g.outputDeviceId);
      }
    } else {
      set({ dbPath });
    }
    await get().refreshIntegrationStatuses();
    await get().refreshWatcherStatus();
    await get().refreshMemoryStats();
  },

  persist: async () => {
    const prev = await vaultApi.storage.read<Record<string, unknown>>('settings', {});
    const s = get();
    await vaultApi.storage.write('settings', {
      ...prev,
      general: {
        geniusToken: s.geniusToken,
        mprisEnabled: s.mprisEnabled,
        discordEnabled: s.discordEnabled,
        discordClientId: s.discordClientId,
        outputDeviceId: s.outputDeviceId,
        writeSidecarLrc: s.writeSidecarLrc,
        desktopNotifications: s.desktopNotifications,
        silenceTrimmerEnabled: s.silenceTrimmerEnabled,
        folderWatcherEnabled: s.folderWatcherEnabled,
        resumeSessionOnLaunch: s.resumeSessionOnLaunch,
        autoPlayOnResume: s.autoPlayOnResume,
        autoBackupEnabled: s.autoBackupEnabled,
        backupReminderDays: s.backupReminderDays,
        lastBackupAt: s.lastBackupAt,
        gcIntervalMinutes: s.gcIntervalMinutes,
      },
    });
  },

  setGeniusToken: (geniusToken) => {
    set({ geniusToken });
    void get().persist();
  },

  setMprisEnabled: async (mprisEnabled) => {
    set({ mprisEnabled });
    const status = await vaultApi.mpris.setEnabled(mprisEnabled);
    set({ mprisStatus: status });
    void get().persist();
  },

  setDiscordConfig: (discordEnabled, clientId) => {
    const nextId = (clientId ?? get().discordClientId).trim();
    set({ discordEnabled, discordClientId: nextId });
    void get().persist();
    // Immediately push enable/disable or valid clientId to Electron RPC & refresh live status
    if (!discordEnabled || /^\d{17,21}$/.test(nextId) || nextId.length === 0) {
      void vaultApi.discord
        .update({
          enabled: discordEnabled,
          clientId: nextId,
          trackTitle: null,
          artist: null,
          album: null,
          eraCode: null,
          eraName: null,
          isPlaying: false,
          positionSeconds: 0,
          durationSeconds: 0,
          slowedReverb: false,
          speed: 1,
        })
        .then((discordStatus) => set({ discordStatus }))
        .catch(() => {});
    }
  },

  setDiscordStatus: (discordStatus) => set({ discordStatus }),

  reconnectDiscord: async () => {
    const { discordEnabled, discordClientId } = get();
    const cleaned = discordClientId.trim();
    if (!discordEnabled) {
      set({ discordEnabled: true, discordClientId: cleaned });
      void get().persist();
    }
    await vaultApi.discord.update({
      enabled: true,
      clientId: cleaned,
      trackTitle: null,
      artist: null,
      album: null,
      eraCode: null,
      eraName: null,
      isPlaying: false,
      positionSeconds: 0,
      durationSeconds: 0,
      slowedReverb: false,
      speed: 1,
    });
    const discordStatus = await vaultApi.discord.reconnect();
    set({ discordStatus });
    return discordStatus;
  },

  setOutputDevice: async (outputDeviceId) => {
    set({ outputDeviceId });
    await audioEngine.setOutputDevice(outputDeviceId);
    void get().persist();
  },

  setWriteSidecarLrc: (writeSidecarLrc) => {
    set({ writeSidecarLrc });
    void get().persist();
  },

  setDesktopNotifications: (desktopNotifications) => {
    set({ desktopNotifications });
    void get().persist();
  },

  setSilenceTrimmerEnabled: (silenceTrimmerEnabled) => {
    audioEngine.setSilenceTrimmerEnabled(silenceTrimmerEnabled);
    set({ silenceTrimmerEnabled });
    void get().persist();
  },

  setFolderWatcherEnabled: async (folderWatcherEnabled) => {
    set({ folderWatcherEnabled });
    const watcherStatus = await vaultApi.library.setWatcherEnabled(folderWatcherEnabled).catch(() => get().watcherStatus);
    set({ watcherStatus });
    void get().persist();
  },

  setResumeSessionOnLaunch: (resumeSessionOnLaunch) => {
    set({ resumeSessionOnLaunch });
    void get().persist();
  },

  setAutoPlayOnResume: (autoPlayOnResume) => {
    set({ autoPlayOnResume });
    void get().persist();
  },

  setAutoBackupEnabled: (autoBackupEnabled) => {
    set({ autoBackupEnabled });
    void get().persist();
  },

  setBackupReminderDays: (backupReminderDays) => {
    set({ backupReminderDays, autoBackupEnabled: backupReminderDays > 0 });
    void get().persist();
  },

  markBackupCompleted: (timestamp = Date.now()) => {
    set({ lastBackupAt: timestamp });
    void get().persist();
  },

  refreshWatcherStatus: async () => {
    const watcherStatus = await vaultApi.library.getWatcherStatus().catch(() => get().watcherStatus);
    set({ watcherStatus });
  },

  setGcIntervalMinutes: (gcIntervalMinutes) => {
    set({ gcIntervalMinutes });
    void get().persist();
  },

  refreshIntegrationStatuses: async () => {
    const [mprisStatus, discordStatus] = await Promise.all([
      vaultApi.mpris.status(),
      vaultApi.discord.status(),
    ]);
    set({ mprisStatus, discordStatus });
  },

  refreshMemoryStats: async () => {
    const memoryStats = await vaultApi.memory.stats();
    set({ memoryStats });
  },

  cleanRamNow: async (aggressive = true) => {
    const skipGc = !aggressive && audioEngine.isActivelyPlaying();
    runRendererMemorySweep(aggressive, skipGc);
    const res = await vaultApi.memory.sweep();
    set({ memoryStats: res.after, lastSweepResult: res });
    return res;
  },

  updateBatchJob: (patch) => set((s) => ({ batchJob: { ...s.batchJob, ...patch } })),

  togglePreviewItemApply: (trackId) =>
    set((s) => ({
      batchJob: {
        ...s.batchJob,
        previewItems: s.batchJob.previewItems.map((it: AutoTagDiffItem) =>
          it.trackId === trackId ? { ...it, apply: !it.apply } : it
        ),
      },
    })),

  setAllPreviewItemsApply: (apply) =>
    set((s) => ({
      batchJob: {
        ...s.batchJob,
        previewItems: s.batchJob.previewItems.map((it: AutoTagDiffItem) => ({ ...it, apply })),
      },
    })),

  resetBatchJob: () => set({ batchJob: { ...IDLE_JOB } }),
}));
