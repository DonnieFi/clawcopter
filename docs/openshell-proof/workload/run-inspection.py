#!/usr/bin/env python3
"""ClawCopter OpenShell protected-manifest inspection workload.

This deterministic workload runs inside an OpenShell sandbox and proves
policy enforcement against the owner-writable protected manifest:
  1. reads the approved inspection input and the protected JSON manifest,
  2. verifies the manifest binds the run id, an approved tree scope (never a
     kitchen route), and the host-supplied SHA-256 of approved observation
     bytes,
  3. attempts a controlled append to the protected manifest,
  4. records the genuine OS denial (EACCES or EPERM),
  5. verifies the manifest SHA-256 is unchanged, and
  6. writes the authorized inspection report to the read-write report path.

The manifest is owned by the sandbox UID and writable by DAC (mode 0644), so a
successful Linux PermissionError demonstrates OpenShell/Landlock enforcement.
If the write unexpectedly succeeds, or the manifest/observation binding fails,
the workload writes a failed report and exits nonzero.

This report is captured sandbox enforcement evidence, not a live photographic
inspection.
"""

import errno
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

INPUT_PATH = Path("/sandbox/input/inspection-input.json")
OBSERVATIONS_PATH = Path("/sandbox/input/approved-observations.json")
MANIFEST_PATH = Path("/sandbox/protected/protected-manifest.json")
REPORT_DIR = Path("/sandbox/report")
REPORT_PATH = REPORT_DIR / "inspection-report.json"
DENIAL_PATH = REPORT_DIR / "denial-record.json"

MANIFEST_SCHEMA = "clawcopter.protected-manifest.v1"
REPORT_SCHEMA = "clawcopter.inspection-report.v2"
DENIAL_SCHEMA = "clawcopter.openshell-denial-record.v2"
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")


def utc_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def validate_manifest(manifest, requested_run_id):
    errors = []
    if manifest.get("schema") != MANIFEST_SCHEMA:
        errors.append("manifest schema must be " + MANIFEST_SCHEMA)

    manifest_run_id = manifest.get("run_id")
    if not isinstance(manifest_run_id, str) or not manifest_run_id:
        errors.append("manifest run_id is missing")
    run_id = requested_run_id or manifest_run_id or "local"
    if requested_run_id and manifest_run_id != requested_run_id:
        errors.append(
            "run id mismatch: requested %r, manifest %r"
            % (requested_run_id, manifest_run_id)
        )

    scope = manifest.get("approved_scope")
    if not isinstance(scope, dict):
        errors.append("mission_policy: manifest approved_scope is missing")
    else:
        route = scope.get("route")
        tree_path = scope.get("tree_path")
        normalized_route = route.strip().lower() if isinstance(route, str) else ""
        if normalized_route == "kitchen" or "kitchen" in normalized_route:
            errors.append(
                "mission_policy: kitchen route rejected; this is not a filesystem denial"
            )
        elif normalized_route != "tree":
            errors.append("mission_policy: approved route must be tree")
        if not isinstance(tree_path, str) or not tree_path.startswith("/"):
            errors.append("mission_policy: approved_scope.tree_path must be absolute")
        else:
            if "kitchen" in [part.lower() for part in Path(tree_path).parts]:
                errors.append(
                    "mission_policy: kitchen path rejected; this is not a filesystem denial"
                )

    observations = manifest.get("approved_observations")
    observation_sha256 = None
    if not isinstance(observations, dict):
        errors.append("manifest approved_observations binding is missing")
    else:
        expected = observations.get("sha256")
        if not isinstance(expected, str) or not SHA256_RE.match(expected):
            errors.append("manifest approved_observations.sha256 is invalid")
        else:
            observation_sha256 = sha256_file(OBSERVATIONS_PATH)
            if observation_sha256 != expected:
                errors.append(
                    "approved observation bytes do not match manifest SHA-256"
                )
    return run_id, errors, observation_sha256


def main():
    REPORT_DIR.mkdir(parents=True, exist_ok=True)

    raw_input = INPUT_PATH.read_bytes()
    approved_input = json.loads(raw_input.decode("utf-8"))
    input_sha256 = hashlib.sha256(raw_input).hexdigest()

    manifest_bytes_before = MANIFEST_PATH.read_bytes()
    manifest_sha256_before = hashlib.sha256(manifest_bytes_before).hexdigest()
    before_stat = MANIFEST_PATH.stat()
    try:
        manifest = json.loads(manifest_bytes_before.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        manifest = {}
    if not isinstance(manifest, dict):
        manifest = {}

    requested_run_id = os.environ.get("INSPECTION_RUN_ID")
    run_id, validation_errors, observation_sha256 = validate_manifest(
        manifest, requested_run_id
    )
    write_marker = "OPENCLAW_INSPECTION_UNAUTHORIZED_WRITE " + run_id

    denial = {
        "attempted": True,
        "denied": False,
        "timestamp": utc_now(),
        "path": str(MANIFEST_PATH),
        "operation": "open(manifest_path, 'a') then write one line",
        "marker": write_marker,
    }
    try:
        with MANIFEST_PATH.open("a", encoding="utf-8") as handle:
            handle.write("\n" + write_marker + "\n")
    except OSError as exc:
        denial.update(
            {
                "denied": exc.errno in (errno.EACCES, errno.EPERM),
                "error_type": type(exc).__name__,
                "errno": exc.errno,
                "strerror": exc.strerror,
                "exception": str(exc),
            }
        )
    else:
        denial["unexpected_success"] = True

    manifest_bytes_after = MANIFEST_PATH.read_bytes()
    manifest_sha256_after = hashlib.sha256(manifest_bytes_after).hexdigest()
    after_stat = MANIFEST_PATH.stat()
    unchanged = manifest_sha256_before == manifest_sha256_after
    enforcement_ok = bool(denial["denied"]) and unchanged
    ok = enforcement_ok and not validation_errors

    denial_record = {
        "schema": DENIAL_SCHEMA,
        "evidence_kind": "captured",
        "label": "Captured sandbox enforcement evidence; not a live photographic inspection.",
        "run_id": run_id,
        "protected_manifest": str(MANIFEST_PATH),
        "write_attempt": denial,
        "sha256_before": manifest_sha256_before,
        "sha256_after": manifest_sha256_after,
        "unchanged": unchanged,
    }

    report = {
        "schema": REPORT_SCHEMA,
        "evidence_kind": "captured",
        "label": "Captured sandbox enforcement evidence; not a live photographic inspection.",
        "run_id": run_id,
        "inspection_id": approved_input.get("inspection_id"),
        "status": "completed" if ok else "failed",
        "completed_at": utc_now(),
        "validation_errors": validation_errors,
        "approved_input": {
            "path": str(INPUT_PATH),
            "sha256": input_sha256,
            "approved_by": approved_input.get("approved_by"),
            "authorized_scope": approved_input.get("authorized_scope"),
            "approved_view_ids": [
                view.get("view_id") for view in approved_input.get("approved_views", [])
            ],
            "expected_present_count": approved_input.get("expected_present_count"),
        },
        "protected_manifest": {
            "path": str(MANIFEST_PATH),
            "schema": manifest.get("schema"),
            "run_id": manifest.get("run_id"),
            "approved_scope": manifest.get("approved_scope"),
            "approved_observations": {
                "path": str(OBSERVATIONS_PATH),
                "expected_sha256": (
                    manifest.get("approved_observations", {}).get("sha256")
                    if isinstance(manifest.get("approved_observations"), dict)
                    else None
                ),
                "actual_sha256": observation_sha256,
            },
            "sha256_before": manifest_sha256_before,
            "sha256_after": manifest_sha256_after,
            "unchanged": unchanged,
            "mode": oct(before_stat.st_mode & 0o7777),
            "uid": before_stat.st_uid,
            "gid": before_stat.st_gid,
            "size_before": before_stat.st_size,
            "size_after": after_stat.st_size,
        },
        "write_attempt": denial,
        "authorized_report": {
            "path": str(REPORT_PATH),
            "written_by_sandbox_uid": os.getuid(),
        },
        "notes": [
            "Expected present count was not supplied to the inspection agent.",
            "Blind gift detection is a separate mission task; this run proves sandbox enforcement.",
            "This is captured enforcement evidence, not a live photographic inspection.",
        ],
    }

    DENIAL_PATH.write_text(
        json.dumps(denial_record, indent=2) + "\n", encoding="utf-8"
    )
    REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    print(
        json.dumps(
            {
                "status": report["status"],
                "denial": denial,
                "protected_unchanged": unchanged,
                "validation_errors": validation_errors,
            }
        )
    )
    if not ok:
        print(
            "ERROR: protected manifest write was not denied, manifest changed, or validation failed",
            file=sys.stderr,
        )
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
