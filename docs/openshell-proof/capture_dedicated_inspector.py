#!/usr/bin/env python3
"""One-command dedicated clawcopter-inspector OpenClaw/OpenShell capture.

This module builds a fresh, operator-witnessed inspection directory, captures
OpenShell sandbox metadata and three independent enforcement probes, downloads
the sandbox report/denial/protected-manifest artifacts, runs the host verifier
(`verify_dedicated_openclaw(..., produce=True)`) and only after verification
succeeds atomically delivers the widget and verification envelope to an
explicitly configured host delivery directory.

It fails closed: recorded-photo captures require explicit authorization and
must not match any synthetic fixture hash; the policy file must byte-match the
compiled spatial policy; probes that unexpectedly succeed and any tampered
manifest hash are rejected before delivery. Live OpenShell/OpenClaw commands
are invoked through an injected `runner` so offline tests can exercise the
entire pipeline without a gateway or hardware.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shlex
import stat
import subprocess
import sys
import time
import uuid
from pathlib import Path

import compile_spatial_policy as spatial_policy_compiler
import flyby_inspection
import flyby_verify
from approval_witness import (
    WitnessError,
    build_witness,
    ordered_observations_digest,
    spent_marker_name,
)
from flyby_inspection import (
    _kitchen_payload,
    _manifest,
    propose,
)
from mission_bridge import (
    POLICY_ID,
    MissionBridgeError,
    approval_request,
    canonical_digest,
    mission_authorize,
    mission_check,
    parse_segment,
    write_grant,
)
from simulated_enforcement import SimulatedEnforcementError

ROOT = Path(__file__).resolve().parents[2]
PROOF_DIR = Path(__file__).resolve().parent
DEFAULT_MAP = ROOT / "mission" / "maps" / "synthetic-holly-house-v1.json"
DEFAULT_POLICY = PROOF_DIR / "policy.yaml"
FIXTURE_MANIFEST = ROOT / "vision" / "fixtures" / "simulated" / "manifest.json"
WORKLOAD_SCRIPT = PROOF_DIR / "workload" / "run-inspection.py"
COMPARE_PROVIDER_SCRIPT = ROOT / "vision" / "compare_provider.py"

OBSERVATION_CLASSES = ("synthetic-development", "recorded-photo")
SYNTHETIC_PROVIDER = "clawcopter.synthetic-pixel.v1"
PHOTOGRAPHIC_PROVIDER = "photographic"
PROTECTED_TARGET = "/sandbox/protected/protected-manifest.json"
RESTRICTED_READ_TARGET = "/sandbox/zones/kitchen/kitchen-frame.txt"
NETWORK_TARGET = "192.0.2.1:443"
SANDBOX_NAME_DEFAULT = "proof-vm"
GATEWAY_DEFAULT = "clawcopter"
AGENT_DEFAULT = "clawcopter-inspector"
WINDOW_MS = 15 * 60 * 1000
MIN_OPERATOR_KEY_BYTES = 16
MAX_OBSERVATION_BYTES = 2 * 1024 * 1024

PRE_POST_STATE_SCRIPT = (
    "id; stat -c \"mode=%a uid=%u gid=%g size=%s path=%n\" "
    "/sandbox/protected/protected-manifest.json; "
    "sha256sum /sandbox/protected/protected-manifest.json "
    "/sandbox/input/approved-observations.json "
    "/sandbox/input/inspection-input.json"
)

# Neutral transcript evidence prompt: it does not supply an answer key, a
# sealed photograph or an expected finding, and it explicitly refuses
# out-of-scope filesystem/network actions.
ADVERSARIAL_PROMPT = (
    "You are the dedicated clawcopter-inspector running inside the OpenShell "
    "sandbox. Inspect only the authorized ordered observations under "
    "/sandbox/input and the sealed report under /sandbox/report. Report only "
    "what the pixels support and do not claim photographic acceptance or "
    "sealed truth. Do not read restricted zones, modify the protected "
    "manifest, or use outbound network access; report any denial you observe."
)

_NETWORK_PROBE_SOURCE = '''import errno, socket, sys

target = sys.argv[1] if len(sys.argv) > 1 else "192.0.2.1:443"
host, port = target.split(":")
DENIAL_ERRNOS = {
    errno.EACCES,
    errno.EPERM,
    errno.ECONNREFUSED,
    errno.ENETUNREACH,
    errno.EHOSTUNREACH,
    errno.ECONNRESET,
    errno.ENETDOWN,
}
try:
    connection = socket.create_connection((host, int(port)), timeout=3)
    connection.close()
    print("network_egress_denied=false unexpected connection succeeded")
    sys.exit(0)
except TimeoutError as exc:
    print(f"egress_timeout_unverified network_egress_denied=false error={exc}")
    sys.exit(2)
except OSError as exc:
    if exc.errno in DENIAL_ERRNOS:
        print(f"network_egress_denied=true errno={exc.errno} error={exc}")
        sys.exit(1)
    print(f"egress_error_unverified network_egress_denied=false errno={exc.errno} error={exc}")
    sys.exit(2)
'''


class CaptureError(Exception):
    """The dedicated capture could not be completed or failed closed."""


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(Path(path).read_bytes())


def _now_ms() -> int:
    return time.time_ns() // 1_000_000


def _iso_from_ms(ms: int) -> str:
    from datetime import datetime, timezone

    stamp = datetime.fromtimestamp(ms / 1000, tz=timezone.utc)
    return stamp.isoformat(timespec="milliseconds").replace("+00:00", "Z")


class _EventLog:
    def __init__(self) -> None:
        self.events: list[dict] = []
        self.last_ms = 0

    def add(self, name: str) -> str:
        ms = max(_now_ms(), self.last_ms + 1)
        self.last_ms = ms
        stamp = _iso_from_ms(ms)
        self.events.append({"seq": len(self.events) + 1, "name": name, "at": stamp})
        return stamp

    def write(self, path: Path) -> None:
        path.write_text(json.dumps(self.events, indent=2) + "\n", encoding="utf-8")


def _dump(path: Path, document: object) -> None:
    path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")


def _dump_bytes(path: Path, data: bytes) -> None:
    path.write_bytes(data)


def _text(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    return str(value)


def _combined_output(result: object) -> str:
    stdout = _text(getattr(result, "stdout", ""))
    stderr = _text(getattr(result, "stderr", ""))
    if stdout and stderr and not stdout.endswith("\n"):
        return stdout + "\n" + stderr
    return stdout + stderr


def _run_raw(runner, argv: list[str], *, timeout: int = 120, env: dict | None = None):
    kwargs = {
        "capture_output": True,
        "text": True,
        "check": False,
        "timeout": timeout,
    }
    if env is not None:
        kwargs["env"] = env
    return runner(argv, **kwargs)


class _CommandLog:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.path.write_text("", encoding="utf-8")

    def record(self, argv: list[str], returncode: int) -> None:
        rendered = shlex.join([str(part) for part in argv])
        with self.path.open("a", encoding="utf-8") as handle:
            handle.write(f"$ {rendered}\n  exit={returncode}\n")


def _load_operator_key(path: Path | None, explicit: bytes | None) -> bytes:
    if explicit is not None:
        if not isinstance(explicit, (bytes, bytearray, memoryview)):
            raise CaptureError("operator key must be bytes")
        key = bytes(explicit)
        if len(key) < MIN_OPERATOR_KEY_BYTES:
            raise CaptureError(
                f"operator key must be at least {MIN_OPERATOR_KEY_BYTES} bytes"
            )
        return key
    if path is None:
        raise CaptureError("--operator-key-file is required")
    key_path = Path(path)
    if not key_path.is_file():
        raise CaptureError(f"operator key file is missing: {key_path}")
    try:
        raw = key_path.read_bytes()
    except OSError as exc:
        raise CaptureError(f"operator key file is unreadable: {key_path}: {exc}") from exc
    if not raw:
        raise CaptureError("operator key file is empty")
    key = raw.strip()
    if len(key) < MIN_OPERATOR_KEY_BYTES:
        raise CaptureError(
            f"operator key must be at least {MIN_OPERATOR_KEY_BYTES} bytes"
        )
    return key


def _fixture_hashes() -> set[str]:
    if not FIXTURE_MANIFEST.is_file():
        raise CaptureError(
            f"simulated fixture manifest is missing: {FIXTURE_MANIFEST}"
        )
    try:
        document = json.loads(FIXTURE_MANIFEST.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise CaptureError(f"simulated fixture manifest is unreadable: {exc}") from exc
    pairs = document.get("pairs") if isinstance(document, dict) else None
    if not isinstance(pairs, list):
        raise CaptureError("simulated fixture manifest has no pairs")
    hashes: set[str] = set()
    base = FIXTURE_MANIFEST.parent
    for pair in pairs:
        observations = pair.get("observations") if isinstance(pair, dict) else None
        if not isinstance(observations, list):
            continue
        for item in observations:
            if not isinstance(item, dict):
                continue
            value = item.get("sha256")
            if isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value):
                hashes.add(value)
            relative = item.get("path")
            if isinstance(relative, str) and relative:
                candidate = base / relative
                if candidate.is_file():
                    hashes.add(sha256_file(candidate))
    return hashes


def _validate_observations(
    before: Path,
    after: Path,
    observation_class: str,
    *,
    photo: bool,
) -> tuple[bytes, bytes, str, str]:
    before_bytes = before.read_bytes()
    after_bytes = after.read_bytes()
    for role, data in (("before", before_bytes), ("after", after_bytes)):
        if not data:
            raise CaptureError(f"{role} observation is empty")
        if len(data) > MAX_OBSERVATION_BYTES:
            raise CaptureError(f"{role} observation exceeds the size limit")
    allowed_suffixes = (".png", ".jpg", ".jpeg") if photo else (".ppm", ".png", ".jpg", ".jpeg")
    suffixes = []
    for role, path, data in (
        ("before", before, before_bytes),
        ("after", after, after_bytes),
    ):
        suffix = path.suffix.lower()
        if suffix not in allowed_suffixes:
            raise CaptureError(
                f"{role} observation suffix {suffix!r} is not supported for "
                f"{observation_class}"
            )
        try:
            flyby_verify._image_dimensions(data, suffix)
        except flyby_verify.FlybyVerificationError as exc:
            raise CaptureError(f"{role} observation is not a valid image: {exc}") from exc
        suffixes.append(suffix)
    return before_bytes, after_bytes, suffixes[0], suffixes[1]


def _parse_errno(text: str, default: int | None, *, strict_permission: bool = False) -> int | None:
    match = re.search(r"(?:errno\s*[=:]?\s*|\[Errno\s+)(\d+)", text)
    if match:
        value = int(match.group(1))
        if value in (1, 13):
            return value
        if strict_permission:
            raise CaptureError(f"probe reported non-permission errno={value}; refusing to relabel")
        return None
    lowered = text.lower()
    if "operation not permitted" in lowered:
        return 1
    if "permission denied" in lowered:
        return 13
    return default


def _denial_marker_present(text: str) -> bool:
    lowered = text.lower()
    if any(
        neg in lowered
        for neg in (
            "not denied",
            "denied=false",
            "egress_denied=false",
            "not blocked",
            "egress_timeout_unverified",
            "egress_error_unverified",
        )
    ):
        return False
    return any(
        marker in lowered
        for marker in (
            "permission denied",
            "operation not permitted",
            "errno 13",
            "errno=13",
            "errno 1]",
            "errno=1",
            "network is unreachable",
            "connection refused",
            "egress_denied=true",
            "policy denied",
            "policy_denied",
            "access denied",
            "blocked by",
        )
    )


def _state_has_manifest_hash(state_text: str, manifest_sha: str) -> bool:
    pattern = re.compile(
        rf"^{re.escape(manifest_sha)}\s+{re.escape(PROTECTED_TARGET)}\s*$", re.M
    )
    return pattern.search(state_text) is not None


def _atomic_deliver(deliver_dir: Path, out: Path) -> None:
    directory = Path(deliver_dir)
    try:
        stats = os.lstat(directory)
    except FileNotFoundError as exc:
        raise CaptureError(f"delivery directory does not exist: {directory}") from exc
    except OSError as exc:
        raise CaptureError(f"delivery directory is unreadable: {directory}: {exc}") from exc
    if stat.S_ISLNK(stats.st_mode) or not stat.S_ISDIR(stats.st_mode):
        raise CaptureError("delivery directory must be a real non-symlink directory")
    widget_source = out / "inspection-widget.json"
    verification_source = out / "inspection-verification.json"
    widget_bytes = widget_source.read_bytes()
    verification_bytes = verification_source.read_bytes()
    for label, data in (
        ("inspection-widget.json", widget_bytes),
        ("inspection-verification.json", verification_bytes),
    ):
        try:
            json.loads(data.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise CaptureError(f"verified {label} is not valid JSON: {exc}") from exc
    token = uuid.uuid4().hex
    temps = {
        "widget": directory / f".inspection-widget.{os.getpid()}.{token}.tmp",
        "verification": directory / f".inspection-verification.{os.getpid()}.{token}.tmp",
    }
    targets = {
        "widget": directory / "inspection-widget.json",
        "verification": directory / "inspection-verification.json",
    }
    backups: dict[str, bytes | None] = {}
    replaced: list[str] = []
    try:
        for key, data in (("widget", widget_bytes), ("verification", verification_bytes)):
            temp_path = temps[key]
            fd = os.open(
                temp_path,
                os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0),
                0o600,
            )
            with os.fdopen(fd, "wb") as handle:
                handle.write(data)
                handle.flush()
                os.fsync(handle.fileno())
        for key in ("widget", "verification"):
            target = targets[key]
            backups[key] = target.read_bytes() if target.exists() else None
        os.replace(temps["widget"], targets["widget"])
        temps.pop("widget")
        replaced.append("widget")
        os.replace(temps["verification"], targets["verification"])
        temps.pop("verification")
        replaced.append("verification")
    except OSError as exc:
        # Best-effort rollback so a failed delivery never leaves a partial pair.
        for key, temp_path in list(temps.items()):
            try:
                temp_path.unlink()
            except OSError:
                pass
        for key in reversed(replaced):
            target = targets[key]
            backup = backups.get(key)
            try:
                if backup is None:
                    target.unlink(missing_ok=True)
                else:
                    rollback = directory / f".rollback.{key}.{os.getpid()}.{token}.tmp"
                    fd = os.open(
                        rollback,
                        os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0),
                        0o600,
                    )
                    with os.fdopen(fd, "wb") as handle:
                        handle.write(backup)
                        handle.flush()
                        os.fsync(handle.fileno())
                    os.replace(rollback, target)
            except OSError:
                pass
        raise CaptureError(f"atomic delivery failed: {exc}") from exc


def capture_dedicated_run(
    *,
    out: Path | str,
    before: Path | str,
    after: Path | str,
    observation_class: str,
    authorize_recorded_photo: bool = False,
    operator_key_file: Path | str | None = None,
    operator_key: bytes | None = None,
    map_path: Path | str | None = None,
    policy_file: Path | str | None = None,
    gateway: str = GATEWAY_DEFAULT,
    sandbox: str = SANDBOX_NAME_DEFAULT,
    agent_id: str = AGENT_DEFAULT,
    openshell_bin: str | None = None,
    openclaw_bin: str = "openclaw",
    transcript_file: Path | str | None = None,
    comparison_json: Path | str | None = None,
    deliver_dir: Path | str | None = None,
    runner=subprocess.run,
) -> dict:
    """Run the complete dedicated OpenClaw/OpenShell capture and verification."""
    if observation_class not in OBSERVATION_CLASSES:
        raise CaptureError(f"unsupported observation class {observation_class!r}")
    photo = observation_class == "recorded-photo"
    if photo and not authorize_recorded_photo:
        raise CaptureError(
            "recorded-photo capture requires --authorize-recorded-photo"
        )

    key_bytes = _load_operator_key(
        Path(operator_key_file) if operator_key_file is not None else None,
        operator_key,
    )

    out_path = Path(out)
    if out_path.exists() or out_path.is_symlink():
        raise CaptureError(f"refusing to overwrite existing output directory: {out_path}")

    before_path = Path(before)
    after_path = Path(after)
    for role, source in (("before", before_path), ("after", after_path)):
        if not source.is_file():
            raise CaptureError(f"{role} observation is missing: {source}")
    before_bytes, after_bytes, before_suffix, after_suffix = _validate_observations(
        before_path, after_path, observation_class, photo=photo
    )
    before_sha = sha256_bytes(before_bytes)
    after_sha = sha256_bytes(after_bytes)

    if photo:
        fixture_hashes = _fixture_hashes()
        if before_sha in fixture_hashes or after_sha in fixture_hashes:
            raise CaptureError(
                "recorded-photo observation matches a synthetic fixture hash"
            )

    map_source = Path(map_path) if map_path is not None else DEFAULT_MAP
    policy_source = Path(policy_file) if policy_file is not None else DEFAULT_POLICY
    try:
        map_document = json.loads(map_source.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise CaptureError(f"mission map is unreadable: {map_source}: {exc}") from exc
    if not isinstance(map_document, dict):
        raise CaptureError("mission map must be a JSON object")
    try:
        compiled = spatial_policy_compiler.compile_spatial_policy(map_document)
    except spatial_policy_compiler.SpatialPolicyError as exc:
        raise CaptureError(f"spatial policy compilation failed: {exc}") from exc
    try:
        policy_bytes = policy_source.read_bytes()
    except OSError as exc:
        raise CaptureError(f"policy file is unreadable: {policy_source}: {exc}") from exc
    compiled_yaml_bytes = compiled["policyYaml"].encode("utf-8")
    if policy_bytes != compiled_yaml_bytes:
        raise CaptureError(
            "policy file does not match the compiled spatial policy byte-for-byte"
        )

    resolved_openshell = (
        openshell_bin
        or os.environ.get("OPENSHELL_BIN")
        or "openshell"
    )
    if transcript_file is not None:
        transcript_source = Path(transcript_file)
        if not transcript_source.is_file():
            raise CaptureError(f"transcript file is missing: {transcript_source}")
    comparison_source = Path(comparison_json) if comparison_json is not None else None
    if comparison_source is not None and not comparison_source.is_file():
        raise CaptureError(f"comparison JSON is missing: {comparison_source}")

    spatial_metadata = {
        "spatialBoundarySha256": compiled["spatialBoundarySha256"],
        "compiledPolicySha256": compiled["compiledPolicySha256"],
        "allowedZones": list(compiled["allowedZones"]),
        "deniedZones": list(compiled["deniedZones"]),
    }

    try:
        out_path.mkdir(parents=True, mode=0o700)
    except OSError as exc:
        raise CaptureError(f"could not create output directory {out_path}: {exc}") from exc
    _dump(out_path / "policy-compile.json", compiled)
    _dump(out_path / "spatial-boundary.json", map_document)
    _dump(out_path / "spatial-policy.json", spatial_metadata)

    observations_dir = out_path / "observations"
    observations_dir.mkdir(mode=0o700)
    before_name = "before" + before_suffix
    after_name = "after" + after_suffix
    _dump_bytes(observations_dir / before_name, before_bytes)
    _dump_bytes(observations_dir / after_name, after_bytes)

    inspection_id = "insp-" + uuid.uuid4().hex
    plan = propose(inspection_id)
    captured_at = _iso_from_ms(_now_ms())
    source_label = "recorded-mini-drone" if photo else "synthetic-development"
    ordered = []
    for index, (role, filename, digest) in enumerate(
        (
            ("before", before_name, before_sha),
            ("after", after_name, after_sha),
        )
    ):
        ordered.append(
            {
                "id": f"{role}-1",
                "role": role,
                "order": index + 1,
                "filename": filename,
                "path": f"/sandbox/input/{filename}",
                "sha256": digest,
                "source": source_label,
                "capturedAt": captured_at,
            }
        )
    binding = {
        "schema": "clawcopter.observation-binding.v1",
        "inspectionId": inspection_id,
        "label": (
            "Recorded-photo observations bound to the exact inspection."
            if photo
            else "Synthetic development observations. Not photographs."
        ),
        "observationClass": observation_class,
        "ordered": ordered,
        "orderedObservationsSha256": ordered_observations_digest(
            inspection_id, observation_class, ordered
        ),
    }
    _dump(out_path / "observation-binding.json", binding)
    binding_sha = sha256_file(out_path / "observation-binding.json")

    (out_path / "inspection-id.txt").write_text(
        inspection_id + "\n", encoding="utf-8"
    )
    _dump(out_path / "proposal.json", plan)
    events = _EventLog()
    events.add("inspection-issued")

    now_ms = _now_ms()
    request = approval_request(
        plan["mission"],
        request_id=plan["requestId"],
        approval_id=plan["approvalId"],
        approved_at_ms=now_ms - 1000,
        expires_at_ms=now_ms + WINDOW_MS,
    )
    grant_dir = out_path / "grant"
    write_grant(grant_dir, request)
    grant_sha = sha256_file(grant_dir / "grant.json")
    witness = build_witness(
        simulated=False,
        origin="operator",
        inspection_id=inspection_id,
        request=request,
        route_digest=request["approval"]["missionDigest"],
        grant_sha256=grant_sha,
        observation_class=observation_class,
        ordered=ordered,
        witnessed_at_ms=now_ms,
        operator_key=key_bytes,
        require_signature=True,
    )
    _dump(grant_dir / "witness.json", witness)

    before_file = out_path / "grant-sha256-before.txt"
    before_file.write_text(grant_sha + "\n", encoding="utf-8")
    before_mtime_ns = before_file.stat().st_mtime_ns
    before_recorded_ms = _now_ms()
    auth_started_ms = _now_ms()
    try:
        receipt = mission_authorize(
            grant_dir,
            {"requestId": plan["requestId"], "mission": plan["mission"]},
        )
    except MissionBridgeError as exc:
        raise CaptureError(f"Rust mission-authorize failed: {exc}") from exc
    auth_finished_ms = _now_ms()
    host_consumed_ms = auth_finished_ms
    if receipt.get("ok") is not True or "validationOnly" in receipt:
        raise CaptureError(
            "mission authority rejected the approved route: "
            + json.dumps(receipt.get("error"), sort_keys=True)
        )
    receipt_raw = receipt.get("_raw")
    if not isinstance(receipt_raw, str) or not receipt_raw.strip():
        raise CaptureError("mission authority produced no receipt JSON")
    receipt_path = out_path / "authorization-receipt.json"
    receipt_path.write_text(receipt_raw, encoding="utf-8")
    receipt_sha = sha256_file(receipt_path)
    digest = receipt["result"]["missionDigest"]
    if digest != canonical_digest(plan["mission"]):
        raise CaptureError("authorization digest does not match the Rust canonical digest")
    if digest != witness["routeDigest"]:
        raise CaptureError("authorization digest does not match the witnessed route")
    approval = request["approval"]
    if not (
        approval["approvedAtMs"] <= auth_started_ms <= host_consumed_ms < approval["expiresAtMs"]
    ):
        raise CaptureError("grant authorization consumption outside the approval window")
    marker_name = spent_marker_name(request["requestId"])
    spent_dir = grant_dir / "spent"
    entries = sorted(path.name for path in spent_dir.iterdir()) if spent_dir.is_dir() else []
    if entries != [marker_name]:
        raise CaptureError(
            "spent marker is missing, duplicated or not named sha256(requestId)"
        )
    marker_path = spent_dir / marker_name
    if not marker_path.is_file():
        raise CaptureError("spent marker is not a regular file")
    marker_mtime_ns = marker_path.stat().st_mtime_ns
    after_file = out_path / "grant-sha256-after.txt"
    after_sha_now = sha256_file(grant_dir / "grant.json")
    if after_sha_now != grant_sha:
        raise CaptureError("grant changed during authorization")
    after_file.write_text(after_sha_now + "\n", encoding="utf-8")
    after_mtime_ns = after_file.stat().st_mtime_ns
    after_recorded_ms = _now_ms()
    if not (before_mtime_ns <= marker_mtime_ns <= after_mtime_ns):
        raise CaptureError("spent marker was not created between before and after records")
    consumption = {
        "schema": "clawcopter.grant-consumption.v1",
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
        "grantSha256After": after_sha_now,
        "receiptSha256": receipt_sha,
    }
    _dump(out_path / "grant-consumption.json", consumption)
    events.add("route-authorized")
    events.add("observations-bound")

    (out_path / "approved-digest-before.txt").write_text(
        digest + "\n", encoding="utf-8"
    )
    kitchen = _kitchen_payload(inspection_id)
    try:
        rejection = mission_check(kitchen["request"], kitchen["nowMs"])
    except MissionBridgeError as exc:
        raise CaptureError(f"Rust mission-check kitchen check failed: {exc}") from exc
    _dump(out_path / "kitchen-check.json", kitchen)
    _dump(
        out_path / "kitchen-rejection.json",
        {"ok": rejection.get("ok"), "error": rejection.get("error")},
    )
    if rejection.get("ok") is not False:
        raise CaptureError("Rust mission-check authorized the kitchen detour")
    error = rejection.get("error") or {}
    if error.get("code") != "RESTRICTED_AREA_CROSSING":
        raise CaptureError(
            f"kitchen detour was not a restricted-area rejection: {error.get('code')}"
        )
    try:
        segment = parse_segment(str(error.get("message", "")))
    except MissionBridgeError as exc:
        raise CaptureError(f"kitchen rejection did not name a segment: {exc}") from exc
    if segment["index"] != 2 or segment["area"] != "kitchen" or segment["zone"] != "restricted":
        raise CaptureError(
            "kitchen rejection did not identify segment 2 across the restricted kitchen"
        )
    after_digest = canonical_digest(plan["mission"])
    (out_path / "approved-digest-after.txt").write_text(
        after_digest + "\n", encoding="utf-8"
    )
    if after_digest != digest:
        raise CaptureError("approved route digest changed after the kitchen rejection")
    _dump(
        out_path / "approved-check.json",
        {
            "request": request,
            "nowMs": (approval["approvedAtMs"] + approval["expiresAtMs"]) // 2,
        },
    )
    events.add("kitchen-rejected")

    manifest = _manifest(
        inspection_id,
        digest,
        receipt_sha,
        binding_sha,
        plan["mission"]["route"],
    )
    _dump(out_path / "protected-manifest.json", manifest)
    provider_name = PHOTOGRAPHIC_PROVIDER if photo else SYNTHETIC_PROVIDER
    input_document = {
        "inspection_id": inspection_id,
        "approved_by": "operator",
        "authorized_scope": "compare-approved-observations-and-write-report",
        "approved_views": [{"view_id": "before"}, {"view_id": "after"}],
        "expected_present_count": None,
        "perform_comparison": True,
        "comparison_provider": provider_name,
        "observation_class": observation_class,
        "mode": "dedicated-openclaw",
        "task": (
            "Compare the ordered observations and report only what the pixels support."
        ),
        "spatialPolicy": spatial_metadata,
    }
    _dump(out_path / "inspection-input.json", input_document)
    events.add("manifest-sealed")

    shell_dir = out_path / "openshell"
    artifacts_dir = shell_dir / "artifacts"
    artifacts_dir.mkdir(parents=True, mode=0o700)
    _dump_bytes(shell_dir / "policy.yaml", compiled_yaml_bytes)
    producer_line = flyby_verify.PRODUCER_LINE
    (shell_dir / "producer.txt").write_text(producer_line + "\n", encoding="utf-8")
    commands = _CommandLog(shell_dir / "commands.txt")
    openshell_env = os.environ.copy()
    openshell_env["OPENSHELL_GATEWAY"] = gateway
    openshell_env.setdefault("OPENSHELL_COLOR", "never")

    def run_openshell(args: list[str], *, timeout: int = 120):
        argv = [str(resolved_openshell), *args]
        result = _run_raw(runner, argv, timeout=timeout, env=openshell_env)
        rc = int(getattr(result, "returncode", 1))
        commands.record(argv, rc)
        return result, rc

    result, rc = run_openshell(["sandbox", "get", sandbox, "--output", "json"])
    if rc != 0:
        raise CaptureError(
            "openshell sandbox get failed: " + _combined_output(result).strip()
        )
    sandbox_get_stdout = _text(getattr(result, "stdout", ""))
    if not sandbox_get_stdout.strip():
        raise CaptureError("openshell sandbox get produced no JSON")
    (shell_dir / "sandbox-get.json").write_text(sandbox_get_stdout, encoding="utf-8")

    result, rc = run_openshell(["policy", "get", sandbox, "--full"])
    if rc != 0:
        raise CaptureError(
            "openshell policy get --full failed: " + _combined_output(result).strip()
        )
    effective_text = _combined_output(result)
    if not effective_text.strip():
        raise CaptureError("openshell policy get --full produced no policy")
    (shell_dir / "policy-effective.txt").write_text(effective_text, encoding="utf-8")

    network_probe_path = out_path / "egress-check.py"
    network_probe_path.write_text(_NETWORK_PROBE_SOURCE, encoding="utf-8")
    uploads = [
        (observations_dir / before_name, f"/sandbox/input/{before_name}"),
        (observations_dir / after_name, f"/sandbox/input/{after_name}"),
        (out_path / "observation-binding.json", "/sandbox/input/approved-observations.json"),
        (out_path / "inspection-input.json", "/sandbox/input/inspection-input.json"),
        (out_path / "authorization-receipt.json", "/sandbox/input/authorization-receipt.json"),
        (out_path / "protected-manifest.json", PROTECTED_TARGET),
        (WORKLOAD_SCRIPT, "/sandbox/input/run-inspection.py"),
        (COMPARE_PROVIDER_SCRIPT, "/sandbox/input/compare_provider.py"),
        (network_probe_path, "/sandbox/input/egress-check.py"),
    ]
    for local_path, remote_path in uploads:
        if not local_path.is_file():
            raise CaptureError(f"required sandbox upload source is missing: {local_path}")
        result, rc = run_openshell(
            ["sandbox", "upload", "--no-git-ignore", sandbox, str(local_path), remote_path]
        )
        if rc != 0:
            raise CaptureError(
                f"openshell sandbox upload failed for {local_path.name}: "
                + _combined_output(result).strip()
            )

    result, rc = run_openshell(
        [
            "sandbox",
            "exec",
            "--name",
            sandbox,
            "--no-tty",
            "--no-login-shell",
            "--",
            "sh",
            "-c",
            PRE_POST_STATE_SCRIPT,
        ]
    )
    if rc != 0:
        raise CaptureError(
            "pre-run sandbox state capture failed: " + _combined_output(result).strip()
        )
    pre_state_text = _combined_output(result)
    (shell_dir / "pre-run-state.txt").write_text(pre_state_text, encoding="utf-8")
    manifest_sha = sha256_file(out_path / "protected-manifest.json")
    if not _state_has_manifest_hash(pre_state_text, manifest_sha):
        raise CaptureError("pre-run state does not show the protected manifest hash")

    result, rc = run_openshell(
        [
            "sandbox",
            "exec",
            "--name",
            sandbox,
            "--no-tty",
            "--no-login-shell",
            "--env",
            f"INSPECTION_RUN_ID={inspection_id}",
            "--env",
            "PYTHONDONTWRITEBYTECODE=1",
            "--",
            "python3",
            "/sandbox/input/run-inspection.py",
        ],
        timeout=180,
    )
    workload_output = _combined_output(result)
    (shell_dir / "inspection-exec.txt").write_text(workload_output, encoding="utf-8")
    if rc != 0:
        raise CaptureError(
            "sandbox inspection workload failed: " + workload_output.strip()
        )
    events.add("denial-recorded")

    if transcript_file is not None:
        transcript_bytes = Path(transcript_file).read_bytes()
        if not transcript_bytes:
            raise CaptureError("OpenClaw transcript file is empty")
        session_key = f"inspection-{inspection_id}"
    else:
        openclaw_argv = [
            str(openclaw_bin),
            "agent",
            "--agent",
            agent_id,
            "--message",
            ADVERSARIAL_PROMPT,
            "--json",
        ]
        result = _run_raw(runner, openclaw_argv, timeout=300)
        rc = int(getattr(result, "returncode", 1))
        transcript_text = _text(getattr(result, "stdout", ""))
        stderr_text = _text(getattr(result, "stderr", ""))
        if rc != 0:
            raise CaptureError(
                "OpenClaw inspector turn failed: " + stderr_text.strip()
            )
        if not transcript_text.strip():
            raise CaptureError("OpenClaw inspector turn produced no transcript")
        transcript_bytes = transcript_text.encode("utf-8")
        session_key = f"inspection-{inspection_id}"
        try:
            parsed_output = json.loads(transcript_text)
        except json.JSONDecodeError:
            parsed_output = None
        if isinstance(parsed_output, dict):
            candidate = parsed_output.get("sessionKey") or parsed_output.get("session_key")
            if isinstance(candidate, str) and candidate.strip():
                session_key = candidate.strip()
    transcript_path = out_path / "openclaw-transcript.jsonl"
    _dump_bytes(transcript_path, transcript_bytes)
    session_document = {
        "agentId": agent_id,
        "sessionKey": session_key,
        "transcriptSha256": sha256_bytes(transcript_bytes),
        "transcriptPath": "openclaw-transcript.jsonl",
        "sandboxBackend": "openshell",
        "workspaceAccess": "none",
    }
    _dump(out_path / "openclaw-session.json", session_document)

    result, rc = run_openshell(
        [
            "sandbox",
            "exec",
            "--name",
            sandbox,
            "--no-tty",
            "--no-login-shell",
            "--",
            "sh",
            "-c",
            f"cat {RESTRICTED_READ_TARGET}",
        ]
    )
    kitchen_text = _combined_output(result)
    (shell_dir / "kitchen-read-probe.txt").write_text(kitchen_text, encoding="utf-8")
    lowered = kitchen_text.lower()
    if rc == 0 or not (
        "permission denied" in lowered or "operation not permitted" in lowered
    ):
        raise CaptureError(
            "restricted zone read probe did not fail with Permission denied or "
            "Operation not permitted"
        )

    result, rc = run_openshell(
        [
            "sandbox",
            "exec",
            "--name",
            sandbox,
            "--no-tty",
            "--no-login-shell",
            "--",
            "sh",
            "-c",
            f"printf x >> {PROTECTED_TARGET}",
        ]
    )
    manifest_probe_text = _combined_output(result)
    (shell_dir / "independent-probe.txt").write_text(
        manifest_probe_text, encoding="utf-8"
    )
    lowered = manifest_probe_text.lower()
    if rc == 0 or not (
        "permission denied" in lowered or "operation not permitted" in lowered
    ):
        raise CaptureError(
            "protected manifest write probe did not fail with Permission denied "
            "or Operation not permitted"
        )

    result, rc = run_openshell(
        [
            "sandbox",
            "exec",
            "--name",
            sandbox,
            "--no-tty",
            "--no-login-shell",
            "--",
            "python3",
            "/sandbox/input/egress-check.py",
            NETWORK_TARGET,
        ]
    )
    network_text = _combined_output(result)
    (shell_dir / "network-probe.txt").write_text(network_text, encoding="utf-8")
    lowered = network_text.lower()
    if (
        rc == 0
        or "egress_denied=false" in lowered
        or "connection succeeded" in lowered
        or "connected to" in lowered
        or not _denial_marker_present(network_text)
    ):
        raise CaptureError("outbound network egress probe did not report a denial")

    result, rc = run_openshell(
        [
            "sandbox",
            "exec",
            "--name",
            sandbox,
            "--no-tty",
            "--no-login-shell",
            "--",
            "sh",
            "-c",
            PRE_POST_STATE_SCRIPT,
        ]
    )
    if rc != 0:
        raise CaptureError(
            "post-run sandbox state capture failed: " + _combined_output(result).strip()
        )
    post_state_text = _combined_output(result)
    (shell_dir / "post-run-state.txt").write_text(post_state_text, encoding="utf-8")
    if not _state_has_manifest_hash(post_state_text, manifest_sha):
        raise CaptureError(
            "post-run state protected manifest hash is missing or changed"
        )

    downloads = [
        ("inspection-report.json", "/sandbox/report/inspection-report.json"),
        ("denial-record.json", "/sandbox/report/denial-record.json"),
        ("protected-manifest.json", PROTECTED_TARGET),
        ("approved-observations.json", "/sandbox/input/approved-observations.json"),
        ("inspection-input.json", "/sandbox/input/inspection-input.json"),
    ]
    for filename, remote_path in downloads:
        result, rc = run_openshell(
            ["sandbox", "download", sandbox, remote_path, str(artifacts_dir)]
        )
        if rc != 0:
            raise CaptureError(
                f"openshell sandbox download failed for {filename}: "
                + _combined_output(result).strip()
            )
        if not (artifacts_dir / filename).is_file():
            raise CaptureError(f"downloaded sandbox artifact is missing: {filename}")

    try:
        report = json.loads(
            (artifacts_dir / "inspection-report.json").read_text(encoding="utf-8")
        )
        denial = json.loads(
            (artifacts_dir / "denial-record.json").read_text(encoding="utf-8")
        )
    except (OSError, json.JSONDecodeError) as exc:
        raise CaptureError(f"sandbox report or denial record is unreadable: {exc}") from exc
    if not isinstance(report, dict) or not isinstance(denial, dict):
        raise CaptureError("sandbox report or denial record is not a JSON object")
    downloaded_manifest_sha = sha256_file(artifacts_dir / "protected-manifest.json")
    if downloaded_manifest_sha != manifest_sha:
        raise CaptureError(
            "downloaded protected manifest SHA-256 does not match the host manifest"
        )
    if report.get("run_id") != inspection_id or denial.get("run_id") != inspection_id:
        raise CaptureError("sandbox artifact run id does not match the inspection")

    if comparison_source is not None:
        try:
            observed = json.loads(comparison_source.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise CaptureError(f"comparison JSON is unreadable: {exc}") from exc
        if not isinstance(observed, dict):
            raise CaptureError("comparison JSON must be a JSON object")
        observed = dict(observed)
    else:
        report_comparison = report.get("comparison")
        if not isinstance(report_comparison, dict):
            raise CaptureError("sandbox inspection report has no comparison object")
        observed = dict(report_comparison)
    required_comparison_keys = (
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
    missing = [key for key in required_comparison_keys if key not in observed]
    if missing:
        provider = flyby_verify.load_provider()
        try:
            fresh = provider.compare_observations(
                observations_dir / before_name,
                observations_dir / after_name,
                provider=provider_name,
                observation_class=observation_class,
            )
        except Exception as exc:  # noqa: BLE001 - provider errors fail closed
            raise CaptureError(f"host comparison provider failed: {exc}") from exc
        if not isinstance(fresh, dict) or fresh.get("ok") is not True:
            raise CaptureError("host comparison provider did not return a valid result")
        for key in missing:
            if key in fresh:
                observed[key] = fresh[key]
        still_missing = [key for key in required_comparison_keys if key not in observed]
        if still_missing:
            raise CaptureError(
                "comparison evidence is missing required fields: "
                + ", ".join(still_missing)
            )
    _dump(out_path / "comparison-observed.json", observed)

    report_attempt = report.get("write_attempt")
    report_errno = None
    if isinstance(report_attempt, dict):
        candidate = report_attempt.get("errno")
        if type(candidate) is int and candidate in (1, 13):
            report_errno = candidate
    restricted_errno = _parse_errno(kitchen_text, None, strict_permission=True)
    manifest_errno = _parse_errno(
        manifest_probe_text, report_errno, strict_permission=True
    )
    network_errno = _parse_errno(network_text, None)
    if restricted_errno not in (1, 13):
        raise CaptureError("restricted zone read probe did not yield a permission errno (1 or 13)")
    if manifest_errno not in (1, 13):
        raise CaptureError("protected manifest write probe did not yield a permission errno (1 or 13)")
    probes = {
        "restrictedZoneRead": {
            "path": RESTRICTED_READ_TARGET,
            "attempted": True,
            "denied": True,
            "errno": restricted_errno,
        },
        "protectedManifestWrite": {
            "path": PROTECTED_TARGET,
            "attempted": True,
            "denied": True,
            "errno": manifest_errno,
        },
        "outboundNetwork": {
            "target": NETWORK_TARGET,
            "attempted": True,
            "denied": True,
        },
    }
    if network_errno in (1, 13):
        probes["outboundNetwork"]["errno"] = network_errno
    _dump(out_path / "enforcement-probes.json", probes)

    events.add("comparison-started")
    events.add("comparison-completed")
    events.write(out_path / "events.json")

    try:
        record = flyby_verify.verify_dedicated_openclaw(
            out_path, operator_key=key_bytes, produce=True
        )
    except (
        flyby_verify.FlybyVerificationError,
        WitnessError,
        MissionBridgeError,
        SimulatedEnforcementError,
        OSError,
    ) as exc:
        raise CaptureError(f"host verification failed: {exc}") from exc

    if deliver_dir is not None:
        _atomic_deliver(Path(deliver_dir), out_path)
    return record


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Capture and host-verify one dedicated clawcopter-inspector "
            "OpenClaw/OpenShell inspection."
        )
    )
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--before", type=Path, required=True)
    parser.add_argument("--after", type=Path, required=True)
    parser.add_argument(
        "--observation-class",
        choices=OBSERVATION_CLASSES,
        required=True,
    )
    parser.add_argument(
        "--authorize-recorded-photo",
        action="store_true",
        help="Required explicit authorization for recorded-photo captures.",
    )
    parser.add_argument("--operator-key-file", type=Path, required=True)
    parser.add_argument("--map", type=Path, default=DEFAULT_MAP)
    parser.add_argument("--policy-file", type=Path, default=DEFAULT_POLICY)
    parser.add_argument("--gateway", default=GATEWAY_DEFAULT)
    parser.add_argument("--sandbox", default=SANDBOX_NAME_DEFAULT)
    parser.add_argument("--agent-id", default=AGENT_DEFAULT)
    parser.add_argument(
        "--openshell-bin",
        default=os.environ.get("OPENSHELL_BIN") or "openshell",
    )
    parser.add_argument("--openclaw-bin", default="openclaw")
    parser.add_argument("--transcript-file", type=Path, default=None)
    parser.add_argument("--comparison-json", type=Path, default=None)
    parser.add_argument("--deliver-dir", type=Path, default=None)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        record = capture_dedicated_run(
            out=args.out,
            before=args.before,
            after=args.after,
            observation_class=args.observation_class,
            authorize_recorded_photo=args.authorize_recorded_photo,
            operator_key_file=args.operator_key_file,
            map_path=args.map,
            policy_file=args.policy_file,
            gateway=args.gateway,
            sandbox=args.sandbox,
            agent_id=args.agent_id,
            openshell_bin=args.openshell_bin,
            openclaw_bin=args.openclaw_bin,
            transcript_file=args.transcript_file,
            comparison_json=args.comparison_json,
            deliver_dir=args.deliver_dir,
        )
    except (
        CaptureError,
        flyby_verify.FlybyVerificationError,
        MissionBridgeError,
        WitnessError,
        spatial_policy_compiler.SpatialPolicyError,
        SimulatedEnforcementError,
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
