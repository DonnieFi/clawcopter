#!/usr/bin/env python3
"""Generate held-out synthetic Christmas-tree observation pairs.

Scenes are drawn procedurally from pixels: a tree, floor, coloured gift boxes
and optional occluders. Ground truth is written separately in manifest.json
and is never read by the Rust detector. The generator also creates a small dev
split for threshold calibration and a larger held-out split for benchmarking.
"""
from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

WIDTH = 160
HEIGHT = 120

GIFT_RGB = {
    "red": (0.78, 0.14, 0.14),
    "blue": (0.14, 0.28, 0.78),
    "yellow": (0.88, 0.78, 0.14),
    "purple": (0.52, 0.18, 0.74),
}
OCCLUDER_RGB = (0.80, 0.80, 0.80)


def rgb255(rgb: tuple[float, float, float], scale: float = 1.0) -> tuple[int, int, int]:
    return tuple(int(max(0, min(255, round(c * scale * 255)))) for c in rgb)


def make_background(rng: np.random.Generator) -> np.ndarray:
    yy = np.linspace(0.0, 1.0, HEIGHT, dtype=np.float32)[:, None]
    img = np.empty((HEIGHT, WIDTH, 3), dtype=np.float32)
    img[:, :, 0] = 0.035 + 0.015 * (1.0 - yy)
    img[:, :, 1] = 0.055 + 0.020 * (1.0 - yy)
    img[:, :, 2] = 0.10 + 0.025 * (1.0 - yy)
    # A dark floor band so gifts have a surface, not a void.
    img[104:, :, :] = np.array([0.12, 0.09, 0.07], dtype=np.float32)
    return img


def paste_mask(img: np.ndarray, mask: np.ndarray, rgb: tuple[float, float, float], shade: np.ndarray | None = None) -> None:
    if shade is not None:
        color = np.asarray(rgb, dtype=np.float32)[None, None, :] * shade[:, :, None]
    else:
        color = np.asarray(rgb, dtype=np.float32)[None, None, :]
    img[mask] = color[mask] if shade is not None else color[0, 0]


def draw_tree(img: np.ndarray) -> None:
    tree = Image.new("L", (WIDTH, HEIGHT), 0)
    d = ImageDraw.Draw(tree)
    d.polygon([(80, 6), (26, 58), (134, 58)], fill=255)
    d.polygon([(80, 28), (18, 86), (142, 86)], fill=255)
    d.polygon([(80, 52), (10, 108), (150, 108)], fill=255)
    mask = np.asarray(tree) > 0
    shade = 0.85 + 0.20 * np.linspace(0, 1, WIDTH, dtype=np.float32)[None, :]
    paste_mask(img, mask, (0.10, 0.28, 0.14), np.broadcast_to(shade, (HEIGHT, WIDTH)))
    # Trunk
    img[100:114, 75:85, :] = np.array([0.28, 0.17, 0.10], dtype=np.float32)


def random_gift_rects(count: int, rng: random.Random) -> list[tuple[int, int, int, int]]:
    rects: list[tuple[int, int, int, int]] = []
    attempts = 0
    while len(rects) < count and attempts < 500:
        attempts += 1
        w = rng.randint(18, 34)
        h = rng.randint(16, 28)
        x = rng.randint(6, WIDTH - w - 6)
        y = rng.randint(58, HEIGHT - h - 4)
        cand = (x, y, w, h)
        if any(not (x + w + 4 < rx or rx + rw + 4 < x or y + h + 4 < ry or ry + rh + 4 < y) for rx, ry, rw, rh in rects):
            continue
        rects.append(cand)
    if len(rects) < count:
        raise RuntimeError("could not place gifts")
    return rects


def draw_gift(img: np.ndarray, rect: tuple[int, int, int, int], color_name: str, rng: np.random.Generator) -> None:
    x, y, w, h = rect
    base = np.asarray(GIFT_RGB[color_name], dtype=np.float32)
    # Subtle lighting gradient, same hue direction so brightness-invariant
    # pixel matching is unaffected.
    shade = (0.88 + 0.16 * np.linspace(0, 1, w, dtype=np.float32))[None, :]
    region = img[y:y + h, x:x + w, :]
    region[:] = base[None, None, :] * shade[:, :, None]
    # 1 px darker border and a darker ribbon cross (multiplicative, same hue).
    region[0, :, :] *= 0.55
    region[-1, :, :] *= 0.55
    region[:, 0, :] *= 0.55
    region[:, -1, :] *= 0.55
    cx_l = max(1, w // 2 - 1)
    cy_t = max(1, h // 2 - 1)
    region[:, cx_l:cx_l + 2, :] *= 0.72
    region[cy_t:cy_t + 2, :, :] *= 0.72
    # A small highlight patch, still same hue.
    region[2:min(5, h - 2), 2:min(5, w - 2), :] *= 1.15


def draw_occluder(img: np.ndarray, rect: tuple[int, int, int, int], shape: str = "blanket") -> None:
    x, y, w, h = rect
    mask = Image.new("L", (WIDTH, HEIGHT), 0)
    d = ImageDraw.Draw(mask)
    if shape == "ellipse":
        d.ellipse([x, y, x + w, y + h], fill=255)
    else:
        d.rectangle([x, y, x + w, y + h], fill=255)
    m = np.asarray(mask) > 0
    shade = 0.88 + 0.14 * np.linspace(0, 1, HEIGHT, dtype=np.float32)[:, None] * np.ones((1, WIDTH), dtype=np.float32)
    paste_mask(img, m, OCCLUDER_RGB, shade)


def render_scene(
    seed: int,
    gifts: list[dict],
    occluders: list[tuple[tuple[int, int, int, int], str]],
    brightness: float = 1.0,
    blur: float = 0.0,
    noise_sigma: float = 0.015,
) -> Image.Image:
    rng = np.random.default_rng(seed)
    img = make_background(rng)
    draw_tree(img)
    for gift in gifts:
        draw_gift(img, gift["bbox"], gift["class"], rng)
    for rect, shape in occluders:
        draw_occluder(img, rect, shape)
    # Pixel-level sensor noise.
    noise = rng.normal(0.0, noise_sigma, size=img.shape).astype(np.float32)
    img = np.clip(img + noise, 0.0, 1.0)
    img = np.clip(img * brightness, 0.0, 1.0)
    pil = Image.fromarray((img * 255.0).round().astype(np.uint8), mode="RGB")
    if blur > 0:
        pil = pil.filter(ImageFilter.GaussianBlur(radius=blur))
    return pil


def free_rect(occupied: list[tuple[int, int, int, int]], rng: random.Random, min_shift: int = 0, avoid: tuple[int, int, int, int] | None = None) -> tuple[int, int, int, int]:
    for _ in range(500):
        w = rng.randint(18, 32)
        h = rng.randint(16, 26)
        x = rng.randint(6, WIDTH - w - 6)
        y = rng.randint(58, HEIGHT - h - 4)
        cand = (x, y, w, h)
        if any(not (x + w + 5 < rx or rx + rw + 5 < x or y + h + 5 < ry or ry + rh + 5 < y) for rx, ry, rw, rh in occupied):
            continue
        if avoid is not None:
            ax, ay, aw, ah = avoid
            if abs((x + w / 2) - (ax + aw / 2)) < min_shift and abs((y + h / 2) - (ay + ah / 2)) < min_shift:
                continue
        return cand
    raise RuntimeError("no free gift position")


def base_gifts(rng: random.Random, count: int) -> list[dict]:
    rects = random_gift_rects(count, rng)
    colors = list(GIFT_RGB.keys())
    return [
        {"id": i, "class": rng.choice(colors), "bbox": rect}
        for i, rect in enumerate(rects)
    ]


def make_pair(category: str, seed: int, out_dir: Path, pair_id: str) -> dict:
    rng = random.Random(seed)
    n = rng.randint(2, 4)
    gifts = base_gifts(rng, n)
    occluders_after: list[tuple[tuple[int, int, int, int], str]] = []
    occluders_before: list[tuple[tuple[int, int, int, int], str]] = []
    changes: list[dict] = []
    expected_verdict = "unchanged"
    brightness_after = 1.0
    blur_after = 0.0
    before_gifts = [dict(g) for g in gifts]
    after_gifts = [dict(g) for g in gifts]
    jitter = 0

    if category == "unchanged":
        jitter = 1
        expected_verdict = "unchanged"
    elif category == "absent":
        before_gifts, after_gifts = [], []
        expected_verdict = "unchanged"
    elif category == "added":
        occupied = [g["bbox"] for g in gifts]
        new_rect = free_rect(occupied, rng)
        color = rng.choice(list(GIFT_RGB.keys()))
        after_gifts.append({"id": len(after_gifts), "class": color, "bbox": new_rect})
        changes = [{"type": "added", "class": color}]
        expected_verdict = "changed"
    elif category == "removed":
        victim_idx = rng.randrange(len(before_gifts))
        removed = before_gifts[victim_idx]
        after_gifts = [dict(g) for i, g in enumerate(before_gifts) if i != victim_idx]
        changes = [{"type": "removed", "class": removed["class"]}]
        expected_verdict = "changed"
    elif category == "rearranged":
        victim_idx = rng.randrange(len(gifts))
        occupied = [g["bbox"] for i, g in enumerate(gifts) if i != victim_idx]
        old = gifts[victim_idx]["bbox"]
        new_rect = free_rect(occupied, rng, min_shift=24, avoid=old)
        before_gifts = [dict(g) for g in gifts]
        after_gifts = [dict(g) for g in gifts]
        after_gifts[victim_idx]["bbox"] = new_rect
        changes = [{"type": "rearranged", "class": gifts[victim_idx]["class"]}]
        expected_verdict = "changed"
    elif category == "multi":
        # One removed and one added in the same pair.
        victim = rng.randrange(len(gifts))
        before_gifts = [dict(g) for g in gifts]
        keep = [dict(g) for i, g in enumerate(gifts) if i != victim]
        occupied = [g["bbox"] for g in keep]
        new_rect = free_rect(occupied, rng)
        color = rng.choice([c for c in GIFT_RGB.keys() if c != gifts[victim]["class"]])
        after_gifts = keep + [{"id": len(after_gifts), "class": color, "bbox": new_rect}]
        changes = [{"type": "removed", "class": gifts[victim]["class"]}, {"type": "added", "class": color}]
        expected_verdict = "changed"
    elif category == "partially_obscured":
        victim = rng.choice(gifts)
        x, y, w, h = victim["bbox"]
        # Snow bank rising from the bottom, hiding ~40% of the gift height.
        top = y + int(h * 0.55)
        occ_rect = (max(0, x - 10), top, min(WIDTH - max(0, x - 10), w + 20), HEIGHT - top)
        occluders_after = [(occ_rect, "blanket")]
        changes = [{"type": "partially_obscured", "class": victim["class"]}]
        expected_verdict = "uncertain"
        before_gifts = [dict(g) for g in gifts]
        after_gifts = [dict(g) for g in gifts]
    elif category == "uncertain":
        # The gift is revealed when a local occluder disappears. Without the
        # earlier view we cannot tell whether it was newly added or just hidden.
        victim = gifts[rng.randrange(len(gifts))]
        x, y, w, h = victim["bbox"]
        occ_rect = (max(0, x - 4), max(0, y - 4), min(WIDTH, w + 8), min(HEIGHT - max(0, y - 4), h + 8))
        occluders_before = [(occ_rect, "blanket")]
        before_gifts = [dict(g) for g in gifts if g["id"] != victim["id"]]
        after_gifts = [dict(g) for g in gifts]
        changes = [{"type": "uncertain", "class": victim["class"]}]
        expected_verdict = "uncertain"
    elif category == "insufficient_evidence":
        mode = rng.choice(["heavy_occluder", "dark", "blur"])
        before_gifts = [dict(g) for g in gifts]
        after_gifts = [dict(g) for g in gifts]
        if mode == "heavy_occluder":
            occ_rect = (0, int(HEIGHT * 0.42), WIDTH, int(HEIGHT * 0.58))
            occluders_after = [(occ_rect, "blanket")]
        elif mode == "dark":
            brightness_after = 0.04
        else:
            blur_after = 6.0
        changes = []
        expected_verdict = "insufficient_evidence"
        return _write_pair(pair_id, category, seed, out_dir, before_gifts, after_gifts, occluders_before, occluders_after, changes, expected_verdict, brightness_after, blur_after, jitter, mode=mode)
    else:
        raise ValueError(category)

    return _write_pair(pair_id, category, seed, out_dir, before_gifts, after_gifts, occluders_before, occluders_after, changes, expected_verdict, brightness_after, blur_after, jitter)


def _write_pair(
    pair_id: str,
    category: str,
    seed: int,
    out_dir: Path,
    before_gifts: list[dict],
    after_gifts: list[dict],
    occluders_before: list,
    occluders_after: list,
    changes: list[dict],
    expected_verdict: str,
    brightness_after: float,
    blur_after: float,
    jitter: int,
    mode: str | None = None,
) -> dict:
    before_name = f"{pair_id}_before.png"
    after_name = f"{pair_id}_after.png"
    before = render_scene(seed * 2 + 1, before_gifts, occluders_before)
    # Small view jitter (<=1 px) should not count as a rearrangement.
    if jitter:
        shifted = []
        for g in after_gifts:
            x, y, w, h = g["bbox"]
            shifted.append({**g, "bbox": (x + 1, y, w, h)})
        after_gifts = shifted
    after = render_scene(seed * 2 + 2, after_gifts, occluders_after, brightness=brightness_after, blur=blur_after)
    out_dir.mkdir(parents=True, exist_ok=True)
    before.save(out_dir / before_name)
    after.save(out_dir / after_name)
    return {
        "id": pair_id,
        "category": category,
        "seed": seed,
        "before": before_name,
        "after": after_name,
        "expectedVerdict": expected_verdict,
        "expectedChanges": changes,
        "beforeVisibleGiftCount": len(before_gifts),
        "afterVisibleGiftCount": len(after_gifts),
        "expectedBeforeVisibility": "present" if before_gifts else "absent",
        "expectedAfterVisibility": "present" if after_gifts else "absent",
        **({"degradation": mode} if mode else {}),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(Path(__file__).resolve().parents[1] / "fixtures"))
    args = parser.parse_args()
    out = Path(args.out)

    dev_categories = [
        "unchanged", "absent", "added", "removed", "rearranged",
        "partially_obscured", "uncertain", "insufficient_evidence",
    ]
    heldout_categories = [
        "unchanged", "unchanged", "absent",
        "added", "added", "added",
        "removed", "removed", "removed",
        "rearranged", "rearranged", "rearranged",
        "multi", "multi",
        "partially_obscured", "partially_obscured", "partially_obscured",
        "uncertain", "uncertain",
        "insufficient_evidence", "insufficient_evidence",
        "insufficient_evidence", "insufficient_evidence",
        "insufficient_evidence",
    ]

    for split, categories, seed_base in [
        ("dev", dev_categories, 100),
        ("heldout", heldout_categories, 1000),
    ]:
        manifest = {"split": split, "pairs": []}
        for i, category in enumerate(categories):
            pair_id = f"{split}_{i:02d}_{category}"
            manifest["pairs"].append(make_pair(category, seed_base + i * 17, out / split, pair_id))
        (out / split / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        print(f"wrote {len(manifest['pairs'])} {split} pairs to {out / split}")


if __name__ == "__main__":
    main()
