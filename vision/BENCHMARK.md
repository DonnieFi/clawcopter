# Vision benchmark — heldout synthetic pairs

**Evidence label:** synthetic fixtures only. No private ASC-2680 footage or live camera data was used.

- Fixture set: `fixtures/heldout`
- Model: `tiny_fixture.onnx` (generated fixture model: True)
- Model origin: generated locally from fixed colour constants; no external weights downloaded

## Totals

- Pairs evaluated: **24**
- Verdict correct: **24/24** (100.0%)
- Verdict errors: **0**
- Change-set exact matches: **24/24**
- Change-set errors: **0**
- Gift-count exact pairs (excluding expected insufficient views): **19/19**; total absolute count error **0**
- Abstentions (verdict `uncertain` or `insufficient_evidence`): **10**
  - Expected abstentions: 10
  - False abstentions (abstained when a firm answer was expected): 0
  - Missed abstentions (firm answer when abstention was expected): 0

## By expected category

| Category | Pairs | Verdict correct | Predicted verdicts |
| --- | ---: | ---: | --- |
| absent | 1 | 1 | unchanged=1 |
| added | 3 | 3 | changed=3 |
| insufficient_evidence | 5 | 5 | insufficient_evidence=5 |
| multi | 2 | 2 | changed=2 |
| partially_obscured | 3 | 3 | uncertain=3 |
| rearranged | 3 | 3 | changed=3 |
| removed | 3 | 3 | changed=3 |
| uncertain | 2 | 2 | uncertain=2 |
| unchanged | 2 | 2 | unchanged=2 |

## Change-type counts

```json
{
  "expected": {
    "added": 5,
    "partially_obscured": 3,
    "rearranged": 3,
    "removed": 5,
    "uncertain": 2
  },
  "predicted": {
    "added": 5,
    "partially_obscured": 3,
    "rearranged": 3,
    "removed": 5,
    "uncertain": 2
  },
  "exactMatchPairs": 24,
  "pairErrors": 0
}
```

## Errors

None in this split.

## Reproduce

```sh
cd vision && cargo build --release
python3 tools/benchmark.py --split heldout
```

Ground truth lives in `fixtures/<split>/manifest.json` and is never read by the detector. The dev split is used only for threshold calibration; this held-out report is generated from separate seeds.
