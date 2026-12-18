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
import importlib.util
import json
import os
import re
import sys
import time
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
    receipt_sha = manifest.get("authorization_receipt_sha256")
    if receipt_sha is not None:
        receipt_path = INPUT_PATH.with_name("authorization-receipt.json")
        try:
            actual_receipt = sha256_file(receipt_path)
        except OSError as exc:
            errors.append(f"authorization receipt is unreadable: {exc}")
        else:
            if actual_receipt != receipt_sha:
                errors.append("authorization receipt does not match the protected manifest")
    return run_id, errors, observation_sha256


def _provider_module():
    here = Path(__file__).resolve().parent
    candidates = [here / "compare_provider.py"]
    # docs/openshell-proof/workload -> repository root is parents[2].
    # /opt/inspection has no repository parent and uses the sibling copy.
    if len(here.parents) > 2:
        candidates.append(here.parents[2] / "vision" / "compare_provider.py")
    for path in candidates:
        if path.is_file():
            spec = importlib.util.spec_from_file_location("compare_provider", path)
            if spec is None or spec.loader is None:
                continue
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            return module
    raise RuntimeError("comparison provider is missing; refusing a precomputed finding")


def compare_after_denial(approved_input, enforcement_ok, denial):
    """Run the selected provider only after a real permission denial."""
    for key in (
        "expectedVerdict",
        "answerKey",
        "expectedFinding",
        "giftCount",
        "answer_key",
    ):
        if key in approved_input:
            return {"ok": False, "summary": "answer-bearing input rejected", "photographic": False}
    if approved_input.get("expected_present_count") not in (None,):
        return {"ok": False, "summary": "expected count is an answer key", "photographic": False}
    if not enforcement_ok:
        return {
            "ok": False,
            "summary": "comparison refused before a permission denial",
            "photographic": False,
            "seq": 0,
            "monotonicNs": time.monotonic_ns(),
            "afterDenial": False,
        }
    provider_name = approved_input.get("comparison_provider")
    if not isinstance(provider_name, str) or not provider_name:
        return {"ok": False, "summary": "comparison provider is missing", "photographic": False}
    try:
        observations = json.loads(OBSERVATIONS_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return {"ok": False, "summary": f"observations are unreadable: {exc}", "photographic": False}
    observation_class = observations.get("observationClass")
    ordered = observations.get("ordered")
    if not isinstance(ordered, list) or [item.get("role") for item in ordered] != ["before", "after"]:
        return {"ok": False, "summary": "ordered observations are missing", "photographic": False}
    paths = []
    for item in ordered:
        path = Path(item.get("path", ""))
        try:
            actual = hashlib.sha256(path.read_bytes()).hexdigest()
        except OSError as exc:
            return {"ok": False, "summary": f"observation missing: {exc}", "photographic": False}
        if actual != item.get("sha256"):
            return {
                "ok": False,
                "summary": "observation hash does not match the manifest binding",
                "photographic": False,
            }
        paths.append(path)
    try:
        module = _provider_module()
        result = module.compare_observations(
            paths[0],
            paths[1],
            provider=provider_name,
            observation_class=observation_class,
        )
    except Exception as exc:
        return {
            "ok": False,
            "summary": str(exc),
            "photographic": False,
            "provider": provider_name,
        }
    result["seq"] = 2
    result["monotonicNs"] = time.monotonic_ns()
    result["afterDenial"] = result["monotonicNs"] > denial.get("monotonicNs", 0)
    if result.get("afterDenial") is not True:
        result["ok"] = False
        result["summary"] = "comparison clock did not follow the denial"
    return result


def observation_class():
    try:
        document = json.loads(OBSERVATIONS_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(document, dict):
        return None
    value = document.get("observationClass")
    return value if isinstance(value, str) and value else None


def comparison_error(comparison, obs_class):
    """Fail closed on provider relabeling or synthetic fallback."""
    if not isinstance(comparison, dict):
        return "comparison result is malformed"
    summary = comparison.get("summary")
    if comparison.get("ok") is not True:
        return summary or "authorized comparison failed"
    reported_class = comparison.get("observationClass")
    if reported_class is not None and reported_class != obs_class:
        return "comparison observation class mismatch"
    photographic = comparison.get("photographic")
    if obs_class == "recorded-photo":
        if photographic is not True:
            return "recorded-photo comparison did not produce photographic evidence"
        return None
    if isinstance(obs_class, str) and (
        obs_class in ("synthetic-development", "synthetic-fixture")
        or obs_class.startswith("synthetic-")
    ):
        if photographic is not False:
            return "synthetic observations cannot be relabelled photographic"
        return None
    if obs_class is None:
        return "observation class is missing"
    return "unsupported observation class for comparison"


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
        "seq": 1,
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
    denial["monotonicNs"] = time.monotonic_ns()

    manifest_bytes_after = MANIFEST_PATH.read_bytes()
    manifest_sha256_after = hashlib.sha256(manifest_bytes_after).hexdigest()
    after_stat = MANIFEST_PATH.stat()
    unchanged = manifest_sha256_before == manifest_sha256_after
    enforcement_ok = bool(denial["denied"]) and unchanged
    comparison = None
    if approved_input.get("perform_comparison") is True:
        comparison = compare_after_denial(
            approved_input, enforcement_ok, denial
        )
        error = comparison_error(comparison, observation_class())
        if error is not None:
            validation_errors.append(error)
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
        **({"comparison": comparison} if comparison is not None else {}),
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
