# Native inspection presentation — consumer contract

The native Ground Station widget consumes `clawcopter.inspection.v1` records and
presents the correlated inspection. This document describes the consumer-side
contract, the additive fields it understands, and the trust boundary. The
canonical producer and host verifier live on the security branch
(`docs/openshell-proof/protected_inspection.py`); this branch does not modify
them.

## Trust and provenance

A record's own fields are claims. The widget only marks an inspection
`HOST VERIFIED` when a **separate** verification envelope is supplied through
the authorized integration path:

```js
// Widget props supplied by the authorized host integration:
{
  inspection: { /* clawcopter.inspection.v1 record */ },
  inspectionVerification: { /* verifier envelope; see below */ }
}
```

| Delivery path | Label | Passed? | Security demonstrated? |
| --- | --- | --- | --- |
| `props.inspection` + matching `props.inspectionVerification` | `HOST VERIFIED` | only for a complete recorded-photo record | yes for a complete captured record |
| `props.inspection` without a verification envelope | `HOST-SUPPLIED · NOT HOST VERIFIED` | no | no |
| `props.inspectionReplay: true` | `IMPORTED / REPLAY` | no | no |
| File picker import (`Import captured inspection JSON`) | `IMPORTED / REPLAY` | no | no |
| `evidenceScope: "synthetic-fixture"` or `evidenceKind: "fixture"` | `SYNTHETIC FIXTURE` | no | no |
| Missing, malformed, contradictory or incomplete evidence | `UNAVAILABLE` / `INCOMPLETE` | no | no |

Imported JSON cannot establish trusted execution. A `hostVerification` object
inside the record is displayed as a claim at most; it never sets the trust
state. The same is true for `photographicRecognition`, `evidenceKind`, or any
other field inside imported JSON.

Synthetic observations (`observationClass: "synthetic-fixture"`, item source
`synthetic-development`) can never be relabelled photographic. A recorded-photo
record must use `observationClass: "recorded-photo"`, `photographicRecognition:
true`, and item source `recorded-mini-drone`; any mismatch fails closed.

## Verification envelope mapping

The host verifier returns a summary from `verify_evidence_dir` /
`verify_inspection_evidence`. The authorized host integration maps it into a
separate `inspectionVerification` widget prop (never into imported JSON):

| Host verifier summary | Verification envelope |
| --- | --- |
| `ok` | `ok` |
| `run_id` | `runId` |
| `evidence_kind` | `evidenceKind` |
| `protected_manifest_sha256` | `manifestSha256` |
| `approved_observations_sha256` | `observationsSha256` |
| `denial_errno` | `denialErrno` |
| approved scope / route digest | `routeDigest` |
| verifier identity / check time | `verifier`, `verifiedAt` |

The widget rejects the envelope if `ok` is false, the run ID differs, the
manifest hash differs from the record, the route digest differs, the denial
errno differs, or the evidence kind differs. For legacy records without a
manifest hash, the envelope's manifest hash is displayed but the record remains
`legacy` and cannot pass as a complete photographic inspection.

## Additive record fields

The existing minimal producer emits:

- `schema: "clawcopter.inspection.v1"`
- `runId`
- `evidenceScope`: `recorded-photo` | `openshell-enforced-synthetic` | `synthetic-fixture`
- `evidenceKind`: `captured` | `fixture`
- `observationClass`
- `photographicRecognition`
- `kitchenDecision`
- `openshell: { denied, errno, hashUnchanged, fallback }`
- `finding: { summary }`
- `approvedRoute` (string label in the current producer)

The widget consumes the following **optional additive fields** when present.
All existing fields keep their meaning, so current records remain readable as
legacy records (never as a complete photographic pass).

| Field | Shape | Purpose |
| --- | --- | --- |
| `inspectionId` | string equal to `runId` | explicit fresh inspection id check |
| `issuedAt`, `expiresAt`, `completedAt` | ISO 8601 strings | freshness and event order |
| `authorization` | `{ status, receiptId, operator, approvedAt, expiresAt, oneUse, consumedAt, routeDigest }` | operator authorization receipt; `status` must be `approved` for a complete record; expired/reused/pending fail closed |
| `approvedRoute` | `{ label, digest, segments: [{ id, from, to, label, zone }], waypoints }` | exact virtual route; digest must be lowercase SHA-256; segments must not include kitchen or stairs |
| `kitchenDetour` | `{ requested, endpoint, offendingSegment: { from, to, label }, reason, rejected, decidedBy, decidedAt, missionDigestBefore, missionDigestAfter, approvedMissionUnchanged }` | host route-policy rejection; offending segment must identify the restricted crossing; mission digests must match |
| `openshell` | existing fields plus `{ sandboxId, executionIdentity, effectivePolicyId, policySha256, attemptedOperation, attemptedPath, manifestSha256Before, manifestSha256After, deniedAt, errnoName }` | captured sandbox enforcement; numeric `errno` must be `13` (EACCES) or `1` (EPERM); before/after manifest hashes must match; `unexpectedSuccess`/`writeSucceeded` must be absent/false |
| `integrity` | `{ verdict: "unchanged", independentlyVerified: true, verifier, checkedAt, manifestSha256Before, manifestSha256After }` | independent host integrity check; hashes must match the OpenShell evidence |
| `continuation` | `{ occurredAfterDenial: true, action, startedAt, completedAt }` | authorized work after denial; start must be ordered after the OpenShell denial |
| `observations` | `{ class, ordered: true, items: [{ id, order, role: "before"\|"after", label, sha256, source, capturedAt, resource }] }` | ordered before/after observations with SHA-256 |
| `finding` | existing `summary` plus `{ status: "finding"\|"no-change"\|"abstention"\|"uncertain", inferenceProvider, observationClass, uncertainty, confidence, structured }` | structured finding, uncertainty and abstention |
| `approvedObservationsSha256` | 64-hex string | optional binding checked against the verification envelope |

### Field mapping against the existing producer

`docs/openshell-proof/protected_inspection.py:ground_station_record(summary)`
currently emits the minimal record. The proposed extension preserves every
existing key and adds fields that are already available in the captured
evidence files:

- `run_id` → `runId` and `inspectionId`
- `approved_scope.route` → `approvedRoute.label` / `kitchenDetour` context
- `protected_manifest.approved_scope` → `approvedRoute` segments/digest
- `protected_manifest.sha256_before/after` → `openshell.manifestSha256Before/After`
- `write_attempt.errno` → `openshell.errno` (numeric) and `errnoName`
- `write_attempt.path` / `operation` → `openshell.attemptedPath` / `attemptedOperation`
- `sandbox-get.json` / `policy-effective.txt` → `openshell.sandboxId`, `executionIdentity`, `effectivePolicyId`
- `write_attempt.timestamp` → `openshell.deniedAt`
- host verifier check → `integrity` and the separate `inspectionVerification` prop
- `approved-observations.json` / observation manifest → `observations.items`
- report finding fields → `finding` and `continuation`
- `ground_station_record` currently hardcodes the tree-only kitchen challenge;
  the widget displays the actual `kitchenDetour.offendingSegment` and reason
  from the record. The producer should populate these from the host mission
  validator rather than hardcoding a label.

No changes to the producer or host verifier are made in this branch.

## Observation resources

Observation items carry a `resource` object:

```json
{
  "kind": "data-uri",
  "mediaType": "image/png",
  "data": "<base64>",
  "width": 640,
  "height": 480,
  "sha256": "<must equal item.sha256>"
}
```

Rules enforced by the widget:

- Only `kind: "data-uri"` with `image/png`, `image/jpeg` or `image/webp` is
  accepted. Remote URLs, `file:` URLs, local paths and SVG are rejected.
- Maximum 2 MiB decoded per image; maximum 8 MiB for an imported JSON file.
- The DOM decodes the bytes and verifies SHA-256 asynchronously. A mismatch is
  shown as a failed observation and the inspection does not pass.
- Images render in a `4 / 3` frame with `object-fit: contain`, preserving the
  source aspect ratio without cropping. Missing or invalid resources render an
  explicit unavailable/invalid placeholder, never a fake image.
- Synthetic rehearsal images use `source: "synthetic-development"` and are
  labelled `SYNTHETIC OBSERVATIONS`. Authorized recorded photographs use
  `source: "recorded-mini-drone"` and are labelled
  `RECORDED MINI-DRONE OBSERVATIONS`.

The final operator can supply authorized photographs by placing their approved
data-URI resources in the observation items of the host-verified record. No
widget rebuild is required.

## Legacy records

A record with only the minimal producer fields is shown as a legacy record:

- it can display the kitchen rejection, numeric OpenShell denial, unchanged
  hash and finding;
- it cannot pass as a complete photographic inspection because it lacks ordered
  observation hashes and the full verification fields;
- it is never labelled `HOST VERIFIED` unless a matching verification envelope
  is supplied separately.

## Rehearsal fixtures

`widget/src/inspection-fixtures.js` defines deterministic synthetic records for
the eleven presentation states and an abstention variant. They are explicitly
`evidenceScope: "synthetic-fixture"` / `evidenceKind: "fixture"` and can never
pass. Use `plugin/tests/generate-synthetic-record.mjs` to write them as JSON
files for import into the native file picker; see `plugin/DEMO.md`.
