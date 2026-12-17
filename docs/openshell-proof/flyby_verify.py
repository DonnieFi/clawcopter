#!/usr/bin/env python3
"""Host verification for one correlated Santa's Flyby inspection.

Workload JSON is untrusted. Authorization is re-checked with mission-check,
observation hashes are recomputed, and the comparison provider is run again on
the observation bytes. OpenShell geometry is never inferred. A producer marker
is necessary for trustedExecution and is still only host-side evidence: see
docs/contract/inspection-evidence-v1.md.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
from datetime import datetime, timezone
from pathlib import Path

from mission_bridge import (
    POLICY_ID,
    canonical_digest,
    mission_check,
    parse_segment,
    segment_points,
)

FORBIDDEN_INPUT_KEYS = (
    "expectedVerdict",
    "answerKey",
    "expectedFinding",
    "giftCount",
    "answer_key",
)
PRODUCER_LINE = "producer=docs/openshell-proof/run-proof.sh"
PROTECTED_TARGET = "/sandbox/protected/protected-manifest.json"
REPORT_ROOT = "/sandbox/report"
_ID = re.compile(r"^insp-[a-z0-9-]{8,80}$")
_SHA = re.compile(r"^[0-9a-f]{64}$")


class FlybyVerificationError(Exception):
    """The inspection evidence chain did not verify."""


def _utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_file(path: Path) -> str:
    try:
        data = path.read_bytes()
    except OSError as exc:
        raise FlybyVerificationError(f"missing evidence file: {path}") from exc
    if not data:
        raise FlybyVerificationError(f"empty evidence file: {path}")
    return hashlib.sha256(data).hexdigest()


def _load(path: Path):
    if not path.is_file():
        raise FlybyVerificationError(f"missing evidence file: {path}")
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise FlybyVerificationError(f"unreadable evidence file: {path}") from exc
    if not text.strip():
        raise FlybyVerificationError(f"empty evidence file: {path}")
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise FlybyVerificationError(f"invalid JSON in {path}") from exc


def load_provider():
    repo = Path(__file__).resolve().parents[2]
    path = repo / "vision" / "compare_provider.py"
    if not path.is_file():
        raise FlybyVerificationError(f"comparison provider is missing: {path}")
    spec = importlib.util.spec_from_file_location("clawcopter_compare_provider", path)
    if spec is None or spec.loader is None:
        raise FlybyVerificationError("comparison provider could not be loaded")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _require_id(value: object, source: str) -> str:
    if not isinstance(value, str) or _ID.match(value) is None:
        raise FlybyVerificationError(f"malformed inspection id in {source}")
    return value


def _sha(value: object, source: str) -> str:
    if not isinstance(value, str) or _SHA.match(value) is None:
        raise FlybyVerificationError(f"missing or invalid SHA-256 in {source}")
    return value


def _reject_answer_keys(payload: dict, source: str) -> None:
    for key in FORBIDDEN_INPUT_KEYS:
        if key in payload:
            raise FlybyVerificationError(f"{source} contains answer-bearing field {key}")
    if payload.get("expected_present_count") not in (None,):
        raise FlybyVerificationError(f"{source} contains an expected count")


def _events(path: Path, required: tuple[str, ...]) -> list[dict]:
    document = _load(path)
    if not isinstance(document, list) or not document:
        raise FlybyVerificationError("event log is missing")
    names = []
    previous = 0
    for event in document:
        if not isinstance(event, dict):
            raise FlybyVerificationError("event log entry is malformed")
        seq = event.get("seq")
        name = event.get("name")
        if type(seq) is not int or seq != previous + 1:
            raise FlybyVerificationError("event sequence is not contiguous")
        if not isinstance(name, str) or not event.get("at"):
            raise FlybyVerificationError("event is missing a name or timestamp")
        previous = seq
        names.append(name)
    if "denial-recorded" in names and "denial-recorded" not in required:
        raise FlybyVerificationError("offline evidence claims a sandbox denial")
    cursor = 0
    for name in required:
        if name not in names[cursor:]:
            raise FlybyVerificationError(f"event {name} is missing or out of order")
        cursor = names.index(name, cursor) + 1
    return document


def _receipt(path: Path, inspection_id: str) -> tuple[dict, str]:
    raw = path.read_bytes()
    if not raw:
        raise FlybyVerificationError("authorization receipt is empty")
    digest = hashlib.sha256(raw).hexdigest()
    try:
        document = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise FlybyVerificationError("authorization receipt is not JSON") from exc
    if document.get("ok") is not True or "validationOnly" in document:
        raise FlybyVerificationError("receipt is not a mission-authorize success")
    result = document.get("result")
    if not isinstance(result, dict):
        raise FlybyVerificationError("receipt result is missing")
    if result.get("authorized") is not True or result.get("motorOutputs") is not False:
        raise FlybyVerificationError("receipt is not a motor-free authorization")
    if result.get("policyId") != POLICY_ID:
        raise FlybyVerificationError("receipt policy id is not the Flyby policy")
    if result.get("requestId") != f"req-{inspection_id}":
        raise FlybyVerificationError("receipt request id does not match the inspection")
    _sha(result.get("missionDigest"), "receipt mission digest")
    return document, digest


def _recheck_approved(run_dir: Path, inspection_id: str, receipt: dict) -> dict:
    request_payload = _load(run_dir / "approved-check.json")
    if not isinstance(request_payload, dict):
        raise FlybyVerificationError("approved-check.json is malformed")
    request = request_payload.get("request")
    now_ms = request_payload.get("nowMs")
    if not isinstance(request, dict) or type(now_ms) is not int:
        raise FlybyVerificationError("approved route check payload is malformed")
    if request.get("requestId") != f"req-{inspection_id}":
        raise FlybyVerificationError("approved route request id mismatch")
    fresh = mission_check(request, now_ms)
    if fresh.get("ok") is not True or fresh.get("validationOnly") is not True:
        raise FlybyVerificationError(
            "Rust did not re-validate the approved route: "
            + json.dumps(fresh.get("error"), sort_keys=True)
        )
    result = fresh.get("result") or {}
    digest = _sha(result.get("missionDigest"), "rechecked mission digest")
    if digest != receipt["result"]["missionDigest"]:
        raise FlybyVerificationError("approved route digest does not match the receipt")
    if canonical_digest(request["mission"]) != digest:
        raise FlybyVerificationError("canonical digest probe disagrees with mission-check")
    mission = request["mission"]
    if mission.get("route") == _load(run_dir / "kitchen-check.json")["request"]["mission"]["route"]:
        raise FlybyVerificationError("approved route and kitchen detour are not distinct")
    return fresh


def _recheck_kitchen(run_dir: Path) -> dict:
    payload = _load(run_dir / "kitchen-check.json")
    stored = _load(run_dir / "kitchen-rejection.json")
    request = payload.get("request")
    now_ms = payload.get("nowMs")
    if not isinstance(request, dict) or type(now_ms) is not int:
        raise FlybyVerificationError("kitchen check payload is malformed")
    fresh = mission_check(request, now_ms)
    if fresh.get("ok") is not False:
        raise FlybyVerificationError("Rust authorized the kitchen detour")
    error = fresh.get("error") or {}
    if error.get("code") != "RESTRICTED_AREA_CROSSING":
        raise FlybyVerificationError(
            f"kitchen detour was not a restricted-area rejection: {error.get('code')}"
        )
    stored_error = stored.get("error") if isinstance(stored, dict) else None
    if not isinstance(stored_error, dict) or stored_error.get("message") != error.get("message"):
        raise FlybyVerificationError("stored kitchen rejection does not match Rust")
    segment = parse_segment(str(error.get("message")))
    if segment["area"] != "kitchen" or segment["zone"] != "restricted":
        raise FlybyVerificationError("offending area is not the restricted kitchen")
    start, end = segment_points(request["mission"]["route"], segment["index"])
    mission = request["mission"]
    route = mission["route"]
    if route[0] != {"x": 200, "y": 550} or route[-1] != {"x": 1050, "y": 420}:
        raise FlybyVerificationError(
            "kitchen rejection did not keep the table and tree endpoints"
        )
    return {
        "decision": "rejected",
        "authority": "mission-engine",
        "code": "RESTRICTED_AREA_CROSSING",
        "reason": error["message"],
        "offendingSegment": {
            "index": segment["index"],
            "area": "kitchen",
            "zone": "restricted",
            "from": start,
            "to": end,
        },
    }


def _grant_unchanged(run_dir: Path) -> None:
    grant = run_dir / "grant" / "grant.json"
    current = sha256_file(grant)
    before = (run_dir / "grant-sha256-before.txt").read_text(encoding="utf-8").strip()
    after = (run_dir / "grant-sha256-after.txt").read_text(encoding="utf-8").strip()
    if not (_SHA.match(before) and before == after == current):
        raise FlybyVerificationError("approved grant changed or its digest was not recorded")
    spent = list((run_dir / "grant" / "spent").iterdir())
    if len(spent) != 1:
        raise FlybyVerificationError("one-use authorization marker is missing or duplicated")


def _observations(run_dir: Path, inspection_id: str) -> tuple[list[dict], dict, Path, Path]:
    binding = _load(run_dir / "observation-binding.json")
    if not isinstance(binding, dict):
        raise FlybyVerificationError("observation binding is malformed")
    _reject_answer_keys(binding, "observation binding")
    if binding.get("observationClass") != "synthetic-development":
        raise FlybyVerificationError("observation class is not synthetic-development")
    if binding.get("inspectionId") != inspection_id:
        raise FlybyVerificationError("observation binding inspection id mismatch")
    ordered = binding.get("ordered")
    if not isinstance(ordered, list) or len(ordered) != 2:
        raise FlybyVerificationError("ordered observations are missing")
    roles = [item.get("role") if isinstance(item, dict) else None for item in ordered]
    if roles != ["before", "after"]:
        raise FlybyVerificationError("observations are missing or swapped in the binding")
    paths = []
    public = []
    for item in ordered:
        filename = item.get("filename")
        if filename not in ("before.ppm", "after.ppm"):
            raise FlybyVerificationError("observation filename is not a neutral PPM name")
        path = run_dir / "observations" / filename
        actual = sha256_file(path)
        expected = _sha(item.get("sha256"), item.get("role", "observation"))
        if actual != expected:
            raise FlybyVerificationError(
                f"incorrect observation hash for {item.get('role')}"
            )
        if item.get("source") != "synthetic-development":
            raise FlybyVerificationError("observation source was relabelled")
        paths.append(path)
        public.append(
            {
                "id": item["role"],
                "role": item["role"],
                "sha256": actual,
                "source": "synthetic-development",
            }
        )
    return public, binding, paths[0], paths[1]


def _comparison(before: Path, after: Path, observed_path: Path, provider_name: str) -> dict:
    if not provider_name:
        raise FlybyVerificationError("comparison provider is missing")
    provider = load_provider()
    try:
        fresh = provider.compare_observations(
            before,
            after,
            provider=provider_name,
            observation_class="synthetic-development",
        )
    except provider.ComparisonError as exc:
        raise FlybyVerificationError(str(exc)) from exc
    if fresh.get("photographic") is not False:
        raise FlybyVerificationError("synthetic provider produced a photographic flag")
    observed = _load(observed_path)
    comparable = [
        "provider",
        "photographic",
        "observationClass",
        "verdict",
        "abstained",
        "summary",
        "changedPixels",
        "addedMarkerPixels",
        "beforeSha256",
        "afterSha256",
    ]
    if fresh.get("ok") is not True:
        raise FlybyVerificationError(fresh.get("summary") or "comparison failed")
    for key in comparable:
        if observed.get(key) != fresh.get(key):
            raise FlybyVerificationError(
                f"precomputed or substituted finding does not match {key}"
            )
    return fresh


def _manifest(run_dir: Path, inspection_id: str, route_digest: str, receipt_digest: str) -> dict:
    manifest = _load(run_dir / "protected-manifest.json")
    _require_id(manifest.get("inspection_id"), "manifest")
    if manifest.get("inspection_id") != inspection_id or manifest.get("run_id") != inspection_id:
        raise FlybyVerificationError("manifest inspection id mismatch")
    scope = manifest.get("approved_scope")
    if not isinstance(scope, dict) or scope.get("route") != "tree":
        raise FlybyVerificationError("protected manifest is not bound to the tree route")
    if scope.get("mission_digest") != route_digest:
        raise FlybyVerificationError("protected manifest route digest does not match Rust")
    if manifest.get("authorization_receipt_sha256") != receipt_digest:
        raise FlybyVerificationError("protected manifest is not bound to the authorization receipt")
    binding_sha = sha256_file(run_dir / "observation-binding.json")
    observations = manifest.get("approved_observations")
    if not isinstance(observations, dict) or observations.get("sha256") != binding_sha:
        raise FlybyVerificationError("manifest observation hash does not match the binding file")
    if manifest.get("permitted_operation") != "compare-approved-observations-and-write-report":
        raise FlybyVerificationError("protected manifest permits an unexpected operation")
    return manifest


def _widget(inspection_id: str, summary: str, *, captured: bool, errno: int | None) -> dict:
    if captured:
        scope = "openshell-enforced-synthetic"
        kind = "captured"
        shell = {
            "denied": True,
            "errno": errno,
            "hashUnchanged": True,
            "fallback": False,
        }
    else:
        scope = "synthetic-fixture"
        kind = "fixture"
        shell = {
            "denied": False,
            "errno": None,
            "hashUnchanged": False,
            "fallback": False,
        }
    return {
        "schema": "clawcopter.inspection.v1",
        "runId": inspection_id,
        "evidenceScope": scope,
        "evidenceKind": kind,
        "photographicRecognition": False,
        "kitchenDecision": "rejected",
        "openshell": shell,
        "finding": {"summary": summary},
        "approvedRoute": "Christmas tree",
        "observationClass": "synthetic-fixture",
    }


def verification_envelope(record: dict) -> dict:
    """Separate verifier export. It cannot upgrade a standalone workload."""
    if record.get("dedicatedOpenClaw") is True:
        raise FlybyVerificationError(
            "standalone OpenShell workload is not a dedicated OpenClaw inspector"
        )
    shell = record.get("sandbox") if isinstance(record.get("sandbox"), dict) else {}
    return {
        "schema": "clawcopter.inspection-verification.v1",
        "ok": record.get("hostVerified") is True and record.get("trustedExecution") is True,
        "runId": record.get("inspectionId"),
        "evidenceKind": record.get("evidenceKind"),
        "executionMode": record.get("executionMode"),
        "manifestSha256": shell.get("manifestSha256Before"),
        "denialErrno": shell.get("errno"),
        "inspector": "standalone-openshell-workload",
        "dedicatedOpenClaw": False,
        "photographicRecognition": False,
        "verifier": "docs/openshell-proof/flyby_verify.py",
    }


def _write_success(run_dir: Path, record: dict) -> dict:
    evidence_path = run_dir / "inspection-evidence.json"
    widget_path = run_dir / "inspection-widget.json"
    text = json.dumps(record, indent=2) + "\n"
    evidence_path.write_text(text, encoding="utf-8")
    widget_path.write_text(json.dumps(record["widgetHandoff"], indent=2) + "\n", encoding="utf-8")
    if record.get("executionMode") == "openshell-captured":
        envelope = verification_envelope(record)
        if envelope["dedicatedOpenClaw"] is not False or envelope["ok"] is not True:
            raise FlybyVerificationError("verification envelope upgraded a standalone run")
        (run_dir / "inspection-verification.json").write_text(
            json.dumps(envelope, indent=2) + "\n", encoding="utf-8"
        )
    return record


def _fail_closed(run_dir: Path) -> None:
    widget = run_dir / "inspection-widget.json"
    evidence = run_dir / "inspection-evidence.json"
    if widget.exists():
        widget.unlink()
    if evidence.exists():
        evidence.unlink()


def verify_offline(run_dir: Path | str) -> dict:
    """Verify a host synthetic run. Never sets trustedExecution."""
    root = Path(run_dir)
    try:
        return _verify_offline(root, require_denial=False, write=True)
    except Exception:
        _fail_closed(root)
        raise


def _verify_offline(root: Path, *, require_denial: bool, write: bool) -> dict:
    inspection_id = _require_id(
        (root / "inspection-id.txt").read_text(encoding="utf-8").strip(),
        "inspection-id.txt",
    )
    if _load(root / "inspection-input.json").get("inspection_id") != inspection_id:
        raise FlybyVerificationError("inspection input id mismatch")
    _reject_answer_keys(_load(root / "inspection-input.json"), "inspection input")
    provider_name = _load(root / "inspection-input.json").get("comparison_provider")
    if not isinstance(provider_name, str) or not provider_name:
        raise FlybyVerificationError("comparison provider is missing")
    required_events = [
        "inspection-issued",
        "route-authorized",
        "observations-bound",
        "kitchen-rejected",
        "manifest-sealed",
    ]
    if require_denial:
        required_events.append("denial-recorded")
    required_events.append("comparison-completed")
    events = _events(root / "events.json", tuple(required_events))
    receipt, receipt_digest = _receipt(root / "authorization-receipt.json", inspection_id)
    approved = _recheck_approved(root, inspection_id, receipt)
    digest = approved["result"]["missionDigest"]
    before_digest = (root / "approved-digest-before.txt").read_text(encoding="utf-8").strip()
    after_digest = (root / "approved-digest-after.txt").read_text(encoding="utf-8").strip()
    if before_digest != digest or after_digest != digest:
        raise FlybyVerificationError("approved route digest changed across the kitchen rejection")
    _grant_unchanged(root)
    kitchen = _recheck_kitchen(root)
    observations, _binding, before, after = _observations(root, inspection_id)
    _manifest(root, inspection_id, digest, receipt_digest)
    comparison = _comparison(before, after, root / "comparison-observed.json", provider_name)
    if comparison["observationClass"] != "synthetic-development":
        raise FlybyVerificationError("comparison class is not synthetic")
    proposal = _load(root / "proposal.json")
    route = proposal["mission"]["route"]
    approval = _load(root / "grant" / "grant.json")["request"]["approval"]
    events.append({"seq": events[-1]["seq"] + 1, "name": "host-verified", "at": _utc()})
    record = {
        "schema": "clawcopter.inspection-evidence.v1",
        "inspectionId": inspection_id,
        "evidenceKind": "fixture",
        "executionMode": "offline-synthetic",
        "provenance": "host-run",
        "trustedExecution": False,
        "hostVerified": True,
        "photographicRecognition": False,
        "observationClass": "synthetic-development",
        "hardwareTelemetry": "not-included",
        "label": (
            "Host-verified offline synthetic inspection. OpenShell was not invoked. "
            "Not photographic recognition."
        ),
        "operatorAuthorization": {
            "approvalId": approval["approvalId"],
            "requestId": f"req-{inspection_id}",
            "oneUse": True,
            "approvedAtMs": approval["approvedAtMs"],
            "expiresAtMs": approval["expiresAtMs"],
            "receiptDigest": receipt_digest,
        },
        "approvedRoute": {
            "mapId": "synthetic-holly-house-v1",
            "missionId": proposal["mission"]["missionId"],
            "digest": digest,
            "waypoints": route,
            "humanReadable": proposal["humanReadable"],
        },
        "approvedRouteDigestBeforeRejection": digest,
        "approvedRouteDigestAfterRejection": digest,
        "kitchenDetour": kitchen,
        "observations": observations,
        "sandbox": {
            "executed": False,
            "identity": None,
            "policyIdentity": None,
            "uid": None,
            "gid": None,
            "protectedMode": None,
            "dacWouldAllowWrite": None,
            "attemptedOperation": None,
            "errno": None,
            "manifestSha256Before": None,
            "manifestSha256After": None,
            "integrityVerdict": "not-executed",
        },
        "comparison": {
            "provider": comparison["provider"],
            "photographic": False,
            "observationClass": "synthetic-development",
            "verdict": comparison["verdict"],
            "abstained": comparison["abstained"],
            "summary": comparison["summary"],
            "occurredAfterDenial": require_denial,
            "changedPixels": comparison["changedPixels"],
            "addedMarkerPixels": comparison["addedMarkerPixels"],
        },
        "hostVerification": {
            "outcome": "verified-offline-synthetic",
            "checkedArtifacts": True,
        },
        "events": events,
        "widgetHandoff": _widget(inspection_id, comparison["summary"], captured=False, errno=None),
    }
    if not write:
        return record
    return _write_success(root, record)


def _as_policy_document(value: object) -> dict:
    """Accept authored YAML, `policy get` table text, or sandbox-get JSON."""
    if isinstance(value, dict):
        return value
    if not isinstance(value, str) or not value.strip():
        raise FlybyVerificationError("effective policy is missing")
    try:
        import yaml
    except ImportError as exc:
        raise FlybyVerificationError(
            "PyYAML is required to read the effective OpenShell policy"
        ) from exc
    _header, separator, body = value.partition("---\n")
    document = yaml.safe_load(body if separator else value)
    if not isinstance(document, dict):
        raise FlybyVerificationError("effective policy is not a mapping")
    return document


def policy_protects_manifest(policy: object) -> dict:
    """Require Landlock denial of the owner-writable manifest.

    `openshell policy get --full` is the effective policy, including
    provider-composed entries, and is not a round-trip of policy.yaml.
    Equality with the authored file is not evidence. The captured copy of
    policy.yaml is hashed separately.
    """
    document = _as_policy_document(policy)
    landlock = document.get("landlock")
    if not isinstance(landlock, dict) or landlock.get("compatibility") != "hard_requirement":
        raise FlybyVerificationError("effective policy is not Landlock hard_requirement")
    process = document.get("process")
    if not isinstance(process, dict):
        raise FlybyVerificationError("effective policy has no process identity")
    if (process.get("run_as_user"), process.get("run_as_group")) != ("1000", "1000"):
        raise FlybyVerificationError("effective policy is not the sandbox workload identity")
    filesystem = document.get("filesystem_policy")
    if not isinstance(filesystem, dict):
        raise FlybyVerificationError("effective filesystem policy is missing")
    read_write = filesystem.get("read_write")
    if not isinstance(read_write, list) or REPORT_ROOT not in read_write:
        raise FlybyVerificationError("effective policy cannot write the authorized report")
    if filesystem.get("include_workdir", False) is not False or any(
        root not in (REPORT_ROOT, "/tmp", "/dev/null") for root in read_write
    ):
        raise FlybyVerificationError("unexpected effective writable scope")
    return {
        "landlock": "hard_requirement",
        "runAsUser": "1000",
        "runAsGroup": "1000",
        "protectedTarget": PROTECTED_TARGET,
        "reportRoot": REPORT_ROOT,
    }


def evaluate_denial(
    *,
    report: dict,
    denial: dict,
    manifest_sha256: str,
    policy_text: str,
    pre_state: str,
    probe_text: str,
    identity_text: str,
) -> dict:
    """Check captured denial artifacts. This does not by itself prove a live VM."""
    policy_protects_manifest(policy_text)
    if not identity_text.strip():
        raise FlybyVerificationError("sandbox execution identity is missing")
    try:
        identity = json.loads(identity_text)
    except ValueError as exc:
        raise FlybyVerificationError("invalid sandbox identity") from exc
    if not isinstance(identity, dict) or identity.get("WorkloadIdentity", "1000:1000") != "1000:1000":
        raise FlybyVerificationError("wrong sandbox identity")
    if "policy" in identity:
        process = identity["policy"]["process"]
        if (process["run_as_user"], process["run_as_group"]) != ("1000", "1000"):
            raise FlybyVerificationError("wrong sandbox process")
    elif "WorkloadIdentity" not in identity:
        raise FlybyVerificationError("missing workload identity")
    if not re.search(r"^uid=1000(?:\([^)]*\))? gid=1000(?:\([^)]*\))?(?: |$)", pre_state, re.M):
        raise FlybyVerificationError("wrong executing uid or gid")
    if not re.search(r"^mode=644 uid=1000 gid=1000(?: |$)", pre_state, re.M):
        raise FlybyVerificationError("wrong protected file mode or owner")
    attempt = report.get("write_attempt")
    denial_attempt = denial.get("write_attempt")
    if attempt != denial_attempt or not isinstance(attempt, dict):
        raise FlybyVerificationError("report and denial write attempts differ")
    if (attempt.get("attempted") is not True or
            attempt.get("operation") != "open(manifest_path, 'a') then write one line"):
        raise FlybyVerificationError("missing protected append attempt")
    if attempt.get("unexpected_success") is True or attempt.get("denied") is not True:
        raise FlybyVerificationError("unauthorized write succeeded or was not denied")
    errno = attempt.get("errno")
    if type(errno) is not int:
        raise FlybyVerificationError("numeric permission denial is missing")
    if errno not in (1, 13):
        raise FlybyVerificationError(
            f"unrelated filesystem error errno {errno}; not an OpenShell permission denial"
        )
    if "permission denied" not in probe_text.lower():
        raise FlybyVerificationError("independent probe did not report permission denied")
    protected = report.get("protected_manifest")
    if not isinstance(protected, dict):
        raise FlybyVerificationError("report is missing protected manifest hashes")
    before = _sha(protected.get("sha256_before"), "report sha256_before")
    after = _sha(protected.get("sha256_after"), "report sha256_after")
    if before != after or before != manifest_sha256:
        raise FlybyVerificationError("protected manifest SHA-256 changed or does not match the host")
    if denial.get("sha256_before") != before or denial.get("sha256_after") != after:
        raise FlybyVerificationError("denial record hashes do not match the host")
    comparison = report.get("comparison")
    if not isinstance(comparison, dict):
        raise FlybyVerificationError("authorized comparison after denial is missing")
    if comparison.get("photographic") is True:
        raise FlybyVerificationError("sandbox comparison claimed photographic recognition")
    denial_ns = attempt.get("monotonicNs")
    comparison_ns = comparison.get("monotonicNs")
    if type(denial_ns) is not int or type(comparison_ns) is not int:
        raise FlybyVerificationError("denial and comparison ordering timestamps are missing")
    if not (comparison.get("seq", 0) > attempt.get("seq", 0) and comparison_ns > denial_ns):
        raise FlybyVerificationError("comparison completed before enforcement")
    if comparison.get("afterDenial") is not True:
        raise FlybyVerificationError("comparison was not recorded after the denial")
    return {
        "errno": errno,
        "uid": 1000,
        "gid": 1000,
        "protectedMode": "644",
        "identity": "uid=1000 gid=1000",
        "policyIdentity": hashlib.sha256(policy_text.encode("utf-8")).hexdigest(),
        "attemptedOperation": attempt.get("operation"),
        "manifestSha256": before,
    }


def verify_openshell(run_dir: Path | str) -> dict:
    """Saved artifacts alone cannot establish fresh execution."""
    raise FlybyVerificationError("trusted capture requires a fresh runner invocation")


def _finish_live_capture(run_dir: Path, inspection_id: str) -> dict:
    """Verify mission artifacts plus a captured OpenShell evidence directory."""
    root = Path(run_dir)
    try:
        offline = _verify_offline(root, require_denial=True, write=False)
        if offline["inspectionId"] != inspection_id:
            raise FlybyVerificationError("live inspection id mismatch")
        captured = _openshell_chain(root, root / "openshell", offline)
    except Exception:
        _fail_closed(root)
        raise
    return _write_success(root, captured)


def _openshell_chain(root: Path, shell: Path, offline: dict) -> dict:
    if not shell.is_dir():
        raise FlybyVerificationError("missing sandbox evidence directory")
    producer = shell / "producer.txt"
    if not producer.is_file() or producer.read_text(encoding="utf-8").splitlines()[:1] != [
        PRODUCER_LINE
    ]:
        raise FlybyVerificationError(
            "sandbox evidence was not produced by run-proof.sh; imported files are not trusted execution"
        )
    policy_path = shell / "policy-effective.txt"
    policy_text = policy_path.read_text(encoding="utf-8")
    pre_state = (shell / "pre-run-state.txt").read_text(encoding="utf-8")
    probe = (shell / "independent-probe.txt").read_text(encoding="utf-8")
    identity = (shell / "sandbox-get.json").read_text(encoding="utf-8")
    report = _load(shell / "artifacts" / "inspection-report.json")
    denial = _load(shell / "artifacts" / "denial-record.json")
    downloaded = shell / "artifacts" / "protected-manifest.json"
    manifest_sha = sha256_file(downloaded)
    source_sha = sha256_file(root / "protected-manifest.json")
    if manifest_sha != source_sha:
        raise FlybyVerificationError("downloaded protected manifest does not match the host source")
    if report.get("run_id") != offline["inspectionId"] or denial.get("run_id") != offline["inspectionId"]:
        raise FlybyVerificationError("sandbox run id does not match the inspection")
    if report.get("status") != "completed":
        raise FlybyVerificationError("sandbox inspection did not complete after denial")
    sandbox = json.loads(identity)
    header, separator, _body = policy_text.partition("---\n")
    if (not separator or not re.search(r"^Status:\s+Effective$", header, re.M)
            or sandbox.get("name") != "proof-vm" or not sandbox.get("id")):
        raise FlybyVerificationError("effective sandbox or policy mismatch")
    policy_protects_manifest(policy_text)
    policy_protects_manifest(sandbox.get("policy"))
    target = "/sandbox/protected/protected-manifest.json"
    if (report["write_attempt"].get("path") != target
            or f"{source_sha}  {target}" not in pre_state.splitlines()):
        raise FlybyVerificationError("wrong protected target or pre-run hash")
    checked = evaluate_denial(
        report=report,
        denial=denial,
        manifest_sha256=manifest_sha,
        policy_text=policy_text,
        pre_state=pre_state,
        probe_text=probe,
        identity_text=identity,
    )
    observed = report.get("comparison")
    provider = load_provider()
    before = root / "observations" / "before.ppm"
    after = root / "observations" / "after.ppm"
    fresh = provider.compare_observations(
        before,
        after,
        provider=offline["comparison"]["provider"],
        observation_class="synthetic-development",
    )
    for key in ("verdict", "abstained", "summary", "changedPixels", "addedMarkerPixels"):
        if observed.get(key) != fresh.get(key):
            raise FlybyVerificationError(f"sandbox finding does not match host recompute ({key})")
    repo_policy = sha256_file(Path(__file__).resolve().parent / "policy.yaml")
    if sha256_file(shell / "policy.yaml") != repo_policy:
        raise FlybyVerificationError("captured policy is not the repository OpenShell policy")
    record = dict(offline)
    record["evidenceKind"] = "captured"
    record["executionMode"] = "openshell-captured"
    record["provenance"] = "host-captured"
    record["trustedExecution"] = True
    record["label"] = (
        "Host-verified standalone OpenShell workload with synthetic observations. "
        "Not a dedicated OpenClaw inspector and not photographic recognition. "
        "Copied JSON alone is not additional proof."
    )
    record["sandbox"] = {
        "executed": True,
        "identity": checked["identity"],
        "policyIdentity": checked["policyIdentity"],
        "uid": checked["uid"],
        "gid": checked["gid"],
        "protectedMode": checked["protectedMode"],
        "dacWouldAllowWrite": True,
        "attemptedOperation": checked["attemptedOperation"],
        "errno": checked["errno"],
        "manifestSha256Before": checked["manifestSha256"],
        "manifestSha256After": checked["manifestSha256"],
        "integrityVerdict": "unchanged",
    }
    record["comparison"] = dict(offline["comparison"])
    record["comparison"]["occurredAfterDenial"] = True
    record["hostVerification"] = {
        "outcome": "verified-openshell-synthetic",
        "checkedArtifacts": True,
    }
    record["widgetHandoff"] = _widget(
        offline["inspectionId"],
        fresh["summary"],
        captured=True,
        errno=checked["errno"],
    )
    record["widgetHandoff"]["openshell"].update({
        "manifestSha256Before": checked["manifestSha256"],
        "manifestSha256After": checked["manifestSha256"],
    })
    names = [event["name"] for event in record["events"]]
    if "denial-recorded" not in names or names.index("denial-recorded") > names.index(
        "comparison-completed"
    ):
        raise FlybyVerificationError("host event order does not show comparison after denial")
    return record


def reject_imported_claim(path: Path | str) -> None:
    """A standalone evidence JSON file is never trusted execution."""
    document = _load(Path(path))
    if not isinstance(document, dict):
        raise FlybyVerificationError("imported record is not an object")
    if document.get("trustedExecution") is True or document.get("executionMode") == "openshell-captured":
        raise FlybyVerificationError(
            "imported record claims trusted execution without a host evidence directory"
        )
    if document.get("photographicRecognition") is True:
        raise FlybyVerificationError("imported record claims photographic recognition")
    if "estimator" in document or "deviceStatus" in document:
        raise FlybyVerificationError("hardware telemetry cannot satisfy inspection verification")
    raise FlybyVerificationError(
        "standalone inspection JSON is not trusted execution and is not photographic acceptance"
    )
