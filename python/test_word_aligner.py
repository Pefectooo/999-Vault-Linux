import math
import os
import subprocess
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import word_aligner as wa  # noqa: E402


class TestWordAlignerCore(unittest.TestCase):
    def test_load_vocab_spec_mms_and_pipe_vocabs(self):
        mms_vocab = {
            "<blank>": 0,
            "<pad>": 1,
            "</s>": 2,
            "<unk>": 3,
            "a": 4,
            "b": 5,
            "l": 6,
            "o": 7,
            "'": 8,
        }
        spec = wa.load_vocab_spec(mms_vocab)
        self.assertEqual(spec["blank_id"], 0)
        self.assertEqual(spec["unk_id"], 3)
        self.assertIsNone(spec["word_sep_id"])
        self.assertEqual(spec["char_to_id"]["b"], 5)
        self.assertEqual(spec["char_to_id"]["'"], 8)

        pipe_vocab = {"<pad>": 0, "|": 4, "*": 3, "a": 5, "b": 6}
        spec2 = wa.load_vocab_spec(pipe_vocab)
        self.assertEqual(spec2["blank_id"], 0)
        self.assertEqual(spec2["word_sep_id"], 4)
        self.assertEqual(spec2["unk_id"], 3)

    def test_frame_duration_and_near_silence_norm_guard(self):
        # 16000 samples (1000ms) across 50 frames => 20.0ms/frame
        self.assertAlmostEqual(wa.compute_frame_duration_ms(16000, 50, 16000), 20.0, places=4)
        # Near silence must never produce NaN or Inf
        silent = [1e-8] * 320
        normed = wa.normalize_waveform_16k(silent, do_normalize=True)
        self.assertTrue(all(v == 0.0 and math.isfinite(v) for v in normed))
        # Active signal normalizes to ~0 mean and ~1 std
        wave = [math.sin(i * 0.2) for i in range(640)]
        nw = wa.normalize_waveform_16k(wave, do_normalize=True)
        mean = sum(nw) / len(nw)
        std = math.sqrt(sum((x - mean) ** 2 for x in nw) / len(nw))
        self.assertAlmostEqual(mean, 0.0, places=5)
        self.assertAlmostEqual(std, 1.0, places=4)

    def test_viterbi_repeated_chars_and_blank_mms_vocab(self):
        vocab = {"<blank>": 0, "b": 1, "o": 2, "l": 3, "i": 4, "r": 5, "s": 6}
        spec = wa.load_vocab_spec(vocab)
        lines = [
            {
                "lineIndex": 0,
                "lrcStartMs": 1000,
                "lrcEndMs": 1600,
                "tokens": [
                    {"index": 0, "originalText": "bool", "ctcText": "bool", "isPunctuation": False},
                    {"index": 1, "originalText": "bribs", "ctcText": "bribs", "isPunctuation": False},
                ],
            }
        ]
        token_ids, word_ranges = wa.tokenize_transcript_to_ctc(lines, spec)
        # Construct peaked emission sequence forcing mandatory blank between repeated 'o','o'
        seq = [0, 1, 0, 2, 0, 2, 3, 0, 1, 5, 4, 1, 6, 0]
        T = len(seq)
        V = 7
        log_probs = []
        for target in seq:
            row = [-8.0] * V
            row[target] = -0.05
            log_probs.append(row)

        res = wa.ctc_viterbi_align_float32(
            log_probs, token_ids, blank_id=0, word_ranges=word_ranges, frame_duration_ms=20.0, window_start_ms=1000
        )
        self.assertFalse(res["overflow"])
        self.assertEqual(len(res["words"]), 2)
        self.assertEqual(res["words"][0]["text"], "bool")
        self.assertEqual(res["words"][1]["text"], "bribs")
        self.assertGreater(res["words"][0]["confidence"], 0.9)
        self.assertLessEqual(res["words"][0]["endMs"], res["words"][1]["startMs"])
        self.assertGreaterEqual(res["words"][0]["startMs"], 1000.0)

    def test_viterbi_with_word_separator_pipe(self):
        vocab = {"<pad>": 0, "|": 1, "a": 2, "b": 3}
        spec = wa.load_vocab_spec(vocab)
        lines = [
            {
                "lineIndex": 0,
                "lrcStartMs": 0,
                "lrcEndMs": 400,
                "tokens": [
                    {"index": 0, "originalText": "a", "ctcText": "a", "isPunctuation": False},
                    {"index": 1, "originalText": "b", "ctcText": "b", "isPunctuation": False},
                ],
            }
        ]
        token_ids, word_ranges = wa.tokenize_transcript_to_ctc(lines, spec)
        self.assertEqual(token_ids, [2, 1, 3])
        seq = [0, 2, 1, 3, 0]
        log_probs = [[(-0.05 if c == target else -7.0) for c in range(4)] for target in seq]
        res = wa.ctc_viterbi_align_float32(log_probs, token_ids, 0, word_ranges, 20.0, 0)
        self.assertFalse(res["overflow"])
        self.assertEqual([w["text"] for w in res["words"]], ["a", "b"])
        self.assertLess(res["words"][0]["startMs"], res["words"][1]["startMs"])

    def test_token_overflow_guard(self):
        # 4 tokens with repeated chars require > 3 frames => overflow=True
        token_ids = [1, 1, 1, 1]
        log_probs = [[-1.0, -1.0]] * 3
        res = wa.ctc_viterbi_align_float32(
            log_probs,
            token_ids,
            blank_id=0,
            word_ranges=[{"lineIndex": 0, "wordIndex": 0, "text": "aaaa", "ctcStart": 0, "ctcEnd": 4}],
            frame_duration_ms=20.0,
        )
        self.assertTrue(res["overflow"])
        self.assertEqual(res["words"], [])

    def test_gap_aware_windows_priority_and_context_exclusion(self):
        lines = [
            {"lineIndex": 0, "lrcStartMs": 1000, "lrcEndMs": 3000, "skipped": False, "tokens": []},
            {"lineIndex": 1, "lrcStartMs": 3200, "lrcEndMs": 5500, "skipped": False, "tokens": []},
            # >6s gap forces split into new window!
            {"lineIndex": 2, "lrcStartMs": 13000, "lrcEndMs": 16000, "skipped": False, "tokens": []},
            {"lineIndex": 3, "lrcStartMs": 16500, "lrcEndMs": 18500, "skipped": False, "tokens": []},
        ]
        wins = wa.build_gap_aware_windows(lines, mode="balanced", priority_ms=14000, total_duration_ms=25000)
        self.assertEqual(len(wins), 2)
        # Window containing priority_ms=14000 MUST come first
        self.assertEqual(wins[0]["coreLineIndices"], [2, 3])
        self.assertEqual(wins[1]["coreLineIndices"], [0, 1])

        # Context line exclusion test when gap <= 3.0s
        dense_lines = [
            {"lineIndex": i, "lrcStartMs": i * 8000, "lrcEndMs": i * 8000 + 6000, "skipped": False, "tokens": []}
            for i in range(6)
        ]
        dwins = wa.build_gap_aware_windows(dense_lines, mode="precision", total_duration_ms=60000)
        self.assertGreaterEqual(len(dwins), 2)
        # Every vocal line owned strictly once across all coreLineIndices
        all_core = []
        for w in dwins:
            all_core.extend(w["coreLineIndices"])
        self.assertEqual(sorted(all_core), [0, 1, 2, 3, 4, 5])
        # Verify rightContextLine is excluded by extract_core_line_results
        first_win = dwins[0]
        self.assertIsNotNone(first_win["rightContextLine"])
        fake_aligned = [
            {"lineIndex": int(ln["lineIndex"]), "words": []} for ln in first_win["allLines"]
        ]
        core_only = wa.extract_core_line_results(first_win, fake_aligned)
        self.assertEqual([ln["lineIndex"] for ln in core_only], first_win["coreLineIndices"])

    def test_stdin_eof_exits_cleanly(self):
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "word_aligner.py")
        proc = subprocess.Popen(
            [sys.executable, "-u", script, "--watchdog-test"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        assert proc.stdout is not None and proc.stdin is not None
        ready_line = proc.stdout.readline().strip()
        self.assertIn('"type":"ready"', ready_line)
        proc.stdin.write("ping\n")
        proc.stdin.flush()
        pong_line = proc.stdout.readline().strip()
        self.assertIn('"type":"pong"', pong_line)
        proc.stdin.close()
        exit_code = proc.wait(timeout=4)
        self.assertEqual(exit_code, 0)

    def test_normalize_ctc_token_text_slang_and_adlibs(self):
        self.assertEqual(wa.normalize_ctc_token_text("Gotta"), "gotta")
        self.assertEqual(wa.normalize_ctc_token_text("I'd"), "i'd")
        self.assertEqual(wa.normalize_ctc_token_text("can\u2019t"), "can't")
        self.assertEqual(wa.normalize_ctc_token_text("fuckin'"), "fuckin")
        self.assertEqual(wa.normalize_ctc_token_text("Fightin'"), "fightin")
        self.assertEqual(wa.normalize_ctc_token_text("(Oh)"), "oh")
        self.assertEqual(wa.normalize_ctc_token_text("girl,"), "girl")
        self.assertEqual(wa.normalize_ctc_token_text("now?"), "now")
        self.assertEqual(wa.normalize_ctc_token_text("..."), "")

    def test_clamp_line_pre_roll_drift_raw_vocals(self):
        # Observed Line 9: `Posted` spans 28429-29210 over lrcStartMs 29020 (591ms early)
        clamped = wa.clamp_line_pre_roll_drift(
            28429.0, 29210.0, 29020.0, is_raw_vocals=True
        )
        self.assertEqual(clamped, 28900.0)
        # Full-mix path stays untouched (no aggressive clamp on beat-bleed lines)
        self.assertEqual(
            wa.clamp_line_pre_roll_drift(28429.0, 29210.0, 29020.0, is_raw_vocals=False),
            28429.0,
        )
        # Small natural early entry (200ms before lrcStartMs) stays untouched
        self.assertEqual(
            wa.clamp_line_pre_roll_drift(28820.0, 29210.0, 29020.0, is_raw_vocals=True),
            28820.0,
        )


if __name__ == "__main__":
    unittest.main()
