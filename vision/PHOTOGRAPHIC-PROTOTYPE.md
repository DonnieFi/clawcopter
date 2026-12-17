# Photographic provider prototype results (synthetic only)

> **PROTOTYPE ONLY - SYNTHETIC SIMULATED IMAGES - NOT PHOTOGRAPHIC ACCEPTANCE**

This run exercised the real local HTTP vision adapter on generated, visibly
labelled synthetic scenes. It did not process real photographs and makes no
photographic acceptance, blind-evaluation or enforcement claim.

- Generated: `2026-12-17T22:54:43Z`
- Provider: `photographic` (`vision/compare_provider.py`)
- Endpoint: `http://127.0.0.1:11434` (loopback only)
- Model: `qwen3.5:9b`
- Ollama version: `0.40.13`
- Model digest: `6488c96fa5faab64bb65cbd30d4289e20e6130ef535a93ef9a49f42eda893ea7`
- Prompt SHA-256: `a71c10a529989dee764dd7efeea7b6f5ce52695445aa372173ebe75847d8d224`
- Fixtures: `vision/fixtures/simulated/manifest.json` (synthetic)
- Label matches (prototype check only): 3/3

## Prompt (no answer hints)

```text
You are comparing two ordered images of the same indoor scene. The first image is the earlier observation. The second image is the later observation. Compare only what is visibly arranged in the scene. Return exactly one JSON object with exactly two fields:
{"verdict": "changed" | "unchanged" | "insufficient_evidence", "summary": "<one short sentence>"}
Decide in this order: first, if either image is too dark, blurred, obscured or otherwise unusable for comparison, the verdict is "insufficient_evidence"; otherwise, if a visible arrangement difference exists between the two images, the verdict is "changed"; otherwise the verdict is "unchanged". In summary, describe only visible layout differences or why the view is unusable. Do not speculate about contents, ownership or value. Do not include any other fields or text.
```

## Runs

### pair-01 - prototype label `changed-arrangement`

- Synthetic: `True`; observationClass: `synthetic-development`
- Before SHA-256: `5f3aa82a36475e323334a76197ab29e78d20458382b137c31ce42fcf88fd4952`
- After SHA-256: `4281ab531c3d3ba8f9db75a8d6cd566c9829251cac2c581f487b316828089f18`
- Verdict: `changed`; abstained: `False`
- Photographic flag: `False`; provider: `photographic`
- Summary: The arrangement of gifts under the tree has changed between the two images.
- Timings (ms): wall `1060.91`, adapter `1060.11`, Ollama total `1059.57`, load `2.64`, prompt eval `386.58`, eval `542.01`
- Tokens: prompt `366`, eval `27`; doneReason `stop`
- Prototype label match: `True` (expected-from-label `changed`; not acceptance)

### pair-02 - prototype label `unchanged-arrangement`

- Synthetic: `True`; observationClass: `synthetic-development`
- Before SHA-256: `5f3aa82a36475e323334a76197ab29e78d20458382b137c31ce42fcf88fd4952`
- After SHA-256: `5f3aa82a36475e323334a76197ab29e78d20458382b137c31ce42fcf88fd4952`
- Verdict: `unchanged`; abstained: `False`
- Photographic flag: `False`; provider: `photographic`
- Summary: The two images are identical with no visible differences in the scene.
- Timings (ms): wall `1033.78`, adapter `1032.8`, Ollama total `1032.3`, load `3.8`, prompt eval `385.52`, eval `536.07`
- Tokens: prompt `366`, eval `27`; doneReason `stop`
- Prototype label match: `True` (expected-from-label `unchanged`; not acceptance)

### pair-03 - prototype label `unusable-view`

- Synthetic: `True`; observationClass: `synthetic-development`
- Before SHA-256: `5f3aa82a36475e323334a76197ab29e78d20458382b137c31ce42fcf88fd4952`
- After SHA-256: `442382619ab9e23f44da91fae0127179cb324b33e21c4d62c4c09275d791b9d7`
- Verdict: `insufficient_evidence`; abstained: `True`
- Photographic flag: `False`; provider: `photographic`
- Summary: The second image is too dark to compare with the first.
- Timings (ms): wall `1052.04`, adapter `1051.25`, Ollama total `1050.52`, load `2.42`, prompt eval `385.21`, eval `552.68`
- Tokens: prompt `366`, eval `28`; doneReason `stop`
- Prototype label match: `True` (expected-from-label `insufficient_evidence`; not acceptance)

## Limitations

- Prototype harness on three synthetic pairs only; not a benchmark.
- No real photographs, sealed inputs, cloud services or paid providers were used.
- The model can be inconsistent; a label match here proves only that the local inference path executed and returned bounded structured output.
- Synthetic observations keep photographic:false and synthetic-development; this is never photographic acceptance.
