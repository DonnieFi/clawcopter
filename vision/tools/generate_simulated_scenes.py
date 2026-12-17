#!/usr/bin/env python3
"""Generate clearly labelled synthetic simulated household scenes.

These images are deterministic drawings made with PIL. They are not
photographs, never derived from camera capture and never used as photographic
acceptance. Every image carries a visible synthetic watermark, PNG text
metadata and a sidecar manifest entry with its SHA-256.

Filenames and image metadata are neutral: scenario labels live only in the
sidecar manifest and are never passed to the vision provider.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, PngImagePlugin

WIDTH = 360
HEIGHT = 270
SCALE = 2
RENDER_WIDTH = WIDTH * SCALE
RENDER_HEIGHT = HEIGHT * SCALE
WATERMARK = "SYNTHETIC SIMULATED SCENE - NOT A PHOTOGRAPH"
METADATA_DESCRIPTION = "SYNTHETIC SIMULATED IMAGE - NOT A PHOTOGRAPH"

WALL_TOP = (238, 228, 208)
WALL_BOTTOM = (214, 197, 170)
FLOOR_TOP = (116, 78, 47)
FLOOR_BOTTOM = (82, 53, 32)


def _font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
        if bold
        else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
        if bold
        else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for candidate in candidates:
        path = Path(candidate)
        if path.is_file():
            return ImageFont.truetype(str(path), size)
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # pragma: no cover - older Pillow
        return ImageFont.load_default()


def _draw_room(draw: ImageDraw.ImageDraw) -> None:
    for y in range(RENDER_HEIGHT):
        if y < int(RENDER_HEIGHT * 0.72):
            t = y / (RENDER_HEIGHT * 0.72)
            color = tuple(
                int(WALL_TOP[i] * (1.0 - t) + WALL_BOTTOM[i] * t) for i in range(3)
            )
        else:
            t = (y - RENDER_HEIGHT * 0.72) / (RENDER_HEIGHT * 0.28)
            color = tuple(
                int(FLOOR_TOP[i] * (1.0 - t) + FLOOR_BOTTOM[i] * t)
                for i in range(3)
            )
        draw.line([(0, y), (RENDER_WIDTH, y)], fill=color)

    # Baseboard and floor boards.
    floor_y = int(RENDER_HEIGHT * 0.72)
    draw.rectangle(
        [0, floor_y - 12, RENDER_WIDTH, floor_y], fill=(244, 238, 224)
    )
    for x in range(0, RENDER_WIDTH, 120):
        draw.line(
            [(x, floor_y), (x - 40, RENDER_HEIGHT)], fill=(98, 64, 38), width=3
        )

    # A curtained window with a snowy night view.
    draw.rectangle([28, 48, 150, 166], fill=(246, 242, 230))
    draw.rectangle([38, 58, 140, 156], fill=(24, 40, 76))
    draw.polygon([(38, 145), (78, 108), (140, 128), (140, 156), (38, 156)], fill=(224, 232, 240))
    for sx, sy, radius in ((108, 76, 5), (62, 92, 4), (88, 122, 4)):
        draw.ellipse(
            [sx - radius, sy - radius, sx + radius, sy + radius], fill=(250, 250, 255)
        )
    draw.line([(89, 58), (89, 156)], fill=(246, 242, 230), width=5)
    draw.line([(38, 107), (140, 107)], fill=(246, 242, 230), width=5)
    draw.rectangle([20, 40, 34, 186], fill=(146, 44, 44))
    draw.rectangle([144, 40, 158, 186], fill=(146, 44, 44))
    draw.polygon([(20, 40), (89, 26), (158, 40)], fill=(168, 54, 54))


def _draw_rug(draw: ImageDraw.ImageDraw) -> None:
    draw.ellipse(
        [52 * SCALE, 202 * SCALE, 310 * SCALE, 258 * SCALE],
        fill=(122, 38, 44),
        outline=(196, 158, 86),
        width=4,
    )
    draw.ellipse(
        [78 * SCALE, 214 * SCALE, 284 * SCALE, 247 * SCALE],
        outline=(206, 174, 104),
        width=2,
    )


def _draw_tree(draw: ImageDraw.ImageDraw) -> None:
    # Trunk and stand.
    draw.rectangle(
        [166 * SCALE, 192 * SCALE, 194 * SCALE, 238 * SCALE], fill=(92, 56, 30)
    )
    draw.polygon(
        [
            (150 * SCALE, 238 * SCALE),
            (210 * SCALE, 238 * SCALE),
            (202 * SCALE, 226 * SCALE),
            (158 * SCALE, 226 * SCALE),
        ],
        fill=(132, 44, 44),
    )
    # Layered branches, drawn back to front.
    tiers = [
        (146, 42, 214, 42, 104, 112),
        (122, 86, 238, 86, 84, 156),
        (96, 130, 264, 130, 62, 206),
        (72, 174, 288, 174, 48, 228),
    ]
    for left_top, top_y, right_top, right_y, left_bottom, right_bottom in tiers:
        draw.polygon(
            [
                (left_top * SCALE, top_y * SCALE),
                (180 * SCALE, (top_y - 6) * SCALE),
                (right_top * SCALE, right_y * SCALE),
                (right_top * SCALE, right_bottom * SCALE),
                (left_top * SCALE, left_bottom * SCALE),
            ],
            fill=(28, 104, 52),
        )
        # Highlighted left edge for depth.
        draw.line(
            [
                (180 * SCALE, (top_y - 6) * SCALE),
                (left_top * SCALE, left_bottom * SCALE),
            ],
            fill=(44, 130, 66),
            width=4,
        )

    # Star.
    star = []
    for index in range(10):
        angle = -math.pi / 2 + index * math.pi / 5
        radius = 20 if index % 2 == 0 else 9
        star.append(
            (
                180 * SCALE + int(radius * math.cos(angle) * SCALE),
                34 * SCALE + int(radius * math.sin(angle) * SCALE),
            )
        )
    draw.polygon(star, fill=(244, 196, 52), outline=(214, 152, 30))

    # Garlands and baubles.
    garland = [
        (108 * SCALE, 112 * SCALE),
        (150 * SCALE, 136 * SCALE),
        (204 * SCALE, 126 * SCALE),
        (252 * SCALE, 150 * SCALE),
    ]
    for x, y in garland:
        draw.ellipse([x - 3 * SCALE, y - 3 * SCALE, x + 3 * SCALE, y + 3 * SCALE], fill=(252, 226, 120))
    ornaments = [
        (142, 96, (214, 42, 52)),
        (196, 84, (224, 176, 44)),
        (118, 148, (52, 112, 206)),
        (172, 132, (206, 64, 158)),
        (230, 136, (214, 42, 52)),
        (150, 186, (232, 192, 62)),
        (214, 180, (52, 146, 214)),
        (250, 196, (204, 62, 154)),
    ]
    for x, y, color in ornaments:
        cx, cy = x * SCALE, y * SCALE
        radius = 8 * SCALE
        draw.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], fill=color)
        draw.ellipse(
            [cx - radius + 4, cy - radius + 3, cx - radius + 10, cy - radius + 9],
            fill=(255, 246, 220),
        )


def _draw_gift(
    draw: ImageDraw.ImageDraw,
    x: int,
    y: int,
    width: int,
    height: int,
    color: tuple[int, int, int],
    ribbon: tuple[int, int, int],
    bow: tuple[int, int, int] | None = None,
) -> None:
    left, top = x * SCALE, y * SCALE
    right, bottom = (x + width) * SCALE, (y + height) * SCALE
    draw.rectangle([left, top, right, bottom], fill=color, outline=(52, 38, 28), width=3)
    band_width = max(6, int(width * SCALE * 0.14))
    center_x = (left + right) // 2
    draw.rectangle(
        [center_x - band_width // 2, top, center_x + band_width // 2, bottom],
        fill=ribbon,
    )
    center_y = (top + bottom) // 2
    draw.rectangle(
        [left, center_y - band_width // 2, right, center_y + band_width // 2],
        fill=ribbon,
    )
    if bow is not None:
        bw = max(7 * SCALE, int(width * SCALE * 0.16))
        draw.ellipse(
            [center_x - bw, top - bw, center_x, top + bw // 2],
            fill=bow,
            outline=(90, 38, 32),
        )
        draw.ellipse(
            [center_x, top - bw, center_x + bw, top + bw // 2],
            fill=bow,
            outline=(90, 38, 32),
        )
        draw.ellipse(
            [center_x - bw // 2, top - bw // 2, center_x + bw // 2, top + bw // 2],
            fill=ribbon,
            outline=(90, 38, 32),
        )


def _draw_presents(draw: ImageDraw.ImageDraw, arrangement: str) -> None:
    if arrangement == "baseline":
        _draw_gift(draw, 64, 196, 50, 40, (178, 36, 40), (244, 222, 142), bow=(204, 160, 52))
        _draw_gift(draw, 156, 206, 58, 42, (38, 74, 168), (236, 230, 214), bow=(188, 48, 44))
        _draw_gift(draw, 244, 198, 48, 38, (218, 176, 42), (168, 40, 44), bow=(168, 40, 44))
        _draw_gift(draw, 112, 228, 32, 24, (44, 128, 74), (244, 222, 142))
    elif arrangement == "changed":
        # Visible rearrangement: red and yellow boxes move, blue shifts left
        # and a green box appears at the front right.
        _draw_gift(draw, 232, 192, 50, 40, (178, 36, 40), (244, 222, 142), bow=(204, 160, 52))
        _draw_gift(draw, 108, 202, 58, 42, (38, 74, 168), (236, 230, 214), bow=(188, 48, 44))
        _draw_gift(draw, 60, 208, 48, 38, (218, 176, 42), (168, 40, 44), bow=(168, 40, 44))
        _draw_gift(draw, 198, 228, 38, 28, (44, 128, 74), (244, 222, 142), bow=(244, 222, 142))
    else:
        raise ValueError(f"unknown present arrangement {arrangement!r}")


def render_scene(arrangement: str) -> Image.Image:
    image = Image.new("RGB", (RENDER_WIDTH, RENDER_HEIGHT))
    draw = ImageDraw.Draw(image)
    _draw_room(draw)
    _draw_rug(draw)
    _draw_tree(draw)
    _draw_presents(draw, arrangement)
    return image.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)


def _watermark(image: Image.Image) -> Image.Image:
    base = image.convert("RGBA")
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))

    # Faint diagonal repeated synthetic labels.
    diagonal = Image.new("RGBA", (WIDTH * 2, HEIGHT * 2), (0, 0, 0, 0))
    diag_draw = ImageDraw.Draw(diagonal)
    diag_font = _font(22, bold=True)
    for row in range(-1, 7):
        for col in range(-1, 4):
            diag_draw.text(
                (col * 230 + (row % 2) * 90, row * 78),
                "SYNTHETIC",
                fill=(255, 255, 255, 42),
                font=diag_font,
            )
    diagonal = diagonal.rotate(18, resample=Image.Resampling.BICUBIC, expand=False)
    overlay.alpha_composite(diagonal.crop((90, 40, 90 + WIDTH, 40 + HEIGHT)))

    # Clear top banner.
    draw = ImageDraw.Draw(overlay)
    draw.rectangle([0, 0, WIDTH, 24], fill=(14, 14, 18, 205))
    banner_font = _font(11, bold=True)
    text_box = draw.textbbox((0, 0), WATERMARK, font=banner_font)
    text_width = text_box[2] - text_box[0]
    draw.text(
        ((WIDTH - text_width) // 2, 5),
        WATERMARK,
        fill=(255, 255, 255, 245),
        font=banner_font,
    )
    corner_font = _font(9, bold=True)
    draw.text((WIDTH - 132, HEIGHT - 16), "GENERATED PROTOTYPE", fill=(255, 255, 255, 180), font=corner_font)
    return Image.alpha_composite(base, overlay).convert("RGB")


def render_dark_obscured() -> Image.Image:
    image = render_scene("baseline")
    dark = ImageEnhance.Brightness(image).enhance(0.12)
    dark = dark.filter(ImageFilter.GaussianBlur(radius=3.2))
    draw = ImageDraw.Draw(dark, "RGBA")
    # A dark occluder covers most of the tree and presents.
    draw.rectangle([22, 34, 338, 256], fill=(8, 8, 10, 205))
    draw.ellipse([120, 70, 300, 230], fill=(4, 4, 6, 185))
    return dark


def _metadata() -> PngImagePlugin.PngInfo:
    info = PngImagePlugin.PngInfo()
    info.add_text("Title", "Synthetic simulated household scene")
    info.add_text("Description", METADATA_DESCRIPTION)
    info.add_text("Software", "vision/tools/generate_simulated_scenes.py")
    info.add_text("Synthetic", "true")
    info.add_text("ObservationClass", "synthetic-development")
    info.add_text("Watermark", WATERMARK)
    return info


def _save(path: Path, image: Image.Image) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    labeled = _watermark(image)
    labeled.save(path, format="PNG", optimize=True, pnginfo=_metadata())
    return hashlib.sha256(path.read_bytes()).hexdigest()


def generate(out_dir: Path) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    baseline = render_scene("baseline")
    changed = render_scene("changed")
    dark = render_dark_obscured()

    pair_specs = [
        (
            "pair-01",
            "changed-arrangement",
            "Gift boxes are rearranged and a front-right box is added.",
            baseline,
            changed,
        ),
        (
            "pair-02",
            "unchanged-arrangement",
            "The same tree and gift arrangement in both observations.",
            baseline,
            baseline.copy(),
        ),
        (
            "pair-03",
            "unusable-view",
            "The later view is heavily darkened, blurred and occluded.",
            baseline,
            dark,
        ),
    ]
    pairs = []
    for pair_id, label, description, first, second in pair_specs:
        observations = []
        for role, image in (("before", first), ("after", second)):
            filename = "first.png" if role == "before" else "second.png"
            relative = f"{pair_id}/{filename}"
            digest = _save(out_dir / relative, image)
            observations.append(
                {
                    "role": role,
                    "path": relative,
                    "sha256": digest,
                    "width": WIDTH,
                    "height": HEIGHT,
                    "synthetic": True,
                    "watermark": WATERMARK,
                }
            )
        pairs.append(
            {
                "id": pair_id,
                "label": label,
                "description": description,
                "observationClass": "synthetic-development",
                "observations": observations,
            }
        )

    manifest = {
        "schema": "clawcopter.simulated-scenes.v1",
        "synthetic": True,
        "photographicAcceptance": False,
        "label": "SYNTHETIC SIMULATED HOUSEHOLD SCENES - NOT PHOTOGRAPHS",
        "watermark": WATERMARK,
        "metadataDescription": METADATA_DESCRIPTION,
        "generator": "vision/tools/generate_simulated_scenes.py",
        "dimensions": {"width": WIDTH, "height": HEIGHT},
        "pairs": pairs,
        "notes": [
            "Generated with PIL from shapes and colours; no camera capture was used.",
            "Scenario labels and hashes live only in this sidecar manifest and are never sent to the vision provider.",
            "Filenames and image metadata are neutral; every image carries a visible synthetic watermark.",
            "These files are prototype inputs only and are not photographic acceptance evidence.",
        ],
    }
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=False) + "\n", encoding="utf-8")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "fixtures" / "simulated",
        help="output directory for generated PNGs and manifest.json",
    )
    args = parser.parse_args()
    manifest = generate(args.out_dir)
    print(
        json.dumps(
            {
                "outDir": str(args.out_dir),
                "pairs": [
                    {
                        "id": pair["id"],
                        "label": pair["label"],
                        "observations": [
                            {
                                "role": item["role"],
                                "path": item["path"],
                                "sha256": item["sha256"],
                            }
                            for item in pair["observations"]
                        ],
                    }
                    for pair in manifest["pairs"]
                ],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
