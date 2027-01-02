"""Pure-stdlib spoken-text normalizer for Wave 9 CTC/Whisper karaoke alignment.

Preserves a strict 1:1 mapping back to original lyric display words while
expanding Unicode whitespace/punctuation, rap slang, digits, hyphenated
compounds, and stutters for acoustic forced alignment.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from typing import Iterable, List, Optional, Sequence, Set, Tuple

_ZERO_WIDTH_RE = re.compile(r"[\u200b\u200c\u200d\u200e\u200f\ufeff\u2060]")
_UNICODE_WS_RE = re.compile(r"[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]+")
_DASH_RE = re.compile(r"[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]+")
_ELLIPSIS_RE = re.compile(r"\u2026")
_MULTI_WS_RE = re.compile(r"\s+")
_PAREN_ADLIB_RE = re.compile(r"^[\(\[\{]+(.*?)[\)\]\}]+\W*$")
_INLINE_ADLIB_RE = re.compile(r"[\(\[\{][^\)\]\}]*[\)\]\}]")
_NON_ALNUM_EDGE_RE = re.compile(r"^[^a-zA-Z0-9']+|[^a-zA-Z0-9']+$")

_SINGLE_QUOTE_MAP = str.maketrans({
    "\u2018": "'",
    "\u2019": "'",
    "\u201a": "'",
    "\u201b": "'",
    "\u2032": "'",
    "\u02bc": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u201e": '"',
    "\u201f": '"',
    "\u2033": '"',
})

# Common rap slang / clipped spellings -> spoken expansion words (lowercase ASCII)
SLANG_EXPANSIONS = {
    "finna": ("gonna",),
    "tryna": ("trying", "to"),
    "boutta": ("about", "to"),
    "gonna": ("going", "to"),
    "wanna": ("want", "to"),
    "gotta": ("got", "to"),
    "outta": ("out", "of"),
    "kinda": ("kind", "of"),
    "sorta": ("sort", "of"),
    "lotta": ("lot", "of"),
    "lemme": ("let", "me"),
    "gimme": ("give", "me"),
    "imma": ("i'm", "gonna"),
    "aima": ("i'm", "gonna"),
    "y'all": ("yall",),
    "ya'll": ("yall",),
    "ain't": ("aint",),
    "aint": ("aint",),
    "cuz": ("cause",),
    "'cause": ("cause",),
    "lil'": ("lil",),
    "n'": ("and",),
    "o'": ("of",),
    "em": ("em",),
    "'em": ("em",),
    "wit": ("with",),
    "w/": ("with",),
    "tha": ("the",),
    "da": ("the",),
    "fo'": ("for",),
    "mo'": ("more",),
    "yo": ("yo",),
    "ya": ("ya",),
    "ion": ("i", "don't"),
    "ima": ("i'm", "gonna"),
    "prolly": ("probably",),
    "sum": ("some",),
    "sum'": ("something",),
    "sumthin": ("something",),
    "nothin": ("nothing",),
    "nothin'": ("nothing",),
    "fuckin'": ("fucking",),
    "fuckin": ("fucking",),
    "runnin'": ("running",),
    "runnin": ("running",),
    "trippin'": ("tripping",),
    "trippin": ("tripping",),
    "sippin'": ("sipping",),
    "sippin": ("sipping",),
    "poppin'": ("popping",),
    "poppin": ("popping",),
    "fallin'": ("falling",),
    "fallin": ("falling",),
    "callin'": ("calling",),
    "callin": ("calling",),
    "walkin'": ("walking",),
    "walkin": ("walking",),
    "talkin'": ("talking",),
    "talkin": ("talking",),
    "lookin'": ("looking",),
    "lookin": ("looking",),
    "feelin'": ("feeling",),
    "feelin": ("feeling",),
    "thinkin'": ("thinking",),
    "thinkin": ("thinking",),
    "goin'": ("going",),
    "goin": ("going",),
    "doin'": ("doing",),
    "doin": ("doing",),
    "gettin'": ("getting",),
    "gettin": ("getting",),
    "livin'": ("living",),
    "livin": ("living",),
    "dyin'": ("dying",),
    "dyin": ("dying",),
    "cryin'": ("crying",),
    "cryin": ("crying",),
    "tryin'": ("trying",),
    "tryin": ("trying",),
    "smokin'": ("smoking",),
    "smokin": ("smoking",),
    "drinkin'": ("drinking",),
    "drinkin": ("drinking",),
    "ridin'": ("riding",),
    "ridin": ("riding",),
    "ballin'": ("balling",),
    "ballin": ("balling",),
    "stuntin'": ("stunting",),
    "stuntin": ("stunting",),
    "chillin'": ("chilling",),
    "chillin": ("chilling",),
    "killin'": ("killing",),
    "killin": ("killing",),
    "rollin'": ("rolling",),
    "rollin": ("rolling",),
    "holdin'": ("holding",),
    "holdin": ("holding",),
    "movin'": ("moving",),
    "movin": ("moving",),
    "makin'": ("making",),
    "makin": ("making",),
    "takin'": ("taking",),
    "takin": ("taking",),
    "shakin'": ("shaking",),
    "shakin": ("shaking",),
    "breakin'": ("breaking",),
    "breakin": ("breaking",),
    "tellin'": ("telling",),
    "tellin": ("telling",),
    "yellin'": ("yelling",),
    "yellin": ("yelling",),
    "swervin'": ("swerving",),
    "swervin": ("swerving",),
    "burnin'": ("burning",),
    "burnin": ("burning",),
    "turnin'": ("turning",),
    "turnin": ("turning",),
    "hurtin'": ("hurting",),
    "hurtin": ("hurting",),
    "playin'": ("playing",),
    "playin": ("playing",),
    "stayin'": ("staying",),
    "stayin": ("staying",),
    "prayin'": ("praying",),
    "prayin": ("praying",),
    "sayin'": ("saying",),
    "sayin": ("saying",),
    "comin'": ("coming",),
    "comin": ("coming",),
    "lovin'": ("loving",),
    "lovin": ("loving",),
    "givin'": ("giving",),
    "givin": ("giving",),
    "faded": ("faded",),
    "wrld": ("world",),
}

_ONES = (
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
)
_TENS = (
    "",
    "",
    "twenty",
    "thirty",
    "forty",
    "fifty",
    "sixty",
    "seventy",
    "eighty",
    "ninety",
)

# Short standalone interjections often sung as ad-libs when inside parens or echoed
_COMMON_ADLIBS = frozenset({
    "yeah", "yea", "yeh", "uh", "huh", "uh-huh", "mm", "mmm", "hmm",
    "oh", "ooh", "woah", "whoa", "ay", "ayy", "aye", "hey", "skrrt",
    "skrt", "brr", "brrt", "grr", "grrt", "pow", "bang", "bih", "bitch",
    "yeah-yeah", "uh-uh", "no", "nah", "ha", "haha", "lets go", "let's go",
    "999", "triple nine", "okay", "ok", "what", "facts", "yessir", "bow",
    "phew", "shh", "woo", "yah", "ya",
})


@dataclass
class ExpandedToken:
    """Single spoken token linked back 1:1 to a display word index."""

    spoken: str
    display_idx: int
    is_adlib: bool = False


@dataclass
class NormalizedLine:
    """1:1 display-preserving representation of a lyric line for alignment."""

    display_words: List[str]
    expanded_tokens: List[ExpandedToken] = field(default_factory=list)
    core_expanded_tokens: List[ExpandedToken] = field(default_factory=list)
    adlib_flags: List[bool] = field(default_factory=list)

    def spoken_words(self, *, core_only: bool = False) -> List[str]:
        src = self.core_expanded_tokens if core_only else self.expanded_tokens
        return [t.spoken for t in src]

    def spoken_text(self, *, core_only: bool = False) -> str:
        return " ".join(self.spoken_words(core_only=core_only))

    def has_adlibs(self) -> bool:
        return any(self.adlib_flags)


def normalize_unicode_text(text: str) -> str:
    """Strip zero-width characters, normalize spaces/quotes/dashes/ellipsis."""
    if not text:
        return ""
    out = unicodedata.normalize("NFKC", str(text))
    out = _ZERO_WIDTH_RE.sub("", out)
    out = _UNICODE_WS_RE.sub(" ", out)
    out = out.translate(_SINGLE_QUOTE_MAP)
    out = _ELLIPSIS_RE.sub("...", out)
    out = _DASH_RE.sub("-", out)
    out = _MULTI_WS_RE.sub(" ", out).strip()
    return out


def strip_inline_adlibs(text: str) -> str:
    """Remove parenthetical/bracketed ad-libs from a line for core-only alignment."""
    norm = normalize_unicode_text(text)
    cleaned = _INLINE_ADLIB_RE.sub(" ", norm)
    return _MULTI_WS_RE.sub(" ", cleaned).strip()


def expand_integer_words(n: int) -> List[str]:
    """Expand common integers into spoken English words for CTC/Whisper alignment."""
    if n < 0:
        return ["minus"] + expand_integer_words(-n)
    if n < 20:
        return [_ONES[n]]
    if n < 100:
        tens, rem = divmod(n, 10)
        if rem == 0:
            return [_TENS[tens]]
        return [_TENS[tens], _ONES[rem]]
    if n == 999:
        # Juice WRLD signature motif is almost always spoken digit-by-digit ("nine nine nine")
        return ["nine", "nine", "nine"]
    if n < 1000:
        hundreds, rem = divmod(n, 100)
        if rem == 0:
            return [_ONES[hundreds], "hundred"]
        return [_ONES[hundreds], "hundred"] + expand_integer_words(rem)
    if 1900 <= n <= 2099:
        hi, lo = divmod(n, 100)
        if lo == 0:
            return expand_integer_words(hi) + ["hundred"]
        if lo < 10:
            return expand_integer_words(hi) + ["oh", _ONES[lo]]
        return expand_integer_words(hi) + expand_integer_words(lo)
    if n < 10000:
        thousands, rem = divmod(n, 1000)
        if rem == 0:
            return [_ONES[thousands], "thousand"]
        return [_ONES[thousands], "thousand"] + expand_integer_words(rem)
    return [_ONES[int(ch)] for ch in str(n) if ch.isdigit()]


def expand_special_numeric(token: str) -> Optional[List[str]]:
    """Expand slang/numeric patterns like 24/7, 999, $50, 100%, 40s."""
    raw = token.strip()
    if not raw:
        return None
    if raw in ("24/7", "24/7,"):
        return ["twenty", "four", "seven"]
    if "/" in raw:
        parts = raw.split("/")
        if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
            return expand_integer_words(int(parts[0])) + expand_integer_words(int(parts[1]))
    if raw.startswith("$") and raw[1:].replace(",", "").isdigit():
        val = int(raw[1:].replace(",", ""))
        unit = "dollar" if val == 1 else "dollars"
        return expand_integer_words(val) + [unit]
    if raw.endswith("%") and raw[:-1].isdigit():
        return expand_integer_words(int(raw[:-1])) + ["percent"]
    m_dec = re.fullmatch(r"(\d+)s", raw.lower())
    if m_dec:
        return expand_integer_words(int(m_dec.group(1)))
    m_ord = re.fullmatch(r"(\d+)(st|nd|rd|th)", raw.lower())
    if m_ord:
        num = int(m_ord.group(1))
        suf = m_ord.group(2)
        base = expand_integer_words(num)
        if base:
            last = base[-1]
            ordinals = {
                "one": "first",
                "two": "second",
                "three": "third",
                "five": "fifth",
                "eight": "eighth",
                "nine": "ninth",
                "twelve": "twelfth",
            }
            if last in ordinals:
                base[-1] = ordinals[last]
            elif last.endswith("y"):
                base[-1] = last[:-1] + "ieth"
            else:
                base[-1] = last + suf
        return base
    if raw.isdigit():
        # Preserve single/repeated 3-digit codes like 999, 777, 444 as spoken digits
        if len(raw) == 3 and len(set(raw)) == 1:
            return [_ONES[int(ch)] for ch in raw]
        return expand_integer_words(int(raw))
    return None


def filter_to_vocab(token: str, vocab_chars: Optional[Set[str]] = None) -> str:
    """Filter a token to characters accepted by the target wav2vec2 vocab.json.

    Handles case-matching dynamically based on whether the vocab uses uppercase
    or lowercase letters.
    """
    if not token:
        return ""
    if vocab_chars is None:
        return re.sub(r"[^a-zA-Z0-9']", "", token)

    has_upper = any(ch.isalpha() and ch.isupper() for ch in vocab_chars)
    has_lower = any(ch.isalpha() and ch.islower() for ch in vocab_chars)
    candidate = token
    if has_upper and not has_lower:
        candidate = token.upper()
    elif has_lower and not has_upper:
        candidate = token.lower()

    kept = [ch for ch in candidate if ch in vocab_chars]
    return "".join(kept)


def _expand_single_word_core(raw_word: str, vocab_chars: Optional[Set[str]] = None) -> List[str]:
    """Expand one display word (without outer ad-lib brackets) into spoken tokens."""
    norm = normalize_unicode_text(raw_word)
    if not norm:
        return []

    # First check numeric patterns with original punctuation ($50, 24/7, 100%)
    stripped_edges = norm.strip(".,!?;:\"'()[]{}")
    special_num = expand_special_numeric(stripped_edges)
    if special_num:
        return [t for t in (filter_to_vocab(w, vocab_chars) for w in special_num) if t]

    # Split hyphenated compounds and stutters ("St-St-St-St—" -> ["St", "St", "St", "St"])
    # Also handles trailing hyphens on cut-off stutters.
    parts = [p for p in re.split(r"-+", stripped_edges) if p]
    if not parts:
        return []

    out: List[str] = []
    for part in parts:
        clean = _NON_ALNUM_EDGE_RE.sub("", part)
        if not clean:
            continue
        low = clean.lower()

        num_part = expand_special_numeric(clean)
        if num_part:
            for nw in num_part:
                ft = filter_to_vocab(nw, vocab_chars)
                if ft:
                    out.append(ft)
            continue

        # Check slang table (including trailing apostrophe variants like runnin')
        slang = SLANG_EXPANSIONS.get(low) or SLANG_EXPANSIONS.get(low.rstrip("'"))
        if slang:
            for sw in slang:
                ft = filter_to_vocab(sw, vocab_chars)
                if ft:
                    out.append(ft)
            continue

        # Generic clipped gerund: "-in'" -> "-ing" (e.g., floatin' -> floating)
        if len(low) >= 5 and low.endswith("in'"):
            low = low[:-1] + "g"
        elif low == "n'":
            low = "and"

        # Collapse repeated stutter-like trailing punctuation already stripped
        ft = filter_to_vocab(low, vocab_chars)
        if ft:
            out.append(ft)

    return out


def compute_adlib_flags(display_words: Sequence[str]) -> List[bool]:
    """Identify which display words belong to parenthetical/bracketed ad-libs."""
    flags: List[bool] = [False] * len(display_words)
    depth = 0
    for idx, raw in enumerate(display_words):
        norm = normalize_unicode_text(raw)
        opens = sum(norm.count(c) for c in "([{")
        closes = sum(norm.count(c) for c in ")]}")
        starts_group = norm.startswith(("(", "[", "{"))
        if depth > 0 or starts_group:
            flags[idx] = True
            depth = max(0, depth + opens - closes)
            continue
        if opens > closes:
            flags[idx] = True
            depth = opens - closes
            continue
        # Trailing punctuation-only token inside no group is never an ad-lib on its own
        m = _PAREN_ADLIB_RE.match(norm)
        if m:
            flags[idx] = True
    return flags


def is_adlib_line(display_words: Sequence[str]) -> bool:
    """True when every non-empty word in the line is tagged as an ad-lib."""
    flags = compute_adlib_flags(display_words)
    has_word = any(normalize_unicode_text(w) for w in display_words)
    return has_word and all(f for w, f in zip(display_words, flags) if normalize_unicode_text(w))


def normalize_display_line(
    display_words: Sequence[str],
    vocab_chars: Optional[Iterable[str]] = None,
) -> NormalizedLine:
    """Normalize a line's words while keeping a strict 1:1 link to display indices.

    Original display tokens are returned untouched in `NormalizedLine.display_words`.
    """
    vocab_set = set(vocab_chars) if vocab_chars is not None else None
    preserved = [str(w) for w in display_words]
    adlib_flags = compute_adlib_flags(preserved)

    expanded: List[ExpandedToken] = []
    core_expanded: List[ExpandedToken] = []

    for idx, raw in enumerate(preserved):
        is_adlib = adlib_flags[idx]
        tokens = _expand_single_word_core(raw, vocab_set)
        for tok in tokens:
            item = ExpandedToken(spoken=tok, display_idx=idx, is_adlib=is_adlib)
            expanded.append(item)
            if not is_adlib:
                core_expanded.append(item)

    return NormalizedLine(
        display_words=preserved,
        expanded_tokens=expanded,
        core_expanded_tokens=core_expanded,
        adlib_flags=adlib_flags,
    )


def merge_expanded_spans(
    expanded_spans: Sequence[Tuple[int, int, Optional[float]]],
    expanded_tokens: Sequence[ExpandedToken],
    num_display_words: int,
) -> List[Optional[Tuple[int, int, Optional[float]]]]:
    """Merge split/stutter/number-expanded token spans 1:1 onto display words.

    Each display word gets the outer envelope [min_start_ms, max_end_ms] of all
    expanded tokens that mapped to it. Confidence is the duration-weighted average
    over tokens with non-None confidence.
    """
    grouped: List[List[Tuple[int, int, Optional[float]]]] = [
        [] for _ in range(max(0, num_display_words))
    ]
    for span, tok in zip(expanded_spans, expanded_tokens):
        if 0 <= tok.display_idx < len(grouped):
            grouped[tok.display_idx].append(span)

    merged: List[Optional[Tuple[int, int, Optional[float]]]] = []
    for bucket in grouped:
        if not bucket:
            merged.append(None)
            continue
        start_ms = min(s[0] for s in bucket)
        end_ms = max(s[1] for s in bucket)
        if end_ms < start_ms:
            end_ms = start_ms
        conf_items = [(max(1, s[1] - s[0]), s[2]) for s in bucket if s[2] is not None]
        if conf_items:
            total_w = sum(w for w, _ in conf_items)
            conf: Optional[float] = round(
                sum(w * float(c) for w, c in conf_items) / total_w, 4
            )
        else:
            conf = None
        merged.append((int(start_ms), int(end_ms), conf))
    return merged


def build_vocab_char_set(vocab_dict: Optional[dict]) -> Optional[Set[str]]:
    """Extract valid non-special characters from a wav2vec2 vocab.json dict."""
    if not isinstance(vocab_dict, dict) or not vocab_dict:
        return None
    special = {"<pad>", "<s>", "</s>", "<unk>", "|", " "}
    chars: Set[str] = set()
    for key in vocab_dict.keys():
        if isinstance(key, str) and key not in special and len(key) == 1:
            chars.add(key)
    return chars if chars else None
