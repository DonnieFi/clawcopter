from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

from offline_blind_compare import BlindCompareError, compare_pair  # noqa: E402


def write_png(path: Path, pixels: np.ndarray) -> Path:
    Image.fromarray(pixels.astype(np.uint8), mode="RGB").save(path, format="PNG")
    return path


def scene(width: int = 320, height: int = 240) -> np.ndarray:
    yy, xx = np.mgrid[0:height, 0:width]
    pixels = np.empty((height, width, 3), dtype=np.int16)
    pixels[:, :, 0] = (30 + (xx * 40) // max(1, width)) % 256
    pixels[:, :, 1] = (50 + (yy * 60) // max(1, height)) % 256
    pixels[:, :, 2] = 80
    return pixels


class OfflineBlindCompareTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.root = Path(self.tempdir.name)

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def test_negative_identical_pair_is_unchanged(self) -> None:
        before = write_png(self.root / "01.png", scene())
        after = write_png(self.root / "02.png", scene())
        report = compare_pair(before, after)
        self.assertEqual(report["verdict"], "unchanged")
        self.assertEqual(report["changedPixels"], 0)
        self.assertEqual(report["regions"], [])
        self.assertEqual(report["inputs"]["before"]["sha256"], report["inputs"]["after"]["sha256"])

    def test_negative_isolated_noise_pixel_is_ignored(self) -> None:
        before_pixels = scene()
        after_pixels = before_pixels.copy()
        after_pixels[17, 23] = (255, 255, 255)
        before = write_png(self.root / "01.png", before_pixels)
        after = write_png(self.root / "02.png", after_pixels)
        report = compare_pair(before, after)
        self.assertEqual(report["verdict"], "unchanged")
        self.assertEqual(report["changedPixels"], 1)
        self.assertEqual(report["regions"], [])

    def test_positive_localizes_injected_change_without_truth_input(self) -> None:
        before_pixels = scene()
        after_pixels = before_pixels.copy()
        left, top, right, bottom = 72, 54, 148, 121
        after_pixels[top:bottom, left:right] = (20, 170, 95)
        before = write_png(self.root / "01.png", before_pixels)
        after = write_png(self.root / "02.png", after_pixels)
        report = compare_pair(before, after)
        self.assertEqual(report["verdict"], "changed")
        self.assertEqual(len(report["regions"]), 1)
        region = report["regions"][0]
        self.assertEqual(region["x"], left)
        self.assertEqual(region["y"], top)
        self.assertEqual(region["width"], right - left)
        self.assertEqual(region["height"], bottom - top)
        self.assertEqual(region["changedPixels"], (right - left) * (bottom - top))

    def test_localizes_multiple_separated_regions_and_sorts_by_area(self) -> None:
        before_pixels = scene()
        after_pixels = before_pixels.copy()
        after_pixels[20:40, 30:70] = (220, 30, 30)  # 800 px
        after_pixels[150:210, 220:300] = (30, 30, 220)  # 4800 px
        before = write_png(self.root / "01.png", before_pixels)
        after = write_png(self.root / "02.png", after_pixels)
        report = compare_pair(before, after)
        self.assertEqual(report["verdict"], "changed")
        self.assertEqual(len(report["regions"]), 2)
        self.assertEqual(report["regions"][0]["changedPixels"], 4800)
        self.assertEqual(report["regions"][1]["changedPixels"], 800)
        self.assertEqual(report["regions"][0]["label"], "region-1")
        self.assertEqual(report["regions"][1]["label"], "region-2")

    def test_labels_evidence_boundary_and_makes_no_ai_or_proof_claim(self) -> None:
        before = write_png(self.root / "01.png", scene())
        after = write_png(self.root / "02.png", scene())
        report = compare_pair(before, after)
        self.assertFalse(report["verifiedProof"])
        self.assertFalse(report["aiUsed"])
        self.assertEqual(report["evidenceScope"], "rehearsal-pixel-comparison")
        self.assertIn("Not verified proof", report["disclaimer"])
        self.assertNotIn("gift", json.dumps(report).lower())

    def test_dimension_mismatch_fails_closed(self) -> None:
        before = write_png(self.root / "01.png", scene(320, 240))
        after = write_png(self.root / "02.png", scene(300, 240))
        with self.assertRaises(BlindCompareError):
            compare_pair(before, after)

    def test_cli_emits_json_and_annotated_png(self) -> None:
        before_pixels = scene()
        after_pixels = before_pixels.copy()
        after_pixels[50:120, 70:150] = (20, 170, 95)
        before = write_png(self.root / "01.png", before_pixels)
        after = write_png(self.root / "02.png", after_pixels)
        annotated = self.root / "annotated.png"
        completed = subprocess.run(
            [
                sys.executable,
                str(ROOT / "tools" / "offline_blind_compare.py"),
                "--before",
                str(before),
                "--after",
                str(after),
                "--annotated-out",
                str(annotated),
            ],
            check=True,
            capture_output=True,
            text=True,
        )
        report = json.loads(completed.stdout)
        self.assertEqual(report["verdict"], "changed")
        self.assertEqual(report["regions"][0]["x"], 70)
        self.assertEqual(report["regions"][0]["y"], 50)
        self.assertTrue(annotated.is_file())
        with Image.open(annotated) as image:
            self.assertEqual(image.size, (320, 240))


if __name__ == "__main__":
    unittest.main()
