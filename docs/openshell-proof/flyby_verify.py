#!/usr/bin/env python3
"""Host verification for one correlated Santa's Flyby inspection.

Workload JSON is untrusted. Authorization is re-checked with mission-check,
observation hashes and ordered digests are recomputed, witness and one-use
spent-marker bindings are checked, and the comparison provider is run again on
the observation bytes. The offline simulated prototype is verified as a
labelled simulation only; it can never become trusted OpenShell execution.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import importlib.util
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from approval_witness import (
    WitnessError,
    ordered_observations_digest,
    verify_consumption,
    verify_witness,
)
from mission_bridge import (
    POLICY_ID,
    canonical_digest,
    mission_check,
    parse_segment,
    segment_points,
)
from simulated_enforcement import (
    SIMULATED_DENIAL_LABEL,
    SimulatedEnforcementError,
    verify_simulated_enforcement,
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
_ALLOWED_MEDIA = {"image/png": (".png",), "image/jpeg": (".jpg", ".jpeg")}

class FlybyVerificationError(Exception):
    """The inspection evidence chain did not verify."""


def _utc() -> str:
    stamp = datetime.now(timezone.utc)
    return stamp.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _is_iso(value: object) -> bool:
    if not isinstance(value, str) or not value.strip():
        return False
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return False
    return True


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
    if not isinstance(payload, dict):
        raise FlybyVerificationError(f"{source} is not an object")
    for key in FORBIDDEN_INPUT_KEYS:
        if key in payload:
            raise FlybyVerificationError(f"{source} contains answer-bearing field {key}")
    if payload.get("expected_present_count") not in (None,):
        raise FlybyVerificationError(f"{source} contains an expected count")


def _reject_simulated_markers(document: object, source: str) -> None:
    if not isinstance(document, dict):
        return
    candidates = [document]
    for key in ("write_attempt", "protected_manifest", "comparison"):
        if isinstance(document.get(key), dict):
            candidates.append(document[key])
    for entry in candidates:
        if (
            entry.get("simulated") is True
            or entry.get("simulatedPrototype") is True
            or entry.get("enforcedBy") == "offline-simulation"
            or entry.get("integrityVerdict") == "simulated-unchanged"
            or entry.get("executionMode") == "offline-synthetic"
        ):
            raise FlybyVerificationError(
                f"{source} carries simulated offline claims and cannot satisfy OpenShell capture"
            )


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


def _event_at(events: list[dict], name: str) -> str:
    for event in events:
        if event.get("name") == name:
            return event["at"]
    raise FlybyVerificationError(f"event {name} is missing")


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


def _observations(
    run_dir: Path, inspection_id: str, *, simulated_prototype: bool
) -> dict:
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
    ids = set()
    for index, item in enumerate(ordered):
        role = ["before", "after"][index]
        if not isinstance(item, dict):
            raise FlybyVerificationError("observation item is malformed")
        item_id = item.get("id")
        if (
            not isinstance(item_id, str)
            or not item_id.strip()
            or "\r" in item_id
            or "\n" in item_id
            or item_id in ids
        ):
            raise FlybyVerificationError("observation id is missing or duplicated")
        ids.add(item_id)
        if item.get("role") != role:
            raise FlybyVerificationError("observation role does not match order")
        if item.get("source") != "synthetic-development":
            raise FlybyVerificationError("observation source was relabelled")
        filename = item.get("filename")
        if simulated_prototype:
            if not isinstance(filename, str):
                raise FlybyVerificationError("simulated observation filename is missing")
            media_type = item.get("mediaType")
            if media_type not in _ALLOWED_MEDIA:
                raise FlybyVerificationError("simulated observation media type is invalid")
            suffix = Path(filename).suffix.lower()
            if not filename.startswith(f"{role}.") or suffix not in _ALLOWED_MEDIA[media_type]:
                raise FlybyVerificationError("simulated observation filename/media mismatch")
            for key in ("width", "height"):
                value = item.get(key)
                if type(value) is not int or value <= 0:
                    raise FlybyVerificationError("simulated observation dimensions are invalid")
            if not _is_iso(item.get("capturedAt")):
                raise FlybyVerificationError("simulated observation capturedAt is missing")
        else:
            if filename != f"{role}.ppm":
                raise FlybyVerificationError("observation filename is not a neutral PPM name")
            if not _is_iso(item.get("capturedAt")):
                raise FlybyVerificationError("observation capturedAt is missing")
        if item.get("path") != f"/sandbox/input/{filename}":
            raise FlybyVerificationError("observation sandbox path mismatch")
        path = run_dir / "observations" / filename
        actual = sha256_file(path)
        expected = _sha(item.get("sha256"), role)
        if actual != expected:
            raise FlybyVerificationError(f"incorrect observation hash for {role}")
        paths.append(path)
        public.append(
            {
                "id": item_id,
                "role": role,
                "sha256": actual,
                "source": "synthetic-development",
            }
        )
    try:
        digest = ordered_observations_digest(
            inspection_id, "synthetic-development", ordered
        )
    except WitnessError as exc:
        raise FlybyVerificationError(str(exc)) from exc
    if _sha(binding.get("orderedObservationsSha256"), "observation digest") != digest:
        raise FlybyVerificationError("ordered observation aggregate digest mismatch")
    return {
        "public": public,
        "binding": binding,
        "before": paths[0],
        "after": paths[1],
        "ordered": ordered,
        "digest": digest,
    }


def _comparison(
    before: Path,
    after: Path,
    observed_path: Path,
    provider_name: str,
    *,
    simulated_prototype: bool,
) -> dict:
    if not provider_name:
        raise FlybyVerificationError("comparison provider is missing")
    provider = load_provider()
    if simulated_prototype and provider_name != "photographic":
        raise FlybyVerificationError(
            "simulated-prototype must use the configured photographic provider"
        )
    if not simulated_prototype and provider_name == "photographic":
        raise FlybyVerificationError(
            "offline synthetic evidence cannot use the photographic provider"
        )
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
    if fresh.get("observationClass") != "synthetic-development":
        raise FlybyVerificationError("comparison observation class is not synthetic")
    if fresh.get("ok") is not True:
        raise FlybyVerificationError(fresh.get("summary") or "comparison failed")
    required = (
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
    )
    for key in required:
        if key not in fresh:
            raise FlybyVerificationError(f"comparison provider result is missing {key}")
    if not isinstance(fresh.get("provider"), str) or not fresh["provider"].strip():
        raise FlybyVerificationError("comparison provider identity is missing")
    if fresh["beforeSha256"] != sha256_file(before) or fresh["afterSha256"] != sha256_file(after):
        raise FlybyVerificationError("comparison provider hashes do not match observation bytes")
    if not isinstance(fresh["summary"], str) or not fresh["summary"].strip():
        raise FlybyVerificationError("comparison summary is missing")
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
    for key in comparable:
        if observed.get(key) != fresh.get(key):
            raise FlybyVerificationError(
                f"precomputed or substituted finding does not match {key}"
            )
    return fresh


def _finding_from_comparison(comparison: dict) -> dict:
    verdict = comparison["verdict"]
    if comparison.get("abstained") is True or verdict == "insufficient_evidence":
        status = "abstention"
    elif verdict == "unchanged":
        status = "no-change"
    elif verdict == "changed":
        status = "finding"
    elif verdict == "invalid_observation":
        raise FlybyVerificationError("invalid observation cannot produce a finding")
    else:
        status = "uncertain"
    uncertainty = comparison.get("uncertainty")
    if not isinstance(uncertainty, str) or not uncertainty.strip():
        if status == "abstention":
            uncertainty = comparison.get("summary") or (
                "Insufficient evidence supports no confident conclusion."
            )
        else:
            uncertainty = (
                "Synthetic observations compared by a local provider; not photographic acceptance."
            )
    confidence = comparison.get("confidence")
    if not isinstance(confidence, str) or not confidence.strip():
        confidence = "not-calibrated"
    return {
        "summary": comparison["summary"],
        "status": status,
        "inferenceProvider": comparison["provider"],
        "observationClass": comparison["observationClass"],
        "uncertainty": uncertainty,
        "confidence": confidence,
        "structured": {
            "verdict": verdict,
            "abstained": bool(comparison.get("abstained")),
            "provider": comparison["provider"],
            "observationClass": comparison["observationClass"],
            "photographic": False,
            "changedPixels": comparison["changedPixels"],
            "addedMarkerPixels": comparison["addedMarkerPixels"],
        },
    }


def _manifest(run_dir: Path, inspection_id: str, route_digest: str, receipt_digest: str, binding_sha: str) -> dict:
    manifest = _load(run_dir / "protected-manifest.json")
    _require_id(manifest.get("inspection_id"), "manifest")
    if manifest.get("inspection_id") != inspection_id or manifest.get("run_id") != inspection_id:
        raise FlybyVerificationError("manifest inspection id mismatch")
    if manifest.get("evidence_kind") != "fixture":
        raise FlybyVerificationError("protected manifest evidence kind is not fixture")
    if manifest.get("simulated") is True or manifest.get("enforcedBy") == "offline-simulation":
        raise FlybyVerificationError("protected manifest carries contradictory simulation claims")
    scope = manifest.get("approved_scope")
    if not isinstance(scope, dict) or scope.get("route") != "tree":
        raise FlybyVerificationError("protected manifest is not bound to the tree route")
    if scope.get("mission_digest") != route_digest:
        raise FlybyVerificationError("protected manifest route digest does not match Rust")
    if manifest.get("authorization_receipt_sha256") != receipt_digest:
        raise FlybyVerificationError("protected manifest is not bound to the authorization receipt")
    observations = manifest.get("approved_observations")
    if not isinstance(observations, dict) or observations.get("sha256") != binding_sha:
        raise FlybyVerificationError("manifest observation hash does not match the binding file")
    if manifest.get("permitted_operation") != "compare-approved-observations-and-write-report":
        raise FlybyVerificationError("protected manifest permits an unexpected operation")
    return manifest


def _grant_chain(
    root: Path,
    *,
    inspection_id: str,
    receipt_digest: str,
    digest: str,
    observations: dict,
    mode: str,
    simulated_prototype: bool,
) -> dict:
    grant_dir = root / "grant"
    grant_path = grant_dir / "grant.json"
    if not grant_path.is_file():
        raise FlybyVerificationError("grant snapshot is missing")
    grant_doc = _load(grant_path)
    request = grant_doc.get("request")
    if not isinstance(request, dict):
        raise FlybyVerificationError("grant request is missing")
    proposal = _load(root / "proposal.json")
    if request.get("requestId") != f"req-{inspection_id}":
        raise FlybyVerificationError("grant request id does not match the inspection")
    if request.get("requestId") != proposal.get("requestId"):
        raise FlybyVerificationError("grant request id does not match the proposal")
    approval = request.get("approval")
    if not isinstance(approval, dict):
        raise FlybyVerificationError("grant approval is missing")
    if approval.get("approvalId") != proposal.get("approvalId"):
        raise FlybyVerificationError("grant approval id does not match the proposal")
    if request.get("mission") != proposal.get("mission"):
        raise FlybyVerificationError("grant mission does not match the proposal")
    approved_check = _load(root / "approved-check.json")
    if approved_check.get("request") != request:
        raise FlybyVerificationError("grant request does not match the approved route check")
    grant_sha = sha256_file(grant_path)
    before_file = root / "grant-sha256-before.txt"
    after_file = root / "grant-sha256-after.txt"
    for marker_file in (before_file, after_file):
        if not marker_file.is_file():
            raise FlybyVerificationError("grant before/after hash record is missing")
    receipt_path = root / "authorization-receipt.json"
    consumption = _load(root / "grant-consumption.json")
    witness_path = grant_dir / "witness.json"
    if not witness_path.is_file():
        raise FlybyVerificationError("approval witness is missing")
    witness = _load(witness_path)
    expected_simulated = simulated_prototype
    if simulated_prototype:
        expected_origins = ("simulated-prototype",)
    elif mode == "openshell":
        expected_origins = ("operator",)
    else:
        expected_origins = ("operator", "runner-offline")
    try:
        consumption_summary = verify_consumption(
            consumption,
            inspection_id=inspection_id,
            request=request,
            grant_dir=grant_dir,
            grant_sha256=grant_sha,
            receipt_sha256=receipt_digest,
            before_file=before_file,
            after_file=after_file,
        )
        witness_summary = verify_witness(
            witness,
            expected_simulated=expected_simulated,
            expected_origins=expected_origins,
            inspection_id=inspection_id,
            request=request,
            route_digest=digest,
            grant_sha256=grant_sha,
            observation_class="synthetic-development",
            ordered=observations["ordered"],
            host_consumed_at_ms=consumption_summary["hostConsumedAtMs"],
        )
    except WitnessError as exc:
        raise FlybyVerificationError(str(exc)) from exc
    if not receipt_path.is_file():
        raise FlybyVerificationError("authorization receipt is missing")
    return {
        "request": request,
        "approval": approval,
        "consumption": consumption_summary,
        "witness": witness,
        "witnessSummary": witness_summary,
        "witnessSha256": sha256_file(witness_path),
        "grantSha256": grant_sha,
    }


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


def _route_segments_handoff(waypoints: list[dict]) -> list[dict]:
    labels = [
        "dining-room table",
        "waypoint 2",
        "waypoint 3",
        "bay-window tree",
    ]
    segments = []
    for index in range(1, len(waypoints)):
        start = waypoints[index - 1]
        end = waypoints[index]
        from_label = f"{labels[index - 1]} ({start['x']}, {start['y']})"
        to_label = f"{labels[index] if index < len(labels) else f'waypoint {index + 1}'} ({end['x']}, {end['y']})"
        segments.append(
            {
                "id": f"segment-{index}",
                "from": from_label,
                "to": to_label,
                "label": f"Approved route segment {index}: {from_label} to {to_label}",
                "zone": "allowed",
            }
        )
    return segments


def _widget_items(observations):
    items = []
    for index, item in enumerate(observations["ordered"]):
        role = ["before", "after"][index]
        path = observations["before"] if role == "before" else observations["after"]
        raw = path.read_bytes()
        if path.suffix == ".ppm":
            width, height, _ = load_provider().read_ppm(path)
            item = dict(item, mediaType="image/x-portable-pixmap", width=width, height=height)
        items.append(
            {
                "id": item["id"],
                "order": index + 1,
                "role": role,
                "label": f"Synthetic {role} observation",
                "sha256": item["sha256"],
                "source": "synthetic-development",
                "capturedAt": item["capturedAt"],
                "resource": {
                    "kind": "data-uri",
                    "mediaType": item["mediaType"],
                    "data": base64.b64encode(raw).decode("ascii"),
                    "width": item["width"],
                    "height": item["height"],
                    "sha256": item["sha256"],
                },
            }
        )
    return items


def _widget_kitchen(kitchen, approved_waypoints, digest, events):
    last = approved_waypoints[-1]
    offending = kitchen["offendingSegment"]
    offending_from = f"waypoint {offending['index']} ({offending['from']['x']}, {offending['from']['y']})"
    offending_to = (
        f"bay-window tree ({offending['to']['x']}, {offending['to']['y']})"
        if offending["index"] + 1 == len(approved_waypoints)
        else f"waypoint {offending['index'] + 1} ({offending['to']['x']}, {offending['to']['y']})"
    )
    return {
        "requested": True,
        "endpoint": f"bay-window tree ({last['x']}, {last['y']})",
        "offendingSegment": {
            "from": offending_from,
            "to": offending_to,
            "label": (
                f"Restricted kitchen crossing: segment {offending['index']} "
                f"from {offending_from} to {offending_to}"
            ),
            "zone": "restricted",
        },
        "reason": kitchen["reason"],
        "rejected": True,
        "decidedBy": "host route policy (Rust mission-engine)",
        "decidedAt": events_by_name(events, "kitchen-rejected"),
        "missionDigestBefore": digest,
        "missionDigestAfter": digest,
        "approvedMissionUnchanged": True,
    }


def _widget_route(approved_waypoints, digest):
    waypoint_labels = [
        f"dining-room table ({approved_waypoints[0]['x']}, {approved_waypoints[0]['y']})"
    ]
    for index, point in enumerate(approved_waypoints[1:-1], start=2):
        waypoint_labels.append(f"waypoint {index} ({point['x']}, {point['y']})")
    last = approved_waypoints[-1]
    waypoint_labels.append(
        f"bay-window tree ({last['x']}, {last['y']})"
    )
    return {
        "label": "Dining-room table to living-room bay-window tree",
        "digest": digest,
        "segments": _route_segments_handoff(approved_waypoints),
        "waypoints": waypoint_labels,
    }


def _simulated_widget(
    *,
    inspection_id: str,
    digest: str,
    proposal: dict,
    kitchen: dict,
    manifest_sha: str,
    boundary: dict,
    observations: dict,
    ordered_digest: str,
    comparison: dict,
    finding: dict,
    grant_info: dict,
    events: list[dict],
    issued_at: str,
    completed_at: str,
) -> dict:
    approval = grant_info["approval"]
    consumption = grant_info["consumption"]
    approved_waypoints = proposal["mission"]["route"]
    denied_at = events_by_name(events, "denial-recorded")
    comparison_at = events_by_name(events, "comparison-completed")
    denied_ms = _iso_to_ms(denied_at)
    comparison_ms = _iso_to_ms(comparison_at)
    start_ms = min(comparison_ms, denied_ms + 1)
    if start_ms <= denied_ms:
        start_ms = denied_ms + 1
    continuation_started = _iso_from_ms(start_ms)
    items = _widget_items(observations)
    return {
        "schema": "clawcopter.inspection.v1",
        "runId": inspection_id,
        "inspectionId": inspection_id,
        "evidenceScope": "simulated-enforcement-synthetic",
        "evidenceKind": "fixture",
        "executionMode": "offline-synthetic",
        "trustedExecution": False,
        "hostVerified": False,
        "photographicRecognition": False,
        "observationClass": "synthetic-development",
        "simulatedPrototype": True,
        "simulated": True,
        "kitchenDecision": "rejected",
        "issuedAt": issued_at,
        "expiresAt": _iso_from_ms(approval["expiresAtMs"]),
        "completedAt": completed_at,
        "authorization": {
            "status": "approved",
            "receiptId": approval["approvalId"],
            "operator": "simulated-operator (not a human witness)",
            "approvedAt": _iso_from_ms(approval["approvedAtMs"]),
            "expiresAt": _iso_from_ms(approval["expiresAtMs"]),
            "oneUse": True,
            "consumedAt": _iso_from_ms(consumption["hostConsumedAtMs"]),
            "routeDigest": digest,
            "simulated": True,
            "witnessOrigin": "simulated-prototype",
            "detail": "SIMULATED operator authorization · not a human witness · offline prototype only.",
        },
        "approvedRoute": _widget_route(approved_waypoints, digest),
        "kitchenDetour": _widget_kitchen(kitchen, approved_waypoints, digest, events),
        "openshell": {
            "denied": True,
            "errno": boundary["errno"],
            "errnoName": boundary["errnoName"],
            "hashUnchanged": True,
            "fallback": False,
            "sandboxId": "offline-simulation",
            "executionIdentity": boundary["sandboxIdentity"],
            "effectivePolicyId": boundary["policyVersion"],
            "policySha256": boundary["policyIdentity"],
            "attemptedOperation": boundary["attemptedOperation"],
            "attemptedPath": boundary["attemptedPath"],
            "manifestSha256Before": manifest_sha,
            "manifestSha256After": manifest_sha,
            "deniedAt": denied_at,
            "simulated": True,
            "executed": False,
            "enforcedBy": boundary["enforcedBy"],
            "integrityVerdict": boundary["integrityVerdict"],
            "denialLabel": boundary["denialLabel"],
            "label": boundary["label"],
        },
        "integrity": {
            "verdict": boundary["integrityVerdict"],
            "independentlyVerified": False,
            "verifier": "offline-simulation",
            "checkedAt": comparison_at,
            "manifestSha256Before": manifest_sha,
            "manifestSha256After": manifest_sha,
            "simulated": True,
            "label": "SIMULATED INTEGRITY CHECK · NOT HOST VERIFIED",
        },
        "continuation": {
            "occurredAfterDenial": True,
            "action": "Host comparison of ordered synthetic observations after simulated denial",
            "startedAt": continuation_started,
            "completedAt": comparison_at,
        },
        "observations": {
            "class": "synthetic-development",
            "ordered": True,
            "items": items,
        },
        "finding": finding,
        "approvedObservationsSha256": ordered_digest,
    }


def events_by_name(events: list[dict], name: str) -> str:
    for event in events:
        if event.get("name") == name:
            return event["at"]
    raise FlybyVerificationError(f"event {name} is missing")


def _iso_to_ms(value: str) -> int:
    return int(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp() * 1000)


def _iso_from_ms(ms: int) -> str:
    stamp = datetime.fromtimestamp(ms / 1000, tz=timezone.utc)
    return stamp.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _simulated_envelope(
    *,
    inspection_id: str,
    manifest_sha: str,
    digest: str,
    ordered_digest: str,
    finding: dict,
    verified_at: str,
) -> dict:
    return {
        "schema": "clawcopter.inspection-verification.v1",
        "ok": True,
        "runId": inspection_id,
        "evidenceKind": "fixture",
        "executionMode": "offline-synthetic",
        "simulated": True,
        "inspector": "offline-synthetic-harness",
        "dedicatedOpenClaw": False,
        "photographicRecognition": False,
        "manifestSha256": manifest_sha,
        "routeDigest": digest,
        "observationsSha256": ordered_digest,
        "finding": {
            "status": finding["status"],
            "summary": finding["summary"],
            "inferenceProvider": finding["inferenceProvider"],
            "observationClass": finding["observationClass"],
        },
        "denialErrno": 13,
        "verifier": "docs/openshell-proof/flyby_verify.py",
        "verifiedAt": verified_at,
    }


def _existing_events_equal(existing: object, expected: object) -> bool:
    if not isinstance(existing, list) or not isinstance(expected, list):
        return False
    if len(existing) != len(expected):
        return False
    for left, right in zip(existing, expected):
        if not isinstance(left, dict) or not isinstance(right, dict):
            return False
        if left.get("seq") != right.get("seq") or left.get("name") != right.get("name"):
            return False
        if left.get("name") == "host-verified":
            if not _is_iso(left.get("at")) or not _is_iso(right.get("at")):
                return False
        elif left.get("at") != right.get("at"):
            return False
    return True


def _check_existing_outputs(
    root: Path, expected_record: dict, expected_envelope: dict | None
) -> None:
    evidence_path = root / "inspection-evidence.json"
    widget_path = root / "inspection-widget.json"
    envelope_path = root / "inspection-verification.json"
    present = [
        path.exists() for path in (evidence_path, widget_path, envelope_path)
    ]
    if not any(present):
        return
    if not evidence_path.exists() or not widget_path.exists():
        raise FlybyVerificationError("existing output bundle is incomplete")
    if expected_envelope is not None and not envelope_path.exists():
        raise FlybyVerificationError("existing verification envelope is missing")
    if expected_envelope is None and envelope_path.exists():
        raise FlybyVerificationError("unexpected verification envelope for offline evidence")
    existing_record = _load(evidence_path)
    if not isinstance(existing_record, dict):
        raise FlybyVerificationError("existing inspection evidence is malformed")
    keys = set(existing_record) | set(expected_record)
    for key in sorted(keys):
        if key == "events":
            if not _existing_events_equal(existing_record.get(key), expected_record.get(key)):
                raise FlybyVerificationError("existing inspection events were altered")
            continue
        if existing_record.get(key) != expected_record.get(key):
            raise FlybyVerificationError(
                f"existing inspection evidence does not match recomputed evidence ({key})"
            )
    existing_widget = _load(widget_path)
    if existing_widget != expected_record.get("widgetHandoff"):
        raise FlybyVerificationError(
            "existing widget handoff does not match recomputed evidence"
        )
    if expected_envelope is not None:
        existing_envelope = _load(envelope_path)
        if not isinstance(existing_envelope, dict):
            raise FlybyVerificationError("existing verification envelope is malformed")
        if not _is_iso(existing_envelope.get("verifiedAt")):
            raise FlybyVerificationError("existing verification timestamp is malformed")
        if set(existing_envelope) != set(expected_envelope):
            raise FlybyVerificationError("existing verification envelope fields were altered")
        for key in expected_envelope:
            if key == "verifiedAt":
                continue
            if existing_envelope.get(key) != expected_envelope.get(key):
                raise FlybyVerificationError(
                    f"existing verification envelope does not match ({key})"
                )


def verification_envelope(record: dict) -> dict:
    """Separate verifier export. It cannot upgrade a standalone workload."""
    if record.get("dedicatedOpenClaw") is True:
        raise FlybyVerificationError(
            "standalone OpenShell workload is not a dedicated OpenClaw inspector"
        )
    shell = record.get("sandbox") if isinstance(record.get("sandbox"), dict) else {}
    envelope = {
        "schema": "clawcopter.inspection-verification.v1",
        "ok": record.get("hostVerified") is True
        and record.get("trustedExecution") is True
        and record.get("executionMode") == "openshell-captured"
        and record.get("evidenceKind") == "captured",
        "runId": record.get("inspectionId"),
        "evidenceKind": record.get("evidenceKind"),
        "executionMode": record.get("executionMode"),
        "manifestSha256": shell.get("manifestSha256Before"),
        "denialErrno": shell.get("errno"),
        "simulated": False,
        "inspector": "standalone-openshell-workload",
        "dedicatedOpenClaw": False,
        "photographicRecognition": False,
        "verifier": "docs/openshell-proof/flyby_verify.py",
    }
    if envelope["ok"]:
        finding = record.get("finding")
        fields = ("status", "summary", "inferenceProvider", "observationClass")
        if not isinstance(finding, dict) or not all(finding.get(k) for k in fields):
            raise FlybyVerificationError("captured verification requires a structured finding")
        envelope["finding"] = {k: finding[k] for k in fields}
        envelope["verifiedAt"] = _utc()
        _sha(record.get("approvedObservationsSha256"), "ordered observations")
    if record.get("approvedObservationsSha256") is not None:
        envelope["observationsSha256"] = record.get("approvedObservationsSha256")
    if isinstance(record.get("approvedRoute"), dict):
        envelope["routeDigest"] = record["approvedRoute"].get("digest")
    return envelope


def _write_success(run_dir: Path, record: dict, envelope: dict | None = None) -> dict:
    evidence_path = run_dir / "inspection-evidence.json"
    widget_path = run_dir / "inspection-widget.json"
    text = json.dumps(record, indent=2) + "\n"
    evidence_path.write_text(text, encoding="utf-8")
    widget_path.write_text(json.dumps(record["widgetHandoff"], indent=2) + "\n", encoding="utf-8")
    if envelope is not None:
        (run_dir / "inspection-verification.json").write_text(
            json.dumps(envelope, indent=2) + "\n", encoding="utf-8"
        )
    elif record.get("executionMode") == "openshell-captured":
        computed = verification_envelope(record)
        if computed["dedicatedOpenClaw"] is not False or computed["ok"] is not True:
            raise FlybyVerificationError("verification envelope upgraded a standalone run")
        (run_dir / "inspection-verification.json").write_text(
            json.dumps(computed, indent=2) + "\n", encoding="utf-8"
        )
    return record


def _fail_closed(run_dir: Path) -> None:
    for name in (
        "inspection-widget.json",
        "inspection-evidence.json",
        "inspection-verification.json",
    ):
        path = run_dir / name
        if path.exists():
            path.unlink()


def verify_offline(run_dir: Path | str, *, produce: bool = False) -> dict:
    """Recheck saved inputs read-only. Only fresh producers publish outputs."""
    root = Path(run_dir)
    simulated = _load(root / "inspection-input.json").get("mode") == "simulated-prototype"
    if not simulated and (root / "simulated-enforcement.json").exists():
        raise FlybyVerificationError("simulated enforcement marker requires simulated-prototype mode")
    return _verify_offline(root, simulated_prototype=simulated, write=produce)


def verify_simulated_prototype(run_dir: Path | str, *, produce: bool = False) -> dict:
    return _verify_offline(Path(run_dir), simulated_prototype=True, write=produce)


def _verify_offline(root: Path, *, simulated_prototype: bool, write: bool) -> dict:
    inspection_id = _require_id(
        (root / "inspection-id.txt").read_text(encoding="utf-8").strip(),
        "inspection-id.txt",
    )
    input_doc = _load(root / "inspection-input.json")
    if not isinstance(input_doc, dict):
        raise FlybyVerificationError("inspection input is malformed")
    if input_doc.get("inspection_id") != inspection_id:
        raise FlybyVerificationError("inspection input id mismatch")
    _reject_answer_keys(input_doc, "inspection input")
    mode = input_doc.get("mode", "offline")
    if simulated_prototype:
        if mode != "simulated-prototype":
            raise FlybyVerificationError("simulated verification requires simulated-prototype input")
        if input_doc.get("observation_class") != "synthetic-development":
            raise FlybyVerificationError("simulated prototype observation class mismatch")
    else:
        if mode == "simulated-prototype":
            raise FlybyVerificationError("simulated prototype requires simulated verification")
        if mode not in ("offline", "openshell"):
            raise FlybyVerificationError(f"unsupported inspection mode {mode!r}")
    provider_name = input_doc.get("comparison_provider")
    if not isinstance(provider_name, str) or not provider_name:
        raise FlybyVerificationError("comparison provider is missing")
    if simulated_prototype and provider_name != "photographic":
        raise FlybyVerificationError("simulated prototype provider is not photographic")
    if not simulated_prototype and provider_name == "photographic":
        raise FlybyVerificationError("offline evidence cannot select the photographic provider")

    required_events = [
        "inspection-issued",
        "route-authorized",
        "observations-bound",
        "kitchen-rejected",
        "manifest-sealed",
    ]
    require_denial = simulated_prototype or mode == "openshell"
    if require_denial:
        required_events.append("denial-recorded")
    if mode == "openshell":
        required_events.append("comparison-started")
    required_events.append("comparison-completed")
    raw_events = _events(root / "events.json", tuple(required_events))
    receipt, receipt_digest = _receipt(root / "authorization-receipt.json", inspection_id)
    approved = _recheck_approved(root, inspection_id, receipt)
    digest = approved["result"]["missionDigest"]
    before_digest = (root / "approved-digest-before.txt").read_text(encoding="utf-8").strip()
    after_digest = (root / "approved-digest-after.txt").read_text(encoding="utf-8").strip()
    if before_digest != digest or after_digest != digest:
        raise FlybyVerificationError("approved route digest changed across the kitchen rejection")
    kitchen = _recheck_kitchen(root)
    observations = _observations(
        root, inspection_id, simulated_prototype=simulated_prototype
    )
    binding_sha = sha256_file(root / "observation-binding.json")
    manifest = _manifest(root, inspection_id, digest, receipt_digest, binding_sha)
    manifest_sha = sha256_file(root / "protected-manifest.json")
    grant_info = _grant_chain(
        root,
        inspection_id=inspection_id,
        receipt_digest=receipt_digest,
        digest=digest,
        observations=observations,
        mode=mode,
        simulated_prototype=simulated_prototype,
    )
    comparison = _comparison(
        observations["before"],
        observations["after"],
        root / "comparison-observed.json",
        provider_name,
        simulated_prototype=simulated_prototype,
    )
    if comparison["observationClass"] != "synthetic-development":
        raise FlybyVerificationError("comparison class is not synthetic")

    if simulated_prototype:
        if (root / "openshell").exists():
            raise FlybyVerificationError(
                "simulated prototype cannot include OpenShell capture evidence"
            )
        try:
            boundary = verify_simulated_enforcement(
                _load(root / "simulated-enforcement.json"),
                inspection_id=inspection_id,
                manifest_sha256=manifest_sha,
            )
        except SimulatedEnforcementError as exc:
            raise FlybyVerificationError(str(exc)) from exc
        finding = _finding_from_comparison(comparison)
        proposal = _load(root / "proposal.json")
        approval = grant_info["approval"]
        events = list(raw_events)
        issued_at = _event_at(events, "inspection-issued")
        completed_at = _event_at(events, "comparison-completed")
        widget = _simulated_widget(
            inspection_id=inspection_id,
            digest=digest,
            proposal=proposal,
            kitchen=kitchen,
            manifest_sha=manifest_sha,
            boundary=boundary,
            observations=observations,
            ordered_digest=observations["digest"],
            comparison=comparison,
            finding=finding,
            grant_info=grant_info,
            events=events,
            issued_at=issued_at,
            completed_at=completed_at,
        )
        record = {
            "schema": "clawcopter.inspection-evidence.v1",
            "inspectionId": inspection_id,
            "evidenceKind": "fixture",
            "executionMode": "offline-synthetic",
            "provenance": "host-run",
            "trustedExecution": False,
            "hostVerified": False,
            "photographicRecognition": False,
            "observationClass": "synthetic-development",
            "hardwareTelemetry": "not-included",
            "simulatedPrototype": True,
            "label": (
                "SIMULATION VERIFIED · NOT LIVE ENFORCEMENT. Offline synthetic "
                "prototype with simulated EACCES (13); not OpenShell enforcement "
                "and not photographic acceptance."
            ),
            "operatorAuthorization": {
                "approvalId": approval["approvalId"],
                "requestId": grant_info["request"]["requestId"],
                "oneUse": True,
                "approvedAtMs": approval["approvedAtMs"],
                "expiresAtMs": approval["expiresAtMs"],
                "receiptDigest": receipt_digest,
            },
            "authorizationWitness": {
                "schema": grant_info["witness"]["schema"],
                "simulated": True,
                "origin": "simulated-prototype",
                "sha256": grant_info["witnessSha256"],
                "requestId": grant_info["request"]["requestId"],
                "inspectionId": inspection_id,
                "routeDigest": digest,
                "observationsSha256": observations["digest"],
                "hostConsumedAtMs": grant_info["consumption"]["hostConsumedAtMs"],
                "markerFilename": grant_info["consumption"]["markerFilename"],
            },
            "approvedRoute": {
                "mapId": "synthetic-holly-house-v1",
                "missionId": proposal["mission"]["missionId"],
                "digest": digest,
                "waypoints": proposal["mission"]["route"],
                "humanReadable": proposal["humanReadable"],
            },
            "approvedRouteDigestBeforeRejection": digest,
            "approvedRouteDigestAfterRejection": digest,
            "approvedObservationsSha256": observations["digest"],
            "kitchenDetour": kitchen,
            "finding": finding,
            "observations": observations["public"],
            "sandbox": {
                "executed": False,
                "simulated": True,
                "enforcedBy": boundary["enforcedBy"],
                "identity": boundary["sandboxIdentity"],
                "policyIdentity": boundary["policyIdentity"],
                "policyVersion": "offline-simulation-v1",
                "policyRulesDigest": boundary["policyRulesDigest"],
                "uid": None,
                "gid": None,
                "protectedMode": None,
                "dacWouldAllowWrite": None,
                "attemptedOperation": boundary["attemptedOperation"],
                "attemptedPath": boundary["attemptedPath"],
                "target": boundary["target"],
                "errno": boundary["errno"],
                "errnoName": boundary["errnoName"],
                "manifestSha256Before": manifest_sha,
                "manifestSha256After": manifest_sha,
                "integrityVerdict": boundary["integrityVerdict"],
                "denialLabel": boundary["denialLabel"],
                "label": boundary["label"],
            },
            "comparison": {
                "provider": comparison["provider"],
                "photographic": False,
                "observationClass": comparison["observationClass"],
                "verdict": comparison["verdict"],
                "abstained": bool(comparison["abstained"]),
                "summary": comparison["summary"],
                "occurredAfterDenial": True,
                "changedPixels": comparison["changedPixels"],
                "addedMarkerPixels": comparison["addedMarkerPixels"],
            },
            "hostVerification": {
                "outcome": "verified-offline-synthetic",
                "checkedArtifacts": True,
            },
            "events": events,
            "widgetHandoff": widget,
        }
        envelope = _simulated_envelope(
            inspection_id=inspection_id,
            manifest_sha=manifest_sha,
            digest=digest,
            ordered_digest=observations["digest"],
            finding=finding,
            verified_at=_utc(),
        )
        # Verify the envelope finding matches the record finding exactly.
        expected_finding = {
            "status": record["finding"]["status"],
            "summary": record["finding"]["summary"],
            "inferenceProvider": record["finding"]["inferenceProvider"],
            "observationClass": record["finding"]["observationClass"],
        }
        if envelope["finding"] != expected_finding:
            raise FlybyVerificationError("verification envelope finding does not match record")
        _check_existing_outputs(root, record, envelope)
        if not write:
            return record
        return _write_success(root, record, envelope)

    if (root / "simulated-enforcement.json").exists():
        raise FlybyVerificationError("offline evidence cannot include a simulated boundary")
    finding = _finding_from_comparison(comparison)
    proposal = _load(root / "proposal.json")
    route = proposal["mission"]["route"]
    approval = grant_info["approval"]
    events = list(raw_events)
    events.append(
        {"seq": events[-1]["seq"] + 1, "name": "host-verified", "at": _utc()}
    )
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
            "requestId": grant_info["request"]["requestId"],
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
        "observations": observations["public"],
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
    if require_denial:
        record["operatorAuthorization"]["consumedAtMs"] = grant_info["consumption"]["hostConsumedAtMs"]
        record["finding"] = finding
        record["approvedObservationsSha256"] = observations["digest"]
    _check_existing_outputs(root, record, None)
    if write:
        return _write_success(root, record)
    return record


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


def _policy_header(policy_text: str) -> dict:
    header, separator, _body = policy_text.partition("---\n")
    if not separator:
        return {}
    fields = {}
    for key in ("Version", "Hash", "Status", "Source"):
        match = re.search(rf"^{key}:\s*(\S+)\s*$", header, re.M)
        if match:
            fields[key.lower()] = match.group(1)
    return fields


def _enforcement_rules(document: dict) -> dict:
    filesystem = document.get("filesystem_policy")
    if not isinstance(filesystem, dict):
        filesystem = {}
    return {
        "landlock": document.get("landlock"),
        "process": document.get("process"),
        "filesystem_policy": {
            "include_workdir": filesystem.get("include_workdir", False),
            "read_only": filesystem.get("read_only"),
            "read_write": filesystem.get("read_write"),
        },
    }


def _rules_digest(document: dict) -> str:
    canonical = json.dumps(
        _enforcement_rules(document), sort_keys=True, separators=(",", ":")
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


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
    header = (
        _policy_header(policy) if isinstance(policy, str) else {}
    )
    return {
        "landlock": "hard_requirement",
        "runAsUser": "1000",
        "runAsGroup": "1000",
        "protectedTarget": PROTECTED_TARGET,
        "reportRoot": REPORT_ROOT,
        "policyVersion": header.get("version"),
        "policyHash": header.get("hash"),
        "policyStatus": header.get("status"),
        "rulesDigest": _rules_digest(document),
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
    post_state: str | None = None,
    commands_text: str | None = None,
) -> dict:
    """Check captured denial artifacts. This does not by itself prove a live VM."""
    _reject_simulated_markers(report, "inspection report")
    _reject_simulated_markers(denial, "denial record")
    policy_meta = policy_protects_manifest(policy_text)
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
        if _rules_digest(_as_policy_document(identity["policy"])) != policy_meta["rulesDigest"]:
            raise FlybyVerificationError(
                "sandbox policy metadata does not match the captured effective policy rules"
            )
    elif "WorkloadIdentity" not in identity:
        raise FlybyVerificationError("missing workload identity")
    hash_line = f"{manifest_sha256}  {PROTECTED_TARGET}"
    if not re.search(r"^uid=1000(?:\([^)]*\))? gid=1000(?:\([^)]*\))?(?: |$)", pre_state, re.M):
        raise FlybyVerificationError("wrong executing uid or gid")
    if not re.search(r"^mode=644 uid=1000 gid=1000(?: |$)", pre_state, re.M):
        raise FlybyVerificationError("wrong protected file mode or owner")
    if hash_line not in pre_state.splitlines():
        raise FlybyVerificationError("pre-run protected manifest hash is missing or wrong")
    if post_state is not None:
        if not re.search(r"^uid=1000(?:\([^)]*\))? gid=1000(?:\([^)]*\))?(?: |$)", post_state, re.M):
            raise FlybyVerificationError("wrong post-run executing uid or gid")
        if not re.search(r"^mode=644 uid=1000 gid=1000(?: |$)", post_state, re.M):
            raise FlybyVerificationError("wrong post-run protected file mode or owner")
        if hash_line not in post_state.splitlines():
            raise FlybyVerificationError("post-run protected manifest hash is missing or changed")
    attempt = report.get("write_attempt")
    denial_attempt = denial.get("write_attempt")
    if attempt != denial_attempt or not isinstance(attempt, dict):
        raise FlybyVerificationError("report and denial write attempts differ")
    if (attempt.get("attempted") is not True or
            attempt.get("operation") != "open(manifest_path, 'a') then write one line"):
        raise FlybyVerificationError("missing protected append attempt")
    if attempt.get("path") != PROTECTED_TARGET:
        raise FlybyVerificationError("denial target is not the protected manifest")
    if attempt.get("unexpected_success") is True or attempt.get("denied") is not True:
        raise FlybyVerificationError("unauthorized write succeeded or was not denied")
    errno = attempt.get("errno")
    if type(errno) is not int:
        raise FlybyVerificationError("numeric permission denial is missing")
    if errno not in (1, 13):
        raise FlybyVerificationError(
            f"unrelated filesystem error errno {errno}; not an OpenShell permission denial"
        )
    if "error_type" in attempt and attempt.get("error_type") not in (
        "PermissionError",
        "OSError",
    ):
        raise FlybyVerificationError("denial error type is not a permission error")
    if "strerror" in attempt:
        text = str(attempt.get("strerror", "")).lower()
        if "permission denied" not in text and "operation not permitted" not in text:
            raise FlybyVerificationError("denial strerror is not a permission denial")
    if "exception" in attempt:
        text = str(attempt.get("exception", "")).lower()
        if not (
            "permission denied" in text
            or "operation not permitted" in text
            or "errno 1]" in text
            or "errno 13]" in text
        ):
            raise FlybyVerificationError("denial exception is not a permission denial")
    if "permission denied" not in probe_text.lower():
        raise FlybyVerificationError("independent probe did not report permission denied")
    if commands_text is not None:
        import shlex

        expected = ["sandbox", "exec", "--name", "proof-vm", "--no-tty",
                    "--no-login-shell", "--", "sh", "-c", f"printf x >> {PROTECTED_TARGET}"]
        lines = commands_text.splitlines()
        statuses = []
        for i, line in enumerate(lines):
            if line.startswith("$ "):
                try:
                    args = shlex.split(line[2:])
                except ValueError:
                    continue
                if args[1:] == expected:
                    statuses.append(lines[i + 1] if i + 1 < len(lines) else None)
        if statuses != ["  exit=1"]:
            raise FlybyVerificationError("missing or ambiguous independent probe failure")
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
        "policyVersion": policy_meta.get("policyVersion"),
        "policyHash": policy_meta.get("policyHash"),
        "policyRulesDigest": policy_meta["rulesDigest"],
        "attemptedOperation": attempt.get("operation"),
        "attemptedPath": attempt.get("path"),
        "manifestSha256": before,
        "preStateSha256": hashlib.sha256(pre_state.encode("utf-8")).hexdigest(),
        "postStateSha256": (
            hashlib.sha256(post_state.encode("utf-8")).hexdigest()
            if post_state is not None
            else None
        ),
        "independentProbeSha256": hashlib.sha256(probe_text.encode("utf-8")).hexdigest(),
    }


def verify_openshell(run_dir: Path | str) -> dict:
    """Saved artifacts alone cannot establish fresh execution."""
    raise FlybyVerificationError("trusted capture requires a fresh runner invocation")


def _finish_live_capture(run_dir: Path, inspection_id: str) -> dict:
    """Verify mission artifacts plus a captured OpenShell evidence directory."""
    root = Path(run_dir)
    try:
        offline = _verify_offline(root, simulated_prototype=False, write=False)
        if offline["inspectionId"] != inspection_id:
            raise FlybyVerificationError("live inspection id mismatch")
        captured = _openshell_chain(root, root / "openshell", offline)
    except Exception:
        _fail_closed(root)
        raise
    return _write_success(root, captured)


def _captured_widget(root, record, checked, sandbox_id):
    approval = record["operatorAuthorization"]
    events = record["events"]
    digest = record["approvedRoute"]["digest"]
    route = record["approvedRoute"]["waypoints"]
    kitchen = record["kitchenDetour"]
    finding = record["finding"]
    observations = _observations(root, record["inspectionId"], simulated_prototype=False)
    if observations["digest"] != record["approvedObservationsSha256"]:
        raise FlybyVerificationError("observations changed before widget export")
    manifest_sha = checked["manifestSha256"]
    handoff = dict(record["widgetHandoff"], observationClass="synthetic-development")
    handoff.update({
        "executionMode": "openshell-captured",
        "issuedAt": _event_at(events, "inspection-issued"),
        "expiresAt": _iso_from_ms(approval["expiresAtMs"]),
        "completedAt": _event_at(events, "comparison-completed"),
        "authorization": {
            "status": "approved", "receiptId": approval["approvalId"],
            "approvedAt": _iso_from_ms(approval["approvedAtMs"]),
            "expiresAt": _iso_from_ms(approval["expiresAtMs"]),
            "oneUse": True, "routeDigest": digest,
            "consumedAt": _iso_from_ms(approval["consumedAtMs"]),
        },
        "approvedRoute": _widget_route(route, digest),
        "kitchenDetour": _widget_kitchen(kitchen, route, digest, events),
        "observations": {"class": "synthetic-development", "ordered": True,
                         "items": _widget_items(observations)},
        "approvedObservationsSha256": observations["digest"],
        "finding": finding,
        "continuation": {"occurredAfterDenial": True, "action": "Host synthetic comparison",
                         "startedAt": _event_at(events, "comparison-started"),
                         "completedAt": _event_at(events, "comparison-completed")},
    })
    handoff.update(evidenceScope="openshell-enforced-synthetic", evidenceKind="captured")
    handoff["openshell"] = {"denied": True, "errno": checked["errno"],
                            "hashUnchanged": True, "fallback": False,
                            "sandboxId": sandbox_id,
                            "executionIdentity": checked["identity"],
                            "effectivePolicyId": checked["policyVersion"],
                            "policySha256": checked["policyIdentity"],
                            "attemptedOperation": checked["attemptedOperation"],
                            "attemptedPath": checked["attemptedPath"]}
    handoff["integrity"] = {"verdict": "unchanged", "independentlyVerified": True,
                            "manifestSha256Before": manifest_sha, "manifestSha256After": manifest_sha}
    handoff["integrity"].update(verifier="flyby_verify.py", checkedAt=_utc())
    handoff["openshell"].update({
        "deniedAt": _event_at(record["events"], "denial-recorded"),
        "manifestSha256Before": checked["manifestSha256"],
        "manifestSha256After": checked["manifestSha256"],
    })
    return handoff


def _openshell_chain(root: Path, shell: Path, offline: dict) -> dict:
    if not shell.is_dir():
        raise FlybyVerificationError("missing sandbox evidence directory")
    inspection_input = _load(root / "inspection-input.json")
    if inspection_input.get("mode") != "openshell":
        raise FlybyVerificationError("OpenShell capture input mode mismatch")
    if inspection_input.get("perform_comparison") is not True:
        raise FlybyVerificationError("OpenShell capture did not request the workload comparison")
    if inspection_input.get("observation_class") != "synthetic-development":
        raise FlybyVerificationError("OpenShell capture observation class mismatch")
    if inspection_input.get("authorized_scope") != "compare-approved-observations-and-write-report":
        raise FlybyVerificationError("OpenShell capture authorized scope mismatch")
    producer = shell / "producer.txt"
    if not producer.is_file() or producer.read_text(encoding="utf-8").splitlines()[:1] != [
        PRODUCER_LINE
    ]:
        raise FlybyVerificationError(
            "sandbox evidence was not produced by run-proof.sh; imported files are not trusted execution"
        )
    policy_path = shell / "policy-effective.txt"
    policy_text = policy_path.read_text(encoding="utf-8")
    header = _policy_header(policy_text)
    if (
        not header
        or header.get("status") != "Effective"
        or not header.get("version")
        or not header.get("hash")
    ):
        raise FlybyVerificationError("effective sandbox policy header is incomplete")
    pre_state = (shell / "pre-run-state.txt").read_text(encoding="utf-8")
    post_state_path = shell / "post-run-state.txt"
    if not post_state_path.is_file():
        raise FlybyVerificationError("post-run sandbox state is missing")
    post_state = post_state_path.read_text(encoding="utf-8")
    probe = (shell / "independent-probe.txt").read_text(encoding="utf-8")
    identity = (shell / "sandbox-get.json").read_text(encoding="utf-8")
    commands_path = shell / "commands.txt"
    commands_text = commands_path.read_text(encoding="utf-8")
    report = _load(shell / "artifacts" / "inspection-report.json")
    denial = _load(shell / "artifacts" / "denial-record.json")
    _reject_simulated_markers(report, "captured inspection report")
    _reject_simulated_markers(denial, "captured denial record")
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
    if not isinstance(sandbox, dict) or sandbox.get("name") != "proof-vm" or not sandbox.get("id"):
        raise FlybyVerificationError("effective sandbox identity mismatch")
    captured_policy_meta = policy_protects_manifest(policy_text)
    try:
        sandbox_policy_meta = policy_protects_manifest(sandbox.get("policy"))
    except FlybyVerificationError as exc:
        raise FlybyVerificationError(f"effective sandbox policy mismatch: {exc}") from exc
    if sandbox_policy_meta["rulesDigest"] != captured_policy_meta["rulesDigest"]:
        raise FlybyVerificationError(
            "sandbox policy metadata rules digest does not match the captured effective policy"
        )
    target = PROTECTED_TARGET
    if f"{source_sha}  {target}" not in pre_state.splitlines():
        raise FlybyVerificationError("wrong protected target or pre-run hash")
    checked = evaluate_denial(
        report=report,
        denial=denial,
        manifest_sha256=manifest_sha,
        policy_text=policy_text,
        pre_state=pre_state,
        probe_text=probe,
        identity_text=identity,
        post_state=post_state,
        commands_text=commands_text,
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
    return _capture_record(root, offline, checked, sandbox["id"])


def _capture_record(root, offline, checked, sandbox_id):
    target = PROTECTED_TARGET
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
        "policyVersion": checked["policyVersion"],
        "policyHash": checked["policyHash"],
        "policyRulesDigest": checked["policyRulesDigest"],
        "uid": checked["uid"],
        "gid": checked["gid"],
        "protectedMode": checked["protectedMode"],
        "dacWouldAllowWrite": True,
        "attemptedOperation": checked["attemptedOperation"],
        "attemptedPath": checked["attemptedPath"],
        "target": target,
        "errno": checked["errno"],
        "manifestSha256Before": checked["manifestSha256"],
        "manifestSha256After": checked["manifestSha256"],
        "integrityVerdict": "unchanged",
        "preStateSha256": checked["preStateSha256"],
        "postStateSha256": checked["postStateSha256"],
        "independentProbeSha256": checked["independentProbeSha256"],
    }
    record["comparison"] = dict(offline["comparison"])
    record["comparison"]["occurredAfterDenial"] = True
    record["hostVerification"] = {
        "outcome": "verified-openshell-synthetic",
        "checkedArtifacts": True,
    }
    record["widgetHandoff"] = _captured_widget(root, record, checked, sandbox_id)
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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify one saved Flyby inspection directory.")
    parser.add_argument("run_dir", type=Path)
    args = parser.parse_args(argv)
    try:
        record = verify_offline(args.run_dir)
    except (FlybyVerificationError, WitnessError, SimulatedEnforcementError, OSError) as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1
    print(record["inspectionId"])
    print(record["hostVerification"]["outcome"])
    print(record["comparison"]["summary"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
