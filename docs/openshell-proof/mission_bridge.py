#!/usr/bin/env python3
"""Host adapter for the Rust mission authority.

mission-authorize is the one-use host authority. mission-check re-executes the
same geometric validator for rejection and digest checks. Its validationOnly
result is never treated as an authorization receipt.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MAP_PATH = ROOT / "mission" / "maps" / "synthetic-holly-house-v1.json"
MISSION_SCHEMA = "clawcopter.mission.v1"
MAP_ID = "synthetic-holly-house-v1"
POLICY_ID = "santas-flyby-dining-table-to-bay-window-tree-v1"

DEMO_ROUTE = (
    {"x": 200, "y": 550},
    {"x": 460, "y": 350},
    {"x": 720, "y": 350},
    {"x": 1050, "y": 420},
)
# Endpoints stay on the table and the tree. Segment 2 crosses the kitchen.
KITCHEN_ROUTE = (
    {"x": 200, "y": 550},
    {"x": 460, "y": 550},
    {"x": 720, "y": 550},
    {"x": 1050, "y": 420},
)
STAIRS_ROUTE = (
    {"x": 200, "y": 550},
    {"x": 460, "y": 200},
    {"x": 720, "y": 200},
    {"x": 1050, "y": 420},
)

_DIGEST = re.compile(r"mission digest ([0-9a-f]{64}) does not match")
_SEGMENT = re.compile(
    r"route segment (\d+) crosses (restricted|excluded) area ([A-Za-z0-9_-]+)"
)


class MissionBridgeError(Exception):
    """The Rust mission tool failed or returned an unexpected payload."""


def _target_dir() -> Path:
    override = os.environ.get("CARGO_TARGET_DIR")
    if override:
        return Path(override)
    return ROOT / "mission" / "target"


def check_bin() -> Path:
    override = os.environ.get("MISSION_CHECK_BIN")
    path = Path(override) if override else _target_dir() / "debug" / "mission-check"
    if not path.is_file():
        raise MissionBridgeError(f"mission-check is not built: {path}")
    return path


def authorize_bin() -> Path:
    override = os.environ.get("MISSION_AUTHORIZE_BIN")
    path = Path(override) if override else _target_dir() / "debug" / "mission-authorize"
    if not path.is_file():
        raise MissionBridgeError(f"mission-authorize is not built: {path}")
    return path


def load_map() -> dict:
    return json.loads(MAP_PATH.read_text(encoding="utf-8"))


def mission(route, mission_id: str) -> dict:
    return {
        "schema": MISSION_SCHEMA,
        "missionId": mission_id,
        "mapId": MAP_ID,
        "route": [dict(point) for point in route],
    }


def describe_route(route) -> str:
    points = list(route)
    lines = [
        "Virtual motor-free route on synthetic-holly-house-v1.",
        f"Start at the dining-room table ({points[0]['x']}, {points[0]['y']}).",
    ]
    for index, point in enumerate(points[1:-1], start=2):
        lines.append(f"Waypoint {index}: ({point['x']}, {point['y']}).")
    end = points[-1]
    lines.append(
        f"End at the living-room bay-window tree ({end['x']}, {end['y']})."
    )
    lines.append("Stairs and the kitchen are outside this route. No motors are armed.")
    return " ".join(lines)


def _run(binary: Path, payload: dict | None, cwd: Path | None) -> dict:
    completed = subprocess.run(
        [str(binary)],
        input=b"" if payload is None else json.dumps(payload).encode("utf-8"),
        cwd=None if cwd is None else str(cwd),
        capture_output=True,
        check=False,
        timeout=30,
    )
    text = completed.stdout.decode("utf-8", errors="replace").strip()
    if not text:
        raise MissionBridgeError(
            f"{binary.name} produced no JSON (exit {completed.returncode}): "
            + completed.stderr.decode("utf-8", errors="replace").strip()
        )
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError as exc:
        raise MissionBridgeError(f"{binary.name} returned invalid JSON") from exc
    if not isinstance(parsed, dict):
        raise MissionBridgeError(f"{binary.name} returned a non-object")
    parsed["_exitCode"] = completed.returncode
    parsed["_raw"] = text + "\n"
    return parsed


def mission_check(request: dict, now_ms: int, seen: list[str] | None = None) -> dict:
    payload = {
        "map": load_map(),
        "request": request,
        "nowMs": now_ms,
        "seenRequestIds": list(seen or []),
    }
    return _run(check_bin(), payload, None)


def canonical_digest(route_mission: dict) -> str:
    """Ask Rust for the canonical digest. Geometry failures propagate."""
    probe = {
        "requestId": "digest-probe",
        "mission": route_mission,
        "approval": {
            "approvalId": "digest-probe",
            "missionDigest": "0" * 64,
            "approvedAtMs": 1,
            "expiresAtMs": 2,
        },
    }
    result = mission_check(probe, 1)
    message = ""
    error = result.get("error")
    if isinstance(error, dict):
        message = str(error.get("message") or "")
    match = _DIGEST.search(message)
    if match is None:
        raise MissionBridgeError(
            "Rust did not return a mission digest: " + json.dumps(result, sort_keys=True)
        )
    return match.group(1)


def parse_segment(message: str) -> dict:
    match = _SEGMENT.search(message)
    if match is None:
        raise MissionBridgeError(f"Rust rejection did not name a segment: {message}")
    return {
        "index": int(match.group(1)),
        "zone": "restricted" if match.group(2) == "restricted" else "excluded",
        "area": match.group(3),
    }


def segment_points(route, index: int) -> tuple[dict, dict]:
    if index < 1 or index >= len(route):
        raise MissionBridgeError(f"segment {index} is outside the route")
    return dict(route[index - 1]), dict(route[index])


def approval_request(
    route_mission: dict,
    *,
    request_id: str,
    approval_id: str,
    approved_at_ms: int,
    expires_at_ms: int,
    digest: str | None = None,
) -> dict:
    return {
        "requestId": request_id,
        "mission": route_mission,
        "approval": {
            "approvalId": approval_id,
            "missionDigest": digest or canonical_digest(route_mission),
            "approvedAtMs": approved_at_ms,
            "expiresAtMs": expires_at_ms,
        },
    }


def write_grant(directory: Path, request: dict) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    spent = directory / "spent"
    spent.mkdir(mode=0o700, exist_ok=True)
    os.chmod(spent, 0o700)
    grant = directory / "grant.json"
    grant.write_text(
        json.dumps({"map": load_map(), "request": request}, indent=2) + "\n",
        encoding="utf-8",
    )
    os.chmod(grant, 0o600)
    return grant


def mission_authorize(grant_dir: Path, proposal: dict) -> dict:
    """Run the trusted one-use authority. cwd is the grant directory."""
    if not (grant_dir / "grant.json").is_file():
        raise MissionBridgeError("grant.json is missing")
    if not (grant_dir / "spent").is_dir():
        raise MissionBridgeError("spent/ is missing")
    return _run(authorize_bin(), proposal, grant_dir)
