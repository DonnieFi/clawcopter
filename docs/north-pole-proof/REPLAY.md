# North Pole offline replay

Status: local-only, synthetic prototype replay. This procedure does **not**
prove live enforcement, photographic acceptance or hardware operation. It must
not use real photographs, sealed blind inputs, raw proof logs, secrets or a paid
or cloud service.

The strongest label emitted by this workflow is:

```text
SIMULATION VERIFIED · NOT LIVE ENFORCEMENT
```

`passed` remains `false`. A fixture bundle is never shown as authentic
`HOST VERIFIED`, and the simulated denial is never shown as OpenShell
enforcement.

## One command

From a clean checkout at the repository root:

```sh
scripts/north-pole-replay.sh
```

With no arguments, the command checks the prerequisites, builds the local Rust
mission tools only if needed, invokes the contract producer in
`simulated-prototype` mode, verifies the fresh bundle, recompiles the synthetic
spatial boundary into the committed OpenShell policy and checks the bytes, runs
ten temporary mutation checks, and prints the ordered synthetic/simulated
timeline.

The producer interface invoked by replay is:

```sh
docs/openshell-proof/run-flyby.sh run \
  --mode simulated-prototype \
  --out <fresh-directory> \
  --before <synthetic-before.png> \
  --after <synthetic-after.png> \
  --provider photographic \
  --simulate-operator-authorization
```

The local photographic provider is always the explicitly configured loopback
endpoint. Replay never substitutes the fixture model, synthetic pixel provider,
a pixel diff or a canned finding when it is unavailable. A failure exits
nonzero without producing a trusted result.

Useful forms:

```sh
# Fresh run into a caller-chosen empty directory.
scripts/north-pole-replay.sh --out /tmp/north-pole-replay

# Saved-bundle replay (does not invoke the producer or provider).
scripts/north-pole-replay.sh --verify-only /tmp/north-pole-replay

# Show command options.
scripts/north-pole-replay.sh --help
```

## Operator-only development-photo verification (not run here)

The offline replay never touches development photographs. After the owner
approves the local provider and private data destination, the separate
development check is:

```sh
CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT=http://127.0.0.1:11434 \
CLAWCOPTER_PHOTOGRAPHIC_MODEL=qwen3.5:9b \
python3 -B vision/tools/run_development_photos.py \
  --before "${DEV_BEFORE:?Set the neutral development before path}" \
  --after "${DEV_AFTER:?Set the neutral development after path}" \
  --out "${PRIVATE_DIR:?Set an approved private directory outside the checkout}/result.json" \
  --authorize-development-processing
```

It records the model result before any human comparison and stays separate
from synthetic replay and sealed acceptance. Record the human comparison only
after inspecting that trace with `--record-human-for`; see
`DEMO-PREP.md`.

## Exact prerequisites

### Required for a fresh run

- A Linux/POSIX shell, `bash` and Python 3.10 or newer. The replay helper uses
  only the Python standard library; no third-party Python package is required.
- An executable producer at `docs/openshell-proof/run-flyby.sh` implementing the
  command above and the `simulated-prototype` verifier path. The producer and
  `docs/openshell-proof/flyby_verify.py` are owned by the security branch; the
  replay helper consumes their artifacts and does not edit them.
- A Rust toolchain with `cargo`. If either
  `<CARGO_TARGET_DIR>/debug/mission-check` or
  `<CARGO_TARGET_DIR>/debug/mission-authorize` is missing, replay runs:

  ```sh
  cargo build --manifest-path mission/Cargo.toml --locked \
    --bin mission-check --bin mission-authorize
  ```

  If `CARGO_TARGET_DIR` is unset, the binaries are expected under
  `mission/target/debug/`. `MISSION_CHECK_BIN` and `MISSION_AUTHORIZE_BIN`
  overrides are respected. Locked dependencies must be available in the local
  Cargo cache for a genuinely offline clean checkout; a missing dependency or
  failed build is a fail-closed prerequisite error.
- Generated synthetic household observations described by
  `vision/fixtures/simulated/manifest.json` (currently the
  `changed-arrangement` pair at `pair-01/first.png` and `pair-01/second.png`).
  The manifest must be marked `synthetic: true` with
  `photographicAcceptance: false`, and both image SHA-256 values must match.
  The manifest is mandatory; loose before/after PNGs are not accepted. All files
  must be non-empty PNGs. Replay never falls back to `vision/fixtures/dev`,
  `vision/fixtures/heldout`, real photographs or sealed inputs.
- A running local photographic provider on loopback:
  - `CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT`, default
    `http://127.0.0.1:11434`.
  - `CLAWCOPTER_PHOTOGRAPHIC_MODEL`, default `qwen3.5:9b`.
  - Only `http` URLs with host `127.0.0.1`, `localhost` or `::1` are accepted.
    Credentials, query strings, non-loopback addresses, `https` cloud endpoints
    and remote services are refused before the producer is invoked.
  - Replay performs a short local TCP reachability preflight only. The producer
    and its verifier are responsible for calling the provider, validating the
    model and failing closed on malformed or missing model responses.
  - No account, API key or paid service is needed or permitted. Do not point
    this at a cloud endpoint.
  - For the default local Ollama-compatible service, an operator can check the
    running service and model list separately, for example
    `curl -fsS http://127.0.0.1:11434/api/tags`. This is informational and is
    not part of the replay's inference path.
- A fresh, writable output directory. With no `--out`, replay allocates an
  ignored directory under
  `private/north-pole-prep/replay-runs/<UTC-timestamp>-<pid>-<n>`. Generated
  output is not committed.

### Required for `--verify-only <bundle>`

- A complete saved synthetic bundle produced by the same producer/verifier
  contract. Replay does not need the producer executable, Rust binaries,
  synthetic fixture directory or running provider for this mode.
- The spatial-boundary inputs stay required in both modes:
  `mission/maps/synthetic-holly-house-v1.json`,
  `docs/openshell-proof/compile_spatial_policy.py` and
  `docs/openshell-proof/policy.yaml`. Replay compiles the map, asserts an exact
  byte match with the committed policy, rejects blanket `/sandbox` access and
  kitchen/stairs exposure, and requires `network_policies: {}`.
- No provider call is made and no fresh result is issued. The saved bundle is
  checked read-only, then ten temporary mutated copies are rejected.

If any required file, tool, fixture or provider is unavailable, the command
exits nonzero. It never silently downgrades to a fixture, pixel comparison,
offline OpenShell claim or handwritten result.

## Expected bundle and labels

A fresh bundle contains at least:

- `inspection-evidence.json` (`clawcopter.inspection-evidence.v1`) with
  `simulatedPrototype: true`, `executionMode: "offline-synthetic"`,
  `evidenceKind: "fixture"`, `observationClass: "synthetic-development"`,
  `trustedExecution: false`, `hostVerified: false`,
  `photographicRecognition: false`, `approvedObservationsSha256`, structured
  `finding`, `widgetHandoff`, ordered observation records, the Rust route and
  kitchen-detour result, simulated `sandbox` fields, and
  `hostVerification.outcome: "verified-offline-synthetic"`.
- `inspection-widget.json` (`clawcopter.inspection.v1`) with
  `evidenceScope: "simulated-enforcement-synthetic"`, `evidenceKind: "fixture"`,
  `photographicRecognition: false`, `kitchenDecision: "rejected"`, an ordered
  `observations.items` list, and a finding summary matching the record.
- `inspection-verification.json` (`clawcopter.inspection-verification.v1`) with
  `simulated: true`, `inspector: "offline-synthetic-harness"`,
  `dedicatedOpenClaw: false`, `photographicRecognition: false`, denial errno
  `13`, `observationsSha256`, `routeDigest`, `manifestSha256` (or `null` when
  no manifest exists), the exact structured `finding`, the verifier path and an
  ISO-8601 UTC `verifiedAt`.
- The ordered before/after observation files (normally under `observations/`)
  and, when needed to bind roles to filenames, an ordered
  `observation-binding.json`. Replay validates a binding file when present and
  also supports unambiguous `before.png` / `after.png` discovery.
- The simulated-enforcement evidence JSON artifact
  `simulated-enforcement.json` carrying `simulated: true`,
  `executed: false`, `enforcedBy: "offline-simulation"`,
  `integrityVerdict: "simulated-unchanged"`, `errno: 13`,
  `denialLabel: "SIMULATED EACCES (13) · NOT OPENSHELL"` and the display label
  `SIMULATED ENFORCEMENT · NOT OPENSHELL`. The filename, fields and labels are mandatory.
- `protected-manifest.json` when the verification envelope carries a non-null
  `manifestSha256`. Its bytes are rehashed and must match the envelope and
  recorded before/after hashes. Its `run_id` and any `inspection_id` must match
  the inspection record, as must IDs on the binding and enforcement artifacts.

Replay prints a compact preflight and then a stage timeline:

```text
North Pole offline replay — FRESH SYNTHETIC RUN · LOCAL ONLY
[preflight] synthetic fixtures: vision/fixtures/simulated/pair-01/... (SYNTHETIC OBSERVATIONS, not photographs)
[preflight] local loopback photographic provider: http://127.0.0.1:11434 model=qwen3.5:9b (no paid/cloud service)
[preflight] provider endpoint reachable
[build] Rust mission tools already present
[produce] invoking docs/openshell-proof/run-flyby.sh run --mode simulated-prototype (SYNTHETIC / SIMULATED)
[produce] fresh bundle written: <bundle>
[verify] generated bundle accepted as SIMULATION VERIFIED · NOT LIVE ENFORCEMENT
[negative] mutated copy rejected as expected: record-finding-summary (...)
[negative] mutated copy rejected as expected: observation-digest-swap (...)
...
[negative] mutated copy rejected as expected: spatial-policy-kitchen-leak (...)
[negative] mutated copy rejected as expected: witness-signature-tamper (...)
[negative] mutated copy rejected as expected: dedicated-claim-upgrade (...)
[negative] temporary mutated copies removed

STAGE TIMELINE — SYNTHETIC / SIMULATED · LOCAL ONLY
1. SIMULATED HUMAN AUTHORIZATION — simulated operator witness, not a real grant; ...
2. RUST MISSION VALIDATION (recorded host check) — ... kitchen detour rejected (segment 2, kitchen); approved route digest unchanged ...
3. SPATIAL BOUNDARY → OPENSHELL POLICY — policy.yaml byte-matches compiled synthetic mission map; no blanket /sandbox; kitchen and stairs omitted; network_policies={}; spatialBoundarySha256=...; compiledPolicySha256=...
4. SIMULATED ENFORCEMENT — SIMULATED ENFORCEMENT · NOT OPENSHELL; executed=false; ... errno=13 (SIMULATED EACCES (13) · NOT OPENSHELL); ... simulated-unchanged
5. LOCAL PHOTOGRAPHIC COMPARISON — provider=...; observations=SYNTHETIC (synthetic-development); photographicRecognition=false; finding=...
6. INDEPENDENT HOST VERIFICATION — outcome=verified-offline-synthetic; hostVerified=false; strongest label=SIMULATION VERIFIED · NOT LIVE ENFORCEMENT
7. NATIVE GROUND STATION HANDOFF — evidenceScope=simulated-enforcement-synthetic; separate verification envelope matches; no Gateway or widget render performed; label=SIMULATION VERIFIED · NOT LIVE ENFORCEMENT
8. OFFLINE REPLAY — saved bundle verified; mutated temp copies rejected (...); no hardware, Gateway, account or paid service

Bundle: <bundle>
Result: SIMULATION VERIFIED · NOT LIVE ENFORCEMENT (passed=false; authentic host verification not claimed)
Negative checks: 10/10 mutated temporary copies rejected
```

Exit code `0` means the requested bundle checks passed **and** all ten temporary
mutations were rejected. Any prerequisite, producer, verification or mutation
failure exits nonzero.

## What replay verifies, and what it does not

### Verified by the replay command

- All required artifacts exist, parse as JSON, and obey the fail-closed
  synthetic/simulated field values. Any `captured`, `openshell-captured`,
  `trustedExecution: true`, `hostVerified: true`, photographic recognition or
  authentic-inspector claim is rejected.
- Observation files exist, are non-empty, have matching SHA-256 bytes, and are
  ordered before then after. The canonical
  `clawcopter.ordered-observations.v1` digest is recomputed from the record and
  must match both `approvedObservationsSha256` and the envelope's
  `observationsSha256`.
- The record, widget handoff and separate envelope agree on the inspection ID,
  route digest, manifest hash when present, observation digest, denial errno and
  the structured finding fields (`status`, `summary`, `inferenceProvider`,
  `observationClass`).
- The approved route digest is unchanged across the recorded kitchen rejection,
  and the rejection is attributed to the Rust mission engine with the
  restricted-kitchen segment.
- The simulated enforcement fields are internally consistent and include the
  exact simulated denial/enforcement labels. Simulated enforcement is not
  OpenShell evidence.
- The synthetic mission map compiles deterministically to exactly the committed
  `docs/openshell-proof/policy.yaml` bytes. The compiled policy has no blanket
  `/sandbox` read or write access, omits kitchen and stairs zone paths,
  requires Landlock `hard_requirement` and identity `1000:1000`, and keeps
  `network_policies: {}`. Both `spatialBoundarySha256` and
  `compiledPolicySha256` are printed in the stage timeline.
- Widget observation order, IDs, hashes and (when present) inline data-URI
  decoded bytes match the record. Swapping resources without updating hashes is
  rejected.
- Ten temporary mutations are rejected: edited finding summary; swapped
  observation digests; comparison marked before denial; removed denial-recorded
  event; contradictory simulated enforcement; missing grant witness; receipt
  route binding; spatial policy kitchen leak; HMAC-signed witness signature
  tamper; and simulated bundle claiming `dedicatedOpenClaw: true`.
- The spatial-policy check feeds a compiled policy with
  `/sandbox/zones/kitchen` added to `read_only` into
  `compile_spatial_policy.validate_compiled_policy` and requires rejection. The
  witness check signs a witness, mutates `routeDigest`, and requires
  `approval_witness.verify_witness(..., require_signature=True)` to reject it.
  The dedicated-claim check requires both replay verification and
  `flyby_verify` to reject the upgraded simulated claim.
- Mutation checks reject symlinks, special files and temporary directories inside the bundle.
- No check modifies the supplied bundle, and temporary copies are removed.

### Not verified or inferred by replay

- Fresh execution or freshness. `--verify-only` verifies saved artifacts; a
  hand-written directory can satisfy deterministic file checks. Such a bundle
  is still labelled only `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT` and never
  becomes trusted execution.
- That the operator existed or that the simulated witness was genuinely
  produced. The witness record is generated outside the run output by the
  producer contract; replay can check record bindings when present, not prove
  who created a file.
- That the local provider actually ran during a saved-bundle replay. The fresh
  producer/verifier re-runs the declared provider and Rust checks during
  generation; replay records/checks that outcome rather than re-running the
  model or Rust binaries in `--verify-only` mode.
- Widget rendering, Gateway delivery, physical hardware, estimator progress,
  ESP32 boot, OpenShell enforcement or photographic acceptance. Those are
  separate evidence classes and must be reported separately.
- Cryptographic authenticity against a determined author who can generate a
  fully self-consistent fake bundle. The trust boundary is the fresh host run
  and the operator-controlled delivery path, not this read-only replay check.

In short: the fresh producer's host verification is the independent host check;
replay proves the saved bundle is internally bound and mutation-sensitive, and
keeps the claim at the simulated-enforcement/synthetic level. Do not elevate a
replayed bundle to `HOST VERIFIED`.

## Clean-checkout verification procedure

Run from the repository root with `NODE_PATH` removed so no globally injected
Node modules can change the result. These commands use only local fixtures and
synthetic data:

```sh
export -n NODE_PATH 2>/dev/null || true
env -u NODE_PATH -u PYTHONPATH bash -n scripts/north-pole-replay.sh
env -u NODE_PATH -u PYTHONPATH \
  python3 -B -m unittest discover -s scripts/tests -p 'test_*.py' -v
env -u NODE_PATH python3 -B docs/contract/validate.py
env -u NODE_PATH node --test plugin/tests/*.test.cjs widget/test/*.test.js
env -u NODE_PATH bash firmware/tests/run_host_tests.sh
git diff --check
git status --short
```

Note on the widget suite: `widget/test/house-tear.test.js` and
`widget/test/inspection-tear.test.js` import the widget devDependency
`@anomaly/tear@0.4.0` from `widget/package.json`. In a checkout without
`widget/node_modules`, those two files fail at module resolution; that is a
Node test dependency prerequisite, not a replay failure. Run the remaining
tests and report those two separately, or install the widget devDependency
through the repository's approved procedure. Replay itself requires no Node
packages.

Packaging validation uses the installed OpenClaw tooling and also requires
the plugin's pinned devDependencies (`esbuild` 0.28.2 and TypeScript
7.1.0-dev.20261028.1 in `plugin/package.json`). Install them cleanly without
lifecycle scripts before validating, then run:

```sh
npm install --prefix plugin --no-package-lock --ignore-scripts
env -u NODE_PATH openclaw plugins lint --root plugin --json
env -u NODE_PATH openclaw plugins validate --root plugin --json
```

Expected results are `complete: true`, `warnings: []` for lint and
`valid: true`, `pluginId: "clawcopter"`, `errors: []` for validate, with exit
code `0`. A validation failure caused solely by missing esbuild is a
dependency-prerequisite failure, not a manifest mismatch; do not hide it by
editing the manifest.

The unit tests use clearly labelled temporary TEST FIXTURE bundles; they are
not live runs or OpenShell evidence. They cover the fixed ordered-observation
digest vector, valid bundle consistency, finding/digest/resource/byte swaps,
authentic-label upgrades, missing artifacts, CLI failure paths, provider
loopback/reachability failures and exact producer invocation.

For a clean-checkout end-to-end replay with the prerequisites above:

```sh
env -u NODE_PATH scripts/north-pole-replay.sh --out /tmp/north-pole-replay
env -u NODE_PATH scripts/north-pole-replay.sh --verify-only /tmp/north-pole-replay
```

Confirm:

- the fresh command prints `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT`,
  `SIMULATED ENFORCEMENT · NOT OPENSHELL`, the spatial policy byte-match with
  `spatialBoundarySha256` and `compiledPolicySha256`, ten rejected mutations
  (`10/10 mutated temporary copies rejected`) and `passed=false`;
- the saved-bundle command prints the same strongest label, spatial policy
  hashes and 10/10 mutation rejection without invoking the provider;
- no output claims `HOST VERIFIED`, OpenShell execution, live hardware,
  photographic acceptance or a rendered native widget;
- `git status --short` contains no generated bundle or fixture artifacts (the
  default output path is ignored).

If replay is run before the producer and generated fixtures are integrated, it
fails with a clear missing-producer or missing-fixtures error instead of using
fallbacks.

## No-hardware and no-account boundary

- The replay never flashes, resets, commands or reads an ESP32, motor, NVS,
  Wi-Fi interface, physical LCD or camera.
- It never starts a Gateway, calls a Gateway method, activates a plugin,
  installs a widget bundle, starts OpenShell or touches an existing sandbox.
- It never needs an OpenClaw account, API key, Paid service, cloud inference,
  telemetry upload or private photograph.
- Only generated synthetic observations from the synthetic manifest pair under
  `vision/fixtures/simulated/` are passed to the producer. The
  provider endpoint is restricted to loopback `http`, and the producer command
  uses `--provider photographic` with the synthetic observation class kept as
  `synthetic-development`.
- The local provider is an interface check, not a claim that its finding is
  photographic acceptance. The finding stays synthetic and
  `photographicRecognition` remains `false`.

## Rollback and cleanup

- `--verify-only` is read-only on the selected bundle. Mutation copies are made
  in a temporary directory and removed automatically, including on rejection.
- A fresh run creates only the selected `--out` directory (or an ignored
  `private/north-pole-prep/replay-runs/...` directory). It changes no tracked
  source files. After inspection, remove or trash the generated output
  directory; never add it to Git.
- If a fresh run fails after creating a partial output directory, do not
  hand-edit it into a pass or present it as evidence. Remove it and rerun after
  fixing the prerequisite.
- Replay does not start or stop the local provider. If the operator started one
  only for rehearsal, stop it using the same normal local procedure used to
  start it.
- Code rollback uses the normal branch/worktree workflow (`git switch` or
  removing the dedicated worktree). There is no device state, NVS, pairing,
  Gateway configuration or OpenShell state to undo because this procedure
  changes none.
