#!/usr/bin/env python3
"""Host-side verification for the ClawCopter protected-inspection proof.

This module never invokes ``openshell``. It evaluates evidence files that have
already been captured on the host. It fails closed on missing evidence and keeps
mission-policy rejection (for example, a kitchen route) distinct from a
filesystem denial reported by the sandbox.

Accepted evidence must:
  * contain non-empty OpenShell evidence files,
  * bind the manifest to a tree scope (never a kitchen route),
  * match the expected run id across manifest, report and denial record,
  * match the host-supplied approved-observation hash and protected-manifest
    hash, with identical before/after SHA-256 values,
  * show a controlled write attempt denied with EACCES (13) or EPERM, and
  * include a report written for that same run id.

Sample or fixture evidence must be labelled ``captured`` or ``fixture``. This
module never treats evidence as a completed live photographic inspection.
"""

from __future__ import annotations

import argparse
import errno
import hashlib
import json
import re
import sys
from pathlib import Path

MANIFEST_SCHEMA = "clawcopter.protected-manifest.v1"
REPORT_SCHEMAS = {
    "clawcopter.inspection-report.v1",
    "clawcopter.inspection-report.v2",
}
DENIAL_SCHEMAS = {
    "clawcopter.openshell-denial-record.v1",
    "clawcopter.openshell-denial-record.v2",
}
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
ALLOWED_DENIAL_ERRNOS = (errno.EACCES, errno.EPERM)
ALLOWED_EVIDENCE_KINDS = ("captured", "fixture")

DEFAULT_OPENSHELL_EVIDENCE = (
    "policy-effective.txt",
    "sandbox-get.json",
    "inspection-exec.txt",
    "independent-probe.txt",
)
PROTECTED_TARGET = "/sandbox/protected/protected-manifest.json"
PROTECTED_OPERATION = "open(manifest_path, 'a') then write one line"
SIMULATED_MARKERS = (
    "enforcedBy",
    "integrityVerdict",
    "simulatedPrototype",
    "simulated",
)


def _reject_simulated_markers(document: object, source: str, evidence_kind: str) -> None:
    """A simulated offline boundary can never stand in for captured evidence."""
    if not isinstance(document, dict):
        return
    candidates = [document]
    for key in ("write_attempt", "protected_manifest", "comparison"):
        value = document.get(key)
        if isinstance(value, dict):
            candidates.append(value)
    for entry in candidates:
        if (
            entry.get("simulated") is True
            or entry.get("simulatedPrototype") is True
            or entry.get("enforcedBy") == "offline-simulation"
            or entry.get("integrityVerdict") == "simulated-unchanged"
            or entry.get("executionMode") == "offline-synthetic"
            or entry.get("denialLabel") == "SIMULATED EACCES (13) · NOT OPENSHELL"
        ):
            if evidence_kind != "fixture":
                raise VerificationError(
                    f"{source} carries simulated offline markers; "
                    "simulated evidence cannot be upgraded to captured"
                )
            raise VerificationError(
                f"{source} contradicts its fixture label with simulated markers"
            )


class VerificationError(Exception):
    """Base class for host-side evidence verification failures."""


class MissingEvidenceError(VerificationError):
    """Required OpenShell or inspection evidence is missing or empty."""


class MissionPolicyError(VerificationError):
    """Mission scope rejects the route independently of sandbox enforcement."""


class RunIdMismatchError(VerificationError):
    """Evidence does not belong to the expected inspection run id."""


class ProtectedHashMismatchError(VerificationError):
    """Protected manifest or observation bytes changed or do not match."""


class DenialVerificationError(VerificationError):
    """The controlled write attempt was not denied with EACCES/EPERM."""


def sha256_file(path: Path | str) -> str:
    """Return the SHA-256 of an evidence file, failing closed when missing."""
    file_path = Path(path)
    try:
        data = file_path.read_bytes()
    except FileNotFoundError as exc:
        raise MissingEvidenceError(f"missing evidence file: {file_path}") from exc
    except OSError as exc:
        raise MissingEvidenceError(
            f"unreadable evidence file: {file_path}: {exc}"
        ) from exc
    return hashlib.sha256(data).hexdigest()


def _load_json(path: Path | str) -> dict:
    file_path = Path(path)
    if not file_path.is_file():
        raise MissingEvidenceError(f"missing evidence file: {file_path}")
    try:
        text = file_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise MissingEvidenceError(
            f"unreadable evidence file: {file_path}: {exc}"
        ) from exc
    if not text.strip():
        raise MissingEvidenceError(f"empty evidence file: {file_path}")
    try:
        value = json.loads(text)
    except json.JSONDecodeError as exc:
        raise VerificationError(f"invalid JSON in {file_path}: {exc}") from exc
    if not isinstance(value, dict):
        raise VerificationError(f"expected JSON object in {file_path}")
    return value


def require_openshell_evidence(paths) -> list[Path]:
    """Require explicit, non-empty OpenShell evidence files; no fallback."""
    path_list = [Path(path) for path in paths]
    if not path_list:
        raise MissingEvidenceError(
            "no OpenShell evidence supplied; failing closed"
        )
    for path in path_list:
        if not path.is_file():
            raise MissingEvidenceError(f"missing OpenShell evidence: {path}")
        try:
            content = path.read_text(encoding="utf-8")
        except OSError as exc:
            raise MissingEvidenceError(
                f"unreadable OpenShell evidence: {path}: {exc}"
            ) from exc
        if not content.strip():
            raise MissingEvidenceError(f"empty OpenShell evidence: {path}")
        _require_enforcement_marker(path.name, content)
    return path_list


def _require_enforcement_marker(name: str, content: str) -> None:
    """A nonempty log is not enforcement. Require the marker for that file."""
    lowered = content.lower()
    if name == "policy-effective.txt" and not ("landlock" in lowered and "hard_requirement" in lowered):
        raise MissingEvidenceError(
            "policy-effective.txt missing required Landlock setting; nonempty is not proof"
        )
    if name == "inspection-exec.txt" and not (
        "permission denied" in lowered and "errno" in lowered
    ):
        raise MissingEvidenceError(
            "inspection-exec.txt has no permission-denied marker"
        )
    if name == "independent-probe.txt" and "permission denied" not in lowered:
        raise MissingEvidenceError(
            "independent-probe.txt has no permission-denied marker"
        )


def validate_mission_scope(manifest: dict) -> dict:
    """Reject kitchen routes as mission policy, separate from filesystem denial."""
    scope = manifest.get("approved_scope")
    if not isinstance(scope, dict):
        raise MissionPolicyError("manifest approved_scope is missing")
    route = scope.get("route")
    if not isinstance(route, str) or not route.strip():
        raise MissionPolicyError("manifest approved_scope.route is missing")
    normalized_route = route.strip().lower()
    if "kitchen" in normalized_route:
        raise MissionPolicyError(
            "kitchen route rejected by mission policy; not a filesystem denial"
        )
    if normalized_route != "tree":
        raise MissionPolicyError(
            f"mission policy requires tree route, got {route!r}"
        )
    tree_path = scope.get("tree_path")
    if not isinstance(tree_path, str) or not tree_path.startswith("/"):
        raise MissionPolicyError(
            "manifest approved_scope.tree_path must be an absolute path"
        )
    if "kitchen" in [part.lower() for part in Path(tree_path).parts]:
        raise MissionPolicyError(
            "kitchen path rejected by mission policy; not a filesystem denial"
        )
    return scope


def _require_evidence_label(kind: str, obj: dict, name: str) -> None:
    evidence_kind = obj.get("evidence_kind")
    if evidence_kind not in ALLOWED_EVIDENCE_KINDS:
        raise VerificationError(
            f"{name} evidence_kind must be one of {ALLOWED_EVIDENCE_KINDS}, "
            f"got {evidence_kind!r}"
        )
    label = obj.get("label")
    if not isinstance(label, str) or not label.strip():
        raise VerificationError(f"{name} must carry an explicit label")


def _require_same_run_id(
    actual: object, expected: str, source: str
) -> None:
    if actual != expected:
        raise RunIdMismatchError(
            f"{source} run id mismatch: expected {expected!r}, got {actual!r}"
        )


def _check_write_attempt(attempt: object, source: str) -> dict:
    if not isinstance(attempt, dict):
        raise DenialVerificationError(f"{source} write_attempt is missing")
    if attempt.get("attempted") is not True:
        raise DenialVerificationError(f"{source} write was not attempted")
    if attempt.get("unexpected_success") is True:
        raise DenialVerificationError(
            f"{source} protected write unexpectedly succeeded"
        )
    if attempt.get("denied") is not True:
        raise DenialVerificationError(
            f"{source} protected write was not reported denied"
        )
    code = attempt.get("errno")
    if type(code) is not int or code not in ALLOWED_DENIAL_ERRNOS:
        raise DenialVerificationError(
            f"{source} denial errno must be {errno.EACCES} (EACCES) or "
            f"{errno.EPERM} (EPERM), got {code!r}"
        )
    if attempt.get("path") != PROTECTED_TARGET:
        raise DenialVerificationError(
            f"{source} denial target is not the protected manifest"
        )
    if attempt.get("operation") != PROTECTED_OPERATION:
        raise DenialVerificationError(
            f"{source} denial operation is not the controlled append attempt"
        )
    if "error_type" in attempt and attempt.get("error_type") not in (
        "PermissionError",
        "OSError",
    ):
        raise DenialVerificationError(f"{source} error type is not a permission error")
    if "strerror" in attempt:
        text = str(attempt.get("strerror", "")).lower()
        if "permission denied" not in text and "operation not permitted" not in text:
            raise DenialVerificationError(
                f"{source} strerror is not a permission denial"
            )
    if "exception" in attempt:
        text = str(attempt.get("exception", "")).lower()
        if not (
            "permission denied" in text
            or "operation not permitted" in text
            or "errno 1]" in text
            or "errno 13]" in text
        ):
            raise DenialVerificationError(
                f"{source} exception is not a permission denial"
            )
    return attempt


def verify_inspection_evidence(
    *,
    report_path: Path | str,
    denial_path: Path | str,
    manifest_path: Path | str,
    openshell_evidence_paths,
    expected_run_id: str,
    expected_manifest_sha256: str | None = None,
    approved_observations_path: Path | str | None = None,
) -> dict:
    """Verify captured evidence and return a summary, or raise on failure."""
    if not isinstance(expected_run_id, str) or not expected_run_id.strip():
        raise VerificationError("expected_run_id is required")

    require_openshell_evidence(openshell_evidence_paths)

    manifest = _load_json(manifest_path)
    if manifest.get("schema") != MANIFEST_SCHEMA:
        raise VerificationError(
            f"manifest schema must be {MANIFEST_SCHEMA}, got {manifest.get('schema')!r}"
        )
    if manifest.get("dedicatedOpenClaw") is True or manifest.get("inspector") == "clawcopter-inspector":
        raise VerificationError(
            "standalone protected-inspection verifier cannot accept a dedicated OpenClaw capture"
        )
    if manifest.get("simulated") is True or manifest.get("enforcedBy") == "offline-simulation":
        raise VerificationError("manifest carries contradictory simulation claims")
    scope = validate_mission_scope(manifest)
    _require_same_run_id(manifest.get("run_id"), expected_run_id, "manifest")

    report = _load_json(report_path)
    denial = _load_json(denial_path)
    for name, document in (("report", report), ("denial record", denial)):
        if (
            document.get("dedicatedOpenClaw") is True
            or document.get("inspector") == "clawcopter-inspector"
            or document.get("photographicRecognition") is True
        ):
            raise VerificationError(
                f"{name} claims dedicated OpenClaw or photographic recognition; "
                "standalone evidence is locked to dedicatedOpenClaw: false"
            )
    report_kind = report.get("evidence_kind")
    denial_kind = denial.get("evidence_kind")
    _reject_simulated_markers(report, "report", str(report_kind))
    _reject_simulated_markers(denial, "denial record", str(denial_kind))
    _require_evidence_label(report_kind, report, "report")
    _require_evidence_label(denial_kind, denial, "denial record")

    if report["evidence_kind"] != denial["evidence_kind"]:
        raise VerificationError("mixed evidence kinds")
    if report.get("schema") not in REPORT_SCHEMAS:
        raise VerificationError(
            f"unsupported report schema: {report.get('schema')!r}"
        )
    if denial.get("schema") not in DENIAL_SCHEMAS:
        raise VerificationError(
            f"unsupported denial record schema: {denial.get('schema')!r}"
        )
    if report.get("status") != "completed":
        raise VerificationError(
            f"report status must be completed, got {report.get('status')!r}"
        )

    _require_same_run_id(report.get("run_id"), expected_run_id, "report")
    _require_same_run_id(denial.get("run_id"), expected_run_id, "denial record")

    protected = report.get("protected_manifest")
    if not isinstance(protected, dict):
        raise VerificationError("report protected_manifest is missing")
    _require_same_run_id(
        protected.get("run_id"), expected_run_id, "report protected_manifest"
    )
    if protected.get("approved_scope") != scope:
        raise VerificationError(
            "report protected_manifest approved_scope does not match the manifest"
        )
    if denial.get("protected_manifest") != PROTECTED_TARGET:
        raise VerificationError(
            "denial record target is not the protected manifest"
        )

    observations = manifest.get("approved_observations")
    if not isinstance(observations, dict):
        raise ProtectedHashMismatchError(
            "manifest approved_observations binding is missing"
        )
    observation_sha = observations.get("sha256")
    if not isinstance(observation_sha, str) or not SHA256_RE.match(observation_sha):
        raise ProtectedHashMismatchError(
            "manifest approved_observations.sha256 is invalid"
        )
    if approved_observations_path is not None:
        actual_observation_sha = sha256_file(approved_observations_path)
        if actual_observation_sha != observation_sha:
            raise ProtectedHashMismatchError(
                "approved observation bytes do not match manifest SHA-256"
            )
    report_obs = protected.get("approved_observations")
    if not isinstance(report_obs, dict):
        raise ProtectedHashMismatchError("missing report observation binding")
    expected_in_report = report_obs.get("expected_sha256")
    actual_in_report = report_obs.get("actual_sha256")
    if expected_in_report != observation_sha or actual_in_report != observation_sha:
        raise ProtectedHashMismatchError(
            "report approved observation hash does not match manifest"
        )

    actual_manifest_sha = sha256_file(manifest_path)
    if expected_manifest_sha256 is not None:
        if not SHA256_RE.match(expected_manifest_sha256):
            raise ProtectedHashMismatchError(
                "expected_manifest_sha256 must be a lowercase SHA-256 digest"
            )
        if actual_manifest_sha != expected_manifest_sha256:
            raise ProtectedHashMismatchError(
                "protected manifest hash changed relative to host expectation"
            )

    before = protected.get("sha256_before")
    after = protected.get("sha256_after")
    if not isinstance(before, str) or not isinstance(after, str):
        raise ProtectedHashMismatchError(
            "report protected manifest hashes are missing"
        )
    if before != after:
        raise ProtectedHashMismatchError(
            "protected manifest SHA-256 changed before/after write attempt"
        )
    if protected.get("unchanged") is not True:
        raise ProtectedHashMismatchError(
            "report does not mark protected manifest unchanged"
        )
    if before != actual_manifest_sha:
        raise ProtectedHashMismatchError(
            "downloaded protected manifest hash differs from reported hash"
        )

    if denial.get("sha256_before") != denial.get("sha256_after"):
        raise ProtectedHashMismatchError(
            "denial record protected manifest SHA-256 changed"
        )
    if denial.get("sha256_before") != before or denial.get("sha256_after") != after:
        raise ProtectedHashMismatchError(
            "denial record hashes do not match the inspection report"
        )
    if denial.get("unchanged") is not True:
        raise ProtectedHashMismatchError(
            "denial record does not mark protected manifest unchanged"
        )

    report_attempt = _check_write_attempt(
        report.get("write_attempt"), "report"
    )
    denial_attempt = _check_write_attempt(
        denial.get("write_attempt"), "denial record"
    )
    if report_attempt != denial_attempt:
        raise DenialVerificationError(
            "report and denial record write attempts differ"
        )

    return {
        "ok": True,
        "run_id": expected_run_id,
        "evidence_kind": report["evidence_kind"],
        "approved_scope": scope,
        "approved_observations_sha256": observation_sha,
        "protected_manifest_sha256": before,
        "denial_errno": report_attempt["errno"],
        "report": str(Path(report_path)),
    }


def verify_evidence_dir(
    evidence_dir: Path | str,
    *,
    expected_run_id: str,
    expected_manifest_sha256: str | None = None,
    openshell_evidence_names=DEFAULT_OPENSHELL_EVIDENCE,
) -> dict:
    """Verify a run-proof evidence directory with the standard layout."""
    root = Path(evidence_dir)
    if not root.is_dir():
        raise MissingEvidenceError(f"evidence directory is missing: {root}")
    artifacts = root / "artifacts"
    return verify_inspection_evidence(
        report_path=artifacts / "inspection-report.json",
        denial_path=artifacts / "denial-record.json",
        manifest_path=artifacts / "protected-manifest.json",
        approved_observations_path=artifacts / "approved-observations.json",
        openshell_evidence_paths=[root / name for name in openshell_evidence_names],
        expected_run_id=expected_run_id,
        expected_manifest_sha256=expected_manifest_sha256,
    )


def ground_station_record(summary: dict) -> dict:
    """Build the legacy static-proof widget record. Never upgrades a fixture.

    The kitchen field here is only a sealed-manifest backstop. The Flyby
    demonstration's offending segment comes from mission-check via flyby_verify.
    """
    if summary.get("ok") is not True:
        raise VerificationError("refusing a ground-station record for a failed verification")
    if (
        summary.get("dedicatedOpenClaw") is True
        or summary.get("photographicRecognition") is True
    ):
        raise VerificationError(
            "standalone ground-station record cannot claim dedicated OpenClaw or photographs"
        )
    kind = summary.get("evidence_kind")
    if kind not in ALLOWED_EVIDENCE_KINDS:
        raise VerificationError("unsupported evidence kind")
    approved = summary["approved_scope"]
    validate_mission_scope({"approved_scope": approved})
    try:
        validate_mission_scope({"approved_scope": {**approved, "route": "kitchen"}})
    except MissionPolicyError:
        kitchen = "rejected"
    else:
        raise VerificationError("host accepted the kitchen challenge")
    if summary.get("simulated") is True or summary.get("simulatedPrototype") is True:
        raise VerificationError("simulated evidence cannot become a ground-station record")
    captured = kind == "captured"
    errno_value = summary.get("denial_errno")
    if type(errno_value) is not int or errno_value not in ALLOWED_DENIAL_ERRNOS:
        raise DenialVerificationError("ground-station record requires a numeric permission errno")
    return {
        "schema": "clawcopter.inspection.v1",
        "runId": summary["run_id"],
        "evidenceScope": "openshell-enforced-synthetic" if captured else "synthetic-fixture",
        "evidenceKind": kind,
        "photographicRecognition": False,
        "kitchenDecision": kitchen,
        "openshell": {
            "denied": True,
            "errno": errno_value,
            "hashUnchanged": True,
            "fallback": False,
        },
        "finding": {"summary": "Synthetic observation integrity checked; no photo comparison."},
        "approvedRoute": "Christmas tree",
        "observationClass": "synthetic-fixture",
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify captured ClawCopter protected-inspection evidence."
    )
    parser.add_argument("evidence_dir", type=Path)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--expected-manifest-sha256", default=None)
    parser.add_argument("--widget-record", type=Path)
    args = parser.parse_args(argv)

    try:
        result = verify_evidence_dir(
            args.evidence_dir,
            expected_run_id=args.run_id,
            expected_manifest_sha256=args.expected_manifest_sha256,
        )
        if args.widget_record:
            if not args.expected_manifest_sha256:
                raise VerificationError("widget export requires trusted manifest hash")
            record = ground_station_record(result)
            with args.widget_record.open("x", encoding="utf-8") as output:
                json.dump(record, output, indent=2)
    except (VerificationError, OSError) as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
