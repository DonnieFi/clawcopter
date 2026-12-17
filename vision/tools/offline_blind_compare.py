#!/usr/bin/env python3
"""Offline, blind comparison of two numbered PNG observations.

The tool reads only the two image paths supplied on the command line. It does
not read answer keys, manifests, directory listings, filenames or capture
metadata, and it never consults the network. Changes are localized from RGB
pixel differences alone.

Evidence boundary: this is rehearsal pixel-change localization, not verified
proof and not object or event recognition. A changed region does not establish
what changed, whether an object was added or removed, or who captured an image.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

SCHEMA = "clawcopter.offline-blind-compare.v1"
PROVIDER = "clawcopter.offline-pixel-diff.v1"
DEFAULT_PIXEL_THRESHOLD = 24
DEFAULT_MIN_REGION_FRACTION = 0.00025
MIN_REGION_FLOOR_PIXELS = 32

DISCLAIMER = (
    "Local pixel-change localization only. Not verified proof, not object or "
    "event recognition, and not evidence of who captured the images."
)


class BlindCompareError(Exception):
    """The two observations could not be compared safely."""


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _load_rgb(path: Path) -> tuple[np.ndarray, str]:
    try:
        raw_hash = _sha256(path)
    except OSError as exc:
        raise BlindCompareError(f"cannot read observation: {exc}") from exc
    try:
        with Image.open(path) as image:
            if image.format != "PNG":
                raise BlindCompareError(
                    f"observation must be a PNG, got {image.format or 'unknown'}"
                )
            rgb = image.convert("RGB")
            pixels = np.asarray(rgb, dtype=np.int16).copy()
    except BlindCompareError:
        raise
    except Exception as exc:
        raise BlindCompareError(f"cannot decode PNG observation: {exc}") from exc
    if pixels.ndim != 3 or pixels.shape[2] != 3:
        raise BlindCompareError("decoded observation is not an RGB image")
    if pixels.shape[0] < 2 or pixels.shape[1] < 2:
        raise BlindCompareError("observation dimensions are too small to compare")
    return pixels, raw_hash


def _regions(mask: np.ndarray, *, min_pixels: int) -> list[dict[str, Any]]:
    """Find 8-connected changed components at or above min_pixels."""
    remaining = set((int(y), int(x)) for y, x in np.argwhere(mask))
    regions: list[dict[str, int]] = []
    while remaining:
        seed = remaining.pop()
        stack = [seed]
        count = 0
        min_x = max_x = seed[1]
        min_y = max_y = seed[0]
        while stack:
            y, x = stack.pop()
            count += 1
            if x < min_x:
                min_x = x
            elif x > max_x:
                max_x = x
            if y < min_y:
                min_y = y
            elif y > max_y:
                max_y = y
            for dy in (-1, 0, 1):
                ny = y + dy
                for dx in (-1, 0, 1):
                    if dy == 0 and dx == 0:
                        continue
                    neighbour = (ny, x + dx)
                    if neighbour in remaining:
                        remaining.remove(neighbour)
                        stack.append(neighbour)
        if count >= min_pixels:
            regions.append(
                {
                    "x": min_x,
                    "y": min_y,
                    "width": max_x - min_x + 1,
                    "height": max_y - min_y + 1,
                    "changedPixels": count,
                }
            )
    regions.sort(key=lambda item: (-item["changedPixels"], item["y"], item["x"]))
    for index, region in enumerate(regions, start=1):
        region["label"] = f"region-{index}"
    return regions


def compare_pair(
    before_path: Path | str,
    after_path: Path | str,
    *,
    pixel_threshold: int = DEFAULT_PIXEL_THRESHOLD,
    min_region_fraction: float = DEFAULT_MIN_REGION_FRACTION,
) -> dict[str, Any]:
    """Compare two PNGs by ordered RGB pixel difference and localize changes."""
    if not 1 <= pixel_threshold <= 255:
        raise BlindCompareError("pixel threshold must be between 1 and 255")
    if not 0.0 < min_region_fraction <= 1.0:
        raise BlindCompareError("minimum region fraction must be in (0, 1]")

    before, before_hash = _load_rgb(Path(before_path))
    after, after_hash = _load_rgb(Path(after_path))
    if before.shape != after.shape:
        raise BlindCompareError(
            "observation dimensions differ: "
            f"before={before.shape[1]}x{before.shape[0]} "
            f"after={after.shape[1]}x{after.shape[0]}"
        )

    height, width = before.shape[:2]
    delta = np.abs(before - after).max(axis=2)
    mask = delta >= pixel_threshold
    changed_pixels = int(mask.sum())
    min_region_pixels = max(
        MIN_REGION_FLOOR_PIXELS,
        int(round(width * height * min_region_fraction)),
    )
    regions = _regions(mask, min_pixels=min_region_pixels)
    changed = bool(regions)

    if changed:
        noun = "region" if len(regions) == 1 else "regions"
        summary = (
            f"Localized {len(regions)} changed {noun} above the configured "
            "pixel threshold. Object identity and the direction of change are "
            "not determined."
        )
    else:
        summary = "No changed region above the configured pixel threshold."

    return {
        "schema": SCHEMA,
        "provider": PROVIDER,
        "evidenceScope": "rehearsal-pixel-comparison",
        "verifiedProof": False,
        "aiUsed": False,
        "method": "deterministic-rgb-absolute-difference",
        "disclaimer": DISCLAIMER,
        "inputs": {
            "before": {
                "sha256": before_hash,
                "width": width,
                "height": height,
            },
            "after": {
                "sha256": after_hash,
                "width": width,
                "height": height,
            },
        },
        "parameters": {
            "pixelThreshold": pixel_threshold,
            "minRegionFraction": min_region_fraction,
            "minRegionPixels": min_region_pixels,
            "minRegionFloorPixels": MIN_REGION_FLOOR_PIXELS,
            "connectivity": 8,
        },
        "verdict": "changed" if changed else "unchanged",
        "summary": summary,
        "changedPixels": changed_pixels,
        "changedFraction": changed_pixels / (width * height),
        "regions": regions,
    }


def annotate(after_path: Path | str, report: dict[str, Any], output_path: Path | str) -> None:
    """Draw the localized report boxes on a copy of the after image."""
    with Image.open(after_path) as image:
        canvas = image.convert("RGB")
    draw = ImageDraw.Draw(canvas)
    line_width = max(3, min(canvas.size) // 200)
    for region in report["regions"]:
        x = int(region["x"])
        y = int(region["y"])
        right = x + int(region["width"]) - 1
        bottom = y + int(region["height"]) - 1
        for offset in range(line_width):
            draw.rectangle(
                [x - offset, y - offset, right + offset, bottom + offset],
                outline=(255, 230, 0),
            )
        draw.text((max(0, x), max(0, y - 14)), str(region["label"]), fill=(255, 230, 0))
    destination = Path(output_path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(destination, format="PNG")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Offline blind pixel comparison of two numbered PNGs. Prints a JSON "
            "report; does not read manifests, truth data or capture metadata."
        )
    )
    parser.add_argument("--before", required=True, type=Path)
    parser.add_argument("--after", required=True, type=Path)
    parser.add_argument(
        "--pixel-threshold",
        type=int,
        default=DEFAULT_PIXEL_THRESHOLD,
        help="Maximum per-channel RGB difference treated as changed (default: 24)",
    )
    parser.add_argument(
        "--min-region-fraction",
        type=float,
        default=DEFAULT_MIN_REGION_FRACTION,
        help="Minimum region size as a fraction of image pixels (default: 0.00025)",
    )
    parser.add_argument(
        "--annotated-out",
        type=Path,
        help="Optional path for an annotated PNG of the after image",
    )
    args = parser.parse_args(argv)
    try:
        report = compare_pair(
            args.before,
            args.after,
            pixel_threshold=args.pixel_threshold,
            min_region_fraction=args.min_region_fraction,
        )
        if args.annotated_out is not None:
            annotate(args.after, report, args.annotated_out)
    except BlindCompareError as exc:
        parser.exit(2, f"offline blind compare failed: {exc}\n")
    print(json.dumps(report, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
