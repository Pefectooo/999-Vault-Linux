import type { AudioTrack } from '../types';

export interface TrackVersionBadge {
  label: string;
  kind: 'version' | 'session' | 'stem' | 'variant';
}

type TrackVersionInput = Partial<
  Pick<AudioTrack, 'title' | 'fileName' | 'versionLabel' | 'roleLabel' | 'trackType' | 'status'>
>;

const VARIANT_RULES: Array<{
  pattern: RegExp;
  label: string;
  kind: TrackVersionBadge['kind'];
}> = [
  { pattern: /\bsession\s*edit\b/i, label: 'Session Edit', kind: 'session' },
  { pattern: /\bstudio\s*session\b/i, label: 'Studio Session', kind: 'session' },
  { pattern: /\bstem\s*edit\b/i, label: 'Stem Edit', kind: 'stem' },
  { pattern: /\b(?:stems?|multitrack)\b/i, label: 'Stem', kind: 'stem' },
  { pattern: /\bextended\b/i, label: 'Extended', kind: 'session' },
  { pattern: /\bog\s*(?:file|mix|version)?\b/i, label: 'OG', kind: 'variant' },
  { pattern: /\balt(?:ernate)?\b/i, label: 'Alt', kind: 'variant' },
  { pattern: /\bdemo\b/i, label: 'Demo', kind: 'variant' },
  { pattern: /\bacoustic\b/i, label: 'Acoustic', kind: 'variant' },
  { pattern: /\bremix\b/i, label: 'Remix', kind: 'variant' },
  { pattern: /\bunmixed\b/i, label: 'Unmixed', kind: 'variant' },
  { pattern: /\bremaster(?:ed)?\b/i, label: 'Remaster', kind: 'variant' },
  { pattern: /\binstrumental\b/i, label: 'Instrumental', kind: 'stem' },
  { pattern: /\bacapella\b/i, label: 'Acapella', kind: 'stem' },
  { pattern: /\bopen\s*verse\b/i, label: 'Open Verse', kind: 'variant' },
];

/**
 * Extracts exact version & variant badges (e.g., `v1`, `v1.1`, `v1.2`, `v1.5`, `v2`, `v5`,
 * `Session Edit`, `Stem`, `OG`, `Alt`, `Demo`, `Studio Session`) from track metadata,
 * title, and filename without stripping anything from the displayed title.
 */
export function extractTrackVersionTags(track: TrackVersionInput): TrackVersionBadge[] {
  const badges: TrackVersionBadge[] = [];
  const seen = new Set<string>();

  const pushBadge = (label: string, kind: TrackVersionBadge['kind']) => {
    const clean = label.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    badges.push({ label: clean, kind });
  };

  const sources = [
    track.versionLabel ?? '',
    track.title ?? '',
    track.fileName ? track.fileName.replace(/\.[^/.]+$/, '') : '',
    track.roleLabel ?? '',
    track.trackType ?? '',
  ];

  // 1. Exact version numbers first (preserve decimals: v1, v1.1, v1.2, v1.5, v2, v5, etc.)
  const versionRegex = /(?:^|[\s([\-_.])(?:ver(?:sion)?\.?\s*|v)(\d+(?:\.\d+)?)(?=$|[\s)\]\-_.])/gi;
  for (const src of sources) {
    if (!src) continue;
    versionRegex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = versionRegex.exec(src)) !== null) {
      if (m[1]) {
        pushBadge(`v${m[1]}`, 'version');
      }
    }
  }

  // 2. Explicit metadata versionLabel if it carries a custom short descriptor not already captured
  const rawVersionLabel = (track.versionLabel ?? '').trim();
  if (rawVersionLabel && rawVersionLabel.length <= 24) {
    const normalized = rawVersionLabel.toLowerCase();
    const isGenericMain = /^(main|standard|default|regular|official|single)$/i.test(normalized);
    if (!isGenericMain && !seen.has(normalized)) {
      const matchedRule = VARIANT_RULES.find((r) => r.pattern.test(rawVersionLabel));
      if (matchedRule) {
        pushBadge(matchedRule.label, matchedRule.kind);
      } else if (!/^v\d+(?:\.\d+)?$/i.test(rawVersionLabel)) {
        pushBadge(rawVersionLabel, 'variant');
      }
    }
  }

  // 3. Variant / edit / stem / session descriptors from title, filename, roleLabel, trackType
  const combined = sources.filter(Boolean).join(' · ');
  for (const rule of VARIANT_RULES) {
    if (rule.pattern.test(combined)) {
      // Avoid adding both "Stem Edit" and plain "Stem" redundantly
      if (rule.label === 'Stem' && seen.has('stem edit')) continue;
      if (rule.label === 'Studio Session' && seen.has('session edit')) continue;
      pushBadge(rule.label, rule.kind);
    }
  }

  // 4. Fallback if status is explicitly 'session' and no session/version tag was matched yet
  if (track.status === 'session' && !badges.some((b) => b.kind === 'session')) {
    pushBadge('Session', 'session');
  }

  return badges.slice(0, 3);
}
