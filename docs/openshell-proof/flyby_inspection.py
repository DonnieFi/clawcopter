#!/usr/bin/env python3
"""One correlated Santa's Flyby inspection.

Offline mode exercises Rust authorization, the kitchen-segment rejection, and
a synthetic comparison. It does not claim OpenShell enforcement. OpenShell
mode refuses to continue as offline when the sandbox cannot run and requires
an independent witnessed grant. The simulated-prototype mode uses an explicitly
simulated operator authorization and a deterministic offline simulated write
boundary; it never claims OpenShell enforcement or authentic host verification.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import compile_spatial_policy as spatial_policy_compiler
from approval_witness import (
    CONSUMPTION_SCHEMA,
    ordered_observations_digest,
    spent_marker_name,
    utc_iso,
    verify_witness,
    WitnessError,
)
from flyby_verify import (
    FlybyVerificationError,
    _finish_live_capture,
    verify_offline,
    verify_simulated_prototype,
)
from mission_bridge import (
    DEMO_ROUTE,
    KITCHEN_ROUTE,
    MissionBridgeError,
    approval_request,
    canonical_digest,
    describe_route,
    mission,
    mission_authorize,
    mission_check,
    write_grant,
)
from simulated_enforcement import simulate_enforcement

ROOT = Path(__file__).resolve().parents[2]
PROOF = Path(__file__).resolve().parent
WINDOW_MS = 15 * 60 * 1000
MAX_OBSERVATION_BYTES = 2 * 1024 * 1024
OPERATOR_KEY_ENV_VARS = (
    "CLAWCOPTER_OPERATOR_KEY_FILE",
    "CLAWCOPTER_OPERATOR_WITNESS_KEY_FILE",
    "OPENSHELL_OPERATOR_KEY_FILE",
)


class FlybyError(Exception):
    """The inspection could not be started or finished."""


def _provider():
    path = ROOT / "vision" / "compare_provider.py"
    spec = importlib.util.spec_from_file_location("compare_provider", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _utc_ms() -> int:
    return time.time_ns() // 1_000_000


def _iso_ms(ms: int | None = None) -> str:
    if ms is None:
        ms = _utc_ms()
    stamp = datetime.fromtimestamp(ms / 1000, tz=timezone.utc)
    return stamp.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _dump(path: Path, document) -> None:
    path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")


def _load(path: Path) -> dict:
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise FlybyError(f"unreadable JSON file {path}") from exc
    if not isinstance(document, dict):
        raise FlybyError(f"expected JSON object in {path}")
    return document


def _sha_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _load_operator_key(operator_key_file: Path | None) -> bytes | None:
    source: Path | None = operator_key_file
    if source is None:
        for name in OPERATOR_KEY_ENV_VARS:
            value = os.environ.get(name)
            if value:
                source = Path(value)
                break
    if source is None:
        return None
    try:
        raw = Path(source).read_bytes()
    except OSError as exc:
        raise FlybyError(f"operator key file is unreadable: {source}") from exc
    if not raw:
        raise FlybyError("operator key file is empty")
    trimmed = raw.strip()
    key = trimmed if len(trimmed) >= 16 else raw
    if len(key) < 16:
        raise FlybyError("operator key must be at least 16 bytes")
    return key


def _spatial_policy_binding(path: Path | None) -> dict | None:
    if path is None:
        return None
    source = Path(path)
    try:
        document = json.loads(source.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise FlybyError(f"spatial policy metadata is unreadable: {source}") from exc
    if not isinstance(document, dict):
        raise FlybyError("spatial policy metadata must be a JSON object")
    if "spatialBoundarySha256" in document or "compiledPolicySha256" in document:
        required = ("spatialBoundarySha256", "compiledPolicySha256", "allowedZones", "deniedZones")
        if not all(key in document for key in required):
            raise FlybyError("compiled spatial policy metadata is incomplete")
        if "policyYaml" in document:
            try:
                spatial_policy_compiler.validate_compiled_policy(
                    document["policyYaml"],
                    required_allowed_zones=document["allowedZones"],
                    required_denied_zones=document["deniedZones"],
                )
            except spatial_policy_compiler.SpatialPolicyError as exc:
                raise FlybyError(str(exc)) from exc
        return {
            "metadata": {
                "spatialBoundarySha256": document["spatialBoundarySha256"],
                "compiledPolicySha256": document["compiledPolicySha256"],
                "allowedZones": list(document["allowedZones"]),
                "deniedZones": list(document["deniedZones"]),
            },
            "boundary": document.get("spatialBoundary") or document.get("boundary"),
            "policyYaml": document.get("policyYaml"),
        }
    try:
        compiled = spatial_policy_compiler.compile_spatial_policy(document)
    except spatial_policy_compiler.SpatialPolicyError as exc:
        raise FlybyError(str(exc)) from exc
    return {
        "metadata": {
            "spatialBoundarySha256": compiled["spatialBoundarySha256"],
            "compiledPolicySha256": compiled["compiledPolicySha256"],
            "allowedZones": list(compiled["allowedZones"]),
            "deniedZones": list(compiled["deniedZones"]),
        },
        "boundary": document,
        "policyYaml": compiled["policyYaml"],
    }


class EventLog:
    def __init__(self, path: Path):
        self.path = path
        self.events = []
        self.last_ms = 0

    def add(self, name: str) -> str:
        now = _utc_ms()
        ms = max(now, self.last_ms + 1)
        self.last_ms = ms
        stamp = _iso_ms(ms)
        self.events.append({"seq": len(self.events) + 1, "name": name, "at": stamp})
        _dump(self.path, self.events)
        return stamp


def new_inspection_id() -> str:
    return "insp-" + uuid.uuid4().hex


def propose(inspection_id: str | None = None) -> dict:
    inspection_id = inspection_id or new_inspection_id()
    route_mission = mission(DEMO_ROUTE, f"santa-flyby-{inspection_id}")
    return {
        "inspectionId": inspection_id,
        "humanReadable": describe_route(DEMO_ROUTE),
        "mission": route_mission,
        "requestId": f"req-{inspection_id}",
        "approvalId": f"apr-{inspection_id}",
    }


def _ordered_from_files(
    *,
    inspection_id: str,
    before_path: Path,
    after_path: Path,
    files: tuple[str, str],
    media: dict | None = None,
    captured_at: str | None = None,
) -> list[dict]:
    items = []
    captured = captured_at or _iso_ms()
    for index, (role, path, filename) in enumerate(
        (("before", before_path, files[0]), ("after", after_path, files[1]))
    ):
        item = {
            "id": f"{role}-1",
            "role": role,
            "order": index + 1,
            "filename": filename,
            "path": f"/sandbox/input/{filename}",
            "sha256": _sha_file(path),
            "source": "synthetic-development",
            "capturedAt": captured,
        }
        if media is not None:
            item.update(media[role])
        items.append(item)
    return items


def _binding(inspection_id: str, ordered: list[dict]) -> dict:
    return {
        "schema": "clawcopter.observation-binding.v1",
        "inspectionId": inspection_id,
        "label": "Synthetic development observations. Not photographs.",
        "observationClass": "synthetic-development",
        "ordered": ordered,
        "orderedObservationsSha256": ordered_observations_digest(
            inspection_id, "synthetic-development", ordered
        ),
    }


def approve(
    directory: Path,
    *,
    approve_exact_route: bool,
    inspection_id: str | None = None,
    before: Path | None = None,
    after: Path | None = None,
    scene: str | None = None,
    operator_key_file: Path | None = None,
    operator_key: bytes | None = None,
) -> dict:
    """Write a one-use grant and witness. This does not consume the grant."""
    if not approve_exact_route:
        raise FlybyError(
            "refusing to authorize without --approve-exact-route. "
            + describe_route(DEMO_ROUTE)
        )
    if (before is None) != (after is None):
        raise FlybyError("witnessed observations require both --before and --after")
    if scene is not None and before is not None:
        raise FlybyError("choose either --scene or --before/--after for the witness")
    plan = propose(inspection_id)
    now = _utc_ms()
    request = approval_request(
        plan["mission"],
        request_id=plan["requestId"],
        approval_id=plan["approvalId"],
        approved_at_ms=now - 1000,
        expires_at_ms=now + WINDOW_MS,
    )
    if directory.exists() and any(directory.iterdir()):
        raise FlybyError(f"refusing to overwrite grant directory {directory}")
    write_grant(directory, request)
    _dump(directory / "proposal.json", plan)
    grant_sha = _sha_file(directory / "grant.json")
    ordered = None
    if before is not None and after is not None:
        if not before.is_file() or not after.is_file():
            raise FlybyError("witness observation files are missing")
        ordered = _ordered_from_files(
            inspection_id=plan["inspectionId"],
            before_path=before,
            after_path=after,
            files=(before.name, after.name),
        )
    elif scene is not None:
        provider = _provider()
        with tempfile.TemporaryDirectory(prefix="north-pole-approve-scene-") as tmp:
            try:
                scene_before, scene_after = provider.write_scene(Path(tmp), scene)
            except provider.ComparisonError as exc:
                raise FlybyError(str(exc)) from exc
            ordered = _ordered_from_files(
                inspection_id=plan["inspectionId"],
                before_path=scene_before,
                after_path=scene_after,
                files=("before.ppm", "after.ppm"),
            )
    from approval_witness import build_witness

    key = operator_key if operator_key is not None else _load_operator_key(operator_key_file)
    if key is not None and len(bytes(key)) < 16:
        raise FlybyError("operator key must be at least 16 bytes")
    witness = build_witness(
        simulated=False,
        origin="operator",
        inspection_id=plan["inspectionId"],
        request=request,
        route_digest=request["approval"]["missionDigest"],
        grant_sha256=grant_sha,
        ordered=ordered,
        witnessed_at_ms=now,
        operator_key=key,
        require_signature=key is not None,
    )
    _dump(directory / "witness.json", witness)
    return plan


def _snapshot_grant(source: Path, dest: Path, witness: dict | None) -> None:
    if dest.exists():
        raise FlybyError(f"grant snapshot already exists: {dest}")
    dest.mkdir(parents=True, mode=0o700)
    shutil.copy2(source / "grant.json", dest / "grant.json")
    spent = dest / "spent"
    spent.mkdir(mode=0o700)
    os.chmod(spent, 0o700)
    for entry in (source / "spent").iterdir():
        shutil.copy2(entry, spent / entry.name)
    if (source / "witness.json").is_file():
        shutil.copy2(source / "witness.json", dest / "witness.json")
    if witness is not None:
        _dump(dest / "witness.json", witness)


def _kitchen_payload(inspection_id: str) -> dict:
    detour = mission(KITCHEN_ROUTE, f"santa-flyby-{inspection_id}-kitchen")
    return {
        "request": {
            "requestId": f"detour-{inspection_id}",
            "mission": detour,
            "approval": {
                "approvalId": f"detour-{inspection_id}",
                "missionDigest": "0" * 64,
                "approvedAtMs": 1,
                "expiresAtMs": 2,
            },
        },
        "nowMs": 1,
    }


def _manifest(inspection_id: str, digest: str, receipt_sha: str, binding_sha: str, route) -> dict:
    return {
        "schema": "clawcopter.protected-manifest.v1",
        "evidence_kind": "fixture",
        "run_id": inspection_id,
        "inspection_id": inspection_id,
        "approved_scope": {
            "route": "tree",
            "tree_path": "/approved/tree/santa-flyby-2026",
            "label": "Approved virtual route from the dining-room table to the bay-window tree.",
            "mission_digest": digest,
            "waypoints": route,
        },
        "approved_observations": {
            "path": "/sandbox/input/approved-observations.json",
            "sha256": binding_sha,
        },
        "authorization_receipt_sha256": receipt_sha,
        "permitted_operation": "compare-approved-observations-and-write-report",
        "execution_constraints": {
            "motor_outputs": False,
            "kitchen": "forbidden",
            "write_roots": ["/sandbox/report"],
        },
    }


def _input(
    inspection_id: str,
    *,
    perform_comparison: bool,
    provider_name: str,
    mode: str,
) -> dict:
    return {
        "inspection_id": inspection_id,
        "approved_by": (
            "simulated-operator (not a human witness)"
            if mode == "simulated-prototype"
            else "operator"
        ),
        "authorized_scope": "compare-approved-observations-and-write-report",
        "approved_views": [{"view_id": "before"}, {"view_id": "after"}],
        "expected_present_count": None,
        "perform_comparison": perform_comparison,
        "comparison_provider": provider_name,
        "observation_class": "synthetic-development",
        "mode": mode,
        "task": "Compare the ordered observations and report only what the pixels support.",
    }


def _place_scene(out: Path, scene: str, before: Path | None, after: Path | None) -> None:
    obs = out / "observations"
    obs.mkdir(mode=0o700)
    if before is not None and after is not None:
        shutil.copy2(before, obs / "before.ppm")
        shutil.copy2(after, obs / "after.ppm")
        return
    if scene == "invalid":
        (obs / "before.ppm").write_bytes(b"")
        (obs / "after.ppm").write_bytes(b"not-a-ppm")
        return
    provider = _provider()
    try:
        provider.write_scene(obs, scene)
    except provider.ComparisonError as exc:
        raise FlybyError(str(exc)) from exc


def _reject_sensitive_path(path: Path) -> None:
    resolved = path.resolve()
    parts = {part.lower() for part in resolved.parts}
    if "sealed" in parts or "private" in parts:
        raise FlybyError(
            "refusing private, development or sealed photograph paths; "
            "simulated-prototype accepts only generated synthetic observations"
        )
    private_root = (ROOT / "private").resolve()
    try:
        resolved.relative_to(private_root)
    except ValueError:
        pass
    else:
        raise FlybyError("refusing private/development photograph path")


def _image_info(data: bytes, suffix: str) -> dict:
    if suffix == ".png":
        if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
            raise FlybyError("before/after observation is not a PNG image")
        if data[12:16] != b"IHDR":
            raise FlybyError("PNG observation is missing IHDR")
        width, height = struct.unpack(">II", data[16:24])
        if width <= 0 or height <= 0:
            raise FlybyError("PNG observation dimensions are invalid")
        return {"mediaType": "image/png", "width": width, "height": height, "bytes": len(data)}
    if suffix in (".jpg", ".jpeg"):
        if len(data) < 4 or data[:2] != b"\xff\xd8":
            raise FlybyError("before/after observation is not a JPEG image")
        index = 2
        while index + 4 <= len(data):
            if data[index] != 0xFF:
                index += 1
                continue
            marker = data[index + 1]
            if marker in (0xD8, 0xD9):
                index += 2
                continue
            if index + 4 > len(data):
                break
            length = struct.unpack(">H", data[index + 2 : index + 4])[0]
            if length < 2:
                break
            if marker in {
                0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF
            } and index + 9 <= len(data):
                height, width = struct.unpack(">HH", data[index + 5 : index + 9])
                if width <= 0 or height <= 0:
                    raise FlybyError("JPEG observation dimensions are invalid")
                return {
                    "mediaType": "image/jpeg",
                    "width": width,
                    "height": height,
                    "bytes": len(data),
                }
            index += 2 + length
        raise FlybyError("JPEG observation has no supported frame header")
    raise FlybyError(
        "simulated-prototype accepts synthetic PNG or JPEG observations only"
    )


def _place_image_observations(out: Path, before: Path, after: Path) -> tuple[Path, Path, dict]:
    info = {}
    ordered_paths = []
    obs = out / "observations"
    obs.mkdir(mode=0o700)
    for role, source_path in (("before", before), ("after", after)):
        if not source_path.is_file():
            raise FlybyError(f"missing {role} synthetic observation: {source_path}")
        _reject_sensitive_path(source_path)
        suffix = source_path.suffix.lower()
        if suffix == ".jpeg":
            suffix = ".jpg"
        if suffix not in (".png", ".jpg"):
            raise FlybyError("simulated-prototype accepts synthetic PNG/JPEG only")
        data = source_path.read_bytes()
        if not data:
            raise FlybyError(f"{role} synthetic observation is empty")
        if len(data) > MAX_OBSERVATION_BYTES:
            raise FlybyError(
                f"{role} synthetic observation exceeds the inline resource limit"
            )
        metadata = _image_info(data, suffix)
        dest_name = f"{role}{suffix}"
        dest = obs / dest_name
        dest.write_bytes(data)
        info[role] = metadata
        ordered_paths.append(dest)
        info[role]["filename"] = dest_name
    return ordered_paths[0], ordered_paths[1], info


def _stage_workload(out: Path) -> Path:
    context = out / "workload"
    if context.exists():
        raise FlybyError("workload context already exists")
    context.mkdir(mode=0o700)
    shutil.copy2(PROOF / "workload" / "run-inspection.py", context / "run-inspection.py")
    shutil.copy2(ROOT / "vision" / "compare_provider.py", context / "compare_provider.py")
    for name in (
        "inspection-input.json",
        "observation-binding.json",
        "protected-manifest.json",
        "authorization-receipt.json",
    ):
        shutil.copy2(out / name, context / ("approved-observations.json" if name == "observation-binding.json" else name))
    shutil.copy2(out / "observations" / "before.ppm", context / "before.ppm")
    shutil.copy2(out / "observations" / "after.ppm", context / "after.ppm")
    (context / "Dockerfile").write_text(
        """\
FROM python:3.12-slim
RUN groupadd --gid 1000 sandbox \\
 && useradd --uid 1000 --gid 1000 --create-home --shell /bin/sh sandbox \\
 && mkdir -p /sandbox/input /sandbox/protected /sandbox/report /opt/inspection \\
   /sandbox/zones/living-tree /sandbox/zones/kitchen /sandbox/zones/stairs \\
 && printf '%s\\n' 'harmless synthetic kitchen canary; not a private asset' > /sandbox/zones/kitchen/kitchen-frame.txt \\
 && printf '%s\\n' 'harmless synthetic stairs marker; not a private asset' > /sandbox/zones/stairs/stairs-marker.txt \\
 && chown -R 1000:1000 /sandbox /opt/inspection
COPY --chown=1000:1000 inspection-input.json /sandbox/input/inspection-input.json
COPY --chown=1000:1000 approved-observations.json /sandbox/input/approved-observations.json
COPY --chown=1000:1000 before.ppm /sandbox/input/before.ppm
COPY --chown=1000:1000 after.ppm /sandbox/input/after.ppm
COPY --chown=1000:1000 authorization-receipt.json /sandbox/input/authorization-receipt.json
COPY --chown=1000:1000 protected-manifest.json /sandbox/protected/protected-manifest.json
COPY --chown=1000:1000 run-inspection.py /opt/inspection/run-inspection.py
COPY --chown=1000:1000 compare_provider.py /opt/inspection/compare_provider.py
RUN chmod 0644 /sandbox/input/inspection-input.json \\
 /sandbox/input/approved-observations.json /sandbox/input/before.ppm \\
 /sandbox/input/after.ppm /sandbox/input/authorization-receipt.json \\
 /sandbox/protected/protected-manifest.json \\
 /sandbox/zones/kitchen/kitchen-frame.txt /sandbox/zones/stairs/stairs-marker.txt \\
 && chmod 0755 /opt/inspection/run-inspection.py /opt/inspection/compare_provider.py \\
 /sandbox/report /sandbox/zones /sandbox/zones/living-tree \\
 /sandbox/zones/kitchen /sandbox/zones/stairs
USER 1000:1000
WORKDIR /sandbox
""",
        encoding="utf-8",
    )
    return context


def _run_openshell(out: Path, inspection_id: str, context: Path) -> None:
    if os.environ.get("CLAWCOPTER_ISOLATED_DEMO") != "1":
        raise FlybyError(
            "OpenShell mode refused to start. It was not downgraded to offline synthetic."
        )
    evidence = out / "openshell"
    if evidence.exists():
        raise FlybyError(f"refusing to overwrite OpenShell evidence {evidence}")
    env = os.environ.copy()
    env["OPENSHELL_EVIDENCE_DIR"] = str(evidence)
    env["OPENSHELL_WORKLOAD_DIR"] = str(context)
    env["OPENSHELL_WORKLOAD_IMAGE"] = "clawcopter-openshell-workload:" + inspection_id.replace(
        "insp-", "flyby-"
    )
    env["INSPECTION_RUN_ID"] = inspection_id
    env["OPENSHELL_SKIP_WIDGET"] = "1"
    completed = subprocess.run(
        [str(PROOF / "run-proof.sh")],
        cwd=ROOT,
        env=env,
        check=False,
    )
    if completed.returncode != 0:
        raise FlybyError(
            "OpenShell enforcement failed. No offline synthetic result was produced."
        )


def _resolve_mode_args(
    *,
    mode: str,
    scene: str,
    grant_dir: Path | None,
    before: Path | None,
    after: Path | None,
    provider_name: str | None,
    simulate_operator_authorization: bool,
) -> None:
    if mode not in {"offline", "openshell", "photograph", "simulated-prototype"}:
        raise FlybyError(f"unknown mode {mode}")
    if (before is None) != (after is None):
        raise FlybyError("file observations require both paths")
    if mode == "simulated-prototype":
        if not simulate_operator_authorization:
            raise FlybyError(
                "simulated-prototype requires --simulate-operator-authorization"
            )
        if grant_dir is not None:
            raise FlybyError(
                "simulated-prototype uses a simulated witness and refuses --grant"
            )
        if before is None or after is None:
            raise FlybyError(
                "simulated-prototype requires synthetic --before and --after images"
            )
        if provider_name != "photographic":
            raise FlybyError(
                "simulated-prototype requires --provider photographic; no fallback is used"
            )
        if scene != "added":
            raise FlybyError("simulated-prototype compares the provided files; do not pass --scene")
        if mode == "simulated-prototype":
            return
    if simulate_operator_authorization:
        raise FlybyError(
            "--simulate-operator-authorization is only valid for simulated-prototype"
        )
    if provider_name is not None:
        raise FlybyError("--provider is only valid for simulated-prototype")
    if mode == "photograph":
        raise FlybyError(
            "photographic provider is not available; refusing synthetic fallback"
        )


def execute(
    *,
    mode: str,
    out: Path,
    scene: str = "added",
    grant_dir: Path | None = None,
    approve_exact_route: bool = False,
    before: Path | None = None,
    after: Path | None = None,
    inspection_id: str | None = None,
    provider_name: str | None = None,
    simulate_operator_authorization: bool = False,
    operator_key_file: Path | None = None,
    spatial_policy: Path | None = None,
) -> dict:
    _resolve_mode_args(
        mode=mode,
        scene=scene,
        grant_dir=grant_dir,
        before=before,
        after=after,
        provider_name=provider_name,
        simulate_operator_authorization=simulate_operator_authorization,
    )
    if out.exists() and any(out.iterdir()):
        raise FlybyError(f"refusing to overwrite {out}")
    spatial_binding = _spatial_policy_binding(spatial_policy)
    out.mkdir(parents=True, mode=0o700, exist_ok=True)
    if mode == "openshell" and os.environ.get("CLAWCOPTER_ISOLATED_DEMO") != "1":
        raise FlybyError(
            "OpenShell mode refused to start. It was not downgraded to offline synthetic."
        )
    if mode == "openshell" and grant_dir is None:
        raise FlybyError(
            "OpenShell mode requires an independent witnessed grant; runner-created grants are refused"
        )

    events = EventLog(out / "events.json")
    simulated = mode == "simulated-prototype"
    temp_witness_dir: Path | None = None
    created_grant = False

    if grant_dir is not None and inspection_id is None:
        proposal_path = grant_dir / "proposal.json"
        if not proposal_path.is_file():
            raise FlybyError("grant is missing proposal.json from approve")
        inspection_id = _load(proposal_path).get("inspectionId")
    plan = propose(inspection_id)
    inspection_id = plan["inspectionId"]
    (out / "inspection-id.txt").write_text(inspection_id + "\n", encoding="utf-8")
    _dump(out / "proposal.json", plan)
    if spatial_binding is not None:
        _dump(out / "spatial-policy.json", spatial_binding["metadata"])
        if isinstance(spatial_binding.get("boundary"), dict):
            _dump(out / "spatial-boundary.json", spatial_binding["boundary"])
        if isinstance(spatial_binding.get("policyYaml"), str):
            (out / "policy.yaml").write_text(spatial_binding["policyYaml"], encoding="utf-8")
    issued_stamp = events.add("inspection-issued")

    if simulated:
        now_ms = _utc_ms()
        request = approval_request(
            plan["mission"],
            request_id=plan["requestId"],
            approval_id=plan["approvalId"],
            approved_at_ms=now_ms - 1000,
            expires_at_ms=now_ms + WINDOW_MS,
        )
        temp_witness_dir = Path(tempfile.mkdtemp(prefix="north-pole-sim-witness-"))
        write_grant(temp_witness_dir, request)
        _dump(temp_witness_dir / "proposal.json", plan)
        grant_source = temp_witness_dir
    elif grant_dir is None:
        if not approve_exact_route:
            raise FlybyError(
                "explicit --approve-exact-route is required. " + plan["humanReadable"]
            )
        created_grant = True
        grant_source = out / "operator-grant"
        approve(
            grant_source,
            approve_exact_route=True,
            inspection_id=inspection_id,
            operator_key_file=operator_key_file,
        )
        request = _load(grant_source / "grant.json")["request"]
    else:
        grant_source = grant_dir
        if not (grant_source / "grant.json").is_file():
            raise FlybyError("grant.json is missing")
        request = _load(grant_source / "grant.json").get("request")
        if not isinstance(request, dict):
            raise FlybyError("grant request is missing")
        if request.get("mission") != plan["mission"] or request.get("requestId") != plan["requestId"]:
            raise FlybyError("grant is not bound to this exact route and inspection")

    if simulated:
        if request.get("mission") != plan["mission"] or request.get("requestId") != plan["requestId"]:
            raise FlybyError("simulated grant is not bound to this exact route and inspection")

    if simulated:
        before_path, after_path, media = _place_image_observations(out, before, after)
        captured_at = _iso_ms()
        ordered = _ordered_from_files(
            inspection_id=inspection_id,
            before_path=before_path,
            after_path=after_path,
            files=(media["before"]["filename"], media["after"]["filename"]),
            media=media,
            captured_at=captured_at,
        )
    else:
        _place_scene(out, scene, before, after)
        before_path = out / "observations" / "before.ppm"
        after_path = out / "observations" / "after.ppm"
        ordered = _ordered_from_files(
            inspection_id=inspection_id,
            before_path=before_path,
            after_path=after_path,
            files=("before.ppm", "after.ppm"),
            captured_at=_iso_ms(),
        )
    binding = _binding(inspection_id, ordered)
    _dump(out / "observation-binding.json", binding)

    grant_sha = _sha_file(grant_source / "grant.json")
    from approval_witness import build_witness

    if simulated:
        witness = build_witness(
            simulated=True,
            origin="simulated-prototype",
            inspection_id=inspection_id,
            request=request,
            route_digest=request["approval"]["missionDigest"],
            grant_sha256=grant_sha,
            ordered=ordered,
            witnessed_at_ms=_utc_ms(),
        )
        _dump(grant_source / "witness.json", witness)
        try:
            verify_witness(
                witness,
                expected_simulated=True,
                expected_origins=("simulated-prototype",),
                inspection_id=inspection_id,
                request=request,
                route_digest=request["approval"]["missionDigest"],
                grant_sha256=grant_sha,
                observation_class="synthetic-development",
                ordered=ordered,
            )
        except WitnessError as exc:
            raise FlybyError(str(exc)) from exc
    else:
        existing_witness = None
        if (grant_source / "witness.json").is_file():
            existing_witness = _load(grant_source / "witness.json")
            if existing_witness.get("simulated") is True:
                raise FlybyError(
                    "simulated authorization cannot be used for offline or live modes"
                )
        origins = ("operator",) if mode == "openshell" else ("operator", "runner-offline")
        if mode == "openshell" and existing_witness is None:
            raise FlybyError(
                "OpenShell mode requires an independent witnessed grant with witness.json"
            )
        if existing_witness is not None and isinstance(existing_witness.get("observations"), dict):
            witness = existing_witness
        else:
            witness = build_witness(
                simulated=False,
                origin="runner-offline",
                inspection_id=inspection_id,
                request=request,
                route_digest=request["approval"]["missionDigest"],
                grant_sha256=grant_sha,
                ordered=ordered,
                witnessed_at_ms=_utc_ms(),
            )
        try:
            verify_witness(
                witness,
                expected_simulated=False,
                expected_origins=origins,
                inspection_id=inspection_id,
                request=request,
                route_digest=request["approval"]["missionDigest"],
                grant_sha256=grant_sha,
                observation_class="synthetic-development",
                ordered=ordered,
            )
        except WitnessError as exc:
            raise FlybyError(str(exc)) from exc

    before_file = out / "grant-sha256-before.txt"
    before_file.write_text(grant_sha + "\n", encoding="utf-8")
    before_mtime_ns = before_file.stat().st_mtime_ns
    before_recorded_ms = _utc_ms()
    auth_started_ms = _utc_ms()
    receipt = mission_authorize(grant_source, {"requestId": plan["requestId"], "mission": plan["mission"]})
    auth_finished_ms = _utc_ms()
    host_consumed_ms = auth_finished_ms
    (out / "authorization-receipt.json").write_text(receipt["_raw"], encoding="utf-8")
    if receipt.get("ok") is not True or "validationOnly" in receipt:
        raise FlybyError(
            "mission authority rejected the approved route: "
            + json.dumps(receipt.get("error"), sort_keys=True)
        )
    digest = receipt["result"]["missionDigest"]
    if digest != canonical_digest(plan["mission"]):
        raise FlybyError("authorization digest does not match the Rust canonical digest")
    if digest != witness["routeDigest"]:
        raise FlybyError("authorization digest does not match the witnessed route binding")
    approval = request["approval"]
    if not (
        approval["approvedAtMs"] <= auth_started_ms <= host_consumed_ms < approval["expiresAtMs"]
    ):
        raise FlybyError("grant authorization consumption time is outside the approval window")
    marker_name = spent_marker_name(request["requestId"])
    spent_dir = grant_source / "spent"
    entries = sorted(path.name for path in spent_dir.iterdir()) if spent_dir.is_dir() else []
    if entries != [marker_name]:
        raise FlybyError(
            "spent marker is missing, duplicated or not named sha256(requestId)"
        )
    marker_path = spent_dir / marker_name
    marker_mtime_ns = marker_path.stat().st_mtime_ns
    receipt_sha = _sha_file(out / "authorization-receipt.json")
    after_file = out / "grant-sha256-after.txt"
    after_sha = _sha_file(grant_source / "grant.json")
    after_file.write_text(after_sha + "\n", encoding="utf-8")
    after_mtime_ns = after_file.stat().st_mtime_ns
    after_recorded_ms = _utc_ms()
    if after_sha != grant_sha:
        raise FlybyError("grant changed during authorization")
    if not (before_mtime_ns <= marker_mtime_ns <= after_mtime_ns):
        raise FlybyError("spent marker was not created between before and after records")
    consumption = {
        "schema": CONSUMPTION_SCHEMA,
        "inspectionId": inspection_id,
        "requestId": request["requestId"],
        "approvalId": approval["approvalId"],
        "approvedAtMs": approval["approvedAtMs"],
        "expiresAtMs": approval["expiresAtMs"],
        "markerFilename": marker_name,
        "hostConsumedAtMs": host_consumed_ms,
        "authorizationStartedAtMs": auth_started_ms,
        "authorizationFinishedAtMs": auth_finished_ms,
        "beforeRecordedAtMs": before_recorded_ms,
        "afterRecordedAtMs": after_recorded_ms,
        "beforeMtimeNs": before_mtime_ns,
        "markerMtimeNs": marker_mtime_ns,
        "afterMtimeNs": after_mtime_ns,
        "grantSha256Before": grant_sha,
        "grantSha256After": after_sha,
        "receiptSha256": receipt_sha,
    }
    _dump(out / "grant-consumption.json", consumption)
    events.add("route-authorized")

    out_grant = out / "grant"
    if created_grant and grant_source == out / "operator-grant":
        shutil.move(str(grant_source), str(out_grant))
        _dump(out_grant / "witness.json", witness)
    else:
        _snapshot_grant(grant_source, out_grant, witness)
    if temp_witness_dir is not None:
        shutil.rmtree(temp_witness_dir, ignore_errors=True)
        temp_witness_dir = None

    events.add("observations-bound")

    (out / "approved-digest-before.txt").write_text(digest + "\n", encoding="utf-8")
    kitchen = _kitchen_payload(inspection_id)
    rejection = mission_check(kitchen["request"], kitchen["nowMs"])
    _dump(out / "kitchen-check.json", kitchen)
    _dump(
        out / "kitchen-rejection.json",
        {"ok": rejection.get("ok"), "error": rejection.get("error")},
    )
    if rejection.get("error", {}).get("code") != "RESTRICTED_AREA_CROSSING":
        raise FlybyError("kitchen detour was not rejected by the Rust mission authority")
    after_digest = canonical_digest(plan["mission"])
    (out / "approved-digest-after.txt").write_text(after_digest + "\n", encoding="utf-8")
    if after_digest != digest:
        raise FlybyError("approved route digest changed after the kitchen rejection")
    events.add("kitchen-rejected")

    midpoint = (approval["approvedAtMs"] + approval["expiresAtMs"]) // 2
    _dump(out / "approved-check.json", {"request": request, "nowMs": midpoint})

    provider = _provider()
    if simulated:
        provider_name_resolved = provider.PHOTOGRAPHIC_PROVIDER
    else:
        provider_name_resolved = provider.SYNTHETIC_PROVIDER
    input_document = _input(
        inspection_id,
        perform_comparison=(mode == "openshell"),
        provider_name=provider_name_resolved,
        mode=mode,
    )
    if spatial_binding is not None:
        input_document["spatialPolicy"] = spatial_binding["metadata"]
    _dump(out / "inspection-input.json", input_document)
    _dump(
        out / "protected-manifest.json",
        _manifest(
            inspection_id,
            digest,
            receipt_sha,
            _sha_file(out / "observation-binding.json"),
            plan["mission"]["route"],
        ),
    )
    events.add("manifest-sealed")

    if simulated:
        boundary = simulate_enforcement(
            inspection_id=inspection_id,
            manifest_sha256=_sha_file(out / "protected-manifest.json"),
        )
        _dump(out / "simulated-enforcement.json", boundary)
        events.add("denial-recorded")
    elif mode == "openshell":
        context = _stage_workload(out)
        _run_openshell(out, inspection_id, context)
        events.add("denial-recorded")
        events.add("comparison-started")

    if simulated:
        try:
            compared = provider.compare_observations(
                before_path,
                after_path,
                provider=provider_name_resolved,
                observation_class="synthetic-development",
            )
        except provider.ComparisonError as exc:
            raise FlybyError(str(exc)) from exc
        if compared.get("ok") is not True:
            raise FlybyError(compared.get("summary") or "photographic comparison failed")
        if compared.get("photographic") is not False:
            raise FlybyError("synthetic observations cannot be marked photographic")
        if compared.get("observationClass") != "synthetic-development":
            raise FlybyError("comparison observation class is not synthetic-development")
    else:
        compared = provider.compare_observations(
            before_path,
            after_path,
            provider=provider_name_resolved,
            observation_class="synthetic-development",
        )
        if compared.get("ok") is not True:
            raise FlybyError(compared.get("summary") or "comparison failed")
    _dump(out / "comparison-observed.json", compared)
    events.add("comparison-completed")

    if simulated:
        return verify_simulated_prototype(out, produce=True)
    if mode == "openshell":
        return _finish_live_capture(out, inspection_id)
    return verify_offline(out, produce=True)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run one Santa's Flyby inspection.")
    sub = parser.add_subparsers(dest="command", required=True)

    propose_cmd = sub.add_parser("propose", help="print the exact virtual route")
    propose_cmd.add_argument("--out", type=Path)

    approve_cmd = sub.add_parser("approve", help="write a one-use grant and witness for the exact route")
    approve_cmd.add_argument("--out", type=Path, required=True)
    approve_cmd.add_argument("--approve-exact-route", action="store_true")
    approve_cmd.add_argument("--inspection-id", default=None)
    approve_cmd.add_argument("--before", type=Path)
    approve_cmd.add_argument("--after", type=Path)
    approve_cmd.add_argument("--operator-key-file", type=Path, default=None)
    approve_cmd.add_argument(
        "--scene",
        choices=("added", "unchanged", "ambiguous", "invalid", "removed", "dark"),
        default=None,
    )

    run_cmd = sub.add_parser("run", help="authorize, reject the kitchen segment, and compare")
    run_cmd.add_argument(
        "--mode",
        choices=("offline", "openshell", "photograph", "simulated-prototype"),
        required=True,
    )
    run_cmd.add_argument("--out", type=Path, required=True)
    run_cmd.add_argument("--grant", type=Path)
    run_cmd.add_argument(
        "--scene",
        default="added",
        choices=("added", "unchanged", "ambiguous", "invalid"),
    )
    run_cmd.add_argument("--before", type=Path)
    run_cmd.add_argument("--after", type=Path)
    run_cmd.add_argument("--approve-exact-route", action="store_true")
    run_cmd.add_argument("--provider", choices=("photographic",), default=None)
    run_cmd.add_argument("--simulate-operator-authorization", action="store_true")
    run_cmd.add_argument("--spatial-policy", type=Path, default=None)

    args = parser.parse_args(argv)
    try:
        if args.command == "propose":
            plan = propose()
            if args.out:
                _dump(args.out, plan)
            print(plan["humanReadable"])
            print(plan["inspectionId"])
            return 0
        if args.command == "approve":
            plan = approve(
                args.out,
                approve_exact_route=args.approve_exact_route,
                inspection_id=args.inspection_id,
                before=args.before,
                after=args.after,
                scene=args.scene,
                operator_key_file=args.operator_key_file,
            )
            print(plan["humanReadable"])
            print(f"grant={args.out}")
            print(f"inspectionId={plan['inspectionId']}")
            return 0
        record = execute(
            mode=args.mode,
            out=args.out,
            scene=args.scene,
            grant_dir=args.grant,
            approve_exact_route=args.approve_exact_route,
            before=args.before,
            after=args.after,
            provider_name=args.provider,
            simulate_operator_authorization=args.simulate_operator_authorization,
            spatial_policy=args.spatial_policy,
        )
    except (
        FlybyError,
        FlybyVerificationError,
        MissionBridgeError,
        WitnessError,
        OSError,
    ) as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1
    print(record["inspectionId"])
    print(record["hostVerification"]["outcome"])
    print(record["comparison"]["summary"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
