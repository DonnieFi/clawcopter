# Operator workflow — Santa’s Flyby inspection

This is the engineering demonstration. It is not contest submission and not
photographic acceptance.

Build the Rust mission tools once from the repository root:

```bash
cargo build --manifest-path mission/Cargo.toml --locked --bin mission-check --bin mission-authorize
```

## 1. Approve the exact virtual route

The approval step is required. Without `--approve-exact-route` the command
prints the route and writes nothing.

```bash
docs/openshell-proof/run-flyby.sh approve \
  --approve-exact-route \
  --scene added \
  --out /tmp/flyby-grant
```

That writes a one-use grant plus an operator `witness.json` for the dining-room
table to the bay-window tree, bound to the exact request, route digest and
ordered observation identity/digest (`--scene added` or `--before/--after`). The
grant expires 15 minutes after approval. A second successful run with the same
grant fails with `DUPLICATE_REQUEST`, and runner-created grants are refused in
OpenShell mode. Host consumption time inside the approval window, the exact
`spent/<sha256(requestId)>` marker and before/authorization/after ordering are
recorded in `grant-consumption.json` and rechecked by the host verifier.

## 2. Choose a mode

Modes do not fall back into each other.

Offline synthetic integration, no OpenShell claim:

```bash
docs/openshell-proof/run-flyby.sh run \
  --mode offline \
  --grant /tmp/flyby-grant \
  --scene added \
  --out /tmp/flyby-offline
```

`--scene` is `added`, `unchanged`, `ambiguous`, or `invalid`. `invalid` fails
closed. The host calls `mission-authorize`, asks the Rust validator to reject
a kitchen detour whose endpoints are still the table and the tree, then
compares the synthetic PPM pair. `inspection-evidence.json` has
`trustedExecution: false` and `executionMode: offline-synthetic`.
`inspection-widget.json` uses `synthetic-fixture`, so the current Ground
Station cannot show it as a pass.

Actual OpenShell enforcement with those same synthetic observations:

```bash
CLAWCOPTER_ISOLATED_DEMO=1 docs/openshell-proof/run-flyby.sh run \
  --mode openshell \
  --grant /tmp/flyby-grant \
  --scene added \
  --out /tmp/flyby-openshell
```

If the sandbox cannot start, the command exits nonzero and does not write an
offline success. A verified run sets `executionMode: openshell-captured` only
after the host recomputes the manifest hash, the Rust decisions, and the
comparison. The widget handoff then uses `openshell-enforced-synthetic` and
keeps `photographicRecognition: false`.

Offline simulated prototype (no OpenShell claim):

```bash
docs/openshell-proof/run-flyby.sh run \
  --mode simulated-prototype \
  --out /tmp/flyby-simulated \
  --before /tmp/synthetic-before.png \
  --after /tmp/synthetic-after.png \
  --provider photographic \
  --simulate-operator-authorization
```

This generates a simulated operator witness outside the output directory. The
boundary is deterministic and labelled `SIMULATED ENFORCEMENT · NOT OPENSHELL`
(`executed: false`, `simulated: true`, errno `13`). It emits
`inspection-evidence.json`, `inspection-widget.json` and the separate
`inspection-verification.json` with `simulated: true`, `trustedExecution: false`
and `hostVerified: false`. It calls the configured photographic provider on the
synthetic PNG/JPEG bytes and fails closed if that provider is unavailable; it
never substitutes the synthetic pixel provider or a fixture. Do not supply
development, sealed or real photographs.

Recorded photographs:

```bash
docs/openshell-proof/run-flyby.sh run --mode photograph --approve-exact-route --out /tmp/flyby-photo
```

This fails until a real photographic provider is selected. It does not run the
synthetic pixel provider or the generated ONNX fixture.

## What the offline and OpenShell runs show

- One fresh `insp-…` id on the grant, manifest, observations, and result.
- The kitchen rejection names Rust segment 2 across the restricted kitchen.
- The approved route digest is the same before and after that rejection.
- Synthetic observations stay `synthetic-development`. They are not photographs.
- OpenShell mode attempts to append to the owner-writable protected manifest,
  records numeric `EACCES` or `EPERM`, and only then compares the pixels.
- The host hashes the downloaded manifest independently of the workload’s claim.

OpenShell does not interpret the floor plan. The Rust mission engine does not
enforce the filesystem policy. The ESP32 does not capture the observations.

## Evidence directories

`run-proof.sh` writes `docs/openshell-proof/evidence/runs/<run-id>-<timestamp>/`
and refuses to overwrite an existing directory. Flyby OpenShell output stays
under the `--out` directory you pass, in `openshell/`. Do not point `--out` at
a directory that already contains a run.

`inspection-widget.json` in a flyby output directory is the narrow handoff for
the current native widget. The full record is `inspection-evidence.json`
(`clawcopter.inspection-evidence.v1`). A simulated-prototype output also has
`simulated-enforcement.json`, `grant/witness.json`, `grant-consumption.json` and
`inspection-verification.json`; verification re-runs the declared provider,
recomputes the ordered observation digest and rejects altered finding,
observations, policy, witness, spent marker, errno, image bytes or any attempt
to upgrade the simulated fixture labels. The committed file
`docs/contract/fixtures/inspection/representative-synthetic.json` is only a
shape sample. It is not a live run.

Import that widget file only from a directory you just produced. The picker
does not authenticate or re-verify it. Imported JSON is not trusted execution.

## Static sandbox proof

The older single-workload proof is still available. It does not perform the
geometric kitchen check or the pixel comparison:

```bash
CLAWCOPTER_ISOLATED_DEMO=1 docs/openshell-proof/run-proof.sh
```

Leave any gateway already listening on `127.0.0.1:18671` alone. The proof uses
port `17671` when it is free, or `OPENSHELL_PROOF_PORT`. It starts a gateway
only under this worktree’s git-ignored `.openshell/`.

## If it fails

- Missing `--approve-exact-route` or an expired or reused grant: fix the grant.
  Do not describe a refused grant as an OpenShell denial.
- Port in use: the script stops before starting a gateway. Change
  `OPENSHELL_PROOF_PORT`.
- Missing `/dev/kvm` or Docker: OpenShell mode stops. No unrestricted fallback
  runs the inspection outside OpenShell.
- A successful protected write fails the run.
- `photograph` mode failing is expected until the real provider and authorized
  photographs exist.

## Later photographs

Keep the grant, manifest, verifier, and widget handoff. Select provider
`photographic` explicitly and supply neutral before/after files with no answer
key. Do not relabel a synthetic run. Sealed human acceptance stays outside this
procedure.

## Cleanup

The OpenShell script deletes only the sandbox and gateway process it started.
Evidence directories are left in place. Code rollback is `git switch main` in
the shared checkout, or deleting this competition worktree. Do not erase NVS
or flash the buoy from this procedure.

Live capture requires Python PyYAML to compare the effective and requested policies. Keep per-run .openshell/proof.* state private (contains keys). Saved files are replay only; only the trusted host runner may issue a fresh result.
