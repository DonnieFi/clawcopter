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
| `offline-synthetic` | Host Rust authority and synthetic comparison; may include the labelled offline simulated-enforcement prototype. OpenShell was not invoked. | false |
| `openshell-captured` | Host captured an OpenShell run and recomputed the artifacts. Dedicated OpenClaw synthetic captures use `evidenceScope: openshell-enforced-dedicated`. | true only when the verifier says so |
| `recorded-photograph` | Authorized recorded-photo comparison by the dedicated `clawcopter-inspector` OpenClaw agent inside OpenShell (`evidenceScope: recorded-photo`). Still requires sealed human acceptance. | true only for verified dedicated OpenClaw captures |
| `imported-replay` | A file presented without a matching host run. | false |

The offline prototype handoff uses `evidenceScope: "simulated-enforcement-synthetic"`
and a separate `clawcopter.inspection-verification.v1` envelope with
`simulated: true`, `evidenceKind: "fixture"`, `executionMode:
"offline-synthetic"`, `inspector: "offline-synthetic-harness"` and
`dedicatedOpenClaw: false`. The widget must display `SIMULATION VERIFIED · NOT
LIVE ENFORCEMENT`, never authentic `HOST VERIFIED`, and `passed` remains false.
A simulated EACCES is not OpenShell enforcement. A synthetic finding from a
real local photographic inference adapter is not photographic acceptance.

Modes must not silently downgrade. A failed OpenShell launch does not become
`offline-synthetic`. Synthetic observations must not become
`recorded-photo` or set `photographicRecognition` to true.

## Dedicated OpenClaw-in-OpenShell captures

Dedicated records are additive and remain backwards compatible with the offline,
simulated-prototype and standalone workload records, which are strictly locked
to `dedicatedOpenClaw: false` and `photographicRecognition: false`.

A dedicated capture adds:

- `inspector: "clawcopter-inspector"` and `dedicatedOpenClaw: true`;
- `openclawSession` (`agentId`, non-empty `sessionKey`, `transcriptSha256`,
  `sandboxBackend: "openshell"`, `workspaceAccess: "none"`);
- `spatialPolicy` (`spatialBoundarySha256`, `compiledPolicySha256`,
  `allowedZones`, `deniedZones`) matching the compiled spatial policy;
- `enforcementProbes` with all three denied probes:
  `restrictedZoneRead` (kitchen EACCES/EPERM), `protectedManifestWrite`
  (protected manifest append EACCES/EPERM) and `outboundNetwork` (denied);
- `witnessSigned: true` for the HMAC-SHA256 operator approval witness, which the
  host verifier checks against the operator key;
- `evidenceScope`:
  - `openshell-enforced-dedicated` for dedicated synthetic development
    observations (`executionMode: openshell-captured`,
    `photographicRecognition: false`), or
  - `recorded-photo` only when `observationClass: recorded-photo`,
    `photographicRecognition: true`, `dedicatedOpenClaw: true`,
    `hostVerified: true`, `trustedExecution: true`, `simulated: false`,
    `executionMode: recorded-photograph`, `comparison.photographic: true` and
    `comparison.occurredAfterDenial: true`.

The host verifier (`verify_dedicated_openclaw` in `flyby_verify.py`) requires
the operator key, re-verifies the signed witness, recompiles the spatial
boundary and validates the effective policy with `compile_spatial_policy.py`,
checks all three probe denials plus the unchanged pre/post/downloaded protected
manifest hashes, checks the OpenClaw transcript SHA-256, and rejects any
`recorded-photo` observation whose before or after SHA-256 matches any synthetic
fixture in `vision/fixtures/simulated/manifest.json`. A standalone workload or
offline/simulated record can never be upgraded to a dedicated inspector or to
photographic recognition.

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

## Canonical ordered-observation and finding binding

The host verifier, trusted plugin delivery and browser widget all compute the
same ordered observation digest over UTF-8 bytes (one `\n` after every line,
including the last):

```text
clawcopter.ordered-observations.v1
<inspectionId>
<observationClass>
before
<before item id>
<before item sha256>
after
<after item id>
<after item sha256>
```

Both the handoff's `approvedObservationsSha256` and the verification envelope's
`observationsSha256` carry this digest. The widget recomputes it from the ordered
items, so swapping item payloads, IDs, roles, hashes or the aggregate fails.

`clawcopter.inspection-verification.v1`
([schema](schemas/inspection-verification.schema.json)) is a separate object with
`schema`, `ok`, `runId`, `evidenceKind`, `executionMode`, `simulated`,
`inspector`, `dedicatedOpenClaw`, `photographicRecognition`, `manifestSha256`,
`routeDigest`, `observationsSha256`, `finding` (`status`, `summary`,
`inferenceProvider`, `observationClass`), `denialErrno`, `verifier` and
`verifiedAt`. Editing the finding or any bound hash without the envelope must
fail the widget verification check.

The read-only Gateway method `clawcopter.inspection` delivers the handoff and
envelope together from a host-configured `inspectionDeliveryDir` (fixed files
`inspection-widget.json` and `inspection-verification.json`). It accepts only
`{}` params, has no caller-selected path and no fallback discovery. Imported
JSON remains `IMPORTED / REPLAY`; a fixture record cannot be promoted to
`HOST VERIFIED` by an envelope.

## Ground Station handoff

`widgetHandoff` uses the current widget vocabulary:

- offline and representative samples use `evidenceScope: synthetic-fixture`
  so the current widget cannot show a pass
- the labelled offline prototype uses
  `simulated-enforcement-synthetic` with a complete handoff and a separate
  simulated verification envelope
- a verified OpenShell run with synthetic observations uses
  `openshell-enforced-synthetic`, `photographicRecognition: false`, and
  `observationClass: synthetic-development` (legacy `synthetic-fixture` remains
  readable). The standalone synthetic runner preserves the approved P6 bytes
  as inline `image/x-portable-pixmap` resources (2–256 pixels per axis, RGB8).
  Hashes cover the original PPM header and pixels, never the browser-only PNG
  preview. New captures record `comparison-started` after `denial-recorded`;
  older captures without this event cannot establish fresh continuation.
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
