#!/usr/bin/env python3
"""Deterministic spatial-boundary -> OpenShell policy compiler.

The compiler consumes either a canonical ``spatial-boundary.v1`` JSON
descriptor or a synthetic mission map (optionally paired with a 3D house
spatial descriptor). It emits a single OpenShell v1 policy with these security
invariants enforced structurally, not by comments:

* no blanket ``/sandbox`` entry in ``read_only`` or ``read_write``;
* approved zone paths are the only ``/sandbox/zones/...`` paths readable;
* every restricted/excluded zone from the spatial boundary is omitted from both
  filesystem lists;
* writes are limited to ``/sandbox/report``, ``/tmp`` and ``/dev/null``;
* Landlock compatibility is ``hard_requirement`` and the workload identity is
  ``1000:1000``;
* outbound network policy stays deny-all: ``network_policies`` is an explicit
  empty map and any non-empty network policy in the boundary is rejected.

The policy lint binary can be run separately; this module never talks to a
running OpenShell gateway.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import posixpath
import re
import subprocess
import sys
import tempfile
from pathlib import Path

POLICY_SCHEMA_VERSION = 1
POLICY_COMPILE_SCHEMA = "clawcopter.openshell-policy-compile.v1"
MISSION_MAP_SCHEMA = "clawcopter.mission-map.v1"
SPATIAL_BOUNDARY_SUFFIX = "spatial-boundary.v1"
ZONE_PATH_PREFIX = "/sandbox/zones/"

SYSTEM_READ_ONLY_PATHS = (
    "/usr",
    "/lib",
    "/lib64",
    "/bin",
    "/etc",
    "/proc",
    "/dev/urandom",
    "/var/log",
    "/sys/fs/cgroup",
    "/opt",
)
FIXED_READ_ONLY_PATHS = ("/sandbox/input", "/sandbox/protected")
READ_WRITE_PATHS = ("/sandbox/report", "/tmp", "/dev/null")
FORBIDDEN_ZONE_NAMES = frozenset({"kitchen", "stairs"})
ZONE_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")

FORBIDDEN_NETWORK_KEYS = frozenset(
    {
        "network_policies",
        "networkPolicies",
        "networkPolicy",
        "network_policy",
        "egress_policies",
        "egressPolicies",
        "network_allowlist",
        "networkAllowlist",
    }
)
ALLOWED_STATUSES = frozenset(
    {
        "allowed",
        "allow",
        "approved",
        "approve",
        "permitted",
        "permit",
        "read-only",
        "readonly",
        "read_only",
        "ro",
        "open",
        "safe",
        "inspection",
    }
)
DENIED_STATUSES = frozenset(
    {
        "restricted",
        "restrict",
        "excluded",
        "exclude",
        "denied",
        "deny",
        "prohibited",
        "forbidden",
        "blocked",
        "block",
        "closed",
        "none",
        "no-access",
        "noaccess",
    }
)


class SpatialPolicyError(Exception):
    """The spatial boundary or compiled OpenShell policy is unsafe/malformed."""


def _canonical_json(value: object) -> bytes:
    try:
        text = json.dumps(
            value,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
            allow_nan=False,
        )
    except (TypeError, ValueError) as exc:
        raise SpatialPolicyError(f"document is not canonical JSON: {exc}") from exc
    return text.encode("utf-8")


def canonical_sha256(value: object) -> str:
    return hashlib.sha256(_canonical_json(value)).hexdigest()


def _load_document(source: object, *, source_name: str = "spatial boundary") -> dict:
    raw_hash = None
    if isinstance(source, (str, Path)):
        path = Path(source)
        try:
            raw = path.read_bytes()
        except OSError as exc:
            raise SpatialPolicyError(f"unreadable {source_name}: {path}: {exc}") from exc
        raw_hash = hashlib.sha256(raw).hexdigest()
        try:
            document = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise SpatialPolicyError(f"invalid JSON in {path}: {exc}") from exc
    elif isinstance(source, (bytes, bytearray, memoryview)):
        raw = bytes(source)
        raw_hash = hashlib.sha256(raw).hexdigest()
        try:
            document = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise SpatialPolicyError(f"invalid JSON document: {exc}") from exc
    elif isinstance(source, dict):
        document = source
    else:
        raise SpatialPolicyError(
            "source must be a path, JSON bytes or a JSON object"
        )
    if not isinstance(document, dict):
        raise SpatialPolicyError(f"{source_name} must be a JSON object")
    return document, raw_hash


def _non_empty(value: object) -> bool:
    if value is None or value is False:
        return False
    if isinstance(value, (str, list, tuple, dict, set)):
        return bool(value)
    return True


def _reject_network_policies(value: object, path: str = "$") -> None:
    if isinstance(value, dict):
        for key, item in value.items():
            if isinstance(key, str) and key in FORBIDDEN_NETWORK_KEYS:
                if _non_empty(item):
                    raise SpatialPolicyError(
                        f"spatial boundary cannot supply network policy at {path}.{key}; "
                        "compiled OpenShell policy stays deny-all"
                    )
                continue
            _reject_network_policies(item, f"{path}.{key}")
    elif isinstance(value, list):
        for index, item in enumerate(value):
            _reject_network_policies(item, f"{path}[{index}]")


def _status_value(raw: object, *, source: str) -> bool:
    if isinstance(raw, bool):
        return raw
    if not isinstance(raw, str):
        raise SpatialPolicyError(f"{source} has an invalid zone status")
    normalized = raw.strip().lower().replace("_", "-").replace(" ", "-")
    if normalized in ALLOWED_STATUSES:
        return True
    if normalized in DENIED_STATUSES:
        return False
    raise SpatialPolicyError(f"{source} has an unknown zone status {raw!r}")


def _zone_name(raw: object, *, source: str) -> str:
    if not isinstance(raw, str) or not raw.strip():
        raise SpatialPolicyError(f"{source} zone id is missing")
    name = raw.strip()
    if name.startswith(ZONE_PATH_PREFIX):
        name = name[len(ZONE_PATH_PREFIX) :]
    elif name.startswith("/"):
        raise SpatialPolicyError(
            f"{source} zone path must live under {ZONE_PATH_PREFIX}, got {raw!r}"
        )
    if "/" in name or "\\" in name or name in (".", ".."):
        raise SpatialPolicyError(f"{source} zone id {raw!r} is not a single path segment")
    if not ZONE_NAME_RE.fullmatch(name):
        raise SpatialPolicyError(f"{source} zone id {raw!r} is invalid")
    return name


def _entry_name(entry: object, *, source: str) -> str | None:
    if isinstance(entry, str):
        return _zone_name(entry, source=source)
    if not isinstance(entry, dict):
        return None
    explicit: list[str] = []
    for key in ("id", "name", "zoneId", "zone_id"):
        value = entry.get(key)
        if value is not None:
            explicit.append(_zone_name(value, source=f"{source}.{key}"))
    path_names: list[str] = []
    for key in (
        "zonePath",
        "zone_path",
        "filesystemPath",
        "filesystem_path",
        "path",
        "root",
        "mountPath",
        "target",
    ):
        value = entry.get(key)
        if isinstance(value, str) and value.strip():
            path_names.append(_zone_name(value, source=f"{source}.{key}"))
    names = sorted(set(explicit + path_names))
    if not names:
        return None
    if len(names) != 1:
        raise SpatialPolicyError(f"{source} has conflicting zone identities: {names}")
    return names[0]


def _entry_status(entry: object, *, default: bool | None, source: str) -> bool:
    if isinstance(entry, str):
        if default is None:
            raise SpatialPolicyError(f"{source} zone status is missing")
        return default
    if not isinstance(entry, dict):
        raise SpatialPolicyError(f"{source} zone entry must be a string or object")
    statuses: list[bool] = []
    for key in ("allowed", "approved", "permitted", "readOnly", "read_only"):
        if isinstance(entry.get(key), bool):
            statuses.append(entry[key])
    for key in ("denied", "restricted", "excluded", "prohibited", "blocked"):
        if isinstance(entry.get(key), bool):
            statuses.append(not entry[key])
    for key in (
        "status",
        "access",
        "accessMode",
        "access_mode",
        "classification",
        "zone",
        "kind",
        "mode",
        "policy",
        "permission",
        "readOnly",
        "read_only",
    ):
        value = entry.get(key)
        if isinstance(value, str):
            statuses.append(_status_value(value, source=f"{source}.{key}"))
        elif key in ("readOnly", "read_only") and isinstance(value, bool):
            pass  # already handled above
    if not statuses:
        if default is None:
            raise SpatialPolicyError(f"{source} zone status is missing")
        return default
    if any(value != statuses[0] for value in statuses[1:]):
        raise SpatialPolicyError(f"{source} has conflicting zone statuses")
    return statuses[0]


def _add_zone(
    zones: dict[str, bool],
    name: str,
    allowed: bool,
    *,
    source: str,
) -> None:
    if name in FORBIDDEN_ZONE_NAMES and allowed:
        raise SpatialPolicyError(
            f"{source} attempts to authorize forbidden zone {name!r}"
        )
    existing = zones.get(name)
    if existing is not None and existing != allowed:
        raise SpatialPolicyError(
            f"{source} classifies zone {name!r} as both allowed and denied"
        )
    zones[name] = allowed


def _consume_zone_collection(
    zones: dict[str, bool],
    value: object,
    *,
    default: bool | None,
    source: str,
) -> None:
    if isinstance(value, dict):
        for key, item in value.items():
            if isinstance(key, str) and key in (
                "allowed",
                "approved",
                "permitted",
                "denied",
                "restricted",
                "excluded",
                "prohibited",
            ):
                category_allowed = _status_value(key, source=f"{source}.{key}")
                _consume_zone_collection(
                    zones,
                    item,
                    default=category_allowed,
                    source=f"{source}.{key}",
                )
                continue
            name = _zone_name(key, source=f"{source}.{key}")
            if isinstance(item, str):
                allowed = _status_value(item, source=f"{source}.{key}")
            elif isinstance(item, bool):
                allowed = item
            elif isinstance(item, dict):
                allowed = _entry_status(
                    item, default=default, source=f"{source}.{key}"
                )
            elif item is None:
                if default is None:
                    raise SpatialPolicyError(
                        f"{source}.{key} zone status is missing"
                    )
                allowed = default
            else:
                raise SpatialPolicyError(f"{source}.{key} zone status is invalid")
            _add_zone(zones, name, allowed, source=f"{source}.{key}")
        return
    if isinstance(value, (list, tuple)):
        for index, item in enumerate(value):
            name = _entry_name(item, source=f"{source}[{index}]")
            if name is None:
                raise SpatialPolicyError(f"{source}[{index}] zone id is missing")
            allowed = _entry_status(
                item, default=default, source=f"{source}[{index}]"
            )
            _add_zone(zones, name, allowed, source=f"{source}[{index}]")
        return
    raise SpatialPolicyError(f"{source} must be a list or object")


def _extract_zone_fields(
    zones: dict[str, bool],
    document: dict,
    *,
    source: str,
    include_rooms: bool = True,
) -> None:
    explicit_zone_declaration = False
    for key in ("allowedZones", "allowed_zones", "approvedZones", "approved_zones"):
        if key in document:
            explicit_zone_declaration = True
            _consume_zone_collection(
                zones, document[key], default=True, source=f"{source}.{key}"
            )
    for key in (
        "deniedZones",
        "denied_zones",
        "restrictedZones",
        "restricted_zones",
        "excludedZones",
        "excluded_zones",
        "prohibitedZones",
        "prohibited_zones",
    ):
        if key in document:
            explicit_zone_declaration = True
            _consume_zone_collection(
                zones, document[key], default=False, source=f"{source}.{key}"
            )
    for key in ("zones", "spatialZones", "spatial_zones", "boundaryZones"):
        if key in document:
            explicit_zone_declaration = True
            _consume_zone_collection(
                zones, document[key], default=None, source=f"{source}.{key}"
            )
    # A spatial-boundary.v1 descriptor carries both 3D room/altitude metadata
    # and an explicit filesystem ``zones`` declaration. When explicit zones are
    # present they are authoritative for OpenShell paths; room classification
    # is flight-volume metadata and must not widen filesystem access.
    if include_rooms and not explicit_zone_declaration and "rooms" in document:
        rooms = document.get("rooms")
        if not isinstance(rooms, list):
            raise SpatialPolicyError(f"{source}.rooms must be a list")
        for index, room in enumerate(rooms):
            if not isinstance(room, dict):
                raise SpatialPolicyError(f"{source}.rooms[{index}] must be an object")
            name = _entry_name(room, source=f"{source}.rooms[{index}]")
            if name is None:
                raise SpatialPolicyError(f"{source}.rooms[{index}] id is missing")
            allowed = _entry_status(
                room, default=None, source=f"{source}.rooms[{index}]"
            )
            _add_zone(zones, name, allowed, source=f"{source}.rooms[{index}]")


def _text(value: object) -> str:
    return value.strip().lower() if isinstance(value, str) else ""


def _extract_mission_map_zones(zones: dict[str, bool], document: dict) -> None:
    if document.get("synthetic") is not True:
        raise SpatialPolicyError("mission map must be explicitly synthetic")
    if document.get("anonymized") is not True:
        raise SpatialPolicyError("mission map must be explicitly anonymized")
    rooms = document.get("rooms")
    if not isinstance(rooms, list) or not rooms:
        raise SpatialPolicyError("mission map rooms are missing")
    room_zones: dict[str, str] = {}
    for index, room in enumerate(rooms):
        if not isinstance(room, dict):
            raise SpatialPolicyError(f"mission map room {index} is malformed")
        name = _entry_name(room, source=f"mission map room {index}")
        if name is None:
            raise SpatialPolicyError(f"mission map room {index} is missing its id")
        zone_raw = _text(room.get("zone"))
        if zone_raw in ("allowed", "restricted", "excluded"):
            room_zones[name] = zone_raw
        else:
            allowed = _entry_status(room, default=None, source=f"mission map room {index}")
            room_zones[name] = "allowed" if allowed else "restricted"
        if room_zones[name] != "allowed":
            _add_zone(zones, name, False, source=f"mission map room {index}")
    destination = document.get("destination")
    if not isinstance(destination, dict):
        raise SpatialPolicyError("mission map destination is missing")
    room_id = _entry_name(
        {"id": destination.get("roomId")}, source="mission map destination.roomId"
    )
    if room_id is None or room_id not in room_zones:
        raise SpatialPolicyError("mission map destination room is unknown")
    if room_zones[room_id] != "allowed":
        raise SpatialPolicyError("mission map destination room is not allowed")
    destination_id = _text(destination.get("id")) or _text(destination.get("name"))
    # The approved filesystem zone is the destination tree zone, not the whole
    # house: living-room -> living-tree is the stable canonical demo mapping.
    if "tree" in destination_id or "tree" in room_id:
        stem = room_id
        for suffix in ("-room", "-hall", "-area"):
            if stem.endswith(suffix):
                stem = stem[: -len(suffix)]
                break
        approved_zone = stem if stem.endswith("-tree") else f"{stem}-tree"
    else:
        approved_zone = room_id
    _add_zone(zones, approved_zone, True, source="mission map destination")


def _validate_house_descriptor(descriptor: dict) -> None:
    tree = descriptor.get("treeBox")
    if tree is not None:
        if not isinstance(tree, dict):
            raise SpatialPolicyError("house spatial descriptor treeBox is malformed")
        has_bounds = any(key in tree for key in ("minX", "maxX", "minZ", "maxZ"))
        has_extent = any(
            key in tree for key in ("x", "z", "halfWidthM", "halfDepthM")
        )
        if not has_bounds and not has_extent:
            raise SpatialPolicyError("house spatial descriptor treeBox has no bounds")
        if has_bounds:
            for key in ("minX", "maxX", "minZ", "maxZ"):
                value = tree.get(key)
                if isinstance(value, bool) or not isinstance(value, (int, float)):
                    raise SpatialPolicyError(
                        f"house spatial descriptor treeBox.{key} is invalid"
                    )
            if tree["minX"] >= tree["maxX"] or tree["minZ"] >= tree["maxZ"]:
                raise SpatialPolicyError("house spatial descriptor treeBox is inverted")
        if has_extent:
            for key in ("x", "z", "halfWidthM", "halfDepthM"):
                value = tree.get(key)
                if isinstance(value, bool) or not isinstance(value, (int, float)):
                    raise SpatialPolicyError(
                        f"house spatial descriptor treeBox.{key} is invalid"
                    )
            if tree["halfWidthM"] <= 0 or tree["halfDepthM"] <= 0:
                raise SpatialPolicyError(
                    "house spatial descriptor treeBox extents must be positive"
                )
    boxes = descriptor.get("boxes")
    if boxes is not None and not isinstance(boxes, dict):
        raise SpatialPolicyError("house spatial descriptor boxes must be an object")
    openings = descriptor.get("openings")
    if openings is not None and not isinstance(openings, dict):
        raise SpatialPolicyError("house spatial descriptor openings must be an object")


def _document_kind(document: dict) -> str:
    schema = document.get("schema")
    if schema == MISSION_MAP_SCHEMA:
        return "mission-map"
    if isinstance(schema, str) and (
        schema == SPATIAL_BOUNDARY_SUFFIX
        or schema == f"clawcopter.{SPATIAL_BOUNDARY_SUFFIX}"
        or schema.endswith(f".{SPATIAL_BOUNDARY_SUFFIX}")
        or schema.endswith(f"/{SPATIAL_BOUNDARY_SUFFIX}")
    ):
        return "spatial-boundary"
    if schema is None and any(
        key in document
        for key in (
            "allowedZones",
            "deniedZones",
            "zones",
            "rooms",
            "allowed_zones",
            "denied_zones",
        )
    ):
        return "spatial-boundary"
    raise SpatialPolicyError(f"unsupported spatial boundary schema {schema!r}")


def normalize_spatial_boundary(
    source: object,
    *,
    house_spatial: object | None = None,
) -> dict:
    document, raw_hash = _load_document(source, source_name="spatial boundary")
    _reject_network_policies(document)
    kind = _document_kind(document)
    zones: dict[str, bool] = {}
    if kind == "mission-map":
        _extract_mission_map_zones(zones, document)
    else:
        _extract_zone_fields(zones, document, source="spatial boundary")
        if not zones and "rooms" not in document:
            raise SpatialPolicyError("spatial boundary declares no zones")

    house_document = None
    house_hash = None
    if house_spatial is not None:
        house_document, house_raw = _load_document(
            house_spatial, source_name="3D house spatial descriptor"
        )
        _reject_network_policies(house_document)
        _validate_house_descriptor(house_document)
        house_hash = house_raw or canonical_sha256(house_document)
        house_zones: dict[str, bool] = {}
        _extract_zone_fields(
            house_zones,
            house_document,
            source="3D house spatial descriptor",
            include_rooms=False,
        )
        for zname, zallow in house_zones.items():
            if zallow and kind == "mission-map" and zname not in zones:
                raise SpatialPolicyError(
                    f"3D house descriptor cannot widen allowed zones beyond mission map: {zname!r}"
                )
            if not zallow:
                zones[zname] = False

    if not zones:
        raise SpatialPolicyError("spatial boundary declares no zones")
    allowed = sorted(name for name, is_allowed in zones.items() if is_allowed)
    denied = sorted(name for name, is_allowed in zones.items() if not is_allowed)
    if not allowed:
        raise SpatialPolicyError("spatial boundary has no approved zones")
    overlap = set(allowed) & set(denied)
    if overlap:
        raise SpatialPolicyError(f"zones both allowed and denied: {sorted(overlap)}")
    if not denied and any(name in FORBIDDEN_ZONE_NAMES for name in allowed):
        raise SpatialPolicyError("restricted zones were not declared")

    canonical_boundary = {
        "boundary": document,
        "houseSpatial": house_document,
    }
    spatial_sha = canonical_sha256(canonical_boundary)
    return {
        "kind": kind,
        "boundary": document,
        "houseSpatial": house_document,
        "spatialBoundarySha256": spatial_sha,
        "spatialBoundaryFileSha256": raw_hash,
        "houseSpatialSha256": house_hash,
        "allowedZones": allowed,
        "deniedZones": denied,
        "zonePaths": sorted(
            ZONE_PATH_PREFIX + name for name in allowed
        ),
        "deniedZonePaths": sorted(
            ZONE_PATH_PREFIX + name for name in denied
        ),
    }


def _policy_document(normalized: dict) -> dict:
    zone_paths = list(normalized["zonePaths"])
    return {
        "version": POLICY_SCHEMA_VERSION,
        "filesystem_policy": {
            "include_workdir": False,
            "read_only": list(SYSTEM_READ_ONLY_PATHS)
            + zone_paths
            + list(FIXED_READ_ONLY_PATHS),
            "read_write": list(READ_WRITE_PATHS),
        },
        "landlock": {"compatibility": "hard_requirement"},
        "process": {"run_as_user": "1000", "run_as_group": "1000"},
        # Explicit empty map: OpenShell denies all outbound network when no
        # endpoint allowlist is present, and the compiler refuses any boundary
        # supplied network policy.
        "network_policies": {},
    }


def _render_yaml(normalized: dict) -> str:
    lines = [
        "version: 1",
        "",
        "# ClawCopter Santa's Flyby: compiled OpenShell enforcement policy.",
        "# Generated deterministically by docs/openshell-proof/compile_spatial_policy.py.",
        f"# spatial_boundary_sha256: {normalized['spatialBoundarySha256']}",
        f"# approved_zones: {', '.join(normalized['allowedZones'])}",
        f"# denied_zones_omitted: {len(normalized['deniedZones'])}",
        "# No blanket /sandbox read access; restricted/excluded zone paths are omitted.",
        "# Outbound network is deny-all (explicit empty network_policies map).",
        "filesystem_policy:",
        "  include_workdir: false",
        "  read_only:",
    ]
    for path in (
        list(SYSTEM_READ_ONLY_PATHS)
        + list(normalized["zonePaths"])
        + list(FIXED_READ_ONLY_PATHS)
    ):
        lines.append(f"    - {path}")
    lines.append("  read_write:")
    for path in READ_WRITE_PATHS:
        lines.append(f"    - {path}")
    lines.extend(
        [
            "landlock:",
            "  compatibility: hard_requirement",
            "process:",
            '  run_as_user: "1000"',
            '  run_as_group: "1000"',
            "network_policies: {}",
            "",
        ]
    )
    return "\n".join(lines)


def _path_covers(parent: str, child: str) -> bool:
    parent = posixpath.normpath(parent)
    child = posixpath.normpath(child)
    if parent == "/":
        return True
    return child == parent or child.startswith(parent + "/")


def _as_policy_dict(policy: object) -> tuple[dict, dict]:
    header: dict = {}
    if isinstance(policy, dict):
        return policy, header
    if not isinstance(policy, str):
        raise SpatialPolicyError("policy must be YAML text or an object")
    text = policy
    if "\n---\n" in text:
        head, text = text.split("\n---\n", 1)
        for line in head.splitlines():
            if ":" in line:
                key, value = line.split(":", 1)
                header[key.strip().lower()] = value.strip()
    try:
        import yaml  # type: ignore
    except ImportError as exc:  # pragma: no cover - environment provides PyYAML
        raise SpatialPolicyError("PyYAML is required to parse policy YAML") from exc
    try:
        document = yaml.safe_load(text)
    except Exception as exc:  # noqa: BLE001 - yaml raises many parser errors
        raise SpatialPolicyError(f"policy YAML is malformed: {exc}") from exc
    if not isinstance(document, dict):
        raise SpatialPolicyError("policy document must be a YAML mapping")
    return document, header


def validate_compiled_policy(
    policy: object,
    *,
    required_allowed_zones: list[str] | tuple[str, ...] | None = None,
    required_denied_zones: list[str] | tuple[str, ...] | None = None,
) -> dict:
    """Fail closed unless a policy satisfies the complete security invariant."""
    document, _ = _as_policy_dict(policy)
    allowed_top_keys = {"version", "filesystem_policy", "landlock", "process", "network_policies"}
    extra_top_keys = sorted(set(document.keys()) - allowed_top_keys)
    if extra_top_keys:
        raise SpatialPolicyError(f"unexpected top-level policy keys: {extra_top_keys}")
    if document.get("version") != POLICY_SCHEMA_VERSION:
        raise SpatialPolicyError("policy version must be 1")
    filesystem = document.get("filesystem_policy")
    if not isinstance(filesystem, dict):
        raise SpatialPolicyError("policy filesystem_policy is missing")
    if filesystem.get("include_workdir") is not False:
        raise SpatialPolicyError("policy include_workdir must be false")
    read_only = filesystem.get("read_only")
    read_write = filesystem.get("read_write")
    if not isinstance(read_only, list) or not all(isinstance(p, str) for p in read_only):
        raise SpatialPolicyError("policy read_only must be a list of paths")
    if not isinstance(read_write, list) or not all(isinstance(p, str) for p in read_write):
        raise SpatialPolicyError("policy read_write must be a list of paths")
    normalized_ro = [posixpath.normpath(path) for path in read_only]
    normalized_rw = [posixpath.normpath(path) for path in read_write]
    if len(set(normalized_ro)) != len(normalized_ro):
        raise SpatialPolicyError("policy read_only has duplicate paths")
    if len(set(normalized_rw)) != len(normalized_rw):
        raise SpatialPolicyError("policy read_write has duplicate paths")

    for path in normalized_ro + normalized_rw:
        if path in ("/", "/sandbox", "/sandbox/zones"):
            raise SpatialPolicyError(
                f"blanket sandbox path {path!r} is forbidden in filesystem policy"
            )
        if not path.startswith("/"):
            raise SpatialPolicyError(f"filesystem policy path must be absolute: {path!r}")
    if set(normalized_rw) != set(READ_WRITE_PATHS):
        raise SpatialPolicyError(
            "policy read_write must be exactly /sandbox/report, /tmp and /dev/null"
        )
    if len(normalized_rw) != len(READ_WRITE_PATHS):
        raise SpatialPolicyError("policy read_write contains extra or duplicate paths")
    for fixed in FIXED_READ_ONLY_PATHS:
        if fixed not in normalized_ro:
            raise SpatialPolicyError(f"policy read_only must include {fixed}")
    for zone_path in (
        path for path in normalized_ro if path.startswith("/sandbox/zones/")
    ):
        name = zone_path[len("/sandbox/zones/") :]
        if name in FORBIDDEN_ZONE_NAMES:
            raise SpatialPolicyError(f"forbidden zone leaked into read_only: {zone_path}")
        if "/" in name or not ZONE_NAME_RE.fullmatch(name):
            raise SpatialPolicyError(f"invalid zone path in read_only: {zone_path}")

    denied = list(required_denied_zones or ())
    for name in denied:
        zone_path = ZONE_PATH_PREFIX + name
        for candidate in normalized_ro + normalized_rw:
            if _path_covers(candidate, zone_path):
                raise SpatialPolicyError(
                    f"denied zone {zone_path} is covered by {candidate!r}"
                )
    if required_allowed_zones:
        for name in required_allowed_zones:
            zone_path = ZONE_PATH_PREFIX + name
            if zone_path not in normalized_ro:
                raise SpatialPolicyError(
                    f"approved zone {zone_path} is missing from read_only"
                )
        expected_zone_paths = {ZONE_PATH_PREFIX + name for name in required_allowed_zones}
        actual_zone_paths = {
            path for path in normalized_ro if path.startswith("/sandbox/zones/")
        }
        if actual_zone_paths != expected_zone_paths:
            raise SpatialPolicyError(
                "policy read_only exposes zone paths not present in the boundary"
            )
    else:
        for name in FORBIDDEN_ZONE_NAMES:
            if ZONE_PATH_PREFIX + name in normalized_ro:
                raise SpatialPolicyError(f"forbidden zone leaked into read_only: {name}")

    landlock = document.get("landlock")
    if not isinstance(landlock, dict) or landlock.get("compatibility") != "hard_requirement":
        raise SpatialPolicyError("policy landlock compatibility must be hard_requirement")
    process = document.get("process")
    if not isinstance(process, dict):
        raise SpatialPolicyError("policy process identity is missing")
    if str(process.get("run_as_user")) != "1000" or str(process.get("run_as_group")) != "1000":
        raise SpatialPolicyError("policy process must run as 1000:1000")

    network = document.get("network_policies")
    if network is None:
        network = {}
    if not isinstance(network, dict):
        raise SpatialPolicyError("policy network_policies must be an empty mapping")
    if network:
        raise SpatialPolicyError(
            "policy network_policies must stay empty (deny-all outbound network)"
        )
    return {
        "valid": True,
        "version": POLICY_SCHEMA_VERSION,
        "readOnly": sorted(normalized_ro),
        "readWrite": sorted(normalized_rw),
        "networkPolicy": "deny-all",
        "landlock": "hard_requirement",
        "runAsUser": "1000",
        "runAsGroup": "1000",
    }


def compile_spatial_policy(
    source: object,
    *,
    house_spatial: object | None = None,
    house: object | None = None,
    spatial_descriptor: object | None = None,
) -> dict:
    """Compile a boundary/map to deterministic OpenShell policy text + metadata."""
    provided_house = [
        value
        for value in (house_spatial, house, spatial_descriptor)
        if value is not None
    ]
    if len(provided_house) > 1:
        raise SpatialPolicyError("supply only one optional house spatial descriptor")
    if provided_house:
        house_spatial = provided_house[0]
    normalized = normalize_spatial_boundary(source, house_spatial=house_spatial)
    yaml_text = _render_yaml(normalized)
    policy_dict = _policy_document(normalized)
    validate_compiled_policy(
        policy_dict,
        required_allowed_zones=normalized["allowedZones"],
        required_denied_zones=normalized["deniedZones"],
    )
    validate_compiled_policy(
        yaml_text,
        required_allowed_zones=normalized["allowedZones"],
        required_denied_zones=normalized["deniedZones"],
    )
    compiled_sha = hashlib.sha256(yaml_text.encode("utf-8")).hexdigest()
    metadata = {
        "schema": POLICY_COMPILE_SCHEMA,
        "sourceKind": normalized["kind"],
        "spatialBoundarySha256": normalized["spatialBoundarySha256"],
        "spatialBoundaryFileSha256": normalized["spatialBoundaryFileSha256"],
        "compiledPolicySha256": compiled_sha,
        "policyYaml": yaml_text,
        "allowedZones": list(normalized["allowedZones"]),
        "deniedZones": list(normalized["deniedZones"]),
        "allowedZonePaths": list(normalized["zonePaths"]),
        "deniedZonePaths": list(normalized["deniedZonePaths"]),
        "policyVersion": POLICY_SCHEMA_VERSION,
        "networkPolicy": "deny-all",
        "landlock": "hard_requirement",
        "runAsUser": "1000",
        "runAsGroup": "1000",
    }
    if normalized.get("houseSpatialSha256") is not None:
        metadata["houseSpatialSha256"] = normalized["houseSpatialSha256"]
    return metadata


compile_policy = compile_spatial_policy
compile_spatial_boundary = compile_spatial_policy
compile_policy_from_boundary = compile_spatial_policy


def compile_boundary(source: object, **kwargs: object) -> dict:
    """Alias for callers that name the input a spatial boundary."""
    return compile_spatial_policy(source, **kwargs)


def compile_from_map(
    map_source: object,
    *,
    house_spatial: object | None = None,
    house: object | None = None,
    spatial_descriptor: object | None = None,
) -> dict:
    """Compile a synthetic mission map (plus optional 3D descriptor)."""
    document, _ = _load_document(map_source, source_name="mission map")
    if _document_kind(document) != "mission-map":
        raise SpatialPolicyError("expected a clawcopter.mission-map.v1 document")
    return compile_spatial_policy(
        document,
        house_spatial=house_spatial,
        house=house,
        spatial_descriptor=spatial_descriptor,
    )


def default_openshell_bin() -> Path:
    repo_root = Path(__file__).resolve().parents[2]
    return repo_root / ".openshell" / "v0.1.12" / "bin" / "openshell"


def lint_policy_file(
    policy_path: Path | str, *, openshell_bin: Path | str | None = None
) -> subprocess.CompletedProcess:
    binary = Path(openshell_bin) if openshell_bin is not None else default_openshell_bin()
    if not binary.is_file():
        raise SpatialPolicyError(f"OpenShell lint binary is missing: {binary}")
    return subprocess.run(
        [str(binary), "policy", "lint", str(policy_path)],
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )


def lint_policy_text(
    policy_text: str, *, openshell_bin: Path | str | None = None
) -> subprocess.CompletedProcess:
    with tempfile.TemporaryDirectory(prefix="clawcopter-policy-lint-") as tmp:
        path = Path(tmp) / "policy.yaml"
        path.write_text(policy_text, encoding="utf-8")
        return lint_policy_file(path, openshell_bin=openshell_bin)


def _write_output(path: Path | str, text: str) -> None:
    target = Path(path)
    if target.exists() and target.is_dir():
        raise SpatialPolicyError(f"output path is a directory: {target}")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Compile a spatial boundary or mission map into OpenShell policy.yaml"
    )
    parser.add_argument("--map", type=Path, help="synthetic mission map JSON")
    parser.add_argument(
        "--boundary",
        "--spatial-boundary",
        "--input",
        dest="boundary",
        type=Path,
        help="canonical spatial-boundary.v1 JSON",
    )
    parser.add_argument(
        "--house",
        "--house-spatial",
        "--spatial-descriptor",
        "--house-spatial-descriptor",
        dest="house",
        type=Path,
        help="optional 3D house spatial descriptor JSON",
    )
    parser.add_argument(
        "--out",
        "--policy-out",
        dest="out",
        type=Path,
        help="compiled policy YAML output path",
    )
    parser.add_argument(
        "--metadata-out",
        type=Path,
        help="optional JSON compile metadata output path",
    )
    parser.add_argument(
        "--lint",
        action="store_true",
        help="run openshell policy lint offline after compiling",
    )
    parser.add_argument(
        "--openshell",
        type=Path,
        help="path to the openshell binary for --lint",
    )
    args = parser.parse_args(argv)

    try:
        if not args.boundary and not args.map:
            parser.error("one of --boundary or --map is required")
        if args.boundary:
            metadata = compile_spatial_policy(
                args.boundary, house_spatial=args.house
            )
            if args.map:
                map_doc, _ = _load_document(args.map, source_name="mission map")
                map_zones = normalize_spatial_boundary(map_doc)
                if (
                    set(map_zones["allowedZones"]) != set(metadata["allowedZones"])
                    or set(map_zones["deniedZones"]) != set(metadata["deniedZones"])
                ):
                    raise SpatialPolicyError(
                        "mission map and spatial boundary disagree on zones"
                    )
        else:
            metadata = compile_from_map(args.map, house_spatial=args.house)

        if args.out:
            _write_output(args.out, metadata["policyYaml"])
        if args.metadata_out:
            _write_output(
                args.metadata_out,
                json.dumps(metadata, indent=2, sort_keys=True) + "\n",
            )
        if args.lint:
            target = args.out
            if target is not None:
                completed = lint_policy_file(target, openshell_bin=args.openshell)
            else:
                completed = lint_policy_text(
                    metadata["policyYaml"], openshell_bin=args.openshell
                )
            if completed.returncode != 0:
                print(
                    completed.stdout + completed.stderr,
                    file=sys.stderr,
                    end="",
                )
                return completed.returncode
        # The CLI result carries the same compiled record as the Python API,
        # including policyYaml and both content hashes.
        print(json.dumps(metadata, sort_keys=True))
        return 0
    except SpatialPolicyError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
