from __future__ import annotations

import hashlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))
sys.path.insert(0, str(ROOT / "tests"))

import compare_provider as provider  # noqa: E402
import run_development_photos as devtool  # noqa: E402
from test_photographic_provider import (  # noqa: E402
    StubVisionServer,
    make_png,
    ollama_response,
)


class DevelopmentPhotoToolTests(unittest.TestCase):
    ENV_KEYS = (
        provider.PHOTOGRAPHIC_ENDPOINT_ENV,
        provider.PHOTOGRAPHIC_MODEL_ENV,
        provider.PHOTOGRAPHIC_TIMEOUT_ENV,
    )

    def setUp(self) -> None:
        temp_parent = "/tmp" if Path("/tmp").is_dir() else str(Path.home())
        self.temp = tempfile.TemporaryDirectory(dir=temp_parent)
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.saved_env = {key: os.environ.pop(key, None) for key in self.ENV_KEYS}
        self.addCleanup(self.restore_env)
        self.before = make_png(self.root / "dev-first.png", (20, 90, 30))
        self.after = make_png(self.root / "dev-second.png", (220, 20, 20))

    def restore_env(self) -> None:
        for key, value in self.saved_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value

    def configure(self, server: StubVisionServer) -> None:
        os.environ[provider.PHOTOGRAPHIC_ENDPOINT_ENV] = server.url
        os.environ[provider.PHOTOGRAPHIC_MODEL_ENV] = "stub-vision"
        os.environ[provider.PHOTOGRAPHIC_TIMEOUT_ENV] = "5"

    def test_requires_explicit_development_authorization(self) -> None:
        out = self.root / "verification.json"
        with self.assertRaises(devtool.DevelopmentPhotoError):
            devtool.run(
                before=self.before,
                after=self.after,
                out=out,
                authorize_development_processing=False,
            )
        self.assertFalse(out.exists())

    def test_records_trace_and_never_rewrites_model_output(self) -> None:
        calls = []
        server = StubVisionServer(
            lambda path, body: (
                calls.append((path, body))
                or ollama_response(
                    {
                        "verdict": "changed",
                        "summary": "A visible arrangement difference is present.",
                    }
                )
            )
        )
        self.addCleanup(server.close)
        self.configure(server)
        out = self.root / "dev-trace.json"
        result = devtool.run(
            before=self.before,
            after=self.after,
            out=out,
            authorize_development_processing=True,
            human_verdict="changed",
            human_notes="Synthetic tool smoke test only.",
        )
        self.assertEqual(len(calls), 1)
        self.assertEqual(result["verdict"], "changed")
        document = json.loads(out.read_text(encoding="utf-8"))
        self.assertEqual(
            document["schema"], "clawcopter.development-photo-verification.v1"
        )
        self.assertIs(document["developmentOnly"], True)
        self.assertIs(document["photographicAcceptance"], False)
        self.assertIs(document["blindAcceptance"], False)
        self.assertIs(document["sealedInput"], False)
        self.assertEqual(document["modelOutput"]["verdict"], "changed")
        self.assertIs(document["modelOutput"]["photographic"], True)
        self.assertEqual(
            document["modelOutput"]["observationClass"], "recorded-photo"
        )
        self.assertIsNone(document["humanComparison"])
        self.assertEqual(
            document["inputs"]["before"]["sha256"],
            hashlib.sha256(self.before.read_bytes()).hexdigest(),
        )
        self.assertEqual(
            document["inputs"]["after"]["sha256"],
            hashlib.sha256(self.after.read_bytes()).hexdigest(),
        )
        human_path = out.with_name(out.stem + "-human.json")
        human = json.loads(human_path.read_text(encoding="utf-8"))
        self.assertEqual(human["humanVerdict"], "changed")
        self.assertEqual(
            human["modelResultSha256"],
            result["modelResultSha256"],
        )
        self.assertEqual(
            hashlib.sha256(out.read_bytes()).hexdigest(),
            result["modelResultSha256"],
        )

    def test_refuses_existing_output_and_answer_bearing_metadata(self) -> None:
        server = StubVisionServer(
            lambda path, body: ollama_response(
                {"verdict": "changed", "summary": "A visible difference is present."}
            )
        )
        self.addCleanup(server.close)
        self.configure(server)
        out = self.root / "existing.json"
        out.write_text("keep", encoding="utf-8")
        with self.assertRaises(devtool.DevelopmentPhotoError):
            devtool.run(
                before=self.before,
                after=self.after,
                out=out,
                authorize_development_processing=True,
            )
        self.assertEqual(out.read_text(encoding="utf-8"), "keep")

        keyed = make_png(
            self.root / "keyed.png",
            (1, 2, 3),
            {"AnswerKey": "changed"},
        )
        with self.assertRaises(provider.AnswerBearingInputError):
            devtool.run(
                before=keyed,
                after=self.after,
                out=self.root / "fresh.json",
                authorize_development_processing=True,
            )

    def test_refuses_output_inside_repository(self) -> None:
        server = StubVisionServer(
            lambda path, body: ollama_response(
                {"verdict": "changed", "summary": "A visible difference is present."}
            )
        )
        self.addCleanup(server.close)
        self.configure(server)
        with self.assertRaises(devtool.DevelopmentPhotoError):
            devtool.run(
                before=self.before,
                after=self.after,
                out=ROOT / "development-trace.json",
                authorize_development_processing=True,
            )

    def test_human_comparison_can_be_recorded_after_output_without_inference(self) -> None:
        server = StubVisionServer(
            lambda path, body: ollama_response(
                {"verdict": "unchanged", "summary": "No visible difference."}
            )
        )
        self.addCleanup(server.close)
        self.configure(server)
        out = self.root / "post-human.json"
        devtool.run(
            before=self.before,
            after=self.after,
            out=out,
            authorize_development_processing=True,
        )
        before_calls = len(server.requests)
        human = devtool.record_human_comparison(
            out,
            human_verdict="unchanged",
            human_notes="Checked after seeing the recorded trace.",
        )
        self.assertEqual(len(server.requests), before_calls)
        self.assertEqual(human["humanComparison"]["humanVerdict"], "unchanged")
        self.assertEqual(
            human["modelResultSha256"],
            hashlib.sha256(out.read_bytes()).hexdigest(),
        )

    def test_output_is_private_and_refuses_symlink_targets(self) -> None:
        server = StubVisionServer(
            lambda path, body: ollama_response(
                {"verdict": "unchanged", "summary": "No visible difference."}
            )
        )
        self.addCleanup(server.close)
        self.configure(server)
        out = self.root / "private" / "nested" / "trace.json"
        devtool.run(
            before=self.before,
            after=self.after,
            out=out,
            authorize_development_processing=True,
        )
        self.assertEqual(out.stat().st_mode & 0o777, 0o600)
        self.assertEqual(out.parent.stat().st_mode & 0o777, 0o700)

        symlink_out = self.root / "symlink-trace.json"
        symlink_out.symlink_to(self.root / "victim.json")
        with self.assertRaises(devtool.DevelopmentPhotoError):
            devtool.run(
                before=self.before,
                after=self.after,
                out=symlink_out,
                authorize_development_processing=True,
            )
        self.assertFalse((self.root / "victim.json").exists())

        victim = self.root / "victim-human.json"
        victim.write_text("keep", encoding="utf-8")
        human_path = out.with_name(out.stem + "-human.json")
        human_path.symlink_to(victim)
        with self.assertRaises(devtool.DevelopmentPhotoError):
            devtool.record_human_comparison(
                out, human_verdict="unchanged", human_notes="Checked."
            )
        self.assertEqual(victim.read_text(encoding="utf-8"), "keep")

    def test_human_output_derives_from_resolved_validated_trace_parent(self) -> None:
        server = StubVisionServer(
            lambda path, body: ollama_response(
                {"verdict": "unchanged", "summary": "No visible difference."}
            )
        )
        self.addCleanup(server.close)
        self.configure(server)
        real_out = self.root / "real" / "trace.json"
        devtool.run(
            before=self.before,
            after=self.after,
            out=real_out,
            authorize_development_processing=True,
        )
        link = self.root / "link-trace.json"
        link.symlink_to(real_out)
        result = devtool.record_human_comparison(
            link, human_verdict="unchanged", human_notes="Resolved parent."
        )
        self.assertEqual(
            Path(result["humanOut"]),
            real_out.with_name(real_out.stem + "-human.json"),
        )
        self.assertTrue(Path(result["humanOut"]).is_file())


if __name__ == "__main__":
    unittest.main()
