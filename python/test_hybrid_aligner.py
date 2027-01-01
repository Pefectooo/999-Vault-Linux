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

    def test_align_whisper_chunk_never_passes_fp16_kwarg(self):
        import contextlib

        calls = []

        class FakeWord:
            def __init__(self, word, start, end, prob=0.9):
                self.word = word
                self.start = start
                self.end = end
                self.probability = prob

        class FakeSeg:
            def __init__(self, words):
                self.words = words

        class FakeRes:
            def __init__(self, words):
                self.segments = [FakeSeg(words)]

        class FakeModel:
            def align(self, audio, text, **kwargs):
                calls.append(dict(kwargs))
                if "fp16" in kwargs:
                    raise TypeError("Alignment.align() got an unexpected keyword argument 'fp16'")
                return FakeRes([FakeWord("hello", 0.1, 0.5)])

        class FakeTorch:
            float16 = "fp16"

            def __init__(self):
                self.autocast_calls = []

            def autocast(self, **kwargs):
                self.autocast_calls.append(kwargs)
                return contextlib.nullcontext()

        ft = FakeTorch()
        res, fp16_active = hybrid_aligner.align_whisper_chunk(
            FakeModel(), [0.0] * 160, "hello", "en", use_gpu=True, torch_mod=ft
        )
        self.assertIsNotNone(res)
        self.assertTrue(fp16_active)
        self.assertEqual(len(calls), 1)
        self.assertNotIn("fp16", calls[0])
        self.assertEqual(calls[0]["language"], "en")
        self.assertEqual(ft.autocast_calls, [{"device_type": "cuda", "dtype": "fp16"}])

    def test_align_whisper_chunk_falls_back_to_fp32_on_errors_and_nan(self):
        import contextlib

        class FakeWord:
            def __init__(self, word, start, end):
                self.word = word
                self.start = start
                self.end = end

        class FakeSeg:
            def __init__(self, words):
                self.words = words

        class FakeRes:
            def __init__(self, words):
                self.segments = [FakeSeg(words)]

        class FakeTorch:
            float16 = "fp16"

            def __init__(self):
                self.autocast_count = 0

            def autocast(self, **kwargs):
                self.autocast_count += 1
                return contextlib.nullcontext()

        for exc in (RuntimeError("hip error"), ValueError("dtype mismatch"), TypeError("bad arg")):
            state = {"attempt": 0, "floated": False}
            logs = []

            class ErrorThenOkModel:
                def float(self):
                    state["floated"] = True
                    return self

                def align(self, audio, text, **kwargs):
                    self.assert_no_fp16 = "fp16" not in kwargs
                    state["attempt"] += 1
                    if state["attempt"] == 1:
                        raise exc
                    return FakeRes([FakeWord("ok", 0.2, 0.6)])

            ft = FakeTorch()
            res, fp16_active = hybrid_aligner.align_whisper_chunk(
                ErrorThenOkModel(), [0.0] * 160, "ok", "auto", use_gpu=True, torch_mod=ft, log_err_fn=logs.append
            )
            self.assertIsNotNone(res)
            self.assertFalse(fp16_active)
            self.assertTrue(state["floated"])
            self.assertEqual(state["attempt"], 2)
            self.assertEqual(ft.autocast_count, 1)
            self.assertTrue(any("FP32" in m for m in logs))

        # NaN timestamp in FP16 triggers FP32 retry
        nan_state = {"attempt": 0, "floated": False}

        class NanThenOkModel:
            def float(self):
                nan_state["floated"] = True
                return self

            def align(self, audio, text, **kwargs):
                nan_state["attempt"] += 1
                if nan_state["attempt"] == 1:
                    return FakeRes([FakeWord("nan", math.nan, 0.4)])
                return FakeRes([FakeWord("clean", 0.1, 0.4)])

        ft_nan = FakeTorch()
        res_nan, fp16_nan = hybrid_aligner.align_whisper_chunk(
            NanThenOkModel(), [0.0] * 160, "clean", "en", use_gpu=True, torch_mod=ft_nan
        )
        self.assertIsNotNone(res_nan)
        self.assertFalse(fp16_nan)
        self.assertTrue(nan_state["floated"])
        self.assertEqual(nan_state["attempt"], 2)
        self.assertEqual(ft_nan.autocast_count, 1)

    def test_release_gpu_memory_and_traceback_cleanup_order(self):
        from unittest import mock

        events = []

        class FakeCuda:
            def is_available(self):
                return True

            def synchronize(self):
                events.append("sync")

            def empty_cache(self):
                events.append("empty_cache")

            def ipc_collect(self):
                events.append("ipc_collect")

        class FakeTorch:
            cuda = FakeCuda()

        def fake_gc():
            events.append("gc")
            return 0

        def fake_clear_frames(tb):
            events.append("clear_frames")

        try:
            raise RuntimeError("boom")
        except RuntimeError as err:
            with mock.patch.object(hybrid_aligner.traceback, "clear_frames", side_effect=fake_clear_frames):
                with mock.patch.object(hybrid_aligner.gc, "collect", side_effect=fake_gc):
                    hybrid_aligner._clear_err_traceback(err)
                    hybrid_aligner._release_gpu_memory(FakeTorch())

        self.assertEqual(events, ["clear_frames", "gc", "gc", "sync", "empty_cache", "ipc_collect"])

    def test_download_hybrid_models_forces_online_and_skips_flax_tf(self):
        import types
        from unittest import mock

        captured = {}
        emitted = []

        fake_whisper = types.ModuleType("whisper")
        fake_whisper._MODELS = {"large-v3": "https://example.invalid/large-v3.pt"}

        def fake_whisper_dl(url, root, in_memory):
            captured["whisper_offline_env"] = os.environ.get("HF_HUB_OFFLINE")
            captured["whisper_url"] = url

        fake_whisper._download = fake_whisper_dl

        fake_hf = types.ModuleType("huggingface_hub")

        def fake_snapshot_download(**kwargs):
            captured["hf_offline_env"] = os.environ.get("HF_HUB_OFFLINE")
            captured["tf_offline_env"] = os.environ.get("TRANSFORMERS_OFFLINE")
            captured["snapshot_kwargs"] = kwargs

        fake_hf.snapshot_download = fake_snapshot_download

        fake_avail = {
            "packagesReady": True,
            "missingPackages": [],
        }
        with mock.patch.object(hybrid_aligner, "detect_hybrid_availability", return_value=fake_avail):
            with mock.patch.dict(
                sys.modules,
                {"whisper": fake_whisper, "huggingface_hub": fake_hf},
            ):
                with mock.patch.dict(
                    os.environ,
                    {"HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1"},
                    clear=False,
                ):
                    rc = hybrid_aligner.download_hybrid_models(emitted.append)

        self.assertEqual(rc, 0)
        self.assertEqual(captured["whisper_offline_env"], "0")
        self.assertEqual(captured["hf_offline_env"], "0")
        self.assertEqual(captured["tf_offline_env"], "0")
        self.assertFalse(captured["snapshot_kwargs"]["local_files_only"])
        self.assertEqual(
            captured["snapshot_kwargs"]["ignore_patterns"],
            ["*.h5", "*.msgpack", "tf_model*", "flax_model*"],
        )
        self.assertEqual(emitted[-1]["type"], "download_ok")

    def test_word_aligner_offline_env_rule(self):
        import subprocess

        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "word_aligner.py")
        base_env = {
            k: v for k, v in os.environ.items() if k not in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE")
        }
        # Normal import defaults HF_HUB_OFFLINE=1
        out_normal = subprocess.check_output(
            [
                sys.executable,
                "-c",
                "import sys, os; sys.path.insert(0, sys.argv[1]); sys.argv = ['word_aligner.py', '--check-engines']; "
                "import word_aligner; print(os.environ.get('HF_HUB_OFFLINE',''), os.environ.get('TRANSFORMERS_OFFLINE',''))",
                os.path.dirname(script),
            ],
            env=base_env,
            text=True,
        ).strip()
        self.assertEqual(out_normal, "1 1")

        # --download-hybrid-models does NOT force offline env at import time
        out_dl = subprocess.check_output(
            [
                sys.executable,
                "-c",
                "import sys, os; sys.path.insert(0, sys.argv[1]); sys.argv = ['word_aligner.py', '--download-hybrid-models']; "
                "import word_aligner; print(repr(os.environ.get('HF_HUB_OFFLINE')), repr(os.environ.get('TRANSFORMERS_OFFLINE')))",
                os.path.dirname(script),
            ],
            env=base_env,
            text=True,
        ).strip()
        self.assertEqual(out_dl, "None None")


if __name__ == "__main__":
    unittest.main()
