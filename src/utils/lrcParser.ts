import type { LyricLine, LyricSection, LyricWord, ParsedLyrics } from '../types';

const LEADING_TIMESTAMPS_REGEX = /^((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+)/;
const TIMESTAMP_GLOBAL_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const SINGLE_TIMESTAMP_REGEX = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]$/;
const WORD_TAG_REGEX = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
const OFFSET_REGEX = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const META_TAG_REGEX = /^\[(ti|ar|al|by|au|re|ve|length|tool|id):/i;
const TRAILING_WORD_TAG_REGEX = /\s*<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>\s*$/;

function parseTimeMs(minStr: string, secStr: string, fracStr?: string): number {
  const min = parseInt(minStr, 10);
  const sec = parseInt(secStr, 10);
  let ms = 0;
  if (fracStr) {
    if (fracStr.length === 1) ms = parseInt(fracStr, 10) * 100;
    else if (fracStr.length === 2) ms = parseInt(fracStr, 10) * 10;
    else ms = parseInt(fracStr.slice(0, 3), 10);
  }
  return (min * 60 + sec) * 1000 + ms;
}

function formatTimeTag(ms: number, bracket: '[' | '<' = '['): string {
  const clamped = Math.max(0, Math.round(ms));
  const min = Math.floor(clamped / 60000);
  const sec = Math.floor((clamped % 60000) / 1000);
  const centi = Math.floor((clamped % 1000) / 10);
  const close = bracket === '[' ? ']' : '>';
  return `${bracket}${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(centi).padStart(2, '0')}${close}`;
}

function cleanSingleLineText(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function parseWordSyncedBody(body: string, lineStartMs: number): {
  words: LyricWord[] | null;
  text: string;
  explicitEndMs: number | null;
} {
  let explicitEndMs: number | null = null;
  let working = body.trim();

  // Extract trailing empty word end-tag if present (e.g. `<00:12.40>`)
  const trailingWordTag = TRAILING_WORD_TAG_REGEX.exec(working);
  if (trailingWordTag) {
    explicitEndMs = parseTimeMs(
      trailingWordTag[1] ?? '0',
      trailingWordTag[2] ?? '0',
      trailingWordTag[3]
    );
    working = working.slice(0, trailingWordTag.index).trim();
  }

  WORD_TAG_REGEX.lastIndex = 0;
  const tagPositions: Array<{ index: number; end: number; ms: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = WORD_TAG_REGEX.exec(working)) !== null) {
    tagPositions.push({
      index: match.index,
      end: match.index + match[0].length,
      ms: parseTimeMs(match[1] ?? '0', match[2] ?? '0', match[3]),
    });
  }

  if (tagPositions.length === 0) {
    return { words: null, text: cleanSingleLineText(working), explicitEndMs };
  }

  const rawWords: Array<{ startMs: number; text: string }> = [];

  // Preserve any leading words appearing before the first inline <mm:ss.xx> tag on this line
  const beforeFirst = cleanSingleLineText(working.slice(0, tagPositions[0]!.index));
  if (beforeFirst) {
    for (const tok of beforeFirst.split(/\s+/).filter(Boolean)) {
      rawWords.push({ startMs: lineStartMs, text: tok });
    }
  }

  for (let i = 0; i < tagPositions.length; i++) {
    const cur = tagPositions[i]!;
    const nextIdx = i + 1 < tagPositions.length ? tagPositions[i + 1]!.index : working.length;
    const chunk = cleanSingleLineText(working.slice(cur.end, nextIdx));
    if (!chunk) continue;
    const tokens = chunk.split(/\s+/).filter(Boolean);
    for (const tok of tokens) {
      rawWords.push({ startMs: cur.ms, text: tok });
    }
  }

  if (rawWords.length === 0) {
    return { words: null, text: '', explicitEndMs };
  }

  const words: LyricWord[] = [];
  let gi = 0;
  while (gi < rawWords.length) {
    const groupStart = rawWords[gi]!.startMs;
    let gj = gi + 1;
    while (gj < rawWords.length && rawWords[gj]!.startMs === groupStart) {
      gj++;
    }
    const nextGroupStart = gj < rawWords.length ? rawWords[gj]!.startMs : undefined;
    const groupEnd =
      typeof nextGroupStart === 'number' && nextGroupStart > groupStart
        ? nextGroupStart
        : explicitEndMs && explicitEndMs > groupStart
          ? explicitEndMs
          : groupStart + Math.max(420, (gj - gi) * 320);

    const groupSlice = rawWords.slice(gi, gj);
    if (groupSlice.length === 1) {
      words.push({ text: groupSlice[0]!.text, startMs: groupStart, endMs: groupEnd });
    } else {
      const weights = groupSlice.map((tok) => {
        const cleanLen = Math.max(1, tok.text.replace(/[^\p{L}\p{N}]/gu, '').length);
        const punct = /[,;:.!?…—–]$/.test(tok.text) ? 1.2 : 0;
        return cleanLen + punct;
      });
      const totalW = weights.reduce((a, b) => a + b, 0) || groupSlice.length;
      const span = Math.max(40 * groupSlice.length, groupEnd - groupStart);
      let cursor = groupStart;
      for (let k = 0; k < groupSlice.length; k++) {
        const wStart = Math.round(cursor);
        const share = (weights[k] ?? 1) / totalW;
        const wEnd =
          k === groupSlice.length - 1
            ? Math.max(wStart + 40, Math.round(groupEnd))
            : Math.min(Math.round(groupEnd), Math.max(wStart + 40, Math.round(cursor + span * share)));
        words.push({ text: groupSlice[k]!.text, startMs: wStart, endMs: wEnd });
        cursor = wEnd;
      }
    }
    gi = gj;
  }

  return {
    words,
    text: words.map((w) => w.text).join(' '),
    explicitEndMs,
  };
}

function normalizeWordToken(token: string): string {
  return token.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
}

/**
 * Reconciles word-level arrays against original line text when upstream payloads
 * shift the opening word(s) of line N+1 onto the end of line N's words[].
 * Preserves the original rich line text while moving the stolen LyricWord token(s)
 * back to the start of line N+1 with accurate timestamps.
 */
function reconcileWordsWithLineText(lines: LyricLine[]): LyricLine[] {
  for (let i = 0; i < lines.length - 1; i++) {
    const cur = lines[i]!;
    const nxt = lines[i + 1]!;
    if (!cur.words || cur.words.length === 0 || !nxt.words || nxt.words.length === 0) continue;

    // Direction 1: Opening word(s) of line N+1 leaked onto the end of line N's words[]
    const nextTextTokens = stripParentheticalAdlibs(nxt.text).split(/\s+/).filter(Boolean);
    const nextTextFirstNorm = normalizeWordToken(nextTextTokens[0] ?? '');
    if (nextTextFirstNorm) {
      while (cur.words.length > 1) {
        const last = cur.words[cur.words.length - 1]!;
        const lastNorm = normalizeWordToken(last.text);
        const nextWordFirstNorm = normalizeWordToken(nxt.words[0]?.text ?? '');
        if (lastNorm && lastNorm === nextTextFirstNorm && lastNorm !== nextWordFirstNorm) {
          const moved = cur.words.pop()!;
          nxt.words.unshift(moved);
          nxt.startMs = Math.min(nxt.startMs, moved.startMs);
          cur.endMs = Math.min(cur.endMs, moved.startMs);
        } else {
          break;
        }
      }
    }

    // Direction 2: Trailing word(s) of line N leaked onto the start of line N+1's words[]
    const curTextTokens = stripParentheticalAdlibs(cur.text).split(/\s+/).filter(Boolean);
    const curTextLastNorm = normalizeWordToken(curTextTokens[curTextTokens.length - 1] ?? '');
    if (curTextLastNorm && nextTextFirstNorm) {
      while (nxt.words.length > 1) {
        const curWordLastNorm = normalizeWordToken(cur.words[cur.words.length - 1]?.text ?? '');
        const nextWordFirst = nxt.words[0]!;
        const nextWordFirstNorm = normalizeWordToken(nextWordFirst.text);
        const nextWordSecondNorm = normalizeWordToken(nxt.words[1]?.text ?? '');
        if (
          nextWordFirstNorm === curTextLastNorm &&
          curWordLastNorm !== curTextLastNorm &&
          nextWordSecondNorm === nextTextFirstNorm
        ) {
          const moved = nxt.words.shift()!;
          cur.words.push(moved);
          nxt.startMs = nxt.words[0]!.startMs;
          cur.endMs = Math.min(nxt.startMs, Math.max(cur.endMs, moved.endMs));
        } else {
          break;
        }
      }
    }
  }
  return lines;
}

const DANGLING_TRAILER_REGEX =
  /^(?:it|me|him|her|them|us|you|up|out|off|on|in|down|back|away|over|now|too|though|again|here|there|yeah|aye|uh|oh|woah|ya|yuh)[.,!?…]*$/i;

/**
 * Guard against upstream cross-line word leakage in BOTH directions:
 * 1) Drops duplicate trailing/leading words at line boundaries.
 * 2) Repairs shifted opening words (line N+1 opener stuck on end of line N).
 * 3) Repairs shifted trailing words (line N final word leaked onto start of line N+1,
 *    e.g. "Least somebody gon' take it, hate to waste" / "it Wasted, GTA love...").
 */
function guardCrossLineBleed(lines: LyricLine[]): LyricLine[] {
  // Determine whether this lyric sheet consistently capitalizes line openers
  let nonEmptyCount = 0;
  let capitalizedStartCount = 0;
  for (const line of lines) {
    const trimmed = line.text.trim();
    if (!trimmed) continue;
    nonEmptyCount++;
    if (/^["'(“‘[]*[A-Z]/.test(trimmed)) capitalizedStartCount++;
  }
  const songCapitalizesLines = nonEmptyCount >= 2 && capitalizedStartCount / nonEmptyCount >= 0.6;

  for (let i = 0; i < lines.length - 1; i++) {
    const cur = lines[i]!;
    const nxt = lines[i + 1]!;

    // Handle line-synced (no word array) spillover when the song capitalizes line starts
    if ((!cur.words || cur.words.length === 0) && (!nxt.words || nxt.words.length === 0)) {
      const curTokens = cur.text.trim().split(/\s+/).filter(Boolean);
      const nxtTokens = nxt.text.trim().split(/\s+/).filter(Boolean);
      if (curTokens.length >= 2 && nxtTokens.length >= 2) {
        const prevLast = curTokens[curTokens.length - 1]!;
        const first = nxtTokens[0]!;
        const second = nxtTokens[1]!;
        const curStartedUpper = /^["'(“‘[]*[A-Z]/.test(curTokens[0]!);
        const secondIsTitleCase = /^["'(“‘[]*[A-Z][a-z]/.test(second);
        if (
          (songCapitalizesLines || DANGLING_TRAILER_REGEX.test(first)) &&
          curStartedUpper &&
          !/[.!?,;:—–]$/.test(prevLast) &&
          /^[a-z][a-z''-]*[.,!?…]*$/.test(first) &&
          secondIsTitleCase
        ) {
          curTokens.push(nxtTokens.shift()!);
          cur.text = curTokens.join(' ');
          nxt.text = nxtTokens.join(' ');
        }
      }
      continue;
    }

    if (!cur.words || cur.words.length < 1) continue;

    const nextFirstWord = normalizeWordToken(
      nxt.words?.[0]?.text ?? nxt.text.trim().split(/\s+/)[0] ?? ''
    );

    if (nextFirstWord) {
      while (cur.words.length > 1) {
        const last = cur.words[cur.words.length - 1]!;
        const lastClean = normalizeWordToken(last.text);
        if (last.startMs >= nxt.startMs - 60 && lastClean === nextFirstWord) {
          cur.words.pop();
          cur.text = cur.words.map((w) => w.text).join(' ');
        } else {
          break;
        }
      }
    }

    // Drop duplicate leading word on line N+1 if it echoes line N's last word immediately
    if (nxt.words && nxt.words.length >= 2 && cur.words.length >= 1) {
      const prevLast = cur.words[cur.words.length - 1]!;
      const nextFirst = nxt.words[0]!;
      if (
        normalizeWordToken(prevLast.text) &&
        normalizeWordToken(prevLast.text) === normalizeWordToken(nextFirst.text) &&
        nextFirst.startMs <= prevLast.endMs + 80
      ) {
        nxt.words.shift();
        nxt.text = nxt.words.map((w) => w.text).join(' ');
        nxt.startMs = nxt.words[0]!.startMs;
      }
    }

    // Direction 1: Detect shifted opening word moved onto end of previous line in cached .LRC
    if (cur.words.length >= 2 && nxt.words && nxt.words.length >= 1) {
      const nextFirst = nxt.words[0]!;
      const prev = cur.words[cur.words.length - 2]!;
      const last = cur.words[cur.words.length - 1]!;
      const looksLikeShiftedOpener =
        /^[a-z]/.test(nextFirst.text) &&
        /^[A-Z0-9."'(]/.test(last.text) &&
        !/[.!?,;:]$/.test(last.text) &&
        ((last.endMs >= nxt.startMs - 40 && Math.abs(nextFirst.startMs - last.endMs) <= 180) ||
          (last.startMs - prev.endMs >= 350 && nextFirst.startMs - last.endMs <= 120));

      if (looksLikeShiftedOpener) {
        cur.words.pop();
        nxt.words.unshift(last);
        cur.text = cur.words.map((w) => w.text).join(' ');
        nxt.text = nxt.words.map((w) => w.text).join(' ');
        nxt.startMs = Math.min(nxt.startMs, last.startMs);
        cur.endMs = Math.min(cur.endMs, last.startMs);
      }
    }

    // Direction 2: Detect trailing word of line N leaked onto the start of line N+1
    // e.g. Line N: "Least somebody gon' take it, hate to waste"
    //      Line N+1: "it Wasted, GTA love, bitches wasted"
    if (cur.words.length >= 2 && nxt.words && nxt.words.length >= 2) {
      const curFirst = cur.words[0]!;
      const prevLast = cur.words[cur.words.length - 1]!;
      const nextFirst = nxt.words[0]!;
      const nextSecond = nxt.words[1]!;

      const curStartedUpper = /^["'(“‘[]*[A-Z]/.test(curFirst.text);
      const nextFirstLower = /^[a-z][a-z''-]*[.,!?…]*$/.test(nextFirst.text);
      const nextSecondTitleCase = /^["'(“‘[]*[A-Z][a-z]/.test(nextSecond.text);
      const nextSecondUpperAny = /^["'(“‘[]*[A-Z]/.test(nextSecond.text);
      const gapPrevToFirst = nextFirst.startMs - prevLast.endMs;
      const gapFirstToSecond = nextSecond.startMs - nextFirst.endMs;

      const strongCaseSignal =
        (songCapitalizesLines || curStartedUpper) &&
        nextFirstLower &&
        nextSecondTitleCase &&
        !/[.!?—–]$/.test(prevLast.text);

      const timingOrPunctSignal =
        /[.!?…]$/.test(nextFirst.text) ||
        (gapPrevToFirst <= 450 && (gapFirstToSecond >= 120 || nextSecond.startMs - nextFirst.startMs >= 280)) ||
        (DANGLING_TRAILER_REGEX.test(nextFirst.text) && gapPrevToFirst <= 800);

      const looksLikeShiftedTrailer =
        (strongCaseSignal && (timingOrPunctSignal || gapPrevToFirst <= 650)) ||
        (nextFirstLower &&
          nextSecondUpperAny &&
          !/[.!?,;:—–]$/.test(prevLast.text) &&
          gapPrevToFirst <= 180 &&
          gapFirstToSecond >= 240);

      if (looksLikeShiftedTrailer) {
        const moved = nxt.words.shift()!;
        cur.words.push(moved);
        cur.text = cur.words.map((w) => w.text).join(' ');
        nxt.text = nxt.words.map((w) => w.text).join(' ');
        nxt.startMs = nxt.words[0]!.startMs;
        cur.endMs = Math.min(nxt.startMs, Math.max(cur.endMs, moved.endMs));
      }
    }

    // Clamp every word's endMs strictly to its own line boundary
    cur.words = cur.words.map((w) => ({
      ...w,
      startMs: Math.min(w.startMs, cur.endMs),
      endMs: Math.max(Math.min(w.startMs, cur.endMs), Math.min(w.endMs, cur.endMs)),
    }));
  }

  // Clamp last line words cleanly
  const lastLine = lines[lines.length - 1];
  if (lastLine?.words) {
    lastLine.words = lastLine.words.map((w) => ({
      ...w,
      endMs: Math.max(w.startMs, Math.min(w.endMs, lastLine.endMs)),
    }));
  }

  return lines;
}

export function parseLrc(raw: string, source: ParsedLyrics['source'] = 'sidecar'): ParsedLyrics {
  const rawLines = raw.split(/\r?\n/);
  let offsetMs = 0;
  let anyWordSynced = false;
  const timedLines: Array<{
    startMs: number;
    explicitEndMs: number | null;
    text: string;
    words: LyricWord[] | null;
  }> = [];
  const plainFallback: string[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = OFFSET_REGEX.exec(trimmed);
    if (offsetMatch) {
      offsetMs = parseInt(offsetMatch[1] ?? '0', 10) || 0;
      continue;
    }

    if (META_TAG_REGEX.test(trimmed)) {
      continue;
    }

    const leadMatch = LEADING_TIMESTAMPS_REGEX.exec(trimmed);
    if (!leadMatch) {
      plainFallback.push(cleanSingleLineText(trimmed));
      continue;
    }

    const leadBlock = leadMatch[1] ?? '';
    const leadTimestamps: number[] = [];
    TIMESTAMP_GLOBAL_REGEX.lastIndex = 0;
    let tsMatch: RegExpExecArray | null;
    while ((tsMatch = TIMESTAMP_GLOBAL_REGEX.exec(leadBlock)) !== null) {
      leadTimestamps.push(parseTimeMs(tsMatch[1] ?? '0', tsMatch[2] ?? '0', tsMatch[3]));
    }

    const remainder = trimmed.slice(leadBlock.length);

    // Split embedded [mm:ss.xx] tags inside a single line so line N+1 never bleeds into line N
    const segments: Array<{ timestamps: number[]; body: string; explicitEndMs: number | null }> = [];
    const tokens = remainder.split(/(\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])/);

    let activeTimestamps = leadTimestamps;
    let currentBody = '';
    for (let i = 0; i < tokens.length; i++) {
      const part = tokens[i] ?? '';
      const embeddedTs = SINGLE_TIMESTAMP_REGEX.exec(part);
      if (embeddedTs) {
        const tagMs = parseTimeMs(embeddedTs[1] ?? '0', embeddedTs[2] ?? '0', embeddedTs[3]);
        const nextText = (tokens[i + 1] ?? '').trim();
        if (!nextText && i + 1 >= tokens.length - 1) {
          // Trailing empty timestamp marks explicit end of current line
          segments.push({ timestamps: activeTimestamps, body: currentBody, explicitEndMs: tagMs });
          currentBody = '';
          activeTimestamps = [];
        } else {
          if (activeTimestamps.length > 0) {
            segments.push({ timestamps: activeTimestamps, body: currentBody, explicitEndMs: tagMs });
          }
          activeTimestamps = [tagMs];
          currentBody = '';
        }
      } else {
        currentBody += part;
      }
    }
    if (activeTimestamps.length > 0) {
      segments.push({ timestamps: activeTimestamps, body: currentBody, explicitEndMs: null });
    }

    for (const seg of segments) {
      for (const ts of seg.timestamps) {
        const parsedBody = parseWordSyncedBody(seg.body, ts);
        if (parsedBody.words && parsedBody.words.length > 0) {
          anyWordSynced = true;
        }
        timedLines.push({
          startMs: ts,
          explicitEndMs: parsedBody.explicitEndMs ?? seg.explicitEndMs,
          text: parsedBody.text,
          words: parsedBody.words,
        });
      }
    }
  }

  if (timedLines.length === 0) {
    const plain = plainFallback.join('\n');
    return {
      synced: false,
      wordSynced: false,
      offsetMs,
      lines: plainFallback.map((text, index) => ({
        index,
        text,
        startMs: index * 3000,
        endMs: (index + 1) * 3000,
        words: null,
      })),
      sections: [],
      plain,
      rawLrc: raw,
      source,
    };
  }

  timedLines.sort((a, b) => a.startMs - b.startMs);

  const lines: LyricLine[] = timedLines.map((tl, idx) => {
    const nextStart = timedLines[idx + 1]?.startMs;
    let endMs = nextStart && nextStart > tl.startMs ? nextStart : tl.startMs + 4500;
    if (tl.explicitEndMs && tl.explicitEndMs > tl.startMs) {
      endMs = nextStart && nextStart > tl.startMs ? Math.min(tl.explicitEndMs, nextStart) : tl.explicitEndMs;
    }

    const words = tl.words
      ? tl.words.map((w, wi) => {
          const nextWordStart = wi < tl.words!.length - 1 ? tl.words![wi + 1]!.startMs : undefined;
          const isLastWord = wi === tl.words!.length - 1;
          const rawEnd =
            typeof nextWordStart === 'number' && nextWordStart > w.startMs
              ? Math.min(nextWordStart, endMs)
              : isLastWord
                ? tl.explicitEndMs && tl.explicitEndMs > w.startMs
                  ? Math.min(tl.explicitEndMs, endMs)
                  : Math.min(endMs, Math.max(w.endMs, w.startMs + 120))
                : Math.min(endMs, Math.max(w.endMs, w.startMs + 40));
          return {
            text: w.text,
            startMs: w.startMs,
            endMs: Math.max(w.startMs, rawEnd),
          };
        })
      : null;

    return {
      index: idx,
      text: tl.text,
      startMs: tl.startMs,
      endMs,
      words,
    };
  });

  const guarded = guardCrossLineBleed(lines);

  return {
    synced: true,
    wordSynced: anyWordSynced,
    offsetMs,
    lines: guarded,
    sections: [],
    plain: guarded.map((l) => l.text).join('\n'),
    rawLrc: raw,
    source,
  };
}

export interface JuiceWrldLyricsPayload {
  synced?: boolean;
  wordSynced?: boolean;
  updatedAt?: string;
  sections?: LyricSection[];
  lines?: Array<{
    index?: number;
    text: string;
    startMs?: number | null;
    endMs?: number | null;
    section?: string | null;
    words?: Array<{ text?: string; word?: string; startMs: number; endMs?: number }> | null;
  }>;
  plain?: string;
}

export function parseJuiceWrldLyrics(payload: JuiceWrldLyricsPayload): ParsedLyrics {
  const rawInput = payload.lines ?? [];
  const hasTiming = Boolean(payload.synced) && rawInput.some((l) => typeof l.startMs === 'number');
  let wordSynced = Boolean(payload.wordSynced);

  // Split any multi-line payloads strictly on /\r?\n/ so words never bleed across lines
  const expanded: Array<{
    text: string;
    startMs: number;
    endMs: number;
    section: string | null;
    words: LyricWord[] | null;
  }> = [];

  for (let idx = 0; idx < rawInput.length; idx++) {
    const l = rawInput[idx]!;
    const startMs = typeof l.startMs === 'number' ? l.startMs : idx * 3000;
    const nextStart = rawInput[idx + 1]?.startMs;
    const endMs =
      typeof l.endMs === 'number' && l.endMs > startMs
        ? l.endMs
        : typeof nextStart === 'number' && nextStart > startMs
          ? nextStart
          : startMs + 4000;

    const textParts = (l.text ?? '').split(/\r?\n/).map((p) => p.trim()).filter(Boolean);
    if (textParts.length <= 1) {
      let words: LyricWord[] | null = null;
      if (Array.isArray(l.words) && l.words.length > 0) {
        wordSynced = true;
        const cleaned = l.words
          .map((w, wi) => {
            const rawText = cleanSingleLineText(w.text ?? w.word ?? '');
            const wStart = w.startMs;
            const wEnd =
              typeof w.endMs === 'number' && w.endMs > wStart
                ? w.endMs
                : l.words![wi + 1]?.startMs ?? Math.max(wStart + 220, endMs);
            return { text: rawText, startMs: wStart, endMs: wEnd };
          })
          .filter((w) => w.text.length > 0);
        if (cleaned.length > 0) words = cleaned;
      }

      expanded.push({
        text: cleanSingleLineText(textParts[0] ?? l.text ?? ''),
        startMs,
        endMs,
        section: l.section ?? null,
        words,
      });
    } else {
      const partDur = Math.max(250, (endMs - startMs) / textParts.length);
      for (let pi = 0; pi < textParts.length; pi++) {
        const pStart = Math.round(startMs + pi * partDur);
        const pEnd = pi === textParts.length - 1 ? endMs : Math.round(startMs + (pi + 1) * partDur);
        expanded.push({
          text: cleanSingleLineText(textParts[pi]!),
          startMs: pStart,
          endMs: pEnd,
          section: pi === 0 ? (l.section ?? null) : null,
          words: null,
        });
      }
    }
  }

  const lines: LyricLine[] = expanded.map((item, idx) => ({
    index: idx,
    text: item.text,
    startMs: item.startMs,
    endMs: item.endMs,
    section: item.section,
    words: item.words,
  }));

  const reconciled = reconcileWordsWithLineText(lines);
  const guarded = guardCrossLineBleed(reconciled);
  const plain = payload.plain ?? guarded.map((l) => l.text).join('\n');
  const parsed: ParsedLyrics = {
    synced: hasTiming,
    wordSynced,
    offsetMs: 0,
    lines: guarded,
    sections: payload.sections ?? [],
    plain,
    source: 'juicewrld',
    updatedAt: payload.updatedAt,
  };
  parsed.rawLrc = serializeLrc(parsed);
  return parsed;
}

export function serializeLrc(
  lyrics: ParsedLyrics,
  meta?: { title?: string; artist?: string; album?: string }
): string {
  const out: string[] = [];
  if (meta?.title) out.push(`[ti:${meta.title}]`);
  if (meta?.artist) out.push(`[ar:${meta.artist}]`);
  if (meta?.album) out.push(`[al:${meta.album}]`);
  if (lyrics.offsetMs !== 0) out.push(`[offset:${lyrics.offsetMs}]`);
  if (out.length > 0) out.push('');

  for (let i = 0; i < lyrics.lines.length; i++) {
    const line = lyrics.lines[i]!;
    const nextLine = lyrics.lines[i + 1];
    if (lyrics.wordSynced && line.words && line.words.length > 0) {
      const wordStr = line.words.map((w) => `${formatTimeTag(w.startMs, '<')}${w.text}`).join(' ');
      const lastWordEnd = line.words[line.words.length - 1]!.endMs;
      const shouldAppendEndTag =
        nextLine &&
        lastWordEnd > line.startMs &&
        nextLine.startMs - lastWordEnd >= 500;
      const tailTag = shouldAppendEndTag ? ` ${formatTimeTag(lastWordEnd, '<')}` : '';
      out.push(`${formatTimeTag(line.startMs, '[')}${wordStr}${tailTag}`);
    } else {
      out.push(`${formatTimeTag(line.startMs, '[')}${cleanSingleLineText(line.text)}`);
    }
  }
  return `${out.join('\n')}\n`;
}

export interface ActiveLyricState {
  lineIndex: number;
  lineProgress: number;
  wordIndex: number;
  wordProgress: number;
}

function stripParentheticalAdlibs(text: string): string {
  return text.replace(/\s*\([^)]*\)/g, '').replace(/\s{2,}/g, ' ').trim();
}

export function synthesizeWordTimings(line: LyricLine, hideAdlibs = false): LyricWord[] {
  if (line.words && line.words.length > 0) {
    const cleaned = line.words
      .map((w) => {
        const base = cleanSingleLineText(w.text);
        return { ...w, text: hideAdlibs ? stripParentheticalAdlibs(base) : base };
      })
      .filter((w) => w.text.length > 0);
    if (cleaned.length > 0) return cleaned;
    return line.words.map((w) => ({ ...w, text: cleanSingleLineText(w.text) })).filter((w) => w.text.length > 0);
  }

  const baseText = cleanSingleLineText(line.text);
  const rawText = hideAdlibs ? stripParentheticalAdlibs(baseText) || baseText : baseText;
  const tokens = rawText
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return [];

  const totalDur = Math.max(200, line.endMs - line.startMs);
  const weights = tokens.map((tok) => {
    const cleanLen = Math.max(1, tok.replace(/[^\p{L}\p{N}]/gu, '').length);
    const punctPause = /[,;:.!?…]$/.test(tok) ? 0.55 : 0;
    return cleanLen + punctPause;
  });
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || tokens.length;

  let cursorMs = line.startMs;
  return tokens.map((text, idx) => {
    const share = (weights[idx] ?? 1) / totalWeight;
    const wordDur = idx === tokens.length - 1 ? line.endMs - cursorMs : totalDur * share;
    const startMs = cursorMs;
    const endMs = Math.max(startMs + 40, startMs + wordDur);
    cursorMs = endMs;
    return { text, startMs, endMs };
  });
}

export function findActiveLyricState(lines: LyricLine[], currentTimeMs: number): ActiveLyricState {
  const n = lines.length;
  if (n === 0) {
    return { lineIndex: -1, lineProgress: 0, wordIndex: -1, wordProgress: 0 };
  }
  const first = lines[0]!;
  if (currentTimeMs < first.startMs) {
    return { lineIndex: -1, lineProgress: 0, wordIndex: -1, wordProgress: 0 };
  }

  // O(log N) binary search for greatest index with startMs <= currentTimeMs
  let lo = 0;
  let hi = n - 1;
  let activeIdx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const item = lines[mid]!;
    if (item.startMs <= currentTimeMs) {
      activeIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const line = lines[activeIdx]!;
  const duration = Math.max(200, line.endMs - line.startMs);
  const lineProgress = Math.max(0, Math.min(1, (currentTimeMs - line.startMs) / duration));

  const words = line.words && line.words.length > 0 ? line.words : synthesizeWordTimings(line);
  let wordIndex = -1;
  let wordProgress = 0;

  if (words.length > 0) {
    for (let wi = 0; wi < words.length; wi++) {
      const w = words[wi]!;
      if (currentTimeMs >= w.startMs) {
        wordIndex = wi;
        const wDur = Math.max(40, w.endMs - w.startMs);
        wordProgress = Math.max(0, Math.min(1, (currentTimeMs - w.startMs) / wDur));
      } else {
        break;
      }
    }
    if (wordIndex === -1) {
      wordIndex = 0;
      wordProgress = 0;
    }
  }

  return { lineIndex: activeIdx, lineProgress, wordIndex, wordProgress };
}
