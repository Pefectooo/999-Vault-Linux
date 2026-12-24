export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatSampleRate(hz: number | null): string {
  if (!hz) return '—';
  return `${(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 1)} kHz`;
}

export function formatMinutes(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${h}h ${rem}m`;
}

function isElectronRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { vaultApi?: { isElectron?: boolean }; vault?: unknown };
  return Boolean(w.vaultApi?.isElectron || w.vault);
}

export interface CoverTrackLike {
  customCoverUrl?: string | null;
  customCoverKey?: string | null;
  embeddedCoverKey?: string | null;
  filePath?: string | null;
  coverCandidates?: Array<{ url?: string | null; source?: string }>;
}

export function buildArtUrl(key: string, filePath?: string | null): string {
  const base = `vault-media://art/${encodeURIComponent(key)}`;
  return filePath ? `${base}?trackPath=${encodeURIComponent(filePath)}` : base;
}

export function getTrackCoverCandidates(
  track: CoverTrackLike | null | undefined,
  allowCustomProtocol?: boolean
): string[] {
  if (!track) return [];
  const allowProto = allowCustomProtocol ?? isElectronRuntime();
  const seen = new Set<string>();
  const out: string[] = [];

  const push = (url: string | null | undefined) => {
    if (!url) return;
    if (!allowProto && (url.startsWith('vault-media://') || url.startsWith('vault-audio://'))) return;
    if (seen.has(url)) return;
    seen.add(url);
    out.push(url);
  };

  if (track.customCoverKey && allowProto) {
    push(buildArtUrl(track.customCoverKey));
  }
  push(track.customCoverUrl);
  if (track.embeddedCoverKey && allowProto) {
    push(buildArtUrl(track.embeddedCoverKey, track.filePath));
  }
  if (Array.isArray(track.coverCandidates)) {
    for (const c of track.coverCandidates) {
      if (c?.url && !c.url.startsWith('vault-media://')) {
        push(c.url);
      } else if (c?.url && allowProto) {
        push(c.url);
      }
    }
  }

  return out;
}

export function getEffectiveCoverUrl(track: CoverTrackLike): string | null {
  const candidates = getTrackCoverCandidates(track);
  return candidates[0] ?? null;
}

export function getEffectiveCoverKey(track: {
  customCoverKey: string | null;
  embeddedCoverKey: string | null;
}): string | null {
  return track.customCoverKey ?? track.embeddedCoverKey ?? null;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function makeId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export type TrackQualityClass = 'lossless' | 'high-320' | 'standard' | 'low';

export function classifyTrackQuality(track: {
  lossless?: boolean;
  codec?: string | null;
  bitrate?: number | null;
}): {
  tier: TrackQualityClass;
  label: string;
  colorClass: string;
} {
  const codec = (track.codec ?? '').toUpperCase();
  const br = track.bitrate ?? 0;
  if (track.lossless || codec === 'FLAC' || codec === 'WAV' || codec === 'ALAC' || codec === 'AIFF') {
    return {
      tier: 'lossless',
      label: codec ? `${codec} LOSSLESS` : 'LOSSLESS',
      colorClass: 'bg-emerald-500/18 text-emerald-300 border-emerald-400/30',
    };
  }
  if (br >= 300) {
    return {
      tier: 'high-320',
      label: `${br}k`,
      colorClass: 'bg-sky-500/15 text-sky-300 border-sky-400/25',
    };
  }
  if (br > 0 && br < 192) {
    return {
      tier: 'low',
      label: `LOW ${br}k`,
      colorClass: 'bg-amber-500/18 text-amber-300 border-amber-400/30',
    };
  }
  return {
    tier: 'standard',
    label: br > 0 ? `${br}k` : codec || 'STD',
    colorClass: 'bg-white/[0.07] text-[var(--text-secondary)] border-white/10',
  };
}
