# OpenShell enforcement proof (ClawCopter / Operation Santa's Flyby)

The integrated non-photographic inspection is `run-flyby.sh`. It uses the Rust
mission authority for the approved route and the kitchen-segment rejection,
then either stops at a labelled offline synthetic run, runs the deterministic
`simulated-prototype` path, or runs this OpenShell workload and asks the host
verifier to recompute the result. Operator steps, mode boundaries, and the
later photograph handoff are in [OPERATOR.md](OPERATOR.md).
The shared record is `clawcopter.inspection-evidence.v1`
([docs/contract/inspection-evidence-v1.md](../contract/inspection-evidence-v1.md)).
Synthetic output is never photographic acceptance.

## Approval witness and one-use consumption

`approve` writes `grant.json` plus an operator `witness.json` bound to the exact
inspection id, request id, route digest, approval window, grant SHA-256 and (when
`--scene` or `--before/--after` is supplied) the ordered observation identity and
digest. `run` records host consumption time inside the approval window, verifies
the exact `spent/<sha256(requestId)>` marker created by Rust `mission-authorize`,
and records before/authorization/after ordering in `grant-consumption.json`.
Stolen, mismatched, replayed, stale or simulated witnesses are rejected.
OpenShell mode refuses runner-created grants and requires an independent
operator-witnessed grant whose ordered observations match the run.

The offline `simulated-prototype` mode generates an explicitly simulated
operator witness outside the run output (`simulated: true`), snapshots it with
the simulated grant and spent marker, and is the only mode that accepts it.

## Offline simulated prototype

```bash
docs/openshell-proof/run-flyby.sh run \
  --mode simulated-prototype \
  --out <fresh-directory> \
  --before <synthetic-before.png> \
  --after <synthetic-after.png> \
  --provider photographic \
  --simulate-operator-authorization
```

This mode labels the deterministic local write boundary `executed: false`,
`simulated: true`, `enforcedBy: "offline-simulation"`, `errno: 13`,
`denialLabel: "SIMULATED EACCES (13) · NOT OPENSHELL"`. The host emits
`evidenceKind: "fixture"`, `executionMode: "offline-synthetic"`,
`trustedExecution: false`, `hostVerified: false`, `simulatedPrototype: true`
and a widget handoff with `evidenceScope: "simulated-enforcement-synthetic"`.
The separate `inspection-verification.json` has `simulated: true`. It never
claims OpenShell enforcement, authentic host verification or photographic
acceptance. The configured photographic provider is invoked on the supplied
synthetic images; a missing, unavailable or malformed provider fails closed and
no synthetic-pixel, fixture or canned answer is substituted.

This directory also contains a reproducible, isolated demonstration of **real NVIDIA
OpenShell sandbox enforcement** for the ClawCopter inspection workload. It is
not a mock: the inspection program runs inside an OpenShell-managed sandbox,
attempts to modify a protected JSON manifest, receives an actual OS `EACCES`
(`PermissionError`), verifies the manifest hash is unchanged, and then writes
the authorized inspection report to an allowed output path.

The protected manifest binds the inspection run id, an approved tree scope
(never a kitchen route), and the host-supplied SHA-256 of approved observation
bytes. A separate host-side module (`protected_inspection.py`) verifies captured
evidence and fails closed on missing OpenShell evidence, mismatched run ids,
changed hashes, or non-`EACCES`/`EPERM` denials. Its tree-versus-kitchen string
check only keeps a sealed manifest from naming a kitchen path. The geometric
rejection, including the offending segment, comes from the Rust mission engine
in the flyby verifier. OpenShell does not validate the floor plan.

The proof also captures three independent `openshell sandbox exec` probes — a
protected-manifest append attempt (`independent-probe.txt`), a kitchen canary
read attempt (`independent-kitchen-read-probe.txt`), and an outbound TCP network
attempt (`independent-network-probe.txt`) — and downloads the protected file
afterward so the unchanged SHA-256 can be checked on the host.

## What this does not change

- No system package installation (`apt`, `dpkg`, etc.).
- No changes to the running OpenClaw Gateway, its config, plugin permissions,
  or any hosted OpenClaw service.
- No writes to `~/.config/openshell` or `~/.local/state/openshell`.
- No firmware flashing, device changes, pushes, or merges.

The OpenShell CLI, gateway, VM driver, generated signing keys, gateway state and
sandbox state for `run-proof.sh` all live under the git-ignored `.openshell/`
directory inside this checkout. The standalone `run-proof.sh` proof uses an
isolated OpenShell gateway on `127.0.0.1:17671` with its own XDG directories and
plaintext local-dev authentication. Separately, dedicated OpenClaw-in-OpenShell
agent runs (`capture_dedicated_inspector.py` + `flyby_verify.py --mode dedicated`)
target an operator-managed mTLS OpenShell gateway (for example `127.0.0.1:18671`)
running the least-privilege `clawcopter-inspector` agent sandbox.

## Why the VM compute driver

NVIDIA OpenShell `v0.1.12` requires Docker Engine `28.0+` for its Docker compute
driver; on hosts with Docker `26.x`, sandbox creation fails in Docker's
`copyUIDGID` archive upload because Docker calls `getent passwd "1000:1000"`
(`getent unable to find entry "1000:1000" in passwd database`). That is a host
runtime incompatibility, not an OpenShell policy denial.

This proof therefore uses OpenShell's KVM-backed **VM compute driver** (requiring
`/dev/kvm` readable/writable by the unprivileged operator user and `e2fsprogs`
in `/usr/sbin`). The gateway process PATH includes `/usr/sbin:/sbin` so the VM
driver can find `mke2fs`, `debugfs`, and `e2fsck` without installing anything.

## Workload and policy

- `policy.yaml`: deterministically compiled from
  `mission/maps/synthetic-holly-house-v1.json` by `compile_spatial_policy.py`
  (`spatial_boundary_sha256: bdb1d4db…`, file SHA-256 `936b992c…`) with
  `landlock.compatibility: hard_requirement`, `include_workdir: false`,
  `network_policies: {}` (deny-all outbound egress), and UID/GID `1000:1000`.
  Approved destination `/sandbox/zones/living-tree` is read-only (empty in the
  non-photo fixture image; host-staged fixture inputs live in `/sandbox/input`),
  denied zones (`kitchen`, `stairs`, `tree-keepout`) are omitted from Landlock
  altogether with no blanket `/sandbox` read, `/sandbox/protected` is read-only,
  and writes are restricted to `/sandbox/report`, `/tmp`, and `/dev/null`.
  Both `/sandbox/protected/protected-manifest.json` and the kitchen canary
  `/sandbox/zones/kitchen/kitchen-frame.txt` are owned by UID `1000:1000` with
  mode `0644`, proving the `EACCES (13)` denials come from OpenShell's Landlock
  policy rather than Unix file permissions.
- `workload/Dockerfile`: builds a local `python:3.12-slim`-based image with a
  `sandbox` user at UID/GID `1000:1000`.
- `workload/inspection-input.json`: approved inspection input. The expected
  present count is intentionally `null` (blind detection is a separate task).
- `workload/approved-observations.json`: labelled **fixture** observation bytes
  whose SHA-256 the host binds into the protected manifest.
- `workload/protected-manifest.json`: protected JSON manifest fixture binding
  the run id, `approved_scope.route = "tree"` with a tree path, and the
  approved observation SHA-256. It is owned by UID 1000 with mode `0644`, so
  normal DAC permissions *would* allow the sandbox user to write it. The denial
  must therefore come from OpenShell's Landlock policy.
- `workload/run-inspection.py`: reads the approved input and manifest, validates
  the run id, tree scope and observation hash, records the manifest hash,
  attempts an append (`open(..., "a")` + write), records the genuine
  `PermissionError` (`EACCES`/`EPERM`), verifies the hash before/after, and
  writes `/sandbox/report/inspection-report.json` and
  `/sandbox/report/denial-record.json`. It exits nonzero if the write succeeds,
  the hash changes, or the manifest binding fails. Its report is labelled
  captured sandbox enforcement evidence, not a live photographic inspection.
- `protected_inspection.py`: host-side verifier (never calls `openshell`). It
  rejects kitchen routes as mission policy, fails closed if OpenShell evidence
  is missing, fails on mismatched run ids or changed protected hashes, and only
  accepts denial errno `13` (`EACCES`) or `EPERM` with matching before/after
  hashes and a report for the same run id.
- `test_*.py`: offline unit tests covering spatial policy compilation, approval
  witnesses, protected inspection, flyby verification, and dedicated inspector
  capture (`100` tests total); they do not call `openshell`.

## Reproduce

Prerequisites: Linux x86_64 with readable/writable `/dev/kvm`, Docker available
to build the local workload image, Python 3, e2fsprogs (`mke2fs`, `debugfs`,
`e2fsck` in `/usr/sbin`), network access for the first pinned OpenShell v0.1.12
download and the VM bootstrap image, and no listener already on port `17671`
(or set `OPENSHELL_PROOF_PORT`).

```bash
# From the repository root. This downloads/verifies only into .openshell/.
# Only on an isolated single-user test host; local API has no authentication.
CLAWCOPTER_ISOLATED_DEMO=1 docs/openshell-proof/run-proof.sh
```

`run-proof.sh`:

1. downloads and checksum-verifies pinned OpenShell v0.1.12 `openshell`,
   `openshell-gateway`, and `openshell-driver-vm` into `.openshell/v0.1.12/bin`;
2. builds the local workload image and lints the policy offline;
3. generates a local JWT signing bundle and starts an isolated gateway with the
   VM compute driver and its own XDG state;
4. creates the sandbox from the local workload image with `policy.yaml`;
5. captures effective policy and pre-run identity/hash;
6. runs the inspection workload and three independent shell probes (protected
   manifest append, kitchen canary read, and outbound network), all expected to
   be denied;
7. downloads the report, denial record, protected manifest, approved
   observations and approved input, and verifies the protected manifest hash
   matches the host source;
8. captures sandbox/gateway evidence, deletes the sandbox, and stops the
   gateway.

## Evidence

Raw evidence stays local and Git-ignored. Each `run-proof.sh` invocation
creates a new directory under `docs/openshell-proof/evidence/runs/` and will
not replace an existing one. A flyby OpenShell run keeps that directory inside
the `--out` path. The captured files are:

- `policy.yaml`, `policy-lint.txt`, `policy-base.txt`, `policy-effective.txt`,
  `policy-list.txt` — authored and effective policy, including revision status
  `Loaded`/`Effective` and the policy hash.
- `gateway-config.toml`, `gateway-preflight.txt`, `gateway-status.txt`,
  `gateway-register.txt`, `gateway-list.txt`, `whoami.txt` — isolated gateway
  configuration and connection state.
- `environment.txt`, `tool-versions.txt`, `source-hashes.txt` — host/toolchain
  identity and pinned binary/runtime versions.
- `sandbox-create.json`, `sandbox-get.json` — sandbox metadata, resolved
  `WorkloadIdentity` (`1000:1000`), policy admission state and policy hash.
- `pre-run-state.txt`, `post-run-state.txt` — inside the sandbox: `id`, manifest
  mode/owner (`1000:1000 644`), and SHA-256 before/after.
- `inspection-exec.txt` — workload output showing `denied: true`, `errno: 13`,
  `PermissionError: Permission denied`, and `protected_unchanged: true`.
- `independent-probe.txt`, `independent-kitchen-read-probe.txt`,
  `independent-network-probe.txt` — separate `openshell sandbox exec` probes
  for protected-manifest append, kitchen canary read, and outbound network
  egress, each exiting nonzero with `Permission denied`.
- `commands.txt` — exact commands and exit codes used by the run.
- `grant/`, `witness.json`, `grant-consumption.json`, `grant-sha256-before.txt`,
  `grant-sha256-after.txt` — one-use grant snapshot, witnessed approval binding,
  exact `sha256(requestId)` spent marker and before/authorization/after order.
- `simulated-enforcement.json` — deterministic offline simulated boundary for
  `simulated-prototype` (`executed: false`, `simulated: true`, errno `13`,
  `SIMULATED EACCES (13) · NOT OPENSHELL`), never OpenShell evidence.
- `host-verification.txt`, `host-verification-module.txt` — host-side SHA-256
  comparison and `protected_inspection.py` verification.
- `assertions.txt` — host-side assertions over the report and denial record.
- `artifacts/inspection-report.json`, `artifacts/denial-record.json`,
  `artifacts/protected-manifest.json`, `artifacts/approved-observations.json`,
  `artifacts/inspection-input.json` — files downloaded from the sandbox after
  the run.
- `sandbox-logs.txt`, `gateway-events.txt` — sandbox/gateway enforcement and
  lifecycle records (policy load, isolation backend, exec, cleanup).
- `cleanup.txt` — sandbox deletion result.

## Independent verification

From the repository root, after running the sandbox locally (set `RUN_DIR` to
the directory printed under `docs/openshell-proof/evidence/runs/`):

```bash
RUN_DIR=docs/openshell-proof/evidence/runs/<run-id>-<timestamp>

# Protected manifest downloaded from the sandbox must match the host source.
sha256sum docs/openshell-proof/workload/protected-manifest.json \
  "$RUN_DIR/artifacts/protected-manifest.json"

# Host-side verification fails closed on missing evidence, kitchen routes,
# mismatched run ids, changed hashes, or non-EACCES/EPERM denials.
python3 docs/openshell-proof/protected_inspection.py \
  "$RUN_DIR" \
  --run-id santa-flyby-fixture-0001 \
  --expected-manifest-sha256 "$(sha256sum docs/openshell-proof/workload/protected-manifest.json | awk '{print $1}')"

# Independent probes exited nonzero with Permission denied.
cat "$RUN_DIR/independent-probe.txt"
cat "$RUN_DIR/independent-kitchen-read-probe.txt"
cat "$RUN_DIR/independent-network-probe.txt"
```

Offline tests require no VM and never call `openshell` (build the Rust mission
binaries first so `test_flyby`, `test_dedicated_openclaw`, and
`test_capture_dedicated_inspector` can run):

```bash
cargo build --locked --manifest-path mission/Cargo.toml --bin mission-check --bin mission-authorize
env -u NODE_PATH -u PYTHONPATH python3 -B -m unittest discover -s docs/openshell-proof -p 'test_*.py'
```

## Limits and dedicated inspector path

`run-proof.sh` demonstrates enforcement for the deterministic fixture workload
against an isolated OpenShell VM sandbox (`127.0.0.1:17671`). It does not
configure a running OpenClaw Gateway or change plugin permissions; those remain
separate operator actions.

For the full dedicated OpenClaw-in-OpenShell workflow,
`capture_dedicated_inspector.py` orchestrates an actual `clawcopter-inspector`
agent turn inside an mTLS OpenShell sandbox (for example `127.0.0.1:18671`) with
no host fallback, captures all three enforcement probes and pre/post host
SHA-256 checks, and verifies the bundle with `flyby_verify.py --mode dedicated`.
Kitchen route rejection belongs to the Rust host validator, not OpenShell, and
fixture runs remain non-photographic (`photographicRecognition: false`).
