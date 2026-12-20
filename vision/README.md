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
and it refuses to relabel the result as a photograph. `photographic` is a real
local HTTP vision adapter: it requires explicit loopback endpoint and model
configuration and fails closed when missing, unreachable, malformed or
answer-bearing. On generated synthetic inputs it still reports
`photographic: false` and preserves the `synthetic-development` class. Neither
synthetic provider is a fallback for the other, and the photographic adapter
never falls back to synthetic-pixel, offline diff, or the generated ONNX
fixture.

> **Photographic prototype boundary:** the photographic adapter has only been
> exercised on generated, visibly labelled synthetic scenes (see
> [PHOTOGRAPHIC-PROTOTYPE.md](PHOTOGRAPHIC-PROTOTYPE.md) and
> `photographic-prototype-results.json`). Those results are prototype runs,
> not photographic acceptance, a blind evaluation or enforcement evidence.
> Real development photographs remain out of scope until the operator
> approves them.

## Build and run

Requires a recent Rust toolchain. The `vision/` crate is self-contained and
uses `tract-onnx` for pure-Rust CPU ONNX inference.

```sh
cd vision
cargo build --release
cargo test

# Run on one synthetic observation pair:
"${CARGO_TARGET_DIR:-target}/release/clawcopter-vision" inspect \
  --before fixtures/dev/dev_02_added_before.png \
  --after  fixtures/dev/dev_02_added_after.png \
  --model  models/tiny_fixture.onnx --fixture-mode --json
```

When `CARGO_TARGET_DIR` is unset, Cargo writes the binary to `target/release/` inside `vision/`.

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

## Operator development-photo verification

`tools/run_development_photos.py` is the explicit operator-only runner for the
authorized development pair. It requires
`--authorize-development-processing`, refuses overwrites and repository
outputs, records input hashes, provider/model/version, neutral prompt and
model output before any human comparison, and can record the human comparison
separately afterward with `--record-human-for`. It is never run implicitly and
is not blind acceptance or publication approval.

## Local photographic provider (prototype)

`compare_provider.py` selects provider `photographic` only with explicit local
configuration:

- `CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT` — loopback HTTP base URL, for example
  `http://127.0.0.1:11434`. Only `http://` URLs resolving to loopback
  (`127.0.0.0/8`, `::1` or `localhost` resolving only to loopback) are
  accepted. Credentials, paths, queries, fragments, HTTPS and non-loopback
  hosts are rejected before any network call.
- `CLAWCOPTER_PHOTOGRAPHIC_MODEL` — explicit local vision model name, for
  example `qwen3.5:9b`.
- `CLAWCOPTER_PHOTOGRAPHIC_TIMEOUT` — optional per-call timeout seconds,
  default `120`, allowed `0.05`–`300`.

The adapter connects directly with `http.client` (no proxy environment, no
redirects) to `POST /api/chat` with `stream: false`, `think: false`, a JSON
schema for the two-field response, and the two ordered image bytes base64
encoded in a single user message. The prompt contains only the ordered roles
("first image is the earlier observation", "second image is the later
observation"), a neutral decision rubric and the allowed verdict vocabulary.
It interpolates no filename, scenario label, fixture manifest, expected
verdict or answer key. The adapter never reads the sidecar manifest.

The response is bounded to 256 KiB / 2048 content characters, parsed strictly
as JSON, and must contain exactly `verdict` (`changed`, `unchanged` or
`insufficient_evidence`) and `summary` (non-empty, at most 240 characters).
Errors are typed subclasses of `ComparisonError`:
`PhotographicConfigurationError`, `PhotographicEndpointError`,
`PhotographicTimeoutError`, `PhotographicHTTPError`, `MalformedPhotographicResponse`,
`PhotographicResponseFieldError`, `PhotographicInputError`,
`AnswerBearingInputError` and `AnswerBearingOutputError`. Every failure raises
and never substitutes another provider or an `invalid_observation` fixture.
Unsupported or unreadable inputs, JSON answer-key documents and PNG/JPEG/WebP
metadata containing answer-bearing markers are rejected before the HTTP call.

For synthetic observation classes (`synthetic-development`, `synthetic-fixture`
or any `synthetic-*`), the result keeps `observationClass` unchanged and sets
`photographic: false`, `syntheticInput: true`. Only a caller-declared
`recorded-photo` class yields `photographic: true`. Results include
`beforeSha256`, `afterSha256`, `verdict`, `abstained`, provider/model/timing
metadata and `inference.promptSha256`; they do not claim photographic
acceptance.

### Generated simulated household scenes

`tools/generate_simulated_scenes.py` deterministically draws three synthetic
pairs with PIL: a Christmas tree and presents with a changed arrangement, an
unchanged arrangement, and a darkened/blurred/occluded unusable view. Every
image has a visible `SYNTHETIC SIMULATED SCENE - NOT A PHOTOGRAPH` watermark,
PNG text metadata marking it synthetic, neutral `first.png` / `second.png`
filenames and a sidecar entry in `fixtures/simulated/manifest.json` with its
SHA-256 and scenario label. Labels exist only in the manifest and are never
sent to the provider.

```sh
python3 -B vision/tools/generate_simulated_scenes.py
```

### Prototype run and results

```sh
CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT=http://127.0.0.1:11434 \
CLAWCOPTER_PHOTOGRAPHIC_MODEL=qwen3.5:9b \
CLAWCOPTER_PHOTOGRAPHIC_TIMEOUT=240 \
python3 -B vision/tools/run_photographic_prototype.py

# Or pass explicit flags (they set the same provider configuration):
python3 -B vision/tools/run_photographic_prototype.py \
  --endpoint http://127.0.0.1:11434 --model qwen3.5:9b --timeout 240
```

The tool verifies manifest hashes, calls the loopback adapter on all three
pairs, and writes `photographic-prototype-results.json` and
[PHOTOGRAPHIC-PROTOTYPE.md](PHOTOGRAPHIC-PROTOTYPE.md). The retained trace
contains input hashes, provider/model/version/digest, the exact neutral prompt
and its SHA-256, each raw model output, open-ended timings and a prototype
label comparison explicitly marked as not acceptance. The local prototype run
on `qwen3.5:9b` (Ollama 0.40.13, digest
`6488c96fa5faab64bb65cbd30d4289e20e6130ef535a93ef9a49f42eda893ea7`) returned
`changed`, `unchanged` and `insufficient_evidence` for the three pairs, all
with `photographic: false` and `observationClass: synthetic-development`;
approximate warm-call wall timings were 1.03–1.06 s each. The first cold call
during adapter bring-up took about 23.8 s including a 22.5 s model load.

### Photographic provider tests

```sh
python3 -B -m unittest discover -s vision/tests -p 'test_*.py' -v

# Env-gated real-model test on the same synthetic fixtures only:
CLAWCOPTER_RUN_PHOTOGRAPHIC_LIVE=1 \
CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT=http://127.0.0.1:11434 \
CLAWCOPTER_PHOTOGRAPHIC_MODEL=qwen3.5:9b \
python3 -B -m unittest vision.tests.test_photographic_real_model -v
```

The offline suite runs a loopback stub HTTP server and covers happy-path
protocol and ordering, swapped observations, missing/non-loopback/HTTPS
configuration, unreachable endpoint, timeout, HTTP errors, malformed JSON,
missing/invalid response fields, bounded response/content sizes, answer-key
rejection in output and input (including PNG metadata and JSON documents)
before any HTTP call, and intact synthetic-pixel behavior. The live test is
skipped unless `CLAWCOPTER_RUN_PHOTOGRAPHIC_LIVE=1` plus endpoint and model are
explicitly set.

## Held-out result

See [BENCHMARK.md](BENCHMARK.md) for the counts, errors and abstentions (and
`benchmark-results.json` for per-pair detail). On the current held-out
synthetic set: 24/24 verdicts and change sets match, 19/19 observable pairs have
exact gift counts, 10 abstentions all match expected abstentions, with 0 errors
and 0 false or missed abstentions. These numbers measure the pipeline on
synthetic fixtures only, not real camera recognition.

## Limitations and post-contest detector research

- The photographic adapter prototype was exercised only on three generated
  synthetic pairs via a local loopback Ollama model. It is not photographic
  acceptance, a blind test, a benchmark, or permission to process real photos;
  the sealed human acceptance remains separate.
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
