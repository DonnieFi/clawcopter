# Operator workflow — synthetic OpenShell inspection

This is the engineering demonstration, not contest submission and not
photographic recognition.

## Leave the existing gateway alone

A gateway may already be listening on `127.0.0.1:18671` with live sandboxes.
Do not stop it. The proof below starts a separate gateway on `17671` only when
that port is free, and only under this repository's git-ignored `.openshell/`.

## Run

From the repository root, on an isolated single-user test host:

```bash
CLAWCOPTER_ISOLATED_DEMO=1 docs/openshell-proof/run-proof.sh
```

If `17671` is taken, pick another free loopback port:

```bash
CLAWCOPTER_ISOLATED_DEMO=1 OPENSHELL_PROOF_PORT=17672 docs/openshell-proof/run-proof.sh
```

## What you should see

- The script exits 0.
- `docs/openshell-proof/evidence/` (git-ignored) contains the report, denial
  record, downloaded manifest, and host verification.
- The report status is `completed` only after a numeric `EACCES`/`EPERM` denial
  and an unchanged manifest SHA-256.
- The host exporter challenges its tree-only validator with a kitchen route.
  This is a host policy test, not a live detour request. It is
  not the OpenShell filesystem denial.
- Observations in this run are the committed synthetic fixture. The Ground
  Station scope for that evidence is `openshell-enforced-synthetic`.
  `photographicRecognition` stays false.

## Inspect a captured report

After a successful run, use the native inspection panel file picker to select
`docs/openshell-proof/evidence/inspection-widget.json`. Match the run ID against
the host verification output. The picker reads locally; it does not upload,
authenticate, or reverify the report. Only import trusted host output.
A fixture report stays mocked. A captured run with synthetic observations
checks byte integrity, not visual changes. This is not a live Gateway feed.
Install widget test dependencies with `npm ci --prefix widget --ignore-scripts`;
`npm test --prefix widget` includes the Tear property and export/import tests.

## If it fails

- Port in use: the script stops before starting a gateway. Change the port.
- Missing `/dev/kvm` or Docker: the script stops. No unrestricted fallback runs
  the inspection outside OpenShell.
- A successful protected write fails the run. Do not describe that as a denial.

## Cleanup

The script deletes its own sandbox and stops only the gateway process it
started. Evidence remains under `docs/openshell-proof/evidence/` until the next
run, which replaces that directory. Rollback of the code is `git switch main`.

## Later photographs

This exporter is synthetic-only. Genuine photographs require a separate
approved comparison and unseen evaluation; relabeling a record is not evidence.
