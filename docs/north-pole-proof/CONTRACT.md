# North Pole proof sprint contract

Status: local-only development on `development/north-pole-proof`. This document
is the shared interface and ownership agreement for the offline synthetic
prototype. It does not authorize publication, deployment, Gateway changes,
hardware flashing, live OpenShell runs, real-photo processing or blind
acceptance.

## One prototype, explicit boundaries

The offline prototype must run in one command and keep these stages distinct:

1. **Simulated human authorization** — an operator witness record is generated
   outside the run output, marked `simulated: true`, and bound to the exact
   route request and ordered observation digests.
2. **Rust mission validation** — the existing `mission-authorize` and
   `mission-check` binaries remain the authority. The approved route is
   authorized once; a kitchen detour is rejected by the Rust segment check and
   the approved route digest is unchanged.
3. **Simulated enforcement evidence** — a deterministic local simulation of the
   protected-manifest write boundary. It is `executed: false`,
   `simulated: true`, `enforcedBy: "offline-simulation"`, and must display
   `SIMULATED ENFORCEMENT · NOT OPENSHELL`. It is not OpenShell evidence.
4. **Photographic comparison interface** — a real, explicitly configured local
   inference adapter. The offline prototype calls it on generated synthetic
   household images (never development or sealed photographs). A missing,
   unreachable or malformed provider fails closed; no fixture, pixel diff or
   canned answer is substituted. Synthetic observations remain synthetic.
5. **Independent host verification** — the host re-runs Rust checks, rehashes
   bytes, recomputes the ordered observation digest, verifies witness binding,
   re-runs the declared provider and checks the simulated boundary labels.
6. **Native Ground Station presentation** — the native widget receives the
   handoff and a separate verification envelope through the trusted host
   gateway method `clawcopter.inspection`, never through imported JSON.
7. **Offline replay** — one documented command reproduces the run, verifies a
   saved bundle, refuses a mutated copy, and prints a judge-readable sequence.

Labels are fail-closed:

- A simulated denial is **not** OpenShell enforcement.
- A synthetic or inferred finding is **not** photographic acceptance.
- A fixture record can never display authentic `HOST VERIFIED`.
- In this offline prototype, the strongest label is
  `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT`; `passed` remains `false`.
- The existing `openshell-captured` path keeps its separate meaning and tests.

## Evidence and widget vocabulary

The existing `clawcopter.inspection.v1` handoff and
`clawcopter.inspection-evidence.v1` full record stay additive. The offline
prototype adds these explicit values/fields:

| Field | Offline prototype value | Meaning |
| --- | --- | --- |
| `executionMode` | `"offline-synthetic"` | OpenShell was not invoked. |
| `evidenceKind` | `"fixture"` | Not captured trusted execution. |
| `evidenceScope` (handoff) | `"simulated-enforcement-synthetic"` | Labelled offline prototype. |
| `observationClass` | `"synthetic-development"` | Generated/simulated images, not photos. |
| `photographicRecognition` | `false` | Inference ran, but acceptance is not claimed. |
| `trustedExecution` | `false` | No live enforcement claim. |
| `hostVerified` | `false` | No authentic host-verified claim; separate host check is labelled simulated. |
| `sandbox.simulated` | `true` | Simulated boundary. |
| `sandbox.executed` | `false` | No real sandbox ran. |
| `sandbox.enforcedBy` | `"offline-simulation"` | Not OpenShell. |
| `sandbox.integrityVerdict` | `"simulated-unchanged"` | Deterministic simulation evidence. |
| `sandbox.errno` | `13` | Labelled simulated permission denial. |
| `sandbox.denialLabel` | `"SIMULATED EACCES (13) · NOT OPENSHELL"` | Display text. |
| `simulatedPrototype` | `true` | Top-level prototype marker. |

The full record keeps `hostVerification.outcome` =
`"verified-offline-synthetic"` and `checkedArtifacts: true`; the handoff carries
a matching separate envelope:

```json
{
  "schema": "clawcopter.inspection-verification.v1",
  "ok": true,
  "runId": "insp-...",
  "evidenceKind": "fixture",
  "executionMode": "offline-synthetic",
  "simulated": true,
  "inspector": "offline-synthetic-harness",
  "dedicatedOpenClaw": false,
  "photographicRecognition": false,
  "manifestSha256": "<64-hex or null when no manifest>",
  "routeDigest": "<64-hex>",
  "observationsSha256": "<ordered observation digest>",
  "finding": {
    "status": "finding|no-change|abstention|uncertain",
    "summary": "<exact finding summary>",
    "inferenceProvider": "<provider>",
    "observationClass": "synthetic-development"
  },
  "denialErrno": 13,
  "verifier": "docs/openshell-proof/flyby_verify.py",
  "verifiedAt": "<ISO-8601 UTC>"
}
```

The envelope `finding` fields must exactly match the record's structured finding;
editing either side without the other fails verification. The widget maps
`simulated: true` to `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT`, never `HOST
VERIFIED`. A fixture scope remains `SYNTHETIC FIXTURE` even if an envelope
insists otherwise.

## Canonical ordered-observation digest

All three implementations (Python verifier, plugin host delivery, browser
widget) must compute the same SHA-256 over UTF-8 bytes. Fields separated by one
`\n`, including a trailing newline:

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

Fixed cross-language vector:

- `inspectionId`: `insp-contract-sample`
- `observationClass`: `synthetic-development`
- before id `before-1`, sha `"3" * 64`
- after id `after-1`, sha `"4" * 64`
- digest:
  `65a3a4a6243373e1718912d7bfd787fa4dc05e3a5dc27c5e330a6ca5a01d9868`

Record field `approvedObservationsSha256` and envelope field
`observationsSha256` both carry this digest. The widget must recompute it from
the ordered `observations.items` rather than trusting the record field. Swapping
image bytes while preserving role/order/envelope must fail the browser byte
hash check; swapping item digests, IDs, roles, or finding must fail the widget
model or envelope match.

## Trusted host delivery endpoint

The plugin registers read-only Gateway method `clawcopter.inspection` with
`{ scope: "operator.read", profileAccess: "required" }` and accepts only `{}`.
It reads only the configured host delivery directory (`pluginConfig.inspectionDeliveryDir`),
fixed filenames `inspection-widget.json` and `inspection-verification.json`.
It never accepts a caller path, never discovers another directory, and never
falls back to bundled fixtures.

Successful response shape:

```json
{
  "ok": true,
  "schema": "clawcopter.inspection-delivery.v1",
  "available": true,
  "trustedHost": true,
  "deliveredAt": "<ISO-8601 UTC>",
  "simulated": true,
  "record": { "...": "complete clawcopter.inspection.v1 handoff" },
  "verification": { "...": "separate clawcopter.inspection-verification.v1 envelope" }
}
```

When no delivery directory is configured, return
`{ ok: true, available: false, reason: "not-configured" }`. Missing, stale,
expired, malformed, mismatched, fixture-upgraded, substituted or replayed files
must fail closed with `ok: false` and a stable error code; never return a
partially trusted record. The widget polls this method only through
`host.request`, treats a failed/absent response as unavailable host delivery,
and retains existing JSON import as `IMPORTED / REPLAY`.

Required negative cases for delivery and widget:

- missing record or envelope;
- expired `expiresAt` / stale timestamp;
- different `runId`, route digest, manifest hash, denial errno or evidence kind;
- fixture scope trying to assert `HOST VERIFIED` or two observations swapped;
- observation aggregate digest mismatch even when roles/order/envelope look
  unchanged;
- resource bytes swapped between roles while declared hashes stay unchanged;
- simulated envelope replaced with an authentic label.

## File ownership (no overlapping edits)

| Owner | Paths |
| --- | --- |
| Agent 1 | `vision/**` |
| Agent 2 | `docs/openshell-proof/**`, except any new `docs/north-pole-proof/**` files; `mission/**` only if strictly required and reported |
| Agent 3 | `plugin/index.cjs`, `plugin/src/**`, `plugin/adapter/src/**`, `plugin/tests/**`, `plugin/INSPECTION.md`, `plugin/README.md`, `plugin/PACKAGING.md`, `plugin/openclaw.plugin.json` |
| Agent 4 | `widget/src/**`, `widget/test/**`, `widget/README.md`, `widget/PACKAGING.md` |
| Agent 5 | `scripts/north-pole-replay.*`, `docs/north-pole-proof/REPLAY.md`, `docs/north-pole-proof/DEMO-PREP.md`, `docs/north-pole-proof/JUDGE-CHECKLIST.md`, ignored `private/north-pole-prep/**` |
| Lead | `docs/north-pole-proof/CONTRACT.md`, `docs/contract/**`, `plugin/browser/**`, `plugin/dist/**`, top-level README/PLAN/AGENTS, integration and final review |

Agents may add tests only under their owned test paths. Do not edit generated
browser assets or committed plugin bundles. Do not edit another owner’s files;
report an interface gap to the lead instead. No agent may access
`private/photos/dev`, sealed inputs, real household photographs, or launch live
OpenShell/hardware/Gateway operations.

## Offline prototype command contract

The lead will expose one command from the repository root after integration:

```sh
scripts/north-pole-replay.sh
```

The prototype producer interface is:

```sh
docs/openshell-proof/run-flyby.sh run \
  --mode simulated-prototype \
  --out <fresh-directory> \
  --before <synthetic-before.png> \
  --after <synthetic-after.png> \
  --provider photographic \
  --simulate-operator-authorization
```

A fresh output directory contains at least `inspection-evidence.json`,
`inspection-widget.json`, `inspection-verification.json`, the ordered
observation files and the simulated-enforcement evidence. The replay command
runs offline, requires no board, Gateway, network account or paid service,
uses only generated/labelled synthetic images, builds the local Rust mission
tools when needed, invokes the local photographic provider when configured and
fails closed when it is not, verifies the full record, rejects a mutated copy,
and prints the ordered stage labels. Clean-checkout prerequisites and expected
output are documented by Agent 5 in `REPLAY.md`.
