import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import hybrid_aligner  # noqa: E402


class TestHybridAlignerHelpers(unittest.TestCase):
    def test_detect_hybrid_availability_shape(self):
        cap = hybrid_aligner.detect_hybrid_availability()
        self.assertEqual(cap["engineId"], "whisper_v3_hybrid")
        self.assertIn("packagesReady", cap)
        self.assertIn("missingPackages", cap)
        self.assertIsInstance(cap["missingPackages"], list)
        self.assertIn("modelsReady", cap)
        self.assertIn("ready", cap)
        self.assertIn("rocmSafeInstallCommand", cap)
        self.assertIn("--no-deps", cap["rocmSafeInstallCommand"])
        self.assertNotIn("torch==", cap["rocmSafeInstallCommand"])
        self.assertNotIn("torchaudio==", cap["rocmSafeInstallCommand"])

    def test_build_hybrid_section_chunks_splits_on_gap_and_max_span(self):
        lines = [
            {"lineIndex": 0, "lrcStartMs": 1000, "lrcEndMs": 4000, "text": "bar one"},
            {"lineIndex": 1, "lrcStartMs": 4200, "lrcEndMs": 7000, "text": "bar two"},
            # Long instrumental break -> new chunk
            {"lineIndex": 2, "lrcStartMs": 16000, "lrcEndMs": 19000, "text": "hook one"},
            # Skipped non-vocal line ignored
            {"lineIndex": 3, "lrcStartMs": 19500, "lrcEndMs": 20000, "text": "[Chorus]", "skipped": True},
            {"lineIndex": 4, "lrcStartMs": 20000, "lrcEndMs": 62000, "text": "very long span"},
        ]
        chunks = hybrid_aligner.build_hybrid_section_chunks(
            lines,
            total_duration_ms=65000,
            max_chunk_ms=38000,
            gap_split_ms=5500,
            pad_ms=1200,
        )
        self.assertEqual(len(chunks), 3)
        self.assertEqual(chunks[0]["lineIndices"], [0, 1])
        self.assertEqual(chunks[0]["startMs"], 0)
        self.assertEqual(chunks[1]["lineIndices"], [2])
        self.assertEqual(chunks[2]["lineIndices"], [4])
        self.assertEqual(chunks[2]["endMs"], 63200)

    def test_normalize_hybrid_word_span_fixes_nan_negative_and_overlap(self):
        raw = [
            {"wordIndex": 0, "text": "hello", "startMs": -20.0, "endMs": math.nan, "confidence": 1.8},
            {"wordIndex": 1, "text": "world", "startMs": 10.0, "endMs": 12.0, "confidence": -0.4},
            {"wordIndex": 2, "text": "end", "startMs": 9999.0, "endMs": 12000.0, "confidence": 0.6},
        ]
        cleaned = hybrid_aligner.normalize_hybrid_word_span(raw, 100.0, 500.0, min_word_ms=25.0)
        self.assertEqual(len(cleaned), 3)
        self.assertGreaterEqual(cleaned[0]["startMs"], 100.0)
        self.assertLessEqual(cleaned[-1]["endMs"], 500.0)
        for i, w in enumerate(cleaned):
            self.assertTrue(math.isfinite(w["startMs"]))
            self.assertTrue(math.isfinite(w["endMs"]))
            self.assertGreaterEqual(w["endMs"] - w["startMs"], 25.0)
            self.assertGreaterEqual(w["confidence"], 0.0)
            self.assertLessEqual(w["confidence"], 1.0)
            if i > 0:
                self.assertGreaterEqual(w["startMs"], cleaned[i - 1]["endMs"])

    def test_should_accept_ctc_refinement_gate(self):
        s1 = [
            {"text": "I", "startMs": 1000.0, "endMs": 1150.0, "confidence": 0.8},
            {"text": "remember", "startMs": 1160.0, "endMs": 1700.0, "confidence": 0.9},
        ]
        good_s2 = [
            {"text": "I", "startMs": 1010.0, "endMs": 1140.0, "confidence": 0.42},
            {"text": "remember", "startMs": 1150.0, "endMs": 1680.0, "confidence": 0.71},
        ]
        bad_low_conf = [
            {"text": "I", "startMs": 1010.0, "endMs": 1140.0, "confidence": 0.02},
            {"text": "remember", "startMs": 1150.0, "endMs": 1680.0, "confidence": 0.05},
        ]
        bad_count = [good_s2[0]]
        bad_oob = [
            {"text": "I", "startMs": 100.0, "endMs": 1140.0, "confidence": 0.8},
            {"text": "remember", "startMs": 1150.0, "endMs": 1680.0, "confidence": 0.8},
        ]
        self.assertTrue(hybrid_aligner.should_accept_ctc_refinement(s1, good_s2, 900.0, 1900.0))
        self.assertFalse(hybrid_aligner.should_accept_ctc_refinement(s1, bad_low_conf, 900.0, 1900.0))
        self.assertFalse(hybrid_aligner.should_accept_ctc_refinement(s1, bad_count, 900.0, 1900.0))
        self.assertFalse(hybrid_aligner.should_accept_ctc_refinement(s1, bad_oob, 900.0, 1900.0))

    def test_merge_stage1_and_stage2_line_honest_stage_tags(self):
        s1 = [
            {"wordIndex": 0, "text": "Posted", "startMs": 29010.0, "endMs": 29450.0, "confidence": 0.88},
            {"wordIndex": 1, "text": "up", "startMs": 29460.0, "endMs": 29700.0, "confidence": 0.75},
        ]
        s2_good = [
            {"wordIndex": 0, "text": "Posted", "startMs": 29020.0, "endMs": 29430.0, "confidence": 0.52},
            {"wordIndex": 1, "text": "up", "startMs": 29440.0, "endMs": 29690.0, "confidence": 0.41},
        ]
        merged_ctc = hybrid_aligner.merge_stage1_and_stage2_line(
            line_index=9,
            lrc_start_ms=29020,
            lrc_end_ms=29800,
            stage1_words=s1,
            stage2_words=s2_good,
            language="en",
            is_raw_vocals=True,
        )
        self.assertEqual(merged_ctc["alignmentStage"], "whisper_ctc_refined")
        self.assertEqual(merged_ctc["lineSource"], "aligned")
        self.assertAlmostEqual(merged_ctc["words"][0]["confidence"], 0.52, places=3)
        self.assertAlmostEqual(merged_ctc["words"][0]["whisperProb"], 0.88, places=3)

        # Low-confidence CTC keeps valid Stage-1 Whisper DTW instead of fallback_linear
        s2_bad = [
            {"wordIndex": 0, "text": "Posted", "startMs": 29020.0, "endMs": 29430.0, "confidence": 0.01},
            {"wordIndex": 1, "text": "up", "startMs": 29440.0, "endMs": 29690.0, "confidence": 0.02},
        ]
        merged_dtw = hybrid_aligner.merge_stage1_and_stage2_line(
            line_index=9,
            lrc_start_ms=29020,
            lrc_end_ms=29800,
            stage1_words=s1,
            stage2_words=s2_bad,
            language="en",
            is_raw_vocals=True,
        )
        self.assertEqual(merged_dtw["alignmentStage"], "whisper_dtw")
        self.assertEqual(merged_dtw["lineSource"], "aligned_whisper")
        self.assertAlmostEqual(merged_dtw["words"][0]["whisperProb"], 0.88, places=3)

        # Both empty -> honest fallback_linear
        merged_fb = hybrid_aligner.merge_stage1_and_stage2_line(
            line_index=9,
            lrc_start_ms=29020,
            lrc_end_ms=29800,
            stage1_words=[],
            stage2_words=[],
            language="en",
            is_raw_vocals=False,
        )
        self.assertEqual(merged_fb["alignmentStage"], "fallback_linear")
        self.assertEqual(merged_fb["lineSource"], "fallback_linear")


if __name__ == "__main__":
    unittest.main()
