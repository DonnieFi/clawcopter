# Inspection evidence v1

Status: **shared contract** for Operation Santa’s Flyby. The security branch
owns this producer and the host verifier. The station branch owns presentation.
Hardware telemetry stays on the existing diagnostics and estimator schemas.
This record is not device telemetry and is not photographic acceptance.

## What already existed

| Existing artifact | Role | Limit |
| --- | --- | --- |
| `clawcopter.inspection.v1` in `widget/src/inspection.js` | Narrow Ground Station handoff | Fixture scope is never a pass. It does not carry the route digest, segment, provider, or event order. |
| `clawcopter.protected-manifest.v1` | Sandbox binding of run id, tree scope, and one observation-file SHA-256 | No geometric route. A Python string check is not the mission authority. |
| `clawcopter.inspection-report.v2` | Workload report after the protected write attempt | Self-reported hashes are not host verification. |
| `clawcopter.vision.inspection.v1` | Synthetic ONNX fixture comparison | Not a photographic detector. Not selected by this contract’s default provider. |

`widget/src/inspection.js` ignores unknown fields. Additive fields on the
handoff must not be required for the current widget. New semantics live in
`clawcopter.inspection-evidence.v1`. `widgetHandoff` is the only object the
current widget should read.

## Field mapping

| Requirement | Evidence field | Existing field |
| --- | --- | --- |
| Version | `schema` = `clawcopter.inspection-evidence.v1` | widget `schema` stays `clawcopter.inspection.v1` inside `widgetHandoff` |
| Fresh inspection id | `inspectionId` | widget `runId` is the same id |
| Provenance and mode | `provenance`, `executionMode`, `evidenceKind` | widget `evidenceKind`, `evidenceScope` |
| Operator authorization | `operatorAuthorization` | not in the widget record |
| Exact approved route | `approvedRoute.waypoints` and `humanReadable` | widget `approvedRoute` is the short label `Christmas tree` |
| Approved route digest | `approvedRoute.digest`, before/after rejection copies | mission-engine SHA-256, not a Python reimplementation |
| Observation ids and hashes | `observations[]` | manifest `approved_observations.sha256` is the binding-file hash |
| Observation class | `observationClass` | widget `observationClass` |
| Kitchen detour | `kitchenDetour` | widget `kitchenDecision` is only `rejected` or omitted |
| Offending segment | `kitchenDetour.offendingSegment` | Rust message `route segment N crosses …` |
| Sandbox identity | `sandbox.identity`, `uid`, `gid` | OpenShell `sandbox get` / `id` capture |
| Policy identity | `sandbox.policyIdentity` | effective policy text and policy hash |
| Protected operation | `sandbox.attemptedOperation` | denial `write_attempt.operation` |
| Numeric errno | `sandbox.errno` | widget `openshell.errno` |
| Manifest hashes | `sandbox.manifestSha256Before` / `After` | host recomputation, not the workload claim alone |
| Integrity verdict | `sandbox.integrityVerdict` | widget `openshell.hashUnchanged` |
| Work after denial | `comparison.occurredAfterDenial` and `events` | widget `finding.summary` |
| Provider | `comparison.provider` | vision fixture id is separate and not implicit |
| Host outcome | `hostVerification.outcome` | a JSON flag is not sufficient; see trust boundary |
| Ordering | `events[].seq` | none previously |

`hardwareTelemetry` is always `not-included`. Estimator samples, Wi-Fi, and
heap belong to the telemetry contract. A connected node is not inspection
progress.

## Execution modes

| `executionMode` | Meaning | `trustedExecution` |
| --- | --- | --- |
| `offline-synthetic` | Host Rust authority and synthetic comparison. OpenShell was not invoked. | false |
| `openshell-captured` | Host captured an OpenShell run and recomputed the artifacts. | true only when the verifier says so |
| `recorded-photograph` | Reserved. The photographic provider is not available. | false |
| `imported-replay` | A file presented without a matching host run. | false |

Modes must not silently downgrade. A failed OpenShell launch does not become
`offline-synthetic`. Synthetic observations must not become
`recorded-photo` or set `photographicRecognition` to true.

## Trust boundary

The host verifier may trust only what it recomputes:

- It re-executes `mission-check` on the stored approved route and on the
  stored kitchen detour. The detour’s offending segment comes from that Rust
  process. OpenShell does not validate geometry.
- It re-hashes observation files, the protected manifest, and the
  authorization receipt.
- It re-runs the declared comparison provider on the observation bytes and
  rejects a substituted finding.
- It treats workload JSON as untrusted input. Matching hashes, numeric
  `EACCES`/`EPERM`, policy text, and identity captures are necessary for
  `openshell-captured`. They are still host-side artifacts: a hand-written
  directory can satisfy the file checks. Only an operator run of
  `docs/openshell-proof/run-flyby.sh` on this machine is a live enforcement
  demonstration. Unit tests are labelled as such.
- Imported JSON alone is never trusted execution.
- The ESP32 did not capture the observations. The mission engine does not
  command motors.

## Ground Station handoff

`widgetHandoff` uses the current widget vocabulary:

- offline and representative samples use `evidenceScope: synthetic-fixture`
  so the current widget cannot show a pass
- a verified OpenShell run with synthetic observations uses
  `openshell-enforced-synthetic`, `photographicRecognition: false`, and
  `observationClass: synthetic-fixture` (the widget’s word for “not a
  photograph”)
- `recorded-photo` is not emitted until a real photographic provider and
  authorized photographs exist

The committed file
`docs/contract/fixtures/inspection/representative-synthetic.json` is a shape
sample for the station branch. It is not a live run and not photographic
acceptance.

## Later photographs

1. Keep this schema and the mission, sandbox, and verifier path.
2. Select provider `photographic` explicitly. It must fail until a real
   adapter exists. It must not call the synthetic pixel provider or the
   generated ONNX fixture.
3. Supply authorized neutral before/after files. Do not include an answer
   key, expected verdict, or repository metadata in the inspector input.
4. Record `observationClass: recorded-photo` only for those files.
5. Sealed human acceptance stays `drone-kma.31`.
