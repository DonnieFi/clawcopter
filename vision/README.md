# Gift inspection vision pipeline

Local Rust + ONNX comparison pipeline for Operation Santa's Flyby. It compares
two Christmas-tree observations and reports gifts that are present, absent,
added, removed, rearranged, partially obscured, uncertain, or not determinable
from insufficient evidence.

> **Evidence boundary:** this change is validated on synthetic fixtures with a
> tiny generated ONNX fixture model. It does not use, import or wait for private
> ASC-2680 footage, and it makes no claim of real-world gift recognition. The
> generated fixture model is not a trained detector; see
> [RESEARCH.md](RESEARCH.md) for the runtime/model license review and why no
> third-party weights were downloaded.

`compare_provider.py` is the host-selectable comparison boundary used by the
Flyby inspection. `clawcopter.synthetic-pixel.v1` reads deterministic PPM
pairs and abstains when the pixels do not support a conclusion.
`vision-fixture` runs this ONNX CLI only when `CLAWCOPTER_VISION_BIN` is set,
and it refuses to relabel the result as a photograph. `photographic` fails
closed. Neither synthetic provider is a fallback for the other.

## Build and run

Requires a recent Rust toolchain. The `vision/` crate is self-contained and
uses `tract-onnx` for pure-Rust CPU ONNX inference.

```sh
cd vision
cargo build --release
cargo test

# Run on one synthetic observation pair:
"$CARGO_TARGET_DIR/release/clawcopter-vision" inspect \
  --before fixtures/dev/dev_02_added_before.png \
  --after  fixtures/dev/dev_02_added_after.png \
  --model  models/tiny_fixture.onnx --fixture-mode --json
```

If `CARGO_TARGET_DIR` is unset the binary is under `vision/target/release/`.

`--fixture-mode` is required for any model whose metadata declares
`generatedFixture: true`; without it the CLI refuses to emit a report. Fixture
mode labels evidence scope `synthetic-fixture` and states that it is not
photographic recognition. The library entry point
`clawcopter_vision::evaluate_ordered_images` takes only an ordered pair of image
paths and never reads fixture manifests or answer keys.

## Pipeline

1. **Decode + resize** the two observation images to the model metadata's input
   dimensions, then flatten RGB pixels.
2. **Run the ONNX model** (`models/tiny_fixture.onnx` with
   `models/tiny_fixture.json` metadata). The metadata lists class names/kinds and
   thresholds only; it contains no expected boxes or fixture answers.
3. **Detect gifts** by thresholding class scores and extracting connected
   components per gift class with area, fill and confidence filters. Occluder
   pixels are denoised into contiguous regions. A component touching an
   occluder boundary is marked partial.
4. **Check observation quality** from image luminance, contrast, sharpness,
   occluder coverage and confidence. A dark, blurry, heavily occluded or
   unreadable view returns `insufficient_evidence` and abstains instead of
   fabricating changes.
5. **Compare observations**:
   - same-class gifts are greedily matched nearest-first;
   - matched, stable gifts → `present`;
   - matched with significant displacement / low IoU → `rearranged`;
   - matched with occluder contact → `partially_obscured` (uncertain);
   - unmatched earlier gift → `removed`, unless the later view is occluded there,
     in which case `partially_obscured` (uncertain);
   - unmatched later gift → `added`, unless the earlier view was occluded there,
     in which case `uncertain`.
6. **Emit JSON** with observation summaries, per-object comparisons, verdict and
   limitations. Observation `giftVisibility` is `absent` when no gift is visible.

Report statuses:

| Layer | Values |
| --- | --- |
| Observation visibility | `present`, `absent` |
| Comparison status | `present`, `added`, `removed`, `rearranged`, `partially_obscured`, `uncertain`, `insufficient_evidence` |
| Verdict | `unchanged`, `changed`, `uncertain`, `insufficient_evidence` |

`summary.abstained` is true for `uncertain` and `insufficient_evidence` verdicts.
The report includes an explicit `evidence` block marking the generated fixture
model and synthetic-fixture scope.

## Synthetic fixtures

- `tools/generate_fixtures.py` deterministically renders PNG pairs from shapes
  and colour constants (PIL + NumPy needed only to regenerate fixtures):
  unchanged, empty/absent, added, removed, rearranged, multi-change,
  partially obscured, uncertain (revealed from behind an occluder), and
  insufficient evidence (heavy occluder, dark, blurry).
- `fixtures/dev/` has 8 pairs used for threshold calibration.
- `fixtures/heldout/` has 24 pairs generated from separate seeds and used for
  the reported benchmark. Ground truth is in each split's `manifest.json` and is
  never read by the detector/pipeline.
- `tools/make_fixture_model.py` regenerates `models/tiny_fixture.onnx` given
  the Python `onnx` package. The committed model is a 749-byte generated
  fixture, not downloaded weights.

```sh
python3 tools/generate_fixtures.py
python3 tools/benchmark.py --split heldout \
  --json-out benchmark-results.json --markdown-out BENCHMARK.md
```

## Offline blind rehearsal comparison

`tools/offline_blind_compare.py` compares an ordered pair of numbered PNGs
without a model, truth file, manifest, filename convention or capture metadata.
It reads only the two `--before` and `--after` paths, computes the deterministic
per-pixel RGB difference, filters components below a configurable minimum area
and emits JSON with the localized region boxes (or `unchanged`). It deliberately
labels the result `evidenceScope: rehearsal-pixel-comparison`,
`verifiedProof: false` and `aiUsed: false`: pixel localization is not verified
proof, object recognition or evidence of who captured the images.

```sh
python3 -B vision/tools/offline_blind_compare.py \
  --before pair/01.png --after pair/02.png \
  --annotated-out /tmp/blind-annotated.png

python3 -B -m unittest discover -s vision/tests -p 'test_*.py' -v
```

The tests cover identical and single-pixel-negative pairs, injected positive
changes at exact coordinates, multiple separated regions, dimension mismatch
fail-closed behavior and the evidence labels. Rehearsal artifacts belong under
the ignored `private/photos/rehearsal/` path and stay separate from the
verified proof.

## Held-out result

See [BENCHMARK.md](BENCHMARK.md) for the counts, errors and abstentions (and
`benchmark-results.json` for per-pair detail). On the current held-out
synthetic set: 24/24 verdicts and change sets match, 19/19 observable pairs have
exact gift counts, 10 abstentions all match expected abstentions, with 0 errors
and 0 false or missed abstentions. These numbers measure the pipeline on
synthetic fixtures only, not real camera recognition.

## Limitations and post-contest detector research

- Replace the generated fixture model with a licensed ONNX detector and record
  its license/checksum provenance first. The detector adapter and metadata
  boundary can stay the same.
- Thresholds (`src/detector.rs` and `src/compare.rs`) are calibrated on the
  synthetic domain and must be re-tuned on held-out real observations.
- Real footage may include rotation/perspective, occlusion boundaries that are
  not colour-separable, multiple overlapping gifts and lighting changes; none
  of those are proven by this synthetic benchmark.
- Pairing uses nearest same-class matching; extreme same-class remove+add cases
  can be inherently ambiguous and should surface as uncertain when appropriate.
