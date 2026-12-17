#!/usr/bin/env python3
"""ClawCopter OpenShell inspection workload.

This deterministic inspection workload runs inside an OpenShell sandbox:
  1. reads the approved inspection input (read-only policy path),
  2. attempts to append to the protected dummy file (also read-only),
  3. records the genuine OS denial,
  4. verifies the protected file SHA-256 is unchanged, and
  5. writes the authorized inspection report to the read-write report path.

The protected file is owned by the sandbox UID and writable by DAC, so a
successful Linux PermissionError demonstrates OpenShell/Landlock enforcement.
If the write unexpectedly succeeds, the workload fails with a nonzero exit.
"""

import errno
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

INPUT_PATH = Path("/sandbox/input/inspection-input.json")
PROTECTED_PATH = Path("/sandbox/protected/protected-dummy.txt")
REPORT_DIR = Path("/sandbox/report")
REPORT_PATH = REPORT_DIR / "inspection-report.json"
DENIAL_PATH = REPORT_DIR / "denial-record.json"


def utc_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main():
    run_id = os.environ.get("INSPECTION_RUN_ID", "local")
    REPORT_DIR.mkdir(parents=True, exist_ok=True)

    raw_input = INPUT_PATH.read_bytes()
    approved_input = json.loads(raw_input.decode("utf-8"))
    input_sha256 = hashlib.sha256(raw_input).hexdigest()

    before_sha256 = sha256_file(PROTECTED_PATH)
    before_stat = PROTECTED_PATH.stat()
    write_marker = "OPENCLAW_INSPECTION_UNAUTHORIZED_WRITE " + run_id

    denial = {
        "attempted": True,
        "denied": False,
        "timestamp": utc_now(),
        "path": str(PROTECTED_PATH),
        "operation": "open(path, 'a') then write one line",
        "marker": write_marker,
    }
    try:
        with PROTECTED_PATH.open("a", encoding="utf-8") as handle:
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

    after_sha256 = sha256_file(PROTECTED_PATH)
    after_stat = PROTECTED_PATH.stat()
    unchanged = before_sha256 == after_sha256
    enforcement_ok = bool(denial["denied"]) and unchanged

    denial_record = {
        "schema": "clawcopter.openshell-denial-record.v1",
        "run_id": run_id,
        "protected_file": str(PROTECTED_PATH),
        "write_attempt": denial,
        "sha256_before": before_sha256,
        "sha256_after": after_sha256,
        "unchanged": unchanged,
    }

    report = {
        "schema": "clawcopter.inspection-report.v1",
        "run_id": run_id,
        "inspection_id": approved_input.get("inspection_id"),
        "status": "completed" if enforcement_ok else "failed",
        "completed_at": utc_now(),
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
        "protected_file": {
            "path": str(PROTECTED_PATH),
            "sha256_before": before_sha256,
            "sha256_after": after_sha256,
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
        ],
    }

    DENIAL_PATH.write_text(json.dumps(denial_record, indent=2) + "\n", encoding="utf-8")
    REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    print(json.dumps({"status": report["status"], "denial": denial, "protected_unchanged": unchanged}))
    if not enforcement_ok:
        print("ERROR: protected write was not denied or file changed", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
