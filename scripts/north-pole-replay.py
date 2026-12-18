#!/usr/bin/env python3
"""Offline replay for the North Pole synthetic inspection prototype.

This helper runs the local producer, verifies the saved simulated bundle, and
proves that small mutations of a temporary copy are rejected. It never claims
live enforcement, photographic acceptance, or authentic host verification.
"""

from __future__ import annotations

import argparse
import base64
import binascii
import contextlib
import copy
import hashlib
import importlib.util
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]

SIMULATION_LABEL = "SIMULATION VERIFIED · NOT LIVE ENFORCEMENT"
ENFORCEMENT_LABEL = "SIMULATED ENFORCEMENT · NOT OPENSHELL"
DENIAL_LABEL = "SIMULATED EACCES (13) · NOT OPENSHELL"
DEFAULT_PROVIDER_ENDPOINT = "http://127.0.0.1:11434"
DEFAULT_PROVIDER_MODEL = "qwen3.5:9b"
EXPECTED_VERIFIER = "docs/openshell-proof/flyby_verify.py"
EXPECTED_INSPECTOR = "offline-synthetic-harness"
EXPECTED_ENFORCER = "offline-simulation"
EXPECTED_INTEGRITY = "simulated-unchanged"

SHA_RE = re.compile(r"^[0-9a-f]{64}$")
ID_RE = re.compile(r"^insp-[a-z0-9-]{8,80}$")
MAX_JSON_BYTES = 32 * 1024 * 1024
MAX_IMAGE_BYTES = 16 * 1024 * 1024
FINDING_STATUSES = {"finding", "no-change", "abstention", "uncertain"}
COMPARISON_VERDICTS = {
    "changed",
    "unchanged",
    "insufficient_evidence",
    "invalid_observation",
}
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".ppm"}
WIDGET_IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp"}
PRODUCER_RELATIVE = Path("docs/openshell-proof/run-flyby.sh")
FIXTURE_RELATIVE = Path("vision/fixtures/simulated")
FIXTURE_MANIFEST_RELATIVE = FIXTURE_RELATIVE / "manifest.json"
CORE_FILES = {
    "inspection-evidence.json",
    "inspection-widget.json",
    "inspection-verification.json",
}
PROTECTED_MANIFEST_OPERATION = "compare-approved-observations-and-write-report"
PROTECTED_TARGET = "/sandbox/protected/protected-manifest.json"
EXPECTED_POLICY_ID = "santas-flyby-dining-table-to-bay-window-tree-v1"
WITNESS_TAMPER_KEY = b"north-pole-replay-witness-tamper-key-0123456789"

_PURE_HELPERS: tuple | None = None
_SPATIAL_COMPILERS: dict[str, object] = {}
_FLYBY_VERIFIERS: dict[str, object] = {}


def _pure_helpers():
    """Load the pure, side-effect-free verifier helpers from docs/openshell-proof."""
    global _PURE_HELPERS
    if _PURE_HELPERS is None:
        base = Path(__file__).resolve().parents[1] / "docs" / "openshell-proof"

        def load(name: str):
            path = base / f"{name}.py"
            if not path.is_file():
                raise ReplayVerificationError(f"verifier helper is missing: {path}")
            spec = importlib.util.spec_from_file_location(f"_north_pole_{name}", path)
            if spec is None or spec.loader is None:
                raise ReplayVerificationError(f"verifier helper cannot be loaded: {name}")
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            return module

        approval = load("approval_witness")
        simulated = load("simulated_enforcement")
        _PURE_HELPERS = (approval, simulated)
    return _PURE_HELPERS


def _spatial_compiler(root: Path = ROOT):
    base = Path(root).resolve()
    key = str(base)
    compiled = _SPATIAL_COMPILERS.get(key)
    if compiled is not None:
        return compiled
    path = base / "docs" / "openshell-proof" / "compile_spatial_policy.py"
    if not path.is_file():
        raise ReplayVerificationError(f"spatial policy compiler is missing: {path}")
    spec = importlib.util.spec_from_file_location("_north_pole_spatial_compiler", path)
    if spec is None or spec.loader is None:
        raise ReplayVerificationError("spatial policy compiler cannot be loaded")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    _SPATIAL_COMPILERS[key] = module
    return module


def _flyby_verifier(root: Path = ROOT):
    base = Path(root).resolve()
    key = str(base)
    cached = _FLYBY_VERIFIERS.get(key)
    if cached is not None:
        return cached
    path = base / "docs" / "openshell-proof" / "flyby_verify.py"
    if not path.is_file():
        raise ReplayVerificationError(f"flyby verifier is missing: {path}")
    directory = str(path.parent)
    added = directory not in sys.path
    if added:
        sys.path.insert(0, directory)
    try:
        spec = importlib.util.spec_from_file_location(
            "_north_pole_flyby_verify", path
        )
        if spec is None or spec.loader is None:
            raise ReplayVerificationError("flyby verifier cannot be loaded")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        if added:
            sys.path.remove(directory)
    _FLYBY_VERIFIERS[key] = module
    return module


def verify_spatial_policy(root: Path | str | None = None) -> dict:
    """Compile the synthetic mission map and verify the committed OpenShell policy."""
    repo = Path(root).resolve() if root is not None else ROOT
    compiler = _spatial_compiler(repo)
    map_path = repo / "mission" / "maps" / "synthetic-holly-house-v1.json"
    policy_path = repo / "docs" / "openshell-proof" / "policy.yaml"
    if not map_path.is_file():
        raise ReplayVerificationError(f"synthetic mission map is missing: {map_path}")
    if not policy_path.is_file():
        raise ReplayVerificationError(f"compiled OpenShell policy is missing: {policy_path}")
    try:
        metadata = compiler.compile_spatial_policy(map_path)
    except compiler.SpatialPolicyError as exc:
        raise ReplayVerificationError(f"spatial boundary compilation failed: {exc}") from exc
    compiled_text = metadata.get("policyYaml")
    if not isinstance(compiled_text, str):
        raise ReplayVerificationError("compiled spatial policy YAML is missing")
    committed = policy_path.read_bytes()
    if compiled_text.encode("utf-8") != committed:
        raise ReplayVerificationError(
            "docs/openshell-proof/policy.yaml does not byte-match the compiled spatial boundary"
        )
    try:
        document, _ = compiler._as_policy_dict(compiled_text)
        compiler.validate_compiled_policy(
            compiled_text,
            required_allowed_zones=metadata["allowedZones"],
            required_denied_zones=metadata["deniedZones"],
        )
    except compiler.SpatialPolicyError as exc:
        raise ReplayVerificationError(f"compiled OpenShell policy is invalid: {exc}") from exc
    filesystem = document.get("filesystem_policy")
    if not isinstance(filesystem, dict):
        raise ReplayVerificationError("compiled OpenShell policy filesystem_policy is missing")
    read_only = filesystem.get("read_only")
    read_write = filesystem.get("read_write")
    if not isinstance(read_only, list) or not isinstance(read_write, list):
        raise ReplayVerificationError("compiled OpenShell policy filesystem lists are missing")
    paths = [path for path in read_only + read_write if isinstance(path, str)]
    for forbidden in ("/", "/sandbox", "/sandbox/zones"):
        if forbidden in paths:
            raise ReplayVerificationError(
                f"compiled OpenShell policy exposes blanket path {forbidden!r}"
            )
    denied = set(metadata["deniedZones"])
    allowed = set(metadata["allowedZones"])
    if "kitchen" not in denied or "stairs" not in denied:
        raise ReplayVerificationError(
            "compiled OpenShell policy must omit kitchen and stairs zones"
        )
    if allowed & {"kitchen", "stairs"}:
        raise ReplayVerificationError("compiled OpenShell policy approved a forbidden zone")
    for name in ("kitchen", "stairs"):
        zone_path = f"/sandbox/zones/{name}"
        for candidate in paths:
            normalized = candidate.rstrip("/") or "/"
            if (
                normalized == zone_path
                or normalized.startswith(zone_path + "/")
                or normalized in ("/", "/sandbox", "/sandbox/zones")
            ):
                raise ReplayVerificationError(
                    f"compiled OpenShell policy exposes restricted zone {zone_path!r}"
                )
    if document.get("network_policies") != {}:
        raise ReplayVerificationError(
            "compiled OpenShell policy network_policies must be an explicit empty map"
        )
    return {
        "policyPath": "docs/openshell-proof/policy.yaml",
        "spatialBoundarySha256": metadata["spatialBoundarySha256"],
        "compiledPolicySha256": metadata["compiledPolicySha256"],
        "allowedZones": list(metadata["allowedZones"]),
        "deniedZones": list(metadata["deniedZones"]),
        "networkPolicy": "deny-all",
        "byteMatch": True,
    }


class ReplayError(Exception):
    """The replay workflow could not complete."""


class ReplayVerificationError(ReplayError):
    """A saved or generated bundle failed closed verification."""


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ReplayVerificationError(message)


def _is_nonempty_string(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _require_sha(value: object, where: str) -> str:
    _require(
        isinstance(value, str) and SHA_RE.fullmatch(value) is not None,
        f"{where} is missing or not a lowercase SHA-256",
    )
    return value


def _require_bool(value: object, expected: bool, where: str) -> None:
    _require(
        isinstance(value, bool) and value is expected,
        f"{where} must be {str(expected).lower()}",
    )


def _require_int(value: object, where: str) -> int:
    _require(type(value) is int, f"{where} must be an integer")
    return value


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    size = 0
    try:
        with path.open("rb") as handle:
            for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                size += len(chunk)
                if size > MAX_IMAGE_BYTES:
                    raise ReplayVerificationError(
                        f"evidence file is too large: {path.name}"
                    )
                digest.update(chunk)
    except OSError as exc:
        raise ReplayVerificationError(
            f"missing or unreadable evidence file: {path.name}"
        ) from exc
    if size == 0:
        raise ReplayVerificationError(f"empty evidence file: {path.name}")
    return digest.hexdigest()


def _resolve_inside(root: Path, path: Path, label: str) -> Path:
    root = root.resolve()
    try:
        resolved = path.resolve()
    except OSError as exc:
        raise ReplayVerificationError(f"cannot resolve {label}: {exc}") from exc
    if not resolved.is_relative_to(root):
        raise ReplayVerificationError(f"{label} escapes the bundle directory")
    return resolved


def _load_json(path: Path, label: str, *, root: Path | None = None) -> object:
    if root is not None:
        resolved = _resolve_inside(root, path, label)
    else:
        resolved = path.resolve()
    if not resolved.is_file():
        raise ReplayVerificationError(f"missing evidence file: {label}")
    try:
        size = resolved.stat().st_size
    except OSError as exc:
        raise ReplayVerificationError(f"cannot read {label}: {exc}") from exc
    if size == 0:
        raise ReplayVerificationError(f"empty evidence file: {label}")
    if size > MAX_JSON_BYTES:
        raise ReplayVerificationError(f"{label} is larger than the JSON limit")
    try:
        text = resolved.read_text(encoding="utf-8")
        document = json.loads(text)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ReplayVerificationError(f"invalid JSON in {label}: {exc}") from exc
    if not isinstance(document, dict):
        raise ReplayVerificationError(f"{label} must contain a JSON object")
    return document


def _dump_json(path: Path, document: dict) -> None:
    path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")


def ordered_observation_digest(
    inspection_id: str,
    observation_class: str,
    observations: list[dict],
) -> str:
    """Compute the contract's canonical ordered-observation SHA-256."""
    if (
        not _is_nonempty_string(inspection_id)
        or not _is_nonempty_string(observation_class)
        or not isinstance(observations, list)
        or len(observations) != 2
    ):
        raise ReplayVerificationError("cannot compute ordered observation digest")
    roles = [
        item.get("role") if isinstance(item, dict) else None
        for item in observations
    ]
    if roles != ["before", "after"]:
        raise ReplayVerificationError(
            "observations must be ordered before then after"
        )
    if any(ch in inspection_id + observation_class for ch in "\r\n"):
        raise ReplayVerificationError("ordered digest fields contain line breaks")
    lines = [
        "clawcopter.ordered-observations.v1",
        inspection_id,
        observation_class,
    ]
    for item in observations:
        item_id = item.get("id")
        item_sha = item.get("sha256")
        _require(
            _is_nonempty_string(item_id),
            "observation id is missing",
        )
        _require("\r" not in item_id and "\n" not in item_id, "observation id contains a line break")
        _require_sha(item_sha, "observation sha256")
        lines.extend([item["role"], item_id, item_sha])
    payload = "\n".join(lines) + "\n"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _validate_png(path: Path, label: str) -> None:
    try:
        with path.open("rb") as handle:
            header = handle.read(len(PNG_SIGNATURE))
    except OSError as exc:
        raise ReplayError(f"cannot read {label}: {exc}") from exc
    if header != PNG_SIGNATURE:
        raise ReplayError(f"{label} is not a PNG image: {path}")


def _checked_synthetic_png(
    root: Path, fixture_dir: Path, path: Path, expected_sha: str | None, label: str
) -> Path:
    if path.is_symlink():
        raise ReplayError(f"{label} must not be a symlink: {path}")
    checked = _resolve_inside(fixture_dir, path, label)
    if not checked.is_file():
        raise ReplayError(f"{label} is missing: {path}")
    try:
        size = checked.stat().st_size
    except OSError as exc:
        raise ReplayError(f"cannot inspect {label} {path}: {exc}") from exc
    if size == 0 or size > MAX_IMAGE_BYTES:
        raise ReplayError(f"{label} has an invalid size: {path}")
    _validate_png(checked, label)
    if expected_sha is not None:
        actual = _sha256_file(checked)
        if actual != expected_sha:
            raise ReplayError(f"{label} SHA-256 does not match the synthetic manifest")
    return checked


def discover_synthetic_images(root: Path) -> tuple[Path, Path]:
    raw_fixture_dir = root / FIXTURE_RELATIVE
    fixture_dir = raw_fixture_dir.resolve()
    manifest_path = root / FIXTURE_MANIFEST_RELATIVE
    for component in (
        root / "vision",
        root / "vision" / "fixtures",
        raw_fixture_dir,
        manifest_path,
    ):
        if component.is_symlink():
            raise ReplayError(
                f"synthetic fixture path must not use symlinks: {component}"
            )
    if not fixture_dir.is_dir():
        raise ReplayError(f"synthetic fixture directory is missing: {fixture_dir}")
    manifest = _load_json(manifest_path, "synthetic fixture manifest", root=root)
    _require(
        manifest.get("synthetic") is True,
        "synthetic fixture manifest must be marked synthetic:true",
    )
    _require(
        manifest.get("photographicAcceptance") is False,
        "synthetic fixture manifest cannot claim photographic acceptance",
    )
    pairs = manifest.get("pairs")
    _require(
        isinstance(pairs, list) and pairs,
        "synthetic fixture manifest has no pairs",
    )
    pair = next(
        (
            item
            for item in pairs
            if isinstance(item, dict) and item.get("label") == "changed-arrangement"
        ),
        None,
    )
    if pair is None:
        pair = next(
            (
                item
                for item in pairs
                if isinstance(item, dict) and item.get("id") == "pair-01"
            ),
            pairs[0] if len(pairs) == 1 else None,
        )
    _require(
        isinstance(pair, dict),
        "synthetic fixture manifest does not identify one changed pair",
    )
    observations = pair.get("observations")
    _require(
        isinstance(observations, list)
        and len(observations) == 2
        and [item.get("role") if isinstance(item, dict) else None for item in observations]
        == ["before", "after"],
        "synthetic fixture manifest pair does not carry ordered before/after observations",
    )
    resolved: list[Path] = []
    for item in observations:
        _require(isinstance(item, dict), "synthetic fixture observation is malformed")
        raw = item.get("path")
        _require(
            _is_nonempty_string(raw) and not Path(raw).is_absolute(),
            "synthetic fixture observation path is invalid",
        )
        raw_parts = Path(raw).parts
        _require(
            bool(raw_parts)
            and all(part not in {".", "..", ""} for part in raw_parts)
            and "\\" not in raw,
            "synthetic fixture observation path must stay inside the simulated fixture directory",
        )
        _require(
            Path(raw).suffix.lower() == ".png",
            "synthetic fixture observation must be a PNG",
        )
        candidate = fixture_dir / raw
        if candidate.is_symlink():
            raise ReplayError(
                f"synthetic observation path must not use symlinks: {candidate}"
            )
        probe = candidate
        while probe != fixture_dir:
            if probe.is_symlink():
                raise ReplayError(
                    f"synthetic observation path must not use symlinks: {probe}"
                )
            if not probe.is_relative_to(fixture_dir):
                raise ReplayError(
                    "synthetic fixture observation path escapes the simulated fixture directory"
                )
            probe = probe.parent
        checked = _checked_synthetic_png(
            root,
            fixture_dir,
            candidate,
            _require_sha(
                item.get("sha256"), f"synthetic fixture {item.get('role')} sha256"
            ),
            f"synthetic {item.get('role')} observation",
        )
        resolved.append(checked)
    return resolved[0], resolved[1]


def resolve_provider_config(env: dict[str, str]) -> dict:
    endpoint_key = "CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT"
    model_key = "CLAWCOPTER_PHOTOGRAPHIC_MODEL"
    endpoint = env.get(endpoint_key, DEFAULT_PROVIDER_ENDPOINT)
    model = env.get(model_key, DEFAULT_PROVIDER_MODEL)
    if not _is_nonempty_string(endpoint):
        raise ReplayError(f"{endpoint_key} must not be empty")
    if not _is_nonempty_string(model):
        raise ReplayError(f"{model_key} must not be empty")
    endpoint = endpoint.strip()
    model = model.strip()
    if len(model) > 256 or any(ord(char) < 32 or char.isspace() for char in model):
        raise ReplayError(f"{model_key} is malformed")

    parts = urlsplit(endpoint)
    if parts.scheme != "http":
        raise ReplayError(
            "photographic provider endpoint must be a local loopback http URL; "
            "paid, cloud and remote services are refused"
        )
    if parts.username is not None or parts.password is not None:
        raise ReplayError("photographic provider endpoint must not contain credentials")
    if parts.query or parts.fragment:
        raise ReplayError("photographic provider endpoint must not contain query or fragment")
    host = parts.hostname
    if not host or host.lower() not in {"127.0.0.1", "localhost", "::1"}:
        raise ReplayError(
            "photographic provider endpoint must be loopback "
            "(127.0.0.1, localhost or ::1); paid, cloud and remote services are refused"
        )
    try:
        port = parts.port or 80
    except ValueError as exc:
        raise ReplayError("photographic provider endpoint has an invalid port") from exc
    return {
        "endpoint": endpoint.rstrip("/") or endpoint,
        "host": host,
        "port": port,
        "model": model,
    }


def check_provider_reachable(config: dict, timeout: float = 2.0) -> None:
    """Preflight only the local listening endpoint; no inference is sent here."""
    try:
        with socket.create_connection((config["host"], config["port"]), timeout=timeout):
            return
    except OSError as exc:
        raise ReplayError(
            "local photographic provider is unavailable at "
            f"{config['endpoint']}: {exc}"
        ) from exc


def _env_path(env: dict[str, str], key: str, root: Path) -> Path | None:
    value = env.get(key)
    if not value:
        return None
    path = Path(value).expanduser()
    if not path.is_absolute():
        path = root / path
    return path


def ensure_mission_tools(root: Path, env: dict[str, str]) -> dict:
    """Build the two Rust mission binaries when either is missing."""
    root = root.resolve()
    cargo_target = env.get("CARGO_TARGET_DIR")
    if cargo_target:
        target = Path(cargo_target).expanduser()
        if not target.is_absolute():
            target = root / target
    else:
        target = root / "mission" / "target"

    check_override = _env_path(env, "MISSION_CHECK_BIN", root)
    authorize_override = _env_path(env, "MISSION_AUTHORIZE_BIN", root)
    check_bin = check_override or (target / "debug" / "mission-check")
    authorize_bin = authorize_override or (target / "debug" / "mission-authorize")

    def usable(path: Path) -> bool:
        return path.is_file() and os.access(path, os.X_OK)

    if check_override is not None and not usable(check_override):
        raise ReplayError(
            f"MISSION_CHECK_BIN does not point to an executable file: {check_override}"
        )
    if authorize_override is not None and not usable(authorize_override):
        raise ReplayError(
            "MISSION_AUTHORIZE_BIN does not point to an executable file: "
            f"{authorize_override}"
        )

    if usable(check_bin) and usable(authorize_bin):
        return {
            "built": False,
            "check": str(check_bin),
            "authorize": str(authorize_bin),
        }

    cargo = shutil.which("cargo", path=env.get("PATH"))
    if cargo is None:
        raise ReplayError("cargo is required to build the local Rust mission tools")
    build_env = dict(env)
    try:
        completed = subprocess.run(
            [
                cargo,
                "build",
                "--manifest-path",
                "mission/Cargo.toml",
                "--locked",
                "--bin",
                "mission-check",
                "--bin",
                "mission-authorize",
            ],
            cwd=root,
            env=build_env,
            capture_output=True,
            text=True,
            timeout=600,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise ReplayError(f"could not build Rust mission tools: {exc}") from exc
    if completed.returncode != 0:
        detail = (completed.stderr or completed.stdout or "").strip()
        raise ReplayError(
            f"Rust mission tool build failed (exit {completed.returncode}): "
            + detail[-4000:]
        )
    if not usable(check_bin) or not usable(authorize_bin):
        raise ReplayError(
            "Rust build completed but mission-check/mission-authorize were not found at "
            f"{check_bin} and {authorize_bin}"
        )
    return {
        "built": True,
        "check": str(check_bin),
        "authorize": str(authorize_bin),
    }


def resolve_fresh_out(root: Path, requested: Path | None) -> Path:
    if requested is not None:
        raw = requested.expanduser()
        if raw.is_symlink():
            raise ReplayError(f"refusing to use a symlinked output path: {raw}")
        path = raw.resolve()
        if path.exists():
            if path.is_symlink() or not path.is_dir():
                raise ReplayError(f"output path is not a directory: {path}")
            if any(path.iterdir()):
                raise ReplayError(f"refusing to overwrite non-empty output directory: {path}")
        return path

    base = root / "private" / "north-pole-prep" / "replay-runs"
    base.mkdir(parents=True, exist_ok=True, mode=0o700)
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    for attempt in range(100):
        candidate = base / f"{stamp}-{os.getpid()}-{attempt}"
        try:
            candidate.mkdir(mode=0o700)
            return candidate
        except FileExistsError:
            continue
    raise ReplayError(f"could not allocate a fresh replay directory under {base}")


def run_producer(
    root: Path,
    out: Path,
    before: Path,
    after: Path,
    env: dict[str, str],
) -> None:
    producer = root / PRODUCER_RELATIVE
    if not producer.is_file():
        raise ReplayError(f"simulated prototype producer is missing: {producer}")
    if not os.access(producer, os.X_OK):
        raise ReplayError(f"simulated prototype producer is not executable: {producer}")
    command = [
        str(producer),
        "run",
        "--mode",
        "simulated-prototype",
        "--out",
        str(out),
        "--before",
        str(before),
        "--after",
        str(after),
        "--provider",
        "photographic",
        "--simulate-operator-authorization",
    ]
    try:
        completed = subprocess.run(
            command,
            cwd=root,
            env=env,
            capture_output=True,
            text=True,
            timeout=600,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise ReplayError(f"could not run simulated prototype producer: {exc}") from exc
    if completed.returncode != 0:
        detail = (completed.stderr or completed.stdout or "").strip()
        if len(detail) > 8000:
            detail = detail[-8000:]
        raise ReplayError(
            f"simulated prototype producer failed (exit {completed.returncode}); "
            f"no fixture fallback was used. Partial output may remain at {out}. "
            + (f"Producer output: {detail}" if detail else "")
        )


def _validate_route_and_kitchen(record: dict) -> tuple[str, dict]:
    route = record.get("approvedRoute")
    _require(isinstance(route, dict), "approvedRoute is missing")
    route_digest = _require_sha(route.get("digest"), "approvedRoute.digest")
    _require(
        _is_nonempty_string(route.get("mapId"))
        and route.get("mapId") == "synthetic-holly-house-v1",
        "approvedRoute.mapId is not the synthetic house map",
    )
    waypoints = route.get("waypoints")
    _require(
        isinstance(waypoints, list) and len(waypoints) >= 2,
        "approvedRoute.waypoints are missing",
    )
    for index, point in enumerate(waypoints):
        _require(
            isinstance(point, dict)
            and type(point.get("x")) is int
            and type(point.get("y")) is int,
            f"approvedRoute waypoint {index} is malformed",
        )
    _require(
        _is_nonempty_string(route.get("humanReadable")),
        "approvedRoute.humanReadable is missing",
    )
    _require(
        record.get("approvedRouteDigestBeforeRejection") == route_digest,
        "approved route digest before rejection does not match the route",
    )
    _require(
        record.get("approvedRouteDigestAfterRejection") == route_digest,
        "approved route digest after rejection does not match the route",
    )
    kitchen = record.get("kitchenDetour")
    _require(isinstance(kitchen, dict), "kitchenDetour is missing")
    _require(kitchen.get("decision") == "rejected", "kitchen detour was not rejected")
    _require(
        kitchen.get("authority") == "mission-engine",
        "kitchen rejection is not attributed to the Rust mission engine",
    )
    _require(
        kitchen.get("code") == "RESTRICTED_AREA_CROSSING",
        "kitchen rejection is not RESTRICTED_AREA_CROSSING",
    )
    _require(
        _is_nonempty_string(kitchen.get("reason")),
        "kitchen rejection reason is missing",
    )
    segment = kitchen.get("offendingSegment")
    _require(isinstance(segment, dict), "kitchen offendingSegment is missing")
    _require(
        type(segment.get("index")) is int and segment.get("index") >= 1,
        "kitchen offendingSegment.index is invalid",
    )
    _require(
        segment.get("area") == "kitchen" and segment.get("zone") == "restricted",
        "kitchen offendingSegment does not identify the restricted kitchen",
    )
    for endpoint in ("from", "to"):
        point = segment.get(endpoint)
        _require(
            isinstance(point, dict)
            and type(point.get("x")) is int
            and type(point.get("y")) is int,
            f"kitchen offendingSegment.{endpoint} is malformed",
        )
    return route_digest, {
        "index": segment["index"],
        "area": segment["area"],
        "reason": kitchen["reason"],
    }


def _check_ids(artifact: dict, label: str, inspection_id: str) -> None:
    for key in ("runId", "inspectionId", "run_id", "inspection_id"):
        if key in artifact:
            _require(artifact[key] == inspection_id, f"{label} {key} mismatch")


def _validate_authorization(
    record: dict,
    inspection_id: str,
    route_digest: str,
    observations_digest: str,
) -> dict:
    auth = record.get("operatorAuthorization")
    _require(isinstance(auth, dict), "operatorAuthorization is missing")
    _check_ids(auth, "operatorAuthorization", inspection_id)
    _require(_is_nonempty_string(auth.get("approvalId")), "operatorAuthorization.approvalId is missing")
    _require(_is_nonempty_string(auth.get("requestId")), "operatorAuthorization.requestId is missing")
    _require_bool(auth.get("oneUse"), True, "operatorAuthorization.oneUse")
    _require(type(auth.get("approvedAtMs")) is int, "operatorAuthorization.approvedAtMs is missing")
    _require(type(auth.get("expiresAtMs")) is int, "operatorAuthorization.expiresAtMs is missing")
    _require_sha(auth.get("receiptDigest"), "operatorAuthorization.receiptDigest")
    if "simulated" in auth:
        _require_bool(auth.get("simulated"), True, "operatorAuthorization.simulated")
    for field in ("routeDigest", "missionDigest"):
        if field in auth:
            _require(auth[field] == route_digest, f"operatorAuthorization.{field} mismatch")
    for field in ("observationsSha256", "approvedObservationsSha256", "observationsDigest"):
        if field in auth:
            _require(
                auth[field] == observations_digest,
                f"operatorAuthorization.{field} mismatch",
            )
    return {
        "approvalId": auth["approvalId"],
        "requestId": auth["requestId"],
    }


def _validate_observation_records(record: dict, inspection_id: str) -> tuple[list[dict], str]:
    observations = record.get("observations")
    _require(
        isinstance(observations, list) and len(observations) == 2,
        "observations must contain exactly two ordered items",
    )
    roles = []
    ids = set()
    for index, item in enumerate(observations):
        _require(isinstance(item, dict), f"observation {index} is malformed")
        _require(_is_nonempty_string(item.get("id")), f"observation {index} id is missing")
        _require(item["id"] not in ids, f"observation id is duplicated: {item['id']}")
        ids.add(item["id"])
        _require(
            item.get("role") in {"before", "after"},
            f"observation {index} role is invalid",
        )
        roles.append(item["role"])
        _require_sha(item.get("sha256"), f"observation {item['id']} sha256")
        _require(
            item.get("source") == "synthetic-development",
            f"observation {item['id']} is not labelled synthetic-development",
        )
    _require(roles == ["before", "after"], "observations are not ordered before then after")
    digest = ordered_observation_digest(
        inspection_id,
        record.get("observationClass", ""),
        observations,
    )
    _require(
        record.get("approvedObservationsSha256") == digest,
        "approvedObservationsSha256 does not match the ordered observations",
    )
    return observations, digest


def _candidate_observation_path(root: Path, bundle: Path, name: str) -> Path | None:
    if not _is_nonempty_string(name):
        return None
    raw = name.strip()
    basename = Path(raw).name
    candidates: list[Path] = []
    if raw.startswith("/sandbox/input/"):
        candidates.append(bundle / "observations" / basename)
    else:
        candidate = Path(raw)
        if candidate.is_absolute():
            candidates.append(bundle / "observations" / basename)
        else:
            candidates.append(bundle / candidate)
            candidates.append(bundle / "observations" / candidate)
            if basename != raw:
                candidates.append(bundle / "observations" / basename)
    for candidate in candidates:
        try:
            resolved = candidate.resolve()
        except OSError:
            continue
        if not resolved.is_relative_to(root):
            raise ReplayVerificationError("observation path escapes the bundle directory")
        if resolved.is_file():
            return resolved
    return None


def _validate_observation_binding(
    binding: dict,
    root: Path,
    bundle: Path,
    record: dict,
    observations: list[dict],
    observations_digest: str,
) -> list[Path | None]:
    _check_ids(binding, "observation binding", record["inspectionId"])
    _require("inspectionId" in binding, "observation binding inspectionId missing")
    if "observationClass" in binding:
        _require(
            binding.get("observationClass") == "synthetic-development",
            "observation binding class is not synthetic-development",
        )
    ordered = binding.get("ordered")
    _require(
        isinstance(ordered, list) and len(ordered) == 2,
        "observation binding ordered list is missing",
    )
    if "orderedObservationsSha256" in binding:
        _require(
            binding.get("orderedObservationsSha256") == observations_digest,
            "observation binding ordered digest mismatch",
        )
    paths: list[Path | None] = [None, None]
    for index, item in enumerate(ordered):
        _require(isinstance(item, dict), f"observation binding item {index} is malformed")
        expected = observations[index]
        _require(
            item.get("role") == expected["role"],
            f"observation binding role mismatch at {expected['role']}",
        )
        _require(
            item.get("sha256") == expected["sha256"],
            f"observation binding digest mismatch at {expected['role']}",
        )
        _require(
            item.get("id") == expected["id"],
            f"observation binding id mismatch at {expected['role']}",
        )
        _require(
            item.get("source") == "synthetic-development",
            f"observation binding source mismatch at {expected['role']}",
        )
        filename = item.get("filename")
        if filename is not None:
            _require(
                _is_nonempty_string(filename) and Path(filename).name == filename,
                f"observation binding filename is invalid at {expected['role']}",
            )
            if "path" in item:
                _require(
                    item.get("path") == f"/sandbox/input/{filename}",
                    f"observation binding path mismatch at {expected['role']}",
                )
        name = item.get("filename") or item.get("name") or item.get("path")
        if isinstance(name, str):
            paths[index] = _candidate_observation_path(root, bundle, name)
    return paths


def _locate_observation_files(
    bundle: Path,
    root: Path,
    record: dict,
    observations: list[dict],
    observations_digest: str,
) -> list[Path]:
    paths: list[Path | None] = [None, None]
    for candidate_name in ("observation-binding.json", "approved-observations.json"):
        candidate = bundle / candidate_name
        if candidate.is_file():
            binding = _load_json(candidate, candidate_name, root=root)
            bound_paths = _validate_observation_binding(
                binding, root, bundle, record, observations, observations_digest
            )
            for index in range(2):
                if paths[index] is None and bound_paths[index] is not None:
                    paths[index] = bound_paths[index]
            break

    for index, item in enumerate(observations):
        if paths[index] is None:
            name = item.get("filename") or item.get("name") or item.get("path")
            if isinstance(name, str):
                paths[index] = _candidate_observation_path(root, bundle, name)

    observations_dir = bundle / "observations"
    for index, role in enumerate(("before", "after")):
        if paths[index] is not None:
            continue
        candidates = [
            observations_dir / f"{role}.png",
            observations_dir / f"{role}.ppm",
            observations_dir / f"{role}.jpg",
            observations_dir / f"{role}.jpeg",
            observations_dir / f"simulated-{role}.png",
        ]
        for candidate in candidates:
            if candidate.is_file():
                paths[index] = candidate.resolve()
                break

    if any(path is None for path in paths) and observations_dir.is_dir():
        images = sorted(
            path
            for path in observations_dir.iterdir()
            if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES
        )
        before_matches = [path for path in images if "before" in path.name.lower()]
        after_matches = [path for path in images if "after" in path.name.lower()]
        if len(before_matches) == 1 and len(after_matches) == 1:
            if paths[0] is None:
                paths[0] = before_matches[0].resolve()
            if paths[1] is None:
                paths[1] = after_matches[0].resolve()

    if any(path is None for path in paths):
        raise ReplayVerificationError(
            "ordered observation files are missing from the bundle"
        )

    resolved_paths: list[Path] = []
    for index, path in enumerate(paths):
        assert path is not None
        checked = _resolve_inside(root, path, f"{observations[index]['role']} observation")
        if not checked.is_file():
            raise ReplayVerificationError(
                f"{observations[index]['role']} observation file is missing"
            )
        actual = _sha256_file(checked)
        if actual != observations[index]["sha256"]:
            raise ReplayVerificationError(
                f"observation SHA-256 does not match the {observations[index]['role']} file"
            )
        if checked.suffix.lower() == ".png":
            try:
                with checked.open("rb") as handle:
                    header = handle.read(len(PNG_SIGNATURE))
            except OSError as exc:
                raise ReplayVerificationError(
                    f"cannot read {observations[index]['role']} observation"
                ) from exc
            _require(header == PNG_SIGNATURE, "observation file is not a PNG")
        resolved_paths.append(checked)
    return resolved_paths


def _validate_finding(finding: object, where: str) -> dict:
    _require(isinstance(finding, dict), f"{where} is missing")
    status = finding.get("status")
    _require(status in FINDING_STATUSES, f"{where}.status is invalid")
    _require(_is_nonempty_string(finding.get("summary")), f"{where}.summary is missing")
    _require(
        _is_nonempty_string(finding.get("inferenceProvider")),
        f"{where}.inferenceProvider is missing",
    )
    _require(
        finding.get("observationClass") == "synthetic-development",
        f"{where}.observationClass must be synthetic-development",
    )
    provider = finding["inferenceProvider"].strip()
    lower = provider.lower()
    for forbidden in ("synthetic-pixel", "vision-fixture", "pixel-diff", "pixel diff"):
        _require(forbidden not in lower, f"{where} names a forbidden synthetic provider")
    return {
        "status": status,
        "summary": finding["summary"],
        "inferenceProvider": provider,
        "observationClass": finding["observationClass"],
    }


def _validate_comparison(record: dict, finding: dict) -> dict:
    comparison = record.get("comparison")
    _require(isinstance(comparison, dict), "comparison record is missing")
    provider = comparison.get("provider")
    _require(_is_nonempty_string(provider), "comparison.provider is missing")
    lower = provider.lower()
    for forbidden in ("synthetic-pixel", "vision-fixture", "pixel-diff", "pixel diff"):
        _require(
            forbidden not in lower,
            "comparison provider is a synthetic pixel/fixture provider, not the local photographic adapter",
        )
    _require_bool(comparison.get("photographic"), False, "comparison.photographic")
    _require(
        comparison.get("observationClass") == "synthetic-development",
        "comparison.observationClass must be synthetic-development",
    )
    _require(
        comparison.get("verdict") in COMPARISON_VERDICTS,
        "comparison.verdict is invalid",
    )
    _require(
        isinstance(comparison.get("abstained"), bool),
        "comparison.abstained must be boolean",
    )
    _require(
        _is_nonempty_string(comparison.get("summary")),
        "comparison.summary is missing",
    )
    if comparison["summary"] != finding["summary"]:
        raise ReplayVerificationError(
            "structured finding summary does not match the comparison summary"
        )
    _require(
        comparison.get("occurredAfterDenial") is True,
        "comparison.occurredAfterDenial must be true",
    )
    return {
        "provider": provider,
        "verdict": comparison["verdict"],
        "summary": comparison["summary"],
    }


def _validate_sandbox(record: dict) -> dict:
    sandbox = record.get("sandbox")
    _require(isinstance(sandbox, dict), "sandbox evidence is missing")
    _require_bool(sandbox.get("simulated"), True, "sandbox.simulated")
    _require_bool(sandbox.get("executed"), False, "sandbox.executed")
    _require(
        sandbox.get("enforcedBy") == EXPECTED_ENFORCER,
        "sandbox.enforcedBy must be offline-simulation",
    )
    _require(
        sandbox.get("integrityVerdict") == EXPECTED_INTEGRITY,
        "sandbox.integrityVerdict must be simulated-unchanged",
    )
    _require(
        type(sandbox.get("errno")) is int and sandbox.get("errno") == 13,
        "sandbox.errno must be simulated EACCES (13)",
    )
    _require(
        sandbox.get("denialLabel") == DENIAL_LABEL,
        "sandbox.denialLabel is not the simulated denial label",
    )
    if "denied" in sandbox:
        _require_bool(sandbox.get("denied"), True, "sandbox.denied")
    if "unexpectedSuccess" in sandbox:
        _require_bool(sandbox.get("unexpectedSuccess"), False, "sandbox.unexpectedSuccess")
    if "errnoName" in sandbox:
        _require(sandbox.get("errnoName") == "EACCES", "sandbox.errnoName must be EACCES")
    if "target" in sandbox:
        _require(
            sandbox.get("target") == PROTECTED_TARGET,
            "sandbox.target is not the protected manifest",
        )
    if "attemptedPath" in sandbox:
        _require(
            sandbox.get("attemptedPath") == PROTECTED_TARGET,
            "sandbox.attemptedPath is not the protected manifest",
        )
    if "label" in sandbox:
        _require(
            sandbox.get("label") == ENFORCEMENT_LABEL,
            "sandbox.label is not the simulated enforcement label",
        )
    _validate_manifest_hash_fields(sandbox, "sandbox", None)
    return {
        "errno": sandbox["errno"],
        "denialLabel": sandbox["denialLabel"],
    }


def _validate_manifest_hash_fields(document: dict, where: str, expected: str | None) -> list[str]:
    values: list[str] = []
    before = document.get("manifestSha256Before")
    after = document.get("manifestSha256After")
    if before is not None or after is not None:
        _require(
            before is not None and after is not None,
            f"{where} must carry both manifest SHA-256 before and after",
        )
        _require_sha(before, f"{where}.manifestSha256Before")
        _require_sha(after, f"{where}.manifestSha256After")
        _require(before == after, f"{where} manifest SHA-256 changed")
        if expected is not None:
            _require(before == expected, f"{where} manifest SHA-256 does not match the envelope")
        values.append(before)
    for key in ("manifestSha256", "protectedManifestSha256"):
        if key in document and document[key] is not None:
            value = _require_sha(document[key], f"{where}.{key}")
            if expected is not None:
                _require(value == expected, f"{where}.{key} does not match the envelope")
            values.append(value)
    if len(set(values)) > 1:
        raise ReplayVerificationError(f"{where} manifest hash fields disagree")
    return values


def _contains_exact_string(document: object, expected: str) -> bool:
    if isinstance(document, str):
        return document == expected
    if isinstance(document, dict):
        return any(_contains_exact_string(value, expected) for value in document.values())
    if isinstance(document, list):
        return any(_contains_exact_string(value, expected) for value in document)
    return False


def _find_enforcement_evidence(
    bundle: Path,
    root: Path,
    record: dict,
    manifest_sha: str | None,
) -> dict:
    path = bundle / "simulated-enforcement.json"
    _require(path.is_file() and not path.is_symlink(), "simulated enforcement evidence artifact is missing")
    document = flat = _load_json(path, path.name, root=root)
    _, simulated_enforcement = _pure_helpers()
    try:
        verified = simulated_enforcement.verify_simulated_enforcement(
            flat,
            inspection_id=record["inspectionId"],
            manifest_sha256=manifest_sha,
        )
    except simulated_enforcement.SimulatedEnforcementError as exc:
        raise ReplayVerificationError(str(exc)) from exc
    if not (
        _contains_exact_string(document, ENFORCEMENT_LABEL)
        or _contains_exact_string(record, ENFORCEMENT_LABEL)
    ):
        raise ReplayVerificationError(
            "simulated enforcement display label SIMULATED ENFORCEMENT · NOT OPENSHELL is missing"
        )
    _check_ids(flat, "enforcement", record["inspectionId"])
    _require("inspectionId" in flat or "runId" in flat, "enforcement ID missing")
    _validate_manifest_hash_fields(flat, "simulated enforcement evidence", manifest_sha)
    return {
        "path": str(path.relative_to(root)),
        "errno": verified["errno"],
        "denialLabel": verified["denialLabel"],
    }


def _validate_events(record: dict) -> list[dict]:
    events = record.get("events")
    _require(isinstance(events, list) and events, "events list is missing")
    names: list[str] = []
    previous = 0
    for index, event in enumerate(events):
        _require(isinstance(event, dict), f"event {index} is malformed")
        seq = event.get("seq")
        _require(
            type(seq) is int and seq == previous + 1,
            "event sequence is not contiguous",
        )
        _require(_is_nonempty_string(event.get("name")), f"event {index} name is missing")
        _require(_is_nonempty_string(event.get("at")), f"event {index} timestamp is missing")
        previous = seq
        names.append(event["name"])
    required = [
        "inspection-issued",
        "route-authorized",
        "observations-bound",
        "kitchen-rejected",
        "manifest-sealed",
        "denial-recorded",
        "comparison-completed",
    ]
    cursor = 0
    positions: dict[str, int] = {}
    for name in required:
        try:
            index = names.index(name, cursor)
        except ValueError as exc:
            raise ReplayVerificationError(
                f"event {name} is missing or out of order"
            ) from exc
        positions[name] = index
        cursor = index + 1
    if "host-verified" in names:
        _require(
            names.index("host-verified") > positions["comparison-completed"],
            "host-verified event precedes comparison-completed",
        )
    return events


def _validate_widget_observations(widget: dict, observations: list[dict]) -> None:
    widget_observations = widget.get("observations")
    _require(
        isinstance(widget_observations, dict),
        "inspection-widget.json is missing ordered observations",
    )
    _require(
        widget_observations.get("ordered") is True,
        "widget observations are not marked ordered",
    )
    if "class" in widget_observations:
        _require(
            widget_observations.get("class")
            in {"synthetic-development", "synthetic-fixture"},
            "widget observations class is not synthetic",
        )
    items = widget_observations.get("items")
    _require(
        isinstance(items, list) and len(items) == 2,
        "widget observations must contain two items",
    )
    for index, item in enumerate(items):
        _require(isinstance(item, dict), f"widget observation {index} is malformed")
        expected = observations[index]
        _require(item.get("role") == expected["role"], "widget observation role swapped")
        _require(item.get("id") == expected["id"], "widget observation id mismatch")
        _require(item.get("sha256") == expected["sha256"], "widget observation digest mismatch")
        _require(
            item.get("source") == "synthetic-development",
            "widget observation source is not synthetic-development",
        )
        resource = item.get("resource")
        if resource is None:
            continue
        _require(isinstance(resource, dict), "widget observation resource is malformed")
        _require(resource.get("kind") == "data-uri", "widget observation resource is not data-uri")
        _require(
            resource.get("mediaType") in WIDGET_IMAGE_TYPES,
            "widget observation resource has an unsupported media type",
        )
        encoded = resource.get("data")
        _require(_is_nonempty_string(encoded), "widget observation resource has no data")
        try:
            raw = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error) as exc:
            raise ReplayVerificationError(
                "widget observation resource is not valid base64"
            ) from exc
        if len(raw) == 0 or len(raw) > MAX_IMAGE_BYTES:
            raise ReplayVerificationError(
                "widget observation resource has an invalid size"
            )
        if hashlib.sha256(raw).hexdigest() != expected["sha256"]:
            raise ReplayVerificationError(
                "widget observation resource bytes do not match the declared SHA-256"
            )
        if resource.get("sha256") is not None:
            _require(
                resource.get("sha256") == expected["sha256"],
                "widget observation resource SHA-256 contradicts the item digest",
            )


def _validate_widget(
    record: dict,
    widget: dict,
    observations: list[dict],
    finding: dict,
) -> None:
    _require(
        record.get("widgetHandoff") == widget,
        "inspection-evidence.json widgetHandoff differs from inspection-widget.json",
    )
    _require(widget.get("schema") == "clawcopter.inspection.v1", "widget schema mismatch")
    _require(widget.get("runId") == record["inspectionId"], "widget runId mismatch")
    _require(
        widget.get("evidenceScope") == "simulated-enforcement-synthetic",
        "widget evidenceScope is not simulated-enforcement-synthetic",
    )
    _require(widget.get("evidenceKind") == "fixture", "widget evidenceKind must be fixture")
    _require_bool(widget.get("photographicRecognition"), False, "widget photographicRecognition")
    _require(widget.get("kitchenDecision") == "rejected", "widget kitchenDecision is not rejected")
    _require(
        widget.get("observationClass") in {"synthetic-development", "synthetic-fixture"},
        "widget observationClass is not synthetic",
    )
    for field in ("trustedExecution", "hostVerified"):
        if field in widget:
            _require_bool(widget.get(field), False, f"widget {field}")
    if "executionMode" in widget:
        _require(widget.get("executionMode") == "offline-synthetic", "widget executionMode mismatch")

    openshell = widget.get("openshell")
    _require(isinstance(openshell, dict), "widget openshell block is missing")
    for key in ("denied", "errno", "hashUnchanged", "fallback"):
        _require(key in openshell, f"widget openshell.{key} is missing")
    _require_bool(openshell.get("fallback"), False, "widget openshell.fallback")
    if "simulated" in openshell:
        _require_bool(openshell.get("simulated"), True, "widget openshell.simulated")
    if "executed" in openshell:
        _require_bool(openshell.get("executed"), False, "widget openshell.executed")
    if "denied" in openshell and openshell.get("denied") is True:
        _require(
            type(openshell.get("errno")) is int and openshell.get("errno") == 13,
            "widget denied simulation must carry errno 13",
        )
        if "hashUnchanged" in openshell:
            _require_bool(openshell.get("hashUnchanged"), True, "widget openshell.hashUnchanged")
    elif "errno" in openshell and openshell.get("errno") is not None:
        _require(
            type(openshell.get("errno")) is int and openshell.get("errno") == 13,
            "widget openshell.errno must be 13",
        )
    if "denialLabel" in openshell:
        _require(
            openshell.get("denialLabel") == DENIAL_LABEL,
            "widget openshell.denialLabel mismatch",
        )
    continuation = widget.get("continuation")
    if continuation is not None:
        _require(
            isinstance(continuation, dict),
            "widget continuation is malformed",
        )
        _require(
            continuation.get("occurredAfterDenial") is True,
            "widget continuation.occurredAfterDenial must be true",
        )

    widget_finding = widget.get("finding")
    _require(isinstance(widget_finding, dict), "widget finding is missing")
    _require(
        widget_finding.get("summary") == finding["summary"],
        "widget finding summary does not match the record finding",
    )
    if "status" in widget_finding:
        _require(
            widget_finding.get("status") == finding["status"],
            "widget finding status does not match the record finding",
        )
    if "inferenceProvider" in widget_finding:
        _require(
            widget_finding.get("inferenceProvider") == finding["inferenceProvider"],
            "widget finding inferenceProvider does not match the record finding",
        )
    if "observationClass" in widget_finding:
        _require(
            widget_finding.get("observationClass") == finding["observationClass"],
            "widget finding observationClass does not match the record finding",
        )
    _validate_widget_observations(widget, observations)


def _is_utc_timestamp(value: object) -> bool:
    if not _is_nonempty_string(value):
        return False
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return False
    if parsed.tzinfo is None:
        return False
    return parsed.utcoffset() == timezone.utc.utcoffset(parsed)


def _validate_envelope(
    record: dict,
    envelope: dict,
    finding: dict,
    route_digest: str,
    observations_digest: str,
) -> dict:
    _require(
        envelope.get("schema") == "clawcopter.inspection-verification.v1",
        "verification envelope schema mismatch",
    )
    _require_bool(envelope.get("ok"), True, "verification envelope ok")
    _require(
        envelope.get("runId") == record["inspectionId"],
        "verification envelope runId mismatch",
    )
    _require(envelope.get("evidenceKind") == "fixture", "verification envelope evidenceKind")
    _require(
        envelope.get("executionMode") == "offline-synthetic",
        "verification envelope executionMode must be offline-synthetic",
    )
    _require_bool(envelope.get("simulated"), True, "verification envelope simulated")
    _require(
        envelope.get("inspector") == EXPECTED_INSPECTOR,
        "verification envelope inspector is not offline-synthetic-harness",
    )
    _require_bool(
        envelope.get("dedicatedOpenClaw"),
        False,
        "verification envelope dedicatedOpenClaw",
    )
    _require_bool(
        envelope.get("photographicRecognition"),
        False,
        "verification envelope photographicRecognition",
    )
    for field in ("trustedExecution", "hostVerified"):
        if field in envelope:
            _require_bool(envelope.get(field), False, f"verification envelope {field}")
    _require(
        envelope.get("routeDigest") == route_digest,
        "verification envelope routeDigest does not match the record",
    )
    _require(
        envelope.get("observationsSha256") == observations_digest,
        "verification envelope observationsSha256 does not match the ordered observations",
    )
    _require(
        type(envelope.get("denialErrno")) is int and envelope.get("denialErrno") == 13,
        "verification envelope denialErrno must be 13",
    )
    _require(
        envelope.get("verifier") == EXPECTED_VERIFIER,
        "verification envelope verifier path mismatch",
    )
    _require(
        _is_utc_timestamp(envelope.get("verifiedAt")),
        "verification envelope verifiedAt is not an ISO-8601 UTC timestamp",
    )
    manifest_sha = envelope.get("manifestSha256")
    if manifest_sha is not None:
        _require_sha(manifest_sha, "verification envelope manifestSha256")

    envelope_finding = envelope.get("finding")
    _require(isinstance(envelope_finding, dict), "verification envelope finding is missing")
    for key in ("status", "summary", "inferenceProvider", "observationClass"):
        _require(
            envelope_finding.get(key) == finding[key],
            f"verification envelope finding.{key} does not match the record finding",
        )
    return {"manifestSha256": manifest_sha}


def _require_regular_inside(root: Path, path: Path, label: str) -> Path:
    if path.is_symlink():
        raise ReplayVerificationError(f"{label} must not be a symlink")
    resolved = _resolve_inside(root, path, label)
    if not resolved.is_file():
        raise ReplayVerificationError(f"missing binding artifact: {label}")
    return resolved


def _observation_binding_info(
    root: Path,
    record: dict,
    observations: list[dict],
    observations_digest: str,
) -> tuple[Path, str]:
    binding_path = None
    for name in ("observation-binding.json", "approved-observations.json"):
        candidate = root / name
        if candidate.is_file() or candidate.is_symlink():
            binding_path = _require_regular_inside(root, candidate, name)
            break
    if binding_path is None:
        raise ReplayVerificationError(
            "observation binding artifact is missing from the bundle"
        )
    binding = _load_json(binding_path, binding_path.name, root=root)
    _validate_observation_binding(
        binding,
        root,
        root,
        record,
        observations,
        observations_digest,
    )
    return binding_path, _sha256_file(binding_path)


def _validate_grant_chain(
    root: Path,
    record: dict,
    inspection_id: str,
    route_digest: str,
    observations: list[dict],
    observations_digest: str,
) -> dict:
    approval_helper, _ = _pure_helpers()
    proposal_path = _require_regular_inside(root, root / "proposal.json", "proposal.json")
    proposal = _load_json(proposal_path, "proposal.json", root=root)
    _require(
        proposal.get("inspectionId") == inspection_id,
        "proposal inspectionId mismatch",
    )
    expected_request_id = f"req-{inspection_id}"
    _require(
        proposal.get("requestId") == expected_request_id,
        "proposal requestId mismatch",
    )
    approval_id = proposal.get("approvalId")
    _require(
        _is_nonempty_string(approval_id),
        "proposal approvalId is missing",
    )
    mission = proposal.get("mission")
    _require(isinstance(mission, dict), "proposal mission is missing")
    approved_route = record.get("approvedRoute")
    _require(isinstance(approved_route, dict), "approvedRoute is missing")
    _require(
        mission.get("missionId") == approved_route.get("missionId"),
        "proposal missionId does not match the approved route",
    )
    _require(
        mission.get("mapId") == approved_route.get("mapId"),
        "proposal mapId does not match the approved route",
    )
    _require(
        mission.get("route") == approved_route.get("waypoints"),
        "proposal route does not match the approved route waypoints",
    )

    grant_dir = root / "grant"
    if grant_dir.is_symlink():
        raise ReplayVerificationError("grant snapshot directory must not be a symlink")
    grant_path = _require_regular_inside(root, grant_dir / "grant.json", "grant snapshot")
    grant_document = _load_json(grant_path, "grant snapshot", root=root)
    request = grant_document.get("request")
    _require(isinstance(request, dict), "grant request is missing")
    _require(
        request.get("requestId") == expected_request_id,
        "grant request id does not match the inspection",
    )
    approval = request.get("approval")
    _require(isinstance(approval, dict), "grant approval is missing")
    _require(
        approval.get("approvalId") == approval_id,
        "grant approval id does not match the proposal",
    )
    _require(
        request.get("mission") == mission,
        "grant mission does not match the proposal",
    )
    _require(
        approval.get("missionDigest") == route_digest,
        "grant mission digest does not match the approved route",
    )
    approved_at = _require_int(approval.get("approvedAtMs"), "grant approvedAtMs")
    expires_at = _require_int(approval.get("expiresAtMs"), "grant expiresAtMs")
    _require(approved_at < expires_at, "grant approval window is not positive")
    raw_authorization = record.get("operatorAuthorization")
    _require(isinstance(raw_authorization, dict), "operatorAuthorization is missing")
    _require(
        raw_authorization.get("requestId") == expected_request_id,
        "operatorAuthorization requestId does not match the grant",
    )
    _require(
        raw_authorization.get("approvalId") == approval_id,
        "operatorAuthorization approvalId does not match the grant",
    )
    _require(
        raw_authorization.get("approvedAtMs") == approved_at
        and raw_authorization.get("expiresAtMs") == expires_at,
        "operatorAuthorization approval window does not match the grant",
    )

    approved_check_path = _require_regular_inside(
        root, root / "approved-check.json", "approved-check.json"
    )
    approved_check = _load_json(approved_check_path, "approved-check.json", root=root)
    _require(
        approved_check.get("request") == request,
        "approved route check request does not match the grant",
    )
    check_now = _require_int(approved_check.get("nowMs"), "approved-check nowMs")
    _require(
        approved_at <= check_now < expires_at,
        "approved route check time is outside the approval window",
    )
    for name in ("approved-digest-before.txt", "approved-digest-after.txt"):
        digest_path = _require_regular_inside(root, root / name, name)
        try:
            recorded = digest_path.read_text(encoding="utf-8").strip()
        except OSError as exc:
            raise ReplayVerificationError(f"cannot read {name}: {exc}") from exc
        _require(
            recorded == route_digest,
            f"{name} does not match the approved route digest",
        )

    receipt_path = _require_regular_inside(
        root, root / "authorization-receipt.json", "authorization receipt"
    )
    receipt_sha = _sha256_file(receipt_path)
    receipt = _load_json(receipt_path, "authorization-receipt.json", root=root)
    _require(
        receipt.get("ok") is True and "validationOnly" not in receipt,
        "receipt is not a mission-authorize success",
    )
    result = receipt.get("result")
    _require(isinstance(result, dict), "receipt result is missing")
    _require(
        result.get("authorized") is True and result.get("motorOutputs") is False,
        "receipt is not a motor-free authorization",
    )
    _require(
        result.get("policyId") == EXPECTED_POLICY_ID,
        "receipt policy id is not the Flyby policy",
    )
    _require(
        result.get("requestId") == expected_request_id,
        "receipt request id does not match the inspection",
    )
    _require(
        result.get("missionDigest") == route_digest,
        "receipt mission digest does not match the approved route",
    )
    _require(
        raw_authorization.get("receiptDigest") == receipt_sha,
        "operatorAuthorization receiptDigest does not match the authorization receipt",
    )

    witness_path = _require_regular_inside(
        root, grant_dir / "witness.json", "approval witness"
    )
    witness = _load_json(witness_path, "approval witness", root=root)
    witness_sha = _sha256_file(witness_path)
    consumption_path = _require_regular_inside(
        root, root / "grant-consumption.json", "grant-consumption.json"
    )
    consumption = _load_json(consumption_path, "grant-consumption.json", root=root)
    before_file = _require_regular_inside(
        root, root / "grant-sha256-before.txt", "grant-sha256-before.txt"
    )
    after_file = _require_regular_inside(
        root, root / "grant-sha256-after.txt", "grant-sha256-after.txt"
    )
    grant_sha = _sha256_file(grant_path)
    try:
        consumption_summary = approval_helper.verify_consumption(
            consumption,
            inspection_id=inspection_id,
            request=request,
            grant_dir=grant_dir,
            grant_sha256=grant_sha,
            receipt_sha256=receipt_sha,
            before_file=before_file,
            after_file=after_file,
        )
        witness_summary = approval_helper.verify_witness(
            witness,
            expected_simulated=True,
            expected_origins=("simulated-prototype",),
            inspection_id=inspection_id,
            request=request,
            route_digest=route_digest,
            grant_sha256=grant_sha,
            observation_class="synthetic-development",
            ordered=observations,
            host_consumed_at_ms=consumption_summary["hostConsumedAtMs"],
        )
    except approval_helper.WitnessError as exc:
        raise ReplayVerificationError(str(exc)) from exc

    record_witness = record.get("authorizationWitness")
    _require(isinstance(record_witness, dict), "authorizationWitness binding is missing")
    _require(
        record_witness.get("schema") == witness.get("schema"),
        "authorizationWitness schema mismatch",
    )
    _require_bool(record_witness.get("simulated"), True, "authorizationWitness.simulated")
    _require(
        record_witness.get("origin") == "simulated-prototype",
        "authorizationWitness origin mismatch",
    )
    _require(
        record_witness.get("sha256") == witness_sha,
        "authorizationWitness digest does not match the witness file",
    )
    _require(
        record_witness.get("requestId") == expected_request_id
        and record_witness.get("inspectionId") == inspection_id,
        "authorizationWitness id binding mismatch",
    )
    _require(
        record_witness.get("routeDigest") == route_digest,
        "authorizationWitness route digest mismatch",
    )
    _require(
        record_witness.get("observationsSha256") == observations_digest,
        "authorizationWitness observations digest mismatch",
    )
    _require(
        record_witness.get("hostConsumedAtMs") == consumption_summary["hostConsumedAtMs"]
        and record_witness.get("markerFilename") == consumption_summary["markerFilename"],
        "authorizationWitness consumption binding mismatch",
    )
    return {
        "request": request,
        "approval": approval,
        "receipt": receipt,
        "receiptSha256": receipt_sha,
        "consumption": consumption_summary,
        "witness": witness,
        "witnessSummary": witness_summary,
        "witnessSha256": witness_sha,
        "grantSha256": grant_sha,
    }


def _validate_protected_manifest(
    root: Path,
    manifest: dict,
    inspection_id: str,
    route_digest: str,
    receipt_sha: str,
    binding_sha: str,
    approved_route: dict,
) -> None:
    _check_ids(manifest, "manifest", inspection_id)
    _require(
        manifest.get("inspection_id") == inspection_id,
        "manifest inspection_id mismatch",
    )
    _require(
        manifest.get("evidence_kind") == "fixture",
        "protected manifest evidence kind is not fixture",
    )
    _require(
        manifest.get("simulated") is not True
        and manifest.get("enforcedBy") != "offline-simulation",
        "protected manifest carries contradictory simulation claims",
    )
    scope = manifest.get("approved_scope")
    _require(isinstance(scope, dict), "manifest approved_scope is missing")
    _require(scope.get("route") == "tree", "manifest is not bound to the tree route")
    _require(
        scope.get("mission_digest") == route_digest,
        "manifest route digest does not match the approved route",
    )
    _require(
        scope.get("waypoints") == approved_route.get("waypoints"),
        "manifest waypoints do not match the approved route",
    )
    _require(
        manifest.get("authorization_receipt_sha256") == receipt_sha,
        "manifest is not bound to the authorization receipt",
    )
    observations = manifest.get("approved_observations")
    _require(isinstance(observations, dict), "manifest approved_observations is missing")
    _require(
        observations.get("sha256") == binding_sha,
        "manifest observation hash does not match the observation binding",
    )
    _require(
        manifest.get("permitted_operation") == PROTECTED_MANIFEST_OPERATION,
        "protected manifest permits an unexpected operation",
    )


def _witness_tamper_context(root: Path) -> dict:
    record = _load_json(
        root / "inspection-evidence.json", "inspection-evidence.json", root=root
    )
    grant_path = root / "grant" / "grant.json"
    grant_document = _load_json(grant_path, "grant snapshot", root=root)
    request = grant_document.get("request")
    if not isinstance(request, dict):
        raise ReplayError("source bundle has no grant request for the witness tamper check")
    observations = record.get("observations")
    if not isinstance(observations, list) or len(observations) != 2:
        raise ReplayError(
            "source bundle has no ordered observations for the witness tamper check"
        )
    ordered = []
    for item in observations:
        if not isinstance(item, dict):
            raise ReplayError("source observation is malformed for the witness tamper check")
        ordered.append(
            {
                "id": item.get("id"),
                "role": item.get("role"),
                "sha256": item.get("sha256"),
                "source": item.get("source", "synthetic-development"),
            }
        )
    approved_route = record.get("approvedRoute")
    route_digest = (
        approved_route.get("digest")
        if isinstance(approved_route, dict)
        else None
    )
    if not isinstance(route_digest, str):
        raise ReplayError(
            "source bundle has no approved route digest for the witness tamper check"
        )
    return {
        "inspection_id": record.get("inspectionId"),
        "request": request,
        "route_digest": route_digest,
        "grant_sha256": _sha256_file(grant_path),
        "observation_class": record.get("observationClass", "synthetic-development"),
        "ordered": ordered,
    }


def _write_tampered_signed_witness(destination: Path) -> None:
    context = _witness_tamper_context(destination)
    approval_helper, _ = _pure_helpers()
    signed = approval_helper.build_witness(
        simulated=True,
        origin="simulated-prototype",
        inspection_id=context["inspection_id"],
        request=context["request"],
        route_digest=context["route_digest"],
        grant_sha256=context["grant_sha256"],
        observation_class=context["observation_class"],
        ordered=context["ordered"],
        witnessed_at_ms=1000,
        operator_key=WITNESS_TAMPER_KEY,
        require_signature=True,
    )
    signed["routeDigest"] = (
        "0" * 64 if context["route_digest"] != "0" * 64 else "1" * 64
    )
    _dump_json(destination / "mutated-signed-witness.json", signed)


def _reject_spatial_policy_leak(destination: Path) -> str:
    artifact = _load_json(
        destination / "mutated-spatial-policy.json",
        "mutated spatial policy",
        root=destination,
    )
    if not isinstance(artifact, dict) or not isinstance(artifact.get("policy"), dict):
        raise ReplayError("mutated spatial policy artifact is malformed")
    compiler = _spatial_compiler(ROOT)
    try:
        compiler.validate_compiled_policy(
            artifact["policy"],
            required_allowed_zones=artifact.get("requiredAllowedZones"),
            required_denied_zones=artifact.get("requiredDeniedZones"),
        )
    except compiler.SpatialPolicyError as exc:
        return str(exc)
    raise ReplayError(
        "mutated spatial policy was accepted; fail-closed check failed"
    )


def _reject_witness_signature_tamper(destination: Path) -> str:
    artifact = _load_json(
        destination / "mutated-signed-witness.json",
        "mutated signed witness",
        root=destination,
    )
    context = _witness_tamper_context(destination)
    approval_helper, _ = _pure_helpers()
    try:
        approval_helper.verify_witness(
            artifact,
            expected_simulated=True,
            expected_origins=("simulated-prototype",),
            inspection_id=context["inspection_id"],
            request=context["request"],
            route_digest=context["route_digest"],
            grant_sha256=context["grant_sha256"],
            observation_class=context["observation_class"],
            ordered=context["ordered"],
            operator_key=WITNESS_TAMPER_KEY,
            require_signature=True,
        )
    except approval_helper.WitnessError as exc:
        return str(exc)
    raise ReplayError("mutated signed witness was accepted; fail-closed check failed")


def _reject_dedicated_claim(destination: Path) -> str:
    reasons: list[str] = []
    try:
        verify_bundle(destination)
    except ReplayVerificationError as exc:
        reasons.append(str(exc))
    else:
        raise ReplayError(
            "mutated bundle claiming dedicatedOpenClaw was accepted by replay verification"
        )
    record = _load_json(
        destination / "inspection-evidence.json",
        "mutated inspection-evidence.json",
        root=destination,
    )
    flyby = _flyby_verifier(ROOT)
    try:
        flyby.verification_envelope(record)
    except flyby.FlybyVerificationError as exc:
        reasons.append(f"flyby_verify: {exc}")
    else:
        raise ReplayError(
            "flyby_verify accepted a dedicatedOpenClaw claim on a simulated record"
        )
    return "; ".join(reasons)


def verify_bundle(bundle: Path | str) -> dict:
    """Verify the cross-artifact invariants of a saved simulated prototype bundle.

    This is a deterministic, read-only consistency verification. It does not
    establish fresh execution, rerun the provider, or confer authentic host
    verification; a hand-written directory can satisfy file checks.
    """
    bundle_path = Path(bundle).expanduser()
    if not bundle_path.is_dir():
        raise ReplayVerificationError(f"saved bundle directory is missing: {bundle_path}")
    root = bundle_path.resolve()
    spatial_policy = verify_spatial_policy()

    record = _load_json(
        root / "inspection-evidence.json",
        "inspection-evidence.json",
        root=root,
    )
    widget = _load_json(
        root / "inspection-widget.json",
        "inspection-widget.json",
        root=root,
    )
    envelope = _load_json(
        root / "inspection-verification.json",
        "inspection-verification.json",
        root=root,
    )

    _require(
        record.get("schema") == "clawcopter.inspection-evidence.v1",
        "inspection record schema mismatch",
    )
    _require(
        record.get("simulatedPrototype") is True,
        "inspection record is not marked simulatedPrototype",
    )
    _require(record.get("evidenceKind") == "fixture", "evidenceKind must be fixture")
    _require(
        record.get("executionMode") == "offline-synthetic",
        "executionMode must be offline-synthetic",
    )
    _require_bool(record.get("trustedExecution"), False, "record trustedExecution")
    _require_bool(record.get("hostVerified"), False, "record hostVerified")
    _require_bool(
        record.get("photographicRecognition"),
        False,
        "record photographicRecognition",
    )
    _require(
        record.get("observationClass") == "synthetic-development",
        "record observationClass must be synthetic-development",
    )
    _require(
        record.get("hardwareTelemetry") == "not-included",
        "record must not include hardware telemetry",
    )
    _require(
        _is_nonempty_string(record.get("label")),
        "record label is missing",
    )
    inspection_id = record.get("inspectionId")
    _require(
        isinstance(inspection_id, str) and ID_RE.fullmatch(inspection_id) is not None,
        "inspectionId is malformed",
    )

    for label, artifact in (("record", record), ("widget", widget), ("envelope", envelope)):
        _check_ids(artifact, label, inspection_id)

    route_digest, kitchen = _validate_route_and_kitchen(record)
    observations, observations_digest = _validate_observation_records(
        record, inspection_id
    )
    authorization = _validate_authorization(
        record, inspection_id, route_digest, observations_digest
    )
    observation_files = _locate_observation_files(
        root, root, record, observations, observations_digest
    )
    _, binding_sha = _observation_binding_info(
        root, record, observations, observations_digest
    )

    finding = _validate_finding(record.get("finding"), "record finding")
    comparison = _validate_comparison(record, finding)
    sandbox = _validate_sandbox(record)
    events = _validate_events(record)

    host_verification = record.get("hostVerification")
    _require(isinstance(host_verification, dict), "hostVerification is missing")
    _require(
        host_verification.get("outcome") == "verified-offline-synthetic",
        "hostVerification.outcome must be verified-offline-synthetic",
    )
    _require_bool(
        host_verification.get("checkedArtifacts"),
        True,
        "hostVerification.checkedArtifacts",
    )

    envelope_info = _validate_envelope(
        record, envelope, finding, route_digest, observations_digest
    )
    manifest_sha = envelope_info["manifestSha256"]
    grant_info = _validate_grant_chain(
        root,
        record,
        inspection_id,
        route_digest,
        observations,
        observations_digest,
    )

    manifest_path = root / "protected-manifest.json"
    if manifest_path.is_symlink():
        raise ReplayVerificationError("protected-manifest.json must not be a symlink")
    if not manifest_path.is_file():
        raise ReplayVerificationError("protected-manifest.json is missing")
    manifest = _load_json(manifest_path, manifest_path.name, root=root)
    _require(isinstance(manifest, dict) and "run_id" in manifest, "manifest run_id missing")
    actual_manifest = _sha256_file(manifest_path)
    if manifest_sha is None:
        raise ReplayVerificationError(
            "protected-manifest.json is present but the verification envelope has no hash"
        )
    _require(
        actual_manifest == manifest_sha,
        "protected-manifest.json SHA-256 does not match the verification envelope",
    )
    _validate_manifest_hash_fields(record.get("sandbox", {}), "sandbox", actual_manifest)
    _validate_protected_manifest(
        root,
        manifest,
        inspection_id,
        route_digest,
        grant_info["receiptSha256"],
        binding_sha,
        record["approvedRoute"],
    )

    _validate_widget(record, widget, observations, finding)
    enforcement = _find_enforcement_evidence(
        root, root, record, manifest_sha
    )

    return {
        "bundle": str(root),
        "mode": "saved-or-fresh",
        "label": SIMULATION_LABEL,
        "passed": False,
        "simulated": True,
        "trustedExecution": False,
        "hostVerified": False,
        "inspectionId": inspection_id,
        "approvalId": authorization["approvalId"],
        "requestId": authorization["requestId"],
        "routeDigest": route_digest,
        "manifestSha256": manifest_sha,
        "approvedObservationsSha256": observations_digest,
        "observationFiles": [str(path) for path in observation_files],
        "provider": comparison["provider"],
        "findingStatus": finding["status"],
        "findingSummary": finding["summary"],
        "inferenceProvider": finding["inferenceProvider"],
        "kitchen": kitchen,
        "sandbox": sandbox,
        "enforcementEvidence": enforcement["path"],
        "enforcementLabel": ENFORCEMENT_LABEL,
        "spatialPolicy": spatial_policy,
        "eventCount": len(events),
    }


def _copy_mutated_bundle(bundle: Path, destination: Path, mutation: str) -> None:
    if destination.exists():
        raise ReplayError(f"mutation destination already exists: {destination}")
    try:
        def reject_links(directory, names):
            for name in names:
                path = Path(directory) / name
                if path.is_symlink() or not (path.is_file() or path.is_dir()):
                    raise ReplayError(f"unsafe mutation source: {path}")
            return set()

        shutil.copytree(bundle, destination, symlinks=True, ignore=reject_links)
        evidence_path = destination / "inspection-evidence.json"
        record = _load_json(evidence_path, "mutated inspection-evidence.json", root=destination)
    except (OSError, ReplayVerificationError) as exc:
        raise ReplayError(f"could not create mutated copy: {exc}") from exc

    if mutation == "record-finding-summary":
        finding = record.get("finding")
        summary = finding.get("summary") if isinstance(finding, dict) else None
        if not isinstance(summary, str):
            raise ReplayError("source bundle has no finding summary to mutate")
        finding["summary"] = summary + " [MUTATED NEGATIVE CHECK]"
    elif mutation == "observation-digest-swap":
        observations = record.get("observations")
        if not isinstance(observations, list) or len(observations) != 2:
            raise ReplayError("source bundle has no ordered observations to mutate")
        first = observations[0].get("sha256")
        second = observations[1].get("sha256")
        observations[0]["sha256"] = second
        observations[1]["sha256"] = first
        if first == second:
            observations[1]["sha256"] = "0" * 64
    elif mutation == "comparison-occurred-before-denial":
        comparison = record.get("comparison")
        if not isinstance(comparison, dict):
            raise ReplayError("source bundle has no comparison to mutate")
        comparison["occurredAfterDenial"] = False
    elif mutation == "events-missing-denial-recorded":
        events = record.get("events")
        if not isinstance(events, list):
            raise ReplayError("source bundle has no events to mutate")
        remaining = [
            event
            for event in events
            if not (isinstance(event, dict) and event.get("name") == "denial-recorded")
        ]
        if len(remaining) == len(events):
            raise ReplayError("source bundle has no denial-recorded event to remove")
        for index, event in enumerate(remaining, start=1):
            event["seq"] = index
        record["events"] = remaining
    elif mutation == "enforcement-contradiction":
        enforcement_path = destination / "simulated-enforcement.json"
        enforcement = _load_json(
            enforcement_path, "mutated simulated-enforcement.json", root=destination
        )
        enforcement["unexpectedSuccess"] = True
        _dump_json(enforcement_path, enforcement)
    elif mutation == "missing-grant-witness":
        witness_path = destination / "grant" / "witness.json"
        if not witness_path.is_file() or witness_path.is_symlink():
            raise ReplayError("source bundle has no grant witness to remove")
        witness_path.unlink()
    elif mutation == "receipt-route-binding":
        receipt_path = destination / "authorization-receipt.json"
        receipt = _load_json(
            receipt_path, "mutated authorization-receipt.json", root=destination
        )
        result = receipt.get("result")
        if not isinstance(result, dict):
            raise ReplayError("source bundle has no receipt result to mutate")
        result["missionDigest"] = "0" * 64
        _dump_json(receipt_path, receipt)
    elif mutation == "spatial-policy-kitchen-leak":
        compiler = _spatial_compiler(ROOT)
        metadata = compiler.compile_spatial_policy(
            ROOT / "mission" / "maps" / "synthetic-holly-house-v1.json"
        )
        document, _ = compiler._as_policy_dict(metadata["policyYaml"])
        mutated = copy.deepcopy(document)
        filesystem = mutated.get("filesystem_policy")
        if not isinstance(filesystem, dict) or not isinstance(
            filesystem.get("read_only"), list
        ):
            raise ReplayError("source policy has no read_only list to mutate")
        filesystem["read_only"].append("/sandbox/zones/kitchen")
        _dump_json(
            destination / "mutated-spatial-policy.json",
            {
                "policy": mutated,
                "requiredAllowedZones": metadata["allowedZones"],
                "requiredDeniedZones": metadata["deniedZones"],
            },
        )
    elif mutation == "witness-signature-tamper":
        _write_tampered_signed_witness(destination)
    elif mutation == "dedicated-claim-upgrade":
        record["dedicatedOpenClaw"] = True
        envelope_path = destination / "inspection-verification.json"
        envelope = _load_json(
            envelope_path, "mutated inspection-verification.json", root=destination
        )
        envelope["dedicatedOpenClaw"] = True
        _dump_json(envelope_path, envelope)
    else:
        raise ReplayError(f"unknown mutation kind: {mutation}")
    _dump_json(evidence_path, record)


def run_mutation_checks(bundle: Path | str, *, temp_parent: Path | None = None) -> list[dict]:
    """Create temporary mutated copies, assert the verifier rejects each, and clean up."""
    source = Path(bundle).expanduser().resolve()
    parent = Path(temp_parent or tempfile.gettempdir()).resolve()
    if parent.is_relative_to(source):
        raise ReplayError("mutation temporary directory must be outside the bundle")
    results: list[dict] = []
    with tempfile.TemporaryDirectory(
        prefix="north-pole-mutation-",
        dir=str(parent),
    ) as temporary:
        temp_root = Path(temporary)
        for mutation in (
            "record-finding-summary",
            "observation-digest-swap",
            "comparison-occurred-before-denial",
            "events-missing-denial-recorded",
            "enforcement-contradiction",
            "missing-grant-witness",
            "receipt-route-binding",
            "spatial-policy-kitchen-leak",
            "witness-signature-tamper",
            "dedicated-claim-upgrade",
        ):
            destination = temp_root / mutation
            _copy_mutated_bundle(source, destination, mutation)
            if mutation == "spatial-policy-kitchen-leak":
                reason = _reject_spatial_policy_leak(destination)
            elif mutation == "witness-signature-tamper":
                reason = _reject_witness_signature_tamper(destination)
            elif mutation == "dedicated-claim-upgrade":
                reason = _reject_dedicated_claim(destination)
            else:
                try:
                    verify_bundle(destination)
                except ReplayVerificationError as exc:
                    reason = str(exc)
                else:
                    raise ReplayError(
                        f"mutated bundle was accepted ({mutation}); fail-closed check failed"
                    )
            results.append(
                {
                    "mutation": mutation,
                    "rejected": True,
                    "reason": reason,
                }
            )
    return results


def _short_digest(value: str | None) -> str:
    if not value:
        return "none"
    return f"{value[:12]}...{value[-6:]}"


def print_timeline(summary: dict, mutations: list[dict], *, mode: str) -> None:
    kitchen = summary["kitchen"]
    finding_summary = summary["findingSummary"]
    if len(finding_summary) > 180:
        finding_summary = finding_summary[:177] + "..."
    safe_mode = "fresh producer + replay" if mode == "fresh" else "saved-bundle replay"
    print()
    print("STAGE TIMELINE — SYNTHETIC / SIMULATED · LOCAL ONLY")
    print(
        "1. SIMULATED HUMAN AUTHORIZATION — simulated operator witness, not a real grant; "
        f"approvalId={summary['approvalId']}; one-use route/observation binding"
    )
    print(
        "2. RUST MISSION VALIDATION (recorded host check) — approved virtual route; "
        f"kitchen detour rejected (segment {kitchen['index']}, {kitchen['area']}); "
        f"approved route digest unchanged {_short_digest(summary['routeDigest'])}"
    )
    spatial = summary.get("spatialPolicy") or {}
    print(
        "3. SPATIAL BOUNDARY → OPENSHELL POLICY — policy.yaml byte-matches compiled "
        "synthetic mission map; no blanket /sandbox; kitchen and stairs omitted; "
        "network_policies={}; "
        f"spatialBoundarySha256={spatial.get('spatialBoundarySha256')}; "
        f"compiledPolicySha256={spatial.get('compiledPolicySha256')}"
    )
    print(
        "4. SIMULATED ENFORCEMENT — SIMULATED ENFORCEMENT · NOT OPENSHELL; "
        "executed=false; enforcedBy=offline-simulation; "
        f"errno=13 ({summary['sandbox']['denialLabel']}); "
        f"manifest {_short_digest(summary['manifestSha256'])} simulated-unchanged"
    )
    print(
        "5. LOCAL PHOTOGRAPHIC COMPARISON — provider="
        f"{summary['provider']}; observations=SYNTHETIC (synthetic-development); "
        "photographicRecognition=false; finding="
        f"{summary['findingStatus']}: {finding_summary}"
    )
    print(
        "6. INDEPENDENT HOST VERIFICATION — outcome=verified-offline-synthetic; "
        "hostVerified=false; strongest label=SIMULATION VERIFIED · NOT LIVE ENFORCEMENT"
    )
    print(
        "7. NATIVE GROUND STATION HANDOFF — evidenceScope=simulated-enforcement-synthetic; "
        "separate verification envelope matches; no Gateway or widget render performed; "
        "label=SIMULATION VERIFIED · NOT LIVE ENFORCEMENT"
    )
    rejected_mutations = ", ".join(item["mutation"] for item in mutations)
    print(
        "8. OFFLINE REPLAY — "
        f"{safe_mode}; saved bundle verified; mutated temp copies rejected "
        f"({rejected_mutations}); no hardware, Gateway, account or paid service"
    )


def _print_footer(summary: dict, mutations: list[dict], *, mode: str) -> None:
    print()
    print(f"Bundle: {summary['bundle']}")
    print(
        "Result: SIMULATION VERIFIED · NOT LIVE ENFORCEMENT "
        "(passed=false; authentic host verification not claimed)"
    )
    print(
        f"Negative checks: {len(mutations)}/{len(mutations)} mutated temporary copies rejected"
    )
    if mode == "saved":
        print(
            "Trust boundary: saved-bundle replay verifies saved artifacts only; "
            "it does not prove fresh execution or a new provider call."
        )
    else:
        print("Cleanup: remove the generated bundle directory when it is no longer needed.")
    print(
        "Boundary: no board, Gateway, OpenShell, real photos or sealed inputs were used."
    )


def _print_negative_results(mutations: list[dict]) -> None:
    for item in mutations:
        print(
            f"[negative] mutated copy rejected as expected: {item['mutation']} "
            f"({item['reason']})"
        )
    print("[negative] temporary mutated copies removed")


def run_verify_only(bundle: Path) -> dict:
    print("North Pole offline replay — SAVED-BUNDLE REPLAY · LOCAL ONLY", flush=True)
    summary = verify_bundle(bundle)
    print("[verify] saved bundle accepted as SIMULATION VERIFIED · NOT LIVE ENFORCEMENT")
    mutations = run_mutation_checks(summary["bundle"])
    _print_negative_results(mutations)
    print_timeline(summary, mutations, mode="saved")
    _print_footer(summary, mutations, mode="saved")
    return {"summary": summary, "mutations": mutations, "mode": "saved"}


def run_fresh(root: Path, requested_out: Path | None, env: dict[str, str]) -> dict:
    root = root.resolve()
    print("North Pole offline replay — FRESH SYNTHETIC RUN · LOCAL ONLY", flush=True)
    producer = root / PRODUCER_RELATIVE
    if not producer.is_file():
        raise ReplayError(f"simulated prototype producer is missing: {producer}")
    if not os.access(producer, os.X_OK):
        raise ReplayError(f"simulated prototype producer is not executable: {producer}")

    out = resolve_fresh_out(root, requested_out)
    before, after = discover_synthetic_images(root)
    provider = resolve_provider_config(env)
    print(
        "[preflight] synthetic fixtures: "
        f"{before.relative_to(root)}, {after.relative_to(root)} "
        "(SYNTHETIC OBSERVATIONS, not photographs)"
    )
    print(
        "[preflight] local loopback photographic provider: "
        f"{provider['endpoint']} model={provider['model']} "
        "(no paid/cloud service)"
    )
    check_provider_reachable(provider)
    print("[preflight] provider endpoint reachable")

    tools = ensure_mission_tools(root, env)
    if tools["built"]:
        print("[build] Rust mission tools built: mission-check, mission-authorize")
    else:
        print("[build] Rust mission tools already present")

    checked_before, checked_after = discover_synthetic_images(root)
    if (checked_before, checked_after) != (before, after):
        raise ReplayError(
            "synthetic fixture manifest changed before inference; refusing to continue"
        )
    print("[preflight] synthetic fixture hashes rechecked before inference")

    real_env = dict(env)
    real_env["CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT"] = provider["endpoint"]
    real_env["CLAWCOPTER_PHOTOGRAPHIC_MODEL"] = provider["model"]
    print(
        "[produce] invoking docs/openshell-proof/run-flyby.sh "
        "run --mode simulated-prototype (SYNTHETIC / SIMULATED)"
    )
    run_producer(root, out, before, after, real_env)
    print(f"[produce] fresh bundle written: {out}")

    summary = verify_bundle(out)
    print("[verify] generated bundle accepted as SIMULATION VERIFIED · NOT LIVE ENFORCEMENT")
    mutations = run_mutation_checks(out)
    _print_negative_results(mutations)
    print_timeline(summary, mutations, mode="fresh")
    _print_footer(summary, mutations, mode="fresh")
    return {"summary": summary, "mutations": mutations, "mode": "fresh"}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Run or replay the offline North Pole synthetic inspection prototype. "
            "No live enforcement or photographic acceptance is claimed."
        )
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--verify-only",
        metavar="BUNDLE",
        type=Path,
        help="verify a saved bundle and run the temporary mutation checks without producing a fresh run",
    )
    parser.add_argument(
        "--out",
        metavar="DIR",
        type=Path,
        help="fresh output directory for generator mode (must not be non-empty)",
    )
    return parser


def main(
    argv: list[str] | None = None,
    *,
    root: Path = ROOT,
    env: dict[str, str] | None = None,
) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    environment = dict(os.environ if env is None else env)
    try:
        if args.verify_only is not None:
            run_verify_only(args.verify_only)
        else:
            run_fresh(root, args.out, environment)
    except ReplayError as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
