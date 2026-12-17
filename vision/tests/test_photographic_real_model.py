from __future__ import annotations

import json
import os
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import compare_provider as provider  # noqa: E402

LABEL_EXPECTATIONS = {
    "changed-arrangement": "changed",
    "unchanged-arrangement": "unchanged",
    "unusable-view": "insufficient_evidence",
}


@unittest.skipUnless(
    os.environ.get("CLAWCOPTER_RUN_PHOTOGRAPHIC_LIVE") == "1",
    "set CLAWCOPTER_RUN_PHOTOGRAPHIC_LIVE=1 with local endpoint/model to run",
)
class LivePhotographicPrototypeTests(unittest.TestCase):
    """Env-gated real inference on generated synthetic fixtures only."""

    def setUp(self) -> None:
        if not os.environ.get(provider.PHOTOGRAPHIC_ENDPOINT_ENV) or not os.environ.get(
            provider.PHOTOGRAPHIC_MODEL_ENV
        ):
            self.skipTest(
                "live test requires CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT and "
                "CLAWCOPTER_PHOTOGRAPHIC_MODEL"
            )
        manifest_path = ROOT / "fixtures" / "simulated" / "manifest.json"
        self.manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.manifest_dir = manifest_path.parent

    def test_live_model_on_changed_unchanged_and_unusable_pairs(self) -> None:
        self.assertIs(self.manifest.get("synthetic"), True)
        for pair in self.manifest["pairs"]:
            with self.subTest(pair=pair["id"], label=pair["label"]):
                before_meta, after_meta = pair["observations"]
                before = self.manifest_dir / before_meta["path"]
                after = self.manifest_dir / after_meta["path"]
                result = provider.compare_observations(
                    before,
                    after,
                    provider=provider.PHOTOGRAPHIC_PROVIDER,
                    observation_class=pair.get(
                        "observationClass", "synthetic-development"
                    ),
                )
                self.assertIs(result["ok"], True)
                self.assertEqual(result["provider"], "photographic")
                self.assertIs(result["photographic"], False)
                self.assertEqual(result["observationClass"], "synthetic-development")
                self.assertIs(result["syntheticInput"], True)
                self.assertEqual(result["beforeSha256"], before_meta["sha256"])
                self.assertEqual(result["afterSha256"], after_meta["sha256"])
                self.assertGreater(result["inference"]["elapsedMs"], 0)
                self.assertEqual(
                    result["verdict"], LABEL_EXPECTATIONS[pair["label"]]
                )
                self.assertEqual(
                    result["abstained"],
                    pair["label"] == "unusable-view",
                )


if __name__ == "__main__":
    unittest.main()
