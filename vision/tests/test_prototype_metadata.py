from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))

import compare_provider as provider  # noqa: E402
import run_photographic_prototype as prototype  # noqa: E402


class ModelVersionTagTests(unittest.TestCase):
    def _config(self, model: str) -> provider.PhotographicConfig:
        return provider.PhotographicConfig(
            endpoint="http://127.0.0.1:11434",
            host="127.0.0.1",
            port=11434,
            model=model,
            timeout=5.0,
        )

    def _run(self, model: str, entries: list[dict]) -> tuple[str | None, dict | None]:
        def fake_get(config, path):
            if path == "/api/version":
                return {"version": "0.0.1"}
            return {"models": entries}

        original = prototype._get_local_json
        prototype._get_local_json = fake_get
        try:
            return prototype._model_version(self._config(model))
        finally:
            prototype._get_local_json = original

    def test_wrong_tag_digest_is_not_used_as_fallback(self) -> None:
        entries = [
            {"name": "vision:other", "digest": "sha256:wrong", "size": 1},
            {"name": "vision:latest", "digest": "sha256:latest", "size": 2},
        ]
        version, selected = self._run("vision:configured", entries)
        self.assertEqual(version, "0.0.1")
        self.assertIsNone(selected)

    def test_exact_tag_and_implicit_latest_match(self) -> None:
        entries = [
            {"name": "vision:other", "digest": "sha256:other"},
            {"name": "vision:latest", "digest": "sha256:latest"},
            {"name": "vision:configured", "digest": "sha256:configured"},
        ]
        _, selected = self._run("vision:configured", entries)
        self.assertEqual(selected["digest"], "sha256:configured")
        _, untagged = self._run("vision", entries)
        self.assertEqual(untagged["digest"], "sha256:latest")


if __name__ == "__main__":
    unittest.main()
