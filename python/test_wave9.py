"""Unit tests for Wave 9 normalizer, sanity gates, drift rescue, CLI audit & invariants."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PYTHON_DIR = Path(__file__).resolve().parent
if str(PYTHON_DIR) not in sys.path:
    sys.path.insert(0, str(PYTHON_DIR))

import acoustic_dsp  # noqa: E402
import audit_word_sync  # noqa: E402
import hybrid_aligner  # noqa: E402
import word_normalizer  # noqa: E402


class TestWordNormalizer(unittest.TestCase):
    def test_unicode_quotes_dashes_and_whitespace(self) -> None:
        raw = "Don\u2019t\u2005stop\u2014runnin\u2019\u200b..."
        cleaned = word_normalizer.normalize_unicode_text(raw)
        self.assertEqual(cleaned, "Don't stop-runnin'...")

    def test_slang_digits_and_display_preservation(self) -> None:
        display = ["Imma", "rep", "999", "24/7", "tryna", "win"]
        norm = word_normalizer.normalize_display_line(display)
        self.assertEqual(norm.display_words, display)
        spoken = " ".join(norm.spoken_words())
        self.assertIn("nine", spoken)
        self.assertIn("twenty", spoken)
        self.assertIn("seven", spoken)
        self.assertIn("trying", spoken)
        self.assertIn("gonna", spoken)

    def test_stutter_expansion_and_outer_span_merge(self) -> None:
        display = ["St-St-St-St—", "stay"]
        norm = word_normalizer.normalize_display_line(display)
        self.assertEqual(norm.display_words, display)
        # Ensure all expanded tokens for word 0 map back to display_idx 0
        w0_tokens = [t for t in norm.expanded_tokens if t.display_idx == 0]
        self.assertGreaterEqual(len(w0_tokens), 2)
        fake_spans = [
            (1000 + i * 100, 1080 + i * 100, 0.5)
            for i in range(len(norm.expanded_tokens))
        ]
        merged = word_normalizer.merge_expanded_spans(
            fake_spans, norm.expanded_tokens, len(display)
        )
        self.assertEqual(len(merged), 2)
        self.assertIsNotNone(merged[0])
        self.assertEqual(merged[0][0], 1000)
        self.assertEqual(merged[0][1], 1080 + (len(w0_tokens) - 1) * 100)

    def test_adlib_tagging_and_core_only_tokens(self) -> None:
        display = ["I", "keep", "drifting", "(yeah,", "uh)"]
        norm = word_normalizer.normalize_display_line(display)
        self.assertEqual(norm.adlib_flags, [False, False, False, True, True])
        self.assertTrue(norm.has_adlibs())
        self.assertEqual(norm.spoken_words(core_only=True), ["i", "keep", "drifting"])
        self.assertFalse(word_normalizer.is_adlib_line(display))
        self.assertTrue(word_normalizer.is_adlib_line(["(yeah,", "skrrt)"]))

    def test_dynamic_vocab_char_filtering(self) -> None:
        vocab = word_normalizer.build_vocab_char_set(
            {"<pad>": 0, "|": 1, "a": 2, "b": 3, "c": 4, "'": 5}
        )
        self.assertEqual(vocab, {"a", "b", "c", "'"})
        filtered = word_normalizer.filter_to_vocab("abxz'c!", vocab)
        self.assertEqual(filtered, "ab'c")


class TestAcousticSanityAndConfidence(unittest.TestCase):
    def test_sanity_gates_flag_collapsed_crushed_and_edge_clamped(self) -> None:
        collapsed = {
            "startMs": 1000,
            "endMs": 1180,
            "text": "I still see your shadows in my room",
            "words": [
                {"text": "I", "startMs": 1000, "endMs": 1020, "confidence": 0.1},
                {"text": "shadows", "startMs": 1020, "endMs": 1060, "confidence": 0.1},
                {"text": "moving", "startMs": 1060, "endMs": 1090, "confidence": 0.1},
            ],
        }
        res = acoustic_dsp.audit_line_sanity(
            collapsed, window_start_ms=1000, window_end_ms=1200
        )
        self.assertFalse(res["ok"])
        self.assertTrue(res["collapsed"])
        self.assertGreaterEqual(res["crushed_words"], 2)
        self.assertTrue(res["edge_clamped"])

    def test_energy_syllable_fallback_never_sets_confidence(self) -> None:
        words = acoustic_dsp.distribute_words_energy_syllable(
            ["I", "remember", "everything,", "bro"],
            2000,
            4000,
        )
        self.assertEqual(len(words), 4)
        for w in words:
            self.assertIsNone(w["confidence"])
            self.assertEqual(w["source"], "energy_syllable_fallback")
        # Multi-syllable word gets longer duration than single-letter word
        self.assertGreater(words[1]["endMs"] - words[1]["startMs"], words[0]["endMs"] - words[0]["startMs"])

    def test_merge_stage1_stage2_zero_confidence_leak_on_fallback(self) -> None:
        # Both empty or collapsed stage1 & empty stage2 -> must fallback with confidence=None
        res = hybrid_aligner.merge_stage1_and_stage2_line(
            line_index=3,
            lrc_start_ms=10000,
            lrc_end_ms=13000,
            stage1_words=[],
            stage2_words=[],
            display_words=["I", "feel", "so", "lost", "tonight"],
            text="I feel so lost tonight",
        )
        self.assertIn(res["alignmentStage"], ("fallback_linear", "energy_syllable_fallback"))
        self.assertIsNone(res.get("confidence"))
        for w in res["words"]:
            self.assertIsNone(w.get("confidence"))
            self.assertIsNone(w.get("whisperProb"))

    def test_two_pass_global_offset_invariance_and_outlier_detection(self) -> None:
        # All normal lines shifted consistently by +1800ms -> zero false outliers
        lines = []
        for i in range(8):
            lrc_s = i * 4000
            al_s = lrc_s + 1800
            lines.append({
                "lineIndex": i,
                "lrcStartMs": lrc_s,
                "lrcEndMs": lrc_s + 3000,
                "startMs": al_s,
                "endMs": al_s + 2600,
                "confidence": 0.85,
                "alignmentStage": "whisper_ctc_refined",
                "words": [
                    {"text": "word", "startMs": al_s, "endMs": al_s + 1200, "confidence": 0.85},
                    {"text": "next", "startMs": al_s + 1300, "endMs": al_s + 2600, "confidence": 0.85},
                ],
            })
        clean_report = acoustic_dsp.detect_drift_outliers(lines)
        self.assertAlmostEqual(clean_report["global_offset_ms"], 1800.0, places=0)
        self.assertEqual(clean_report["outliers"], [])

        # Inject a single outlier island displaced by an extra +2500ms
        lines[4]["startMs"] += 2500
        lines[4]["endMs"] += 2500
        lines[4]["words"][0]["startMs"] += 2500
        lines[4]["words"][0]["endMs"] += 2500
        lines[4]["words"][1]["startMs"] += 2500
        lines[4]["words"][1]["endMs"] += 2500
        outlier_report = acoustic_dsp.detect_drift_outliers(lines)
        indices = [o["index"] for o in outlier_report["outliers"]]
        self.assertIn(4, indices)

    def test_enforce_monotonic_non_overlap(self) -> None:
        lines = [
            {
                "startMs": 1000,
                "endMs": 2200,
                "words": [
                    {"text": "a", "startMs": 1000, "endMs": 1800},
                    {"text": "b", "startMs": 1500, "endMs": 2200},
                ],
            },
            {
                "startMs": 2000,
                "endMs": 3200,
                "words": [
                    {"text": "c", "startMs": 2000, "endMs": 2600},
                    {"text": "d", "startMs": 2500, "endMs": 3200},
                ],
            },
        ]
        acoustic_dsp.enforce_monotonic_non_overlap(lines)
        self.assertGreaterEqual(lines[1]["startMs"], lines[0]["endMs"])
        self.assertGreaterEqual(lines[0]["words"][1]["startMs"], lines[0]["words"][0]["endMs"])
        self.assertGreaterEqual(lines[1]["words"][1]["startMs"], lines[1]["words"][0]["endMs"])


class TestAuditCliAndWave81Invariants(unittest.TestCase):
    def test_audit_cli_reports_wave9_and_pre_wave9_counts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            cache_dir = Path(tmp)
            # 1 Wave 9 healthy cache
            (cache_dir / "track1.abc.whisper_v3_hybrid.json").write_text(
                json.dumps({
                    "trackId": "track1",
                    "alignmentEngine": "whisper_v3_hybrid",
                    "alignmentAudioSource": "raw_vocals",
                    "pipelineVersion": "wave9",
                    "lines": [
                        {
                            "startMs": 1000,
                            "endMs": 3000,
                            "text": "I feel alive tonight",
                            "alignmentStage": "whisper_ctc_refined",
                            "confidence": 0.8,
                            "words": [
                                {"text": "I", "startMs": 1000, "endMs": 1400, "confidence": 0.8},
                                {"text": "feel", "startMs": 1400, "endMs": 1900, "confidence": 0.8},
                                {"text": "alive", "startMs": 1900, "endMs": 2500, "confidence": 0.8},
                                {"text": "tonight", "startMs": 2500, "endMs": 3000, "confidence": 0.8},
                            ],
                        }
                    ],
                }),
                encoding="utf-8",
            )
            # 1 pre-Wave 9 cache with collapsed line + leaked fallback confidence
            (cache_dir / "track2.def.whisper_v3_hybrid.json").write_text(
                json.dumps({
                    "trackId": "track2",
                    "alignmentEngine": "whisper_v3_hybrid",
                    "alignmentAudioSource": "full_mix",
                    "lines": [
                        {
                            "startMs": 2000,
                            "endMs": 2150,
                            "text": "All these girls are the same",
                            "alignmentStage": "fallback_linear",
                            "confidence": 0.72,
                            "words": [
                                {"text": "All", "startMs": 2000, "endMs": 2030, "confidence": 0.72},
                                {"text": "these", "startMs": 2030, "endMs": 2060, "confidence": 0.72},
                                {"text": "girls", "startMs": 2060, "endMs": 2150, "confidence": 0.72},
                            ],
                        }
                    ],
                }),
                encoding="utf-8",
            )
            # Ignored backup/temp files
            (cache_dir / "track2.def.whisper_v3_hybrid.prev.json").write_text("{}", encoding="utf-8")
            (cache_dir / ".track2.tmp.123.json").write_text("{}", encoding="utf-8")

            proc = subprocess.run(
                [sys.executable, str(PYTHON_DIR / "audit_word_sync.py"), "--cache-dir", str(cache_dir), "--top", "10"],
                capture_output=True,
                text=True,
                check=True,
            )
            self.assertIn("Up-to-date (Wave 9): 1 | Outdated (pre-Wave 9): 1", proc.stdout)
            self.assertIn("track2.def.whisper_v3_hybrid.json", proc.stdout)
            self.assertIn("leaked=1", proc.stdout)

            # JSON output check
            records = audit_word_sync.scan_cache_directory(cache_dir)
            self.assertEqual(len(records), 2)

    def test_wave81_rocm_and_offline_invariants(self) -> None:
        import ast

        src = (PYTHON_DIR / "hybrid_aligner.py").read_text(encoding="utf-8")
        tree = ast.parse(src)
        # Never pass fp16 kwarg to stable_whisper alignment.align (ignore docstrings/comments)
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                for kw in node.keywords:
                    if kw.arg == "fp16":
                        self.fail("Unexpected fp16= keyword argument in hybrid_aligner.py call")
        self.assertIn("def align_whisper_chunk", src)
        self.assertIn("autocast", src)
        self.assertIn("_release_gpu_memory", src)
        self.assertIn("HF_HUB_OFFLINE", src)
        self.assertIn("TRANSFORMERS_OFFLINE", src)
        self.assertIn("local_files_only=True", src)


@unittest.skipUnless(
    acoustic_dsp.HAS_NUMPY,
    "numpy not installed in container python; run in word-sync-venv",
)
class TestNumpyDspWaveforms(unittest.TestCase):
    def test_raw_vocals_tail_extension_vs_full_mix_cap(self) -> None:
        import numpy as np  # type: ignore

        sr = 16000
        # 2.5s synthetic 440Hz sung vowel from 0.2s..1.4s followed by silence
        t = np.arange(int(sr * 2.5), dtype=np.float32) / sr
        pcm = np.zeros_like(t)
        active = (t >= 0.2) & (t <= 1.4)
        pcm[active] = 0.25 * np.sin(2.0 * np.pi * 440.0 * t[active])

        line = {
            "startMs": 320,
            "endMs": 820,
            "words": [
                {"text": "hey", "startMs": 320, "endMs": 550, "confidence": 0.9},
                {"text": "now", "startMs": 550, "endMs": 820, "confidence": 0.9},
            ],
        }
        rv_lines = [json.loads(json.dumps(line))]
        fm_lines = [json.loads(json.dumps(line))]
        rv_env = acoustic_dsp.compute_vocal_envelope_numpy(pcm, sr=sr, profile_name="raw_vocals", start_ms=0)
        rv_stats = acoustic_dsp.refine_lines_with_dsp(rv_lines, rv_env)
        fm_env = acoustic_dsp.compute_vocal_envelope_numpy(pcm, sr=sr, profile_name="full_mix", start_ms=0)
        fm_stats = acoustic_dsp.refine_lines_with_dsp(fm_lines, fm_env)

        self.assertEqual(rv_stats["dspProfile"], "raw_vocals")
        self.assertEqual(fm_stats["dspProfile"], "full_mix")
        self.assertGreater(rv_lines[0]["endMs"], line["endMs"])
        self.assertGreaterEqual(rv_lines[0]["endMs"], fm_lines[0]["endMs"])
        self.assertLessEqual(rv_lines[0]["startMs"], line["startMs"])


if __name__ == "__main__":
    unittest.main()
