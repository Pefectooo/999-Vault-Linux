import type { AudioTrack } from '../types';

const SESSION_EDIT_PATTERN =
  /\b(?:studio\s+)?sessions?\b|\bsession\s*edit\b|\bextended\s+session\b|\bfull\s+session\b|\braw\s+session\b|\bstem\s+session\b|\b\d+\s*min(?:ute)?s?\s+session\b/i;

export interface TimedDraftLine {
  id: string;
  text: string;
  startMs: number | null;
}

/**
 * Returns true if the given track is a Studio Session / Session Edit.
 * Used to disable automatic karaoke lyrics matching/display by default,
 * since studio sessions have different structures and extra takes compared
 * to standard releases.
 */
export function isSessionEditTrack(
  track:
    | Pick<AudioTrack, 'status' | 'statusLabel' | 'versionLabel' | 'trackType' | 'title' | 'fileName'>
    | null
    | undefined
): boolean {
  if (!track) return false;
  if (track.status === 'session') return true;
  const fields = [
    track.statusLabel,
    track.versionLabel,
    track.trackType,
    track.title,
    track.fileName,
  ];
  for (const field of fields) {
    if (field && SESSION_EDIT_PATTERN.test(field)) {
      return true;
    }
  }
  return false;
}

/**
 * Determines whether karaoke lyrics should be loaded and displayed for a track.
 * Studio session edits default to OFF unless the user has manually imported
 * or created custom `.lrc` lyrics (`customSessionLyrics === true`).
 */
export function shouldShowKaraokeLyrics(
  track:
    | Pick<
        AudioTrack,
        'status' | 'statusLabel' | 'versionLabel' | 'trackType' | 'title' | 'fileName' | 'customSessionLyrics'
      >
    | null
    | undefined
): boolean {
  if (!track) return false;
  if (isSessionEditTrack(track)) {
    return Boolean(track.customSessionLyrics);
  }
  return true;
}

/**
 * Parses raw plain lyrics text (or pasted .LRC text) into clean lines for the in-app LRC Creator.
 */
export function parseRawLyricsToDraftLines(rawText: string, stripBrackets = false): TimedDraftLine[] {
  const rawLines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const out: TimedDraftLine[] = [];
  let idx = 0;

  for (const rawLine of rawLines) {
    let line = rawLine.trim();
    if (!line) continue;

    // Skip pure LRC metadata tags like [ti:...], [ar:...], [al:...], [by:...], [offset:...]
    if (/^\[(ti|ar|al|au|by|re|ve|length|offset):.*\]$/i.test(line)) {
      continue;
    }

    // Preserve existing LRC timestamp if user pasted an existing .LRC file
    let startMs: number | null = null;
    const tsMatch = line.match(/^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]\s*/);
    if (tsMatch) {
      const mins = Number(tsMatch[1] ?? 0);
      const secs = Number(tsMatch[2] ?? 0);
      const fracRaw = tsMatch[3] ?? '0';
      const fracMs =
        fracRaw.length === 1
          ? Number(fracRaw) * 100
          : fracRaw.length === 2
            ? Number(fracRaw) * 10
            : Number(fracRaw.slice(0, 3));
      startMs = Math.max(0, mins * 60_000 + secs * 1000 + fracMs);
      line = line.replace(/^(\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+/, '').trim();
    }

    // Strip inline enhanced LRC word tags <mm:ss.xx>
    line = line.replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '').trim();

    if (stripBrackets) {
      if (/^\[[^\]]+\]$/.test(line)) continue;
    }

    if (!line) continue;
    out.push({
      id: `line-${idx++}`,
      text: line,
      startMs,
    });
  }

  return out;
}

export function formatLrcTimestamp(ms: number): string {
  const safeMs = Math.max(0, Math.round(Number.isFinite(ms) ? ms : 0));
  const totalSec = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const centis = Math.floor((safeMs % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

/**
 * Serializes user-timed (or untimed) draft lines into a standard `.lrc` document.
 */
export function buildLrcFromTimedLines(
  lines: Array<{ text: string; startMs: number | null }>,
  meta?: { title?: string; artist?: string; album?: string }
): { content: string; synced: boolean; timedCount: number } {
  const out: string[] = [];
  if (meta?.title) out.push(`[ti:${meta.title}]`);
  if (meta?.artist) out.push(`[ar:${meta.artist}]`);
  if (meta?.album) out.push(`[al:${meta.album}]`);

  const nonEmpty = lines.filter((l) => l.text.trim().length > 0);
  const timedLines = nonEmpty.filter((l) => l.startMs !== null && Number.isFinite(l.startMs));
  const synced = timedLines.length > 0;

  if (synced) {
    // Keep timed lines in chronological order
    const sorted = [...timedLines].sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));
    for (const line of sorted) {
      out.push(`[${formatLrcTimestamp(line.startMs ?? 0)}]${line.text.trim()}`);
    }
  } else {
    for (const line of nonEmpty) {
      out.push(line.text.trim());
    }
  }

  return {
    content: out.join('\n'),
    synced,
    timedCount: timedLines.length,
  };
}
