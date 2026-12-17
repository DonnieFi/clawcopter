# Local inference options and license review

Checked 2026-12-16. This is a lightweight selection record for the
ClawCopter gift-inspection pipeline, not legal advice.

## Runtime options

| Option | Maintenance / version checked | License | Fit and trade-offs |
| --- | --- | --- | --- |
| ONNX Runtime via Rust `ort` crate | `ort` 2.0.0-rc.15 on crates.io; active wrapper for ONNX Runtime | Microsoft ONNX Runtime: MIT; `ort` crate: MIT/Apache-2.0 | Mature ONNX execution providers and acceleration. Requires bundling or linking the native ONNX Runtime library, which complicates offline packaging. Good future backend for a larger real detector. |
| `tract-onnx` (Sonos tract) | 0.23.11 on crates.io | MIT OR Apache-2.0 | Pure-Rust, self-contained ONNX/TensorFlow CPU inference with no native runtime to deploy. Chosen here: it runs the committed ONNX fixture model deterministically offline and keeps the artifact small. |
| Candle | `candle-core` 0.11.1 | MIT OR Apache-2.0 | Rust-native tensor/ML framework, but not ONNX-first; a real model would need a native implementation or conversion. Not chosen for this ONNX boundary. |
| Burn | 0.23.0-pre.3 checked | MIT OR Apache-2.0 | Broad Rust ML framework with ONNX import work, but heavier and currently on a pre-release version. Overkill for a small inspection adapter. |

**Decision:** implement the pipeline in Rust behind an ONNX model boundary and
use `tract-onnx` for local CPU inference. The detector owns only image
preprocessing, ONNX inference and post-processing; it does not contain expected
detection results or fixture labels. A future real ONNX model can replace the
fixture model without changing the comparison/abstention layer.

## Candidate detector models and weight redistribution

No external model weights were downloaded. Candidate families were reviewed
only to understand license and redistribution constraints:

- **Ultralytics YOLO (YOLOv8/YOLO11/YOLO26, etc.):** Ultralytics' license page
  states that use of its code, models, architectures, training pipelines or
  trained/fine-tuned models requires AGPL-3.0 or an enterprise license. This is
  not clearly compatible with simply redistributing a small asset in this
  project without accepting AGPL obligations, so it was not downloaded.
- **YOLOX:** Repository is Apache-2.0 licensed. Before redistribution, the exact
  weight file's provenance and the terms attached to its COCO-derived training
  data still need separate verification. A reasonable permissive candidate
  after that check.
- **DETR (e.g. `facebook/detr-resnet-50`):** Hugging Face model card metadata
  lists Apache-2.0. It is generic COCO detection rather than gift-specific, and
  an exported ONNX artifact plus dataset terms would still need verification
  before redistribution. Not downloaded.
- **RF-DETR:** Repository/source is Apache-2.0, but Roboflow's license material
  notes model-weight terms can depend on the model size/variant. The exact
  variant's weight license must be verified before downloading or shipping it.
- **Roboflow Universe / community gift detectors:** Dataset and weight licenses
  vary and often do not clearly grant redistribution of weights. Avoided until a
  specific license grants it.
- **Open-vocabulary detectors (OWL-ViT/OWLv2/GroundingDINO):** Check exact
  checkpoint license and training-data terms case by case; open-vocabulary
  counting on small, occluded or reflective gifts is unproven here and heavier.
  No weights downloaded.

## Weight decision for this change

Because no external weight file was clearly vetted as redistributable together
with its training-data terms, the pipeline ships a **tiny generated fixture
model**:

- `tools/make_fixture_model.py` deterministically generates
  `models/tiny_fixture.onnx` (749 bytes; ~0.7 KB) from fixed colour constants.
- The model computes L2-normalised per-pixel colour similarity to prototypes,
  gates out dark pixels using pixel magnitude, and outputs per-class cosine
  scores. It contains no boxes, counts, expected labels or fixture answers.
- It is **not a trained gift detector** and is labelled as a generated fixture
  everywhere in the report and benchmark output.
- Its license/provenance is the project's own generated artifact; no third-party
  weights, datasets or private ASC-2680 footage are included.

Before adopting a real detector, record the source URL, exact file checksum,
model-card license, dataset/training-data terms, redistribution permission and
whether attribution or share-alike applies. Prefer MIT/Apache-2.0 weights with
clear data terms. Also review the ONNX Runtime or Tract dependency notices when
packaging a release.

## References checked

- `ort`: <https://github.com/pykeio/ort> and crates.io package metadata
- `tract`: <https://github.com/sonos/tract> and crates.io package metadata
- `candle`: <https://github.com/huggingface/candle> and crates.io metadata
- `burn`: <https://github.com/tracel-ai/burn> and crates.io metadata
- Ultralytics license: <https://www.ultralytics.com/license>
- YOLOX: <https://github.com/Megvii-BaseDetection/YOLOX>
- DETR model card: <https://huggingface.co/facebook/detr-resnet-50>
- RF-DETR: <https://github.com/roboflow/rf-detr> and
  <https://roboflow.com/model-licenses/rf-detr>
