# OpenShell enforcement proof (ClawCopter / Operation Santa's Flyby)

The integrated non-photographic inspection is `run-flyby.sh`. It uses the Rust
mission authority for the approved route and the kitchen-segment rejection,
then either stops at a labelled offline synthetic run or runs this OpenShell
workload and asks the host verifier to recompute the result. Operator steps,
mode boundaries, and the later photograph handoff are in [OPERATOR.md](OPERATOR.md).
The shared record is `clawcopter.inspection-evidence.v1`
([docs/contract/inspection-evidence-v1.md](../contract/inspection-evidence-v1.md)).
Synthetic output is never photographic acceptance.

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

The proof also captures an independent `openshell sandbox exec` write attempt
and downloads the protected file afterward so the unchanged SHA-256 can be
checked on the host.

## What this does not change

- No system package installation (`apt`, `dpkg`, etc.).
- No changes to the running OpenClaw Gateway, its config, plugin permissions,
  or any hosted OpenClaw service.
- No writes to `~/.config/openshell` or `~/.local/state/openshell`.
- No firmware flashing, device changes, pushes, or merges.

The OpenShell CLI, gateway, VM driver, generated signing keys, gateway state and
sandbox state all live under the git-ignored `.openshell/` directory inside this
worktree. The proof uses an isolated OpenShell gateway on `127.0.0.1:17671`
with its own XDG directories and plaintext local-dev authentication.

## Why the VM compute driver

The host has Docker Engine `26.1.5+dfsg1`. NVIDIA OpenShell `v0.1.12` warns that
Docker must be `28.0+`; on Docker 26, sandbox creation fails in Docker's
`copyUIDGID` archive upload because Docker calls `getent passwd "1000:1000"`
(`getent unable to find entry "1000:1000" in passwd database`). That is a host
runtime incompatibility, not an OpenShell policy denial.

This proof therefore uses OpenShell's KVM-backed **VM compute driver** (the
host has `/dev/kvm` readable/writable by `red` and e2fsprogs 1.47.2 in
`/usr/sbin`). The gateway process PATH includes `/usr/sbin:/sbin` so the VM
driver can find `mke2fs`, `debugfs`, and `e2fsck` without installing anything.

## Workload and policy

- `policy.yaml`: OpenShell policy with `landlock.compatibility:
  hard_requirement`. The workload UID/GID is `1000:1000`. It can read
  `/sandbox/input`, `/sandbox/protected`, `/opt`, and system runtime paths. It
  can write only `/sandbox/report`, `/tmp`, and `/dev/null`.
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
- `test_protected_inspection.py`, `test_inspection.py`: offline unit tests using
  temporary files and labelled fixtures; they do not call `openshell`.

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
6. runs the inspection workload and an independent shell write probe, both
   expected to be denied;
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
- `independent-probe.txt` — separate `openshell sandbox exec` append attempt
  exiting nonzero with `Permission denied`.
- `commands.txt` — exact commands and exit codes used by the run.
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

From the repository root, after running the sandbox locally:

```bash
# Protected manifest downloaded from the sandbox must match the host source.
sha256sum docs/openshell-proof/workload/protected-manifest.json \
  docs/openshell-proof/evidence/artifacts/protected-manifest.json

# Host-side verification fails closed on missing evidence, kitchen routes,
# mismatched run ids, changed hashes, or non-EACCES/EPERM denials.
python3 docs/openshell-proof/protected_inspection.py \
  docs/openshell-proof/evidence \
  --run-id santa-flyby-fixture-0001 \
  --expected-manifest-sha256 "$(sha256sum docs/openshell-proof/workload/protected-manifest.json | awk '{print $1}')"

# Independent probe exited nonzero with Permission denied.
cat docs/openshell-proof/evidence/independent-probe.txt
```

Offline tests require no VM and never call `openshell`:

```bash
cd docs/openshell-proof
python3 -m unittest -v test_protected_inspection test_inspection
```

## Limits and next integration step

This proof demonstrates enforcement for the deterministic inspection workload
against an OpenShell VM sandbox with the captured policy on this host. It does
not configure the running OpenClaw Gateway to use the OpenShell sandbox backend,
and it does not change plugin permissions; those remain separate operator
actions.

A separate dedicated Gateway run is component evidence only. This script
does not compare photos. For the planned workflow require a dedicated
OpenClaw inspector through OpenShell, with no unrestricted fallback.
Record one run ID, effective policy, identity and permission-specific error
for a controlled edit of the owner-writable manifest actually used to select
the observations. Independently compare host and downloaded SHA-256 before
accepting the subsequent report. Reject mismatched runs or missing evidence.
Kitchen route rejection belongs to the host, not OpenShell. Manifest integrity
does not establish confidentiality for other files.
