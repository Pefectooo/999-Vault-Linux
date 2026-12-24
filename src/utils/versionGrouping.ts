import { cleanTrackTitle, extractVersionHint, normalizeText } from './fuzzyMatch';
import type { AudioTrack } from '../types';

const VERSION_BRACKET_RE =
  /\s*[\[(](?:(?:studio\s+)?session(?:\s+edit)?|stem(?:\s+edit)?|extended(?:\s+edit|\s+session)?|remix|acoustic|demo|alt(?:ernate)?(?:\s+mix|\s+ver(?:sion)?)?|og(?:\s+ver(?:sion)?|\s+file)?|unmastered|master(?:ed)?|final|v\d+(?:\.\d+)?|cdq|hq|lq|mix\s*\d*)[\])]\s*/gi;
const TRAILING_VERSION_RE =
  /\s+(?:(?:studio\s+)?session(?:\s+edit)?|stem(?:\s+edit)?|extended(?:\s+edit)?|demo|acoustic|remix|unmastered|og|v\d+(?:\.\d+)?)$/i;

function stripVersionSuffixes(raw: string): string {
  const withoutExt = raw.replace(/\.[a-z0-9]{2,5}$/i, '');
  const stripped = withoutExt.replace(VERSION_BRACKET_RE, ' ').replace(TRAILING_VERSION_RE, '').trim();
  return stripped.length >= 2 ? stripped : withoutExt;
}

export function getNormalizedBaseTitle(track: Pick<AudioTrack, 'title' | 'fileName'>): string {
  const fromTitle = normalizeText(cleanTrackTitle(stripVersionSuffixes(track.title)));
  if (fromTitle.length >= 2) return fromTitle;
  return normalizeText(cleanTrackTitle(stripVersionSuffixes(track.fileName)));
}

export function getVersionDisplayLabel(track: Pick<AudioTrack, 'title' | 'fileName' | 'versionLabel' | 'codec' | 'bitrate' | 'lossless'>): string {
  if (track.versionLabel && track.versionLabel.trim().length > 0) {
    return track.versionLabel.trim();
  }
  const hint = extractVersionHint(`${track.title} ${track.fileName}`);
  if (hint) {
    return hint.replace(/\bv(\d+(?:\.\d+)?)\b/i, 'v$1').replace(/\bog\b/i, 'OG');
  }
  if (/extended|studio\s*session/i.test(`${track.title} ${track.fileName}`)) {
    return 'Session';
  }
  if (/stem/i.test(`${track.title} ${track.fileName}`)) {
    return 'Stem Edit';
  }
  if (/unmastered/i.test(`${track.title} ${track.fileName}`)) {
    return 'Unmastered';
  }
  if (/master/i.test(`${track.title} ${track.fileName}`)) {
    return 'Master';
  }
  return track.lossless ? `${track.codec} Lossless` : track.bitrate ? `${track.codec} ${track.bitrate}k` : 'v1 / Main';
}

export function findTrackVersions(track: AudioTrack | null | undefined, allTracks: AudioTrack[]): AudioTrack[] {
  if (!track || allTracks.length < 2) return track ? [track] : [];
  const baseKey = getNormalizedBaseTitle(track);
  if (!baseKey) return [track];

  const matches = allTracks.filter((candidate) => {
    if (candidate.id === track.id) return true;
    if (track.juicewrldId && candidate.juicewrldId && track.juicewrldId === candidate.juicewrldId) {
      return true;
    }
    return getNormalizedBaseTitle(candidate) === baseKey;
  });

  if (matches.length <= 1) return matches;

  // Keep active track easy to spot and sort lossless/bitrate desc then title asc
  return [...matches].sort((a, b) => {
    if (a.lossless !== b.lossless) return a.lossless ? -1 : 1;
    const brDiff = (b.bitrate ?? 0) - (a.bitrate ?? 0);
    if (brDiff !== 0) return brDiff;
    return a.title.localeCompare(b.title);
  });
}
