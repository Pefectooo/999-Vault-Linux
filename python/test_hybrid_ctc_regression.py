import ast
import sys
import unittest
from pathlib import Path

PY_DIR = Path(__file__).resolve().parent
if str(PY_DIR) not in sys.path:
    sys.path.insert(0, str(PY_DIR))

from word_aligner import load_vocab_spec, tokenize_transcript_to_ctc
from word_normalizer import build_vocab_char_set, merge_expanded_spans, normalize_display_line

# Minimal uppercase vocab mirroring facebook/wav2vec2-large-960h-lv60-self (32 tokens).
WAV2VEC2_UPPER_VOCAB = {
    "<pad>": 0,
    "<s>": 1,
    "</s>": 2,
    "<unk>": 3,
    "|": 4,
    **{ch: 5 + idx for idx, ch in enumerate("ETAONIHSRDLUMWCFGYPBVKJXQZ'")},
}


class HybridCtcTextRegressionTest(unittest.TestCase):
    def _build_stage2_tokens(self, expanded_tokens, include_ctc_text=True):
        tokens = []
        for ti, et in enumerate(expanded_tokens):
            item = {
                "index": ti,
                "text": et.spoken,
                "originalText": et.spoken,
                "isPunctuation": False,
            }
            if include_ctc_text:
                item["ctcText"] = et.spoken
            tokens.append(item)
        return tokens

    def test_run_ctc_window_sets_ctc_text_on_synth_tokens(self):
        src_path = PY_DIR / "hybrid_aligner.py"
        tree = ast.parse(src_path.read_text(encoding="utf-8"), filename=str(src_path))

        run_ctc_funcs = [
            node
            for node in ast.walk(tree)
            if isinstance(node, ast.FunctionDef) and node.name == "_run_ctc_window"
        ]
        self.assertEqual(len(run_ctc_funcs), 1, "Expected exactly one _run_ctc_window definition")
        fn = run_ctc_funcs[0]

        calls_tokenize = any(
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id == "tokenize_transcript_to_ctc"
            for node in ast.walk(fn)
        )
        self.assertTrue(calls_tokenize, "_run_ctc_window must call tokenize_transcript_to_ctc")

        token_dicts = []
        for node in ast.walk(fn):
            if not isinstance(node, ast.Dict):
                continue
            key_map = {
                k.value: v
                for k, v in zip(node.keys, node.values)
                if isinstance(k, ast.Constant) and isinstance(k.value, str)
            }
            if {"index", "text", "originalText", "isPunctuation"}.issubset(key_map):
                token_dicts.append(key_map)

        self.assertTrue(token_dicts, "Could not locate synth_lines token dict inside _run_ctc_window")
        for key_map in token_dicts:
            self.assertIn(
                "ctcText",
                key_map,
                "Stage-2 token dict must include 'ctcText' or tokenize_transcript_to_ctc silently returns [] (CTC: 0)",
            )
            val = key_map["ctcText"]
            self.assertFalse(
                isinstance(val, ast.Constant) and (val.value is None or str(val.value).strip() == ""),
                "'ctcText' value must not be None or empty",
            )

    def test_tokenize_requires_ctc_text_and_maps_uppercase_wav2vec2_vocab(self):
        vspec = load_vocab_spec(WAV2VEC2_UPPER_VOCAB)
        vchars = build_vocab_char_set(WAV2VEC2_UPPER_VOCAB)

        samples = [
            ["I'm", "not", "here", "to", "stay"],
            ["Na-na-na-na-na-na-na,", "oh,", "oh"],
            ["I'm", "not", "here", "to", "stay", "(I", "don't", "play)"],
        ]
        for display_words in samples:
            nline = normalize_display_line(display_words, vocab_chars=vchars)
            self.assertTrue(nline.expanded_tokens)

            # Without ctcText, tokenize_transcript_to_ctc returns empty lists (the old CTC: 0 bug).
            missing_line = [
                {"lineIndex": 0, "tokens": self._build_stage2_tokens(nline.expanded_tokens, include_ctc_text=False)}
            ]
            tids_empty, ranges_empty = tokenize_transcript_to_ctc(missing_line, vspec)
            self.assertEqual(tids_empty, [])
            self.assertEqual(ranges_empty, [])

            # With ctcText set, every expanded token yields valid CTC token spans and merges 1:1.
            valid_line = [
                {"lineIndex": 0, "tokens": self._build_stage2_tokens(nline.expanded_tokens, include_ctc_text=True)}
            ]
            tids, ranges = tokenize_transcript_to_ctc(valid_line, vspec)
            self.assertGreater(len(tids), 0)
            self.assertEqual(len(ranges), len(nline.expanded_tokens))
            for r in ranges:
                self.assertGreaterEqual(r["ctcStart"], 0)
                self.assertGreater(r["ctcEnd"], r["ctcStart"])
                self.assertLessEqual(r["ctcEnd"], len(tids))

            spans = [(i * 100, i * 100 + 80, 0.9) for i in range(len(nline.expanded_tokens))]
            merged = merge_expanded_spans(spans, nline.expanded_tokens, len(display_words))
            self.assertEqual(len(merged), len(display_words))
            self.assertTrue(all(sp is not None for sp in merged))

    def test_core_only_retry_gate_present_and_strict_for_mixed_adlibs(self):
        from pathlib import Path
        from word_normalizer import is_adlib_line

        # Mixed chorus + parenthetical ad-lib is eligible; pure ad-lib line is excluded.
        mixed = ["I'm", "not", "here", "to", "stay", "(I", "don't", "play)"]
        pure_adlib = ["(yeah,", "uh-huh)"]
        self.assertTrue(any("(" in w or "[" in w for w in mixed) and not is_adlib_line(mixed))
        self.assertTrue(is_adlib_line(pure_adlib))

        src = Path(__file__).with_name("hybrid_aligner.py").read_text(encoding="utf-8")
        self.assertIn("has_mixed_adlib", src)
        self.assertIn("core_only=True", src)
        self.assertIn('probe["alignmentStage"] == "whisper_dtw"', src)
        self.assertIn('c_san["ok"] and c_san["score"] > p_sanity["score"]', src)


if __name__ == "__main__":
    unittest.main()
