#!/usr/bin/env python3
"""Approval witness and one-use grant consumption checks.

A witness binds an operator authorization to the exact inspection id, request
id, route digest, approval window, grant bytes and ordered observation
identity/digest. The simulated prototype uses an explicitly simulated witness;
it is never accepted for offline operator grants or live OpenShell captures.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
from datetime import datetime, timezone
from pathlib import Path

WITNESS_SCHEMA = "clawcopter.approval-witness.v1"
CONSUMPTION_SCHEMA = "clawcopter.grant-consumption.v1"
ORDERED_OBSERVATIONS_SCHEMA = "clawcopter.ordered-observations.v1"
SIMULATED_WITNESS_LABEL = (
    "SIMULATED OPERATOR AUTHORIZATION · NOT A HUMAN WITNESS · "
    "OFFLINE PROTOTYPE ONLY"
)
OPERATOR_WITNESS_LABEL = (
    "Operator approval witness bound to the exact request, route, grant and "
    "ordered observations."
)
RUNNER_WITNESS_LABEL = (
    "Runner-created offline synthetic witness. Not a live operator approval "
    "and not OpenShell evidence."
)
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
SIGNATURE_FIELD = "signature"
SIGNATURE_ALGORITHM_FIELD = "signatureAlgorithm"
SIGNATURE_ALGORITHM = "HMAC-SHA256"
SIGNATURE_DOMAIN_PREFIX = b"clawcopter.approval-witness.v1\n"
MIN_OPERATOR_KEY_BYTES = 16
ALLOWED_SIMULATED_ORIGINS = ("simulated-prototype",)
ALLOWED_NON_SIMULATED_ORIGINS = ("operator", "runner-offline")


class WitnessError(Exception):
    """The approval witness or one-use grant consumption evidence is invalid."""


def _require_key(key_bytes: object) -> bytes:
    if not isinstance(key_bytes, (bytes, bytearray, memoryview)):
        raise WitnessError("operator witness key must be bytes")
    key = bytes(key_bytes)
    if len(key) < MIN_OPERATOR_KEY_BYTES:
        raise WitnessError(f"operator witness key must be at least {MIN_OPERATOR_KEY_BYTES} bytes")
    return key


def canonical_witness_bytes(witness: dict) -> bytes:
    """Canonical UTF-8 JSON payload signed by an operator witness key."""
    if not isinstance(witness, dict):
        raise WitnessError("approval witness is not an object")
    payload = {
        key: value
        for key, value in witness.items()
        if key not in (SIGNATURE_FIELD, SIGNATURE_ALGORITHM_FIELD)
    }
    try:
        text = json.dumps(
            payload,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=True,
            allow_nan=False,
        )
    except (TypeError, ValueError) as exc:
        raise WitnessError(f"approval witness is not canonical JSON: {exc}") from exc
    return text.encode("utf-8")


def sign_witness(witness: object, key_bytes: object) -> dict:
    """Return a copy of the witness with an HMAC-SHA256 operator signature."""
    if not isinstance(witness, dict):
        raise WitnessError("approval witness is not an object")
    key = _require_key(key_bytes)
    signature = hmac.new(
        key, SIGNATURE_DOMAIN_PREFIX + canonical_witness_bytes(witness), hashlib.sha256
    ).hexdigest()
    signed = dict(witness)
    signed[SIGNATURE_ALGORITHM_FIELD] = SIGNATURE_ALGORITHM
    signed[SIGNATURE_FIELD] = signature
    return signed


def verify_witness_signature(witness: object, key_bytes: object) -> bool:
    """Verify an operator HMAC-SHA256 signature over canonical witness bytes."""
    if not isinstance(witness, dict):
        raise WitnessError("approval witness is not an object")
    key = _require_key(key_bytes)
    alg = witness.get(SIGNATURE_ALGORITHM_FIELD)
    if alg is not None and alg != SIGNATURE_ALGORITHM:
        raise WitnessError(f"unsupported approval witness signature algorithm: {alg!r}")
    signature = witness.get(SIGNATURE_FIELD)
    if not isinstance(signature, str) or not signature.strip():
        raise WitnessError("approval witness signature is missing")
    signature = signature.strip()
    if re.fullmatch(r"[0-9a-fA-F]{64}", signature) is None:
        raise WitnessError("approval witness signature is malformed")
    expected = hmac.new(
        key, SIGNATURE_DOMAIN_PREFIX + canonical_witness_bytes(witness), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(expected, signature.lower()):
        raise WitnessError("approval witness signature is invalid")
    return True


def utc_iso(ms: int | None = None) -> str:
    if ms is None:
        stamp = datetime.now(timezone.utc)
    else:
        stamp = datetime.fromtimestamp(ms / 1000, tz=timezone.utc)
    return stamp.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _is_int(value: object) -> bool:
    return type(value) is int


def _sha(value: object, source: str) -> str:
    if not isinstance(value, str) or SHA256_RE.match(value) is None:
        raise WitnessError(f"invalid SHA-256 in {source}")
    return value


def spent_marker_name(request_id: str) -> str:
    if not isinstance(request_id, str) or not request_id:
        raise WitnessError("request id is required for the spent marker")
    return hashlib.sha256(request_id.encode("utf-8")).hexdigest()


def ordered_observations_digest(
    inspection_id: str,
    observation_class: str,
    ordered: list[dict],
) -> str:
    """Canonical cross-language ordered observation digest (contract v1)."""
    if not isinstance(inspection_id, str) or not inspection_id:
        raise WitnessError("inspection id is required for the ordered digest")
    if not isinstance(observation_class, str) or not observation_class:
        raise WitnessError("observation class is required for the ordered digest")
    if any(character in inspection_id + observation_class for character in "\r\n"):
        raise WitnessError("ordered digest fields must not contain line breaks")
    if not isinstance(ordered, list) or len(ordered) != 2:
        raise WitnessError("exactly two ordered observations are required")
    roles = [item.get("role") if isinstance(item, dict) else None for item in ordered]
    if roles != ["before", "after"]:
        raise WitnessError("ordered observations must be before then after")
    before, after = ordered
    before_id = before.get("id")
    after_id = after.get("id")
    if not isinstance(before_id, str) or not before_id.strip():
        raise WitnessError("before observation id is missing")
    if not isinstance(after_id, str) or not after_id.strip():
        raise WitnessError("after observation id is missing")
    if "\r" in before_id or "\n" in before_id or "\r" in after_id or "\n" in after_id:
        raise WitnessError("observation ids must not contain line breaks")
    if before_id == after_id:
        raise WitnessError("observation ids must be distinct")
    before_sha = _sha(before.get("sha256"), "before observation")
    after_sha = _sha(after.get("sha256"), "after observation")
    text = (
        f"{ORDERED_OBSERVATIONS_SCHEMA}\n"
        f"{inspection_id}\n"
        f"{observation_class}\n"
        f"before\n{before_id}\n{before_sha}\n"
        f"after\n{after_id}\n{after_sha}\n"
    )
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _normalize_ordered(ordered: list[dict]) -> list[dict]:
    result = []
    for role_index, item in enumerate(ordered):
        role = ["before", "after"][role_index]
        if not isinstance(item, dict):
            raise WitnessError("observation item is malformed")
        if item.get("role") != role:
            raise WitnessError("ordered observations are missing or swapped")
        result.append(
            {
                "id": item["id"],
                "role": role,
                "sha256": _sha(item["sha256"], f"{role} observation"),
                "source": item.get("source", "synthetic-development"),
            }
        )
    return result


def build_witness(
    *,
    simulated: bool,
    origin: str,
    inspection_id: str,
    request: dict,
    route_digest: str,
    grant_sha256: str,
    observation_class: str = "synthetic-development",
    ordered: list[dict] | None = None,
    witnessed_at_ms: int | None = None,
    label: str | None = None,
    operator_key: bytes | None = None,
    require_signature: bool = False,
) -> dict:
    if not isinstance(require_signature, bool):
        raise WitnessError("require_signature flag must be a boolean")
    if require_signature and operator_key is None:
        raise WitnessError("signed witness requires an operator key")
    if operator_key is not None:
        _require_key(operator_key)
    if not isinstance(simulated, bool):
        raise WitnessError("simulated flag must be a boolean")
    if simulated:
        if origin not in ALLOWED_SIMULATED_ORIGINS:
            raise WitnessError("simulated witness requires the simulated-prototype origin")
        default_label = SIMULATED_WITNESS_LABEL
    else:
        if origin not in ALLOWED_NON_SIMULATED_ORIGINS:
            raise WitnessError("non-simulated witness has an unsupported origin")
        default_label = OPERATOR_WITNESS_LABEL if origin == "operator" else RUNNER_WITNESS_LABEL
    approval = request.get("approval") if isinstance(request, dict) else None
    mission = request.get("mission") if isinstance(request, dict) else None
    if not isinstance(approval, dict) or not isinstance(mission, dict):
        raise WitnessError("request is missing mission or approval")
    document = {
        "schema": WITNESS_SCHEMA,
        "simulated": simulated,
        "origin": origin,
        "label": label or default_label,
        "inspectionId": inspection_id,
        "requestId": request.get("requestId"),
        "approvalId": approval.get("approvalId"),
        "missionId": mission.get("missionId"),
        "routeDigest": _sha(route_digest, "witness route digest"),
        "waypoints": mission.get("route"),
        "approvedAtMs": approval.get("approvedAtMs"),
        "expiresAtMs": approval.get("expiresAtMs"),
        "grantSha256": _sha(grant_sha256, "witness grant hash"),
        "observationClass": observation_class,
        "observations": None,
        "witnessedAt": utc_iso(witnessed_at_ms),
    }
    if ordered is not None:
        normalized = _normalize_ordered(ordered)
        document["observations"] = {
            "ordered": normalized,
            "sha256": ordered_observations_digest(
                inspection_id, observation_class, normalized
            ),
        }
    if operator_key is not None:
        document = sign_witness(document, operator_key)
    elif require_signature:
        raise WitnessError("signed witness requires an operator key")
    return document


def _require_int(value: object, source: str) -> int:
    if not _is_int(value):
        raise WitnessError(f"{source} must be a numeric integer")
    return value


def verify_witness(
    witness: object,
    *,
    expected_simulated: bool,
    expected_origins: tuple[str, ...],
    inspection_id: str,
    request: dict,
    route_digest: str,
    grant_sha256: str,
    observation_class: str,
    ordered: list[dict],
    host_consumed_at_ms: int | None = None,
    operator_key: bytes | None = None,
    require_signature: bool = False,
) -> dict:
    if not isinstance(witness, dict):
        raise WitnessError("approval witness is not an object")
    if not isinstance(require_signature, bool):
        raise WitnessError("require_signature flag must be a boolean")
    if require_signature:
        if operator_key is None:
            raise WitnessError("signed witness verification requires an operator key")
        verify_witness_signature(witness, operator_key)
    elif operator_key is not None:
        verify_witness_signature(witness, operator_key)
    if witness.get("schema") != WITNESS_SCHEMA:
        raise WitnessError("approval witness schema mismatch")
    simulated = witness.get("simulated")
    if not isinstance(simulated, bool):
        raise WitnessError("approval witness simulated flag is missing")
    if simulated is not expected_simulated:
        if simulated:
            raise WitnessError(
                "simulated authorization witness cannot be used for this mode"
            )
        raise WitnessError(
            "simulated-prototype requires an explicitly simulated authorization witness"
        )
    origin = witness.get("origin")
    if origin not in expected_origins:
        raise WitnessError(f"approval witness origin {origin!r} is not accepted here")
    if simulated and origin not in ALLOWED_SIMULATED_ORIGINS:
        raise WitnessError("simulated witness origin is not simulated-prototype")
    if not simulated and origin in ALLOWED_SIMULATED_ORIGINS:
        raise WitnessError("simulated origin cannot be presented as non-simulated")
    label = witness.get("label")
    if not isinstance(label, str) or not label.strip():
        raise WitnessError("approval witness label is missing")
    if simulated and "SIMULATED" not in label.upper():
        raise WitnessError("simulated witness is not explicitly labelled simulated")

    approval = request.get("approval") if isinstance(request, dict) else None
    mission = request.get("mission") if isinstance(request, dict) else None
    if not isinstance(approval, dict) or not isinstance(mission, dict):
        raise WitnessError("request is missing mission or approval")
    if witness.get("inspectionId") != inspection_id:
        raise WitnessError("approval witness inspection id mismatch")
    if witness.get("requestId") != request.get("requestId"):
        raise WitnessError("approval witness request id mismatch")
    if witness.get("approvalId") != approval.get("approvalId"):
        raise WitnessError("approval witness approval id mismatch")
    if witness.get("missionId") != mission.get("missionId"):
        raise WitnessError("approval witness mission id mismatch")
    if witness.get("waypoints") != mission.get("route"):
        raise WitnessError("approval witness route waypoints mismatch")
    if witness.get("routeDigest") != route_digest:
        raise WitnessError("approval witness route digest mismatch")
    if _sha(witness.get("routeDigest"), "witness route digest") != route_digest:
        raise WitnessError("approval witness route digest is malformed")
    if _sha(witness.get("grantSha256"), "witness grant hash") != grant_sha256:
        raise WitnessError("approval witness grant hash mismatch")
    approved_at = _require_int(witness.get("approvedAtMs"), "witness approvedAtMs")
    expires_at = _require_int(witness.get("expiresAtMs"), "witness expiresAtMs")
    if approved_at != approval.get("approvedAtMs") or expires_at != approval.get("expiresAtMs"):
        raise WitnessError("approval witness window does not match the grant")
    if approved_at >= expires_at:
        raise WitnessError("approval witness window is not positive")
    if witness.get("observationClass") != observation_class:
        raise WitnessError("approval witness observation class mismatch")
    observations = witness.get("observations")
    if not isinstance(observations, dict):
        raise WitnessError("approval witness has no ordered observation binding")
    recorded = observations.get("ordered")
    if not isinstance(recorded, list) or len(recorded) != 2:
        raise WitnessError("approval witness ordered observations are missing")
    expected = _normalize_ordered(ordered)
    if recorded != expected:
        raise WitnessError("approval witness ordered observations mismatch")
    digest = ordered_observations_digest(inspection_id, observation_class, expected)
    if _sha(observations.get("sha256"), "witness ordered digest") != digest:
        raise WitnessError("approval witness ordered observation digest mismatch")
    if host_consumed_at_ms is not None:
        consumed = _require_int(host_consumed_at_ms, "host consumption time")
        if not (approved_at <= consumed < expires_at):
            raise WitnessError("approval was consumed outside its approval window")
    return {
        "simulated": simulated,
        "origin": origin,
        "label": label,
        "inspectedAt": witness.get("witnessedAt"),
        "observationsSha256": digest,
    }


def verify_consumption(
    consumption: object,
    *,
    inspection_id: str,
    request: dict,
    grant_dir: Path,
    grant_sha256: str,
    receipt_sha256: str,
    before_file: Path,
    after_file: Path,
) -> dict:
    """Verify the exact spent marker and before/authorization/after ordering."""
    if not isinstance(consumption, dict):
        raise WitnessError("grant consumption record is malformed")
    if consumption.get("schema") != CONSUMPTION_SCHEMA:
        raise WitnessError("grant consumption schema mismatch")
    approval = request.get("approval") if isinstance(request, dict) else None
    if not isinstance(approval, dict):
        raise WitnessError("grant request approval is missing")
    request_id = request.get("requestId")
    if consumption.get("inspectionId") != inspection_id:
        raise WitnessError("grant consumption inspection id mismatch")
    if consumption.get("requestId") != request_id:
        raise WitnessError("grant consumption request id mismatch")
    if consumption.get("approvalId") != approval.get("approvalId"):
        raise WitnessError("grant consumption approval id mismatch")
    expected_marker = spent_marker_name(request_id)
    if consumption.get("markerFilename") != expected_marker:
        raise WitnessError(
            "grant consumption marker filename is not sha256(requestId)"
        )
    if _sha(consumption.get("grantSha256Before"), "consumption before hash") != grant_sha256:
        raise WitnessError("grant hash before authorization does not match")
    if _sha(consumption.get("grantSha256After"), "consumption after hash") != grant_sha256:
        raise WitnessError("grant hash after authorization does not match")
    if _sha(consumption.get("receiptSha256"), "consumption receipt hash") != receipt_sha256:
        raise WitnessError("authorization receipt hash does not match")
    if consumption.get("approvedAtMs") != approval.get("approvedAtMs"):
        raise WitnessError("grant consumption approval start mismatch")
    if consumption.get("expiresAtMs") != approval.get("expiresAtMs"):
        raise WitnessError("grant consumption approval expiry mismatch")
    approved_at = _require_int(approval.get("approvedAtMs"), "approval start")
    expires_at = _require_int(approval.get("expiresAtMs"), "approval expiry")
    before_recorded = _require_int(consumption.get("beforeRecordedAtMs"), "beforeRecordedAtMs")
    auth_started = _require_int(
        consumption.get("authorizationStartedAtMs"), "authorizationStartedAtMs"
    )
    consumed = _require_int(consumption.get("hostConsumedAtMs"), "hostConsumedAtMs")
    auth_finished = _require_int(
        consumption.get("authorizationFinishedAtMs"), "authorizationFinishedAtMs"
    )
    after_recorded = _require_int(consumption.get("afterRecordedAtMs"), "afterRecordedAtMs")
    if not (
        before_recorded <= auth_started <= consumed <= auth_finished <= after_recorded
    ):
        raise WitnessError(
            "grant consumption before/authorization/after ordering is invalid"
        )
    if not (approved_at <= auth_started and consumed < expires_at):
        raise WitnessError("grant was consumed outside the approval window")
    if before_recorded < approved_at or after_recorded < approved_at:
        raise WitnessError("grant processing occurred before approval")

    grant_path = grant_dir / "grant.json"
    if not grant_path.is_file():
        raise WitnessError("grant snapshot is missing")
    actual_grant_sha = hashlib.sha256(grant_path.read_bytes()).hexdigest()
    if actual_grant_sha != grant_sha256:
        raise WitnessError("grant snapshot hash does not match")
    before_text = before_file.read_text(encoding="utf-8").strip()
    after_text = after_file.read_text(encoding="utf-8").strip()
    if before_text != grant_sha256 or after_text != grant_sha256:
        raise WitnessError("before/after grant hash records do not match the grant")
    spent = grant_dir / "spent"
    if not spent.is_dir():
        raise WitnessError("spent marker directory is missing")
    entries = list(spent.iterdir())
    if len(entries) != 1 or entries[0].name != expected_marker:
        raise WitnessError(
            "spent marker is missing, duplicated or not named sha256(requestId)"
        )
    marker = entries[0]
    if not marker.is_file():
        raise WitnessError("spent marker is not a regular file")
    marker_mtime_ns = consumption.get("markerMtimeNs")
    before_mtime_ns = consumption.get("beforeMtimeNs")
    after_mtime_ns = consumption.get("afterMtimeNs")
    if not all(_is_int(v) for v in (marker_mtime_ns, before_mtime_ns, after_mtime_ns)):
        raise WitnessError("spent marker file ordering metadata is missing")
    if not (before_mtime_ns <= marker_mtime_ns <= after_mtime_ns):
        raise WitnessError("spent marker was not created between before and after")
    return {
        "requestId": request_id,
        "approvalId": approval.get("approvalId"),
        "markerFilename": expected_marker,
        "hostConsumedAtMs": consumed,
        "approvedAtMs": approved_at,
        "expiresAtMs": expires_at,
        "ordering": [
            "grant-sha256-before",
            "spent-marker",
            "authorization-receipt",
            "grant-sha256-after",
        ],
    }


def load_json_object(path: Path, source: str) -> dict:
    if not path.is_file():
        raise WitnessError(f"missing {source}: {path}")
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise WitnessError(f"unreadable {source}: {path}") from exc
    if not isinstance(document, dict):
        raise WitnessError(f"{source} is not a JSON object")
    return document
