#!/usr/bin/env python3
"""Validate the ClawCopter v1 contract fixtures. Reads only; writes nothing."""

from __future__ import annotations

import json
import sys
from pathlib import Path

try:
    from jsonschema import Draft202012Validator, FormatChecker
except ImportError:
    print("error: jsonschema is required (no installs are attempted)", file=sys.stderr)
    raise SystemExit(2)

ROOT = Path(__file__).resolve().parent
FIXTURES = ROOT / "fixtures"
SCHEMAS = ROOT / "schemas"
MANIFEST = FIXTURES / "manifest.json"


def fail(message: str) -> None:
    print(f"FAIL: {message}", file=sys.stderr)
    raise SystemExit(1)


def strict_loads(text: str, source: str):
    def no_duplicate_keys(pairs):
        obj = {}
        for key, value in pairs:
            if key in obj:
                raise ValueError(f"{source}: duplicate key {key!r}")
            obj[key] = value
        return obj

    def no_constants(token):
        raise ValueError(f"{source}: non-finite JSON constant {token!r}")

    return json.loads(
        text,
        object_pairs_hook=no_duplicate_keys,
        parse_constant=no_constants,
    )


def load_json(path: Path):
    try:
        return strict_loads(path.read_text(encoding="utf-8"), str(path.relative_to(ROOT)))
    except (OSError, ValueError) as exc:
        fail(f"cannot read {path.relative_to(ROOT)}: {exc}")


schema_cache = {}


def schema(name: str):
    if name not in schema_cache:
        path = SCHEMAS / name
        document = load_json(path)
        try:
            Draft202012Validator.check_schema(document)
        except Exception as exc:
            fail(f"invalid schema {name}: {exc}")
        schema_cache[name] = Draft202012Validator(document, format_checker=FormatChecker())
    return schema_cache[name]


def validation_errors(instance, schema_name: str):
    return sorted(
        schema(schema_name).iter_errors(instance),
        key=lambda error: (list(error.absolute_path), error.message),
    )


def format_errors(errors, limit: int = 3) -> str:
    parts = []
    for error in errors[:limit]:
        where = ".".join(str(part) for part in error.absolute_path) or "<root>"
        parts.append(f"{where}: {error.message}")
    if len(errors) > limit:
        parts.append(f"... and {len(errors) - limit} more")
    return "; ".join(parts)


def expect_listed_files(manifest: dict) -> None:
    listed = set()
    for entry in manifest["payloads"]:
        listed.add(FIXTURES / entry["path"])
    for entry in manifest["invalidPayloads"]:
        listed.add(FIXTURES / entry["path"])
    for entry in manifest["rpc"]:
        listed.add(FIXTURES / entry["path"])
    for entry in manifest.get("inspectionPayloads", []):
        listed.add(FIXTURES / entry["path"])
    for entry in manifest.get("invalidInspectionPayloads", []):
        listed.add(FIXTURES / entry["path"])
    for entry in manifest.get("verificationPayloads", []):
        listed.add(FIXTURES / entry["path"])
    for entry in manifest.get("invalidVerificationPayloads", []):
        listed.add(FIXTURES / entry["path"])
    listed.add(FIXTURES / manifest["freshnessVectors"])
    listed.add(FIXTURES / manifest["invocationVectors"])

    actual = set()
    for subdir in (
        "payloads",
        "invalid",
        "rpc",
        "freshness",
        "invocation",
        "inspection",
    ):
        directory = FIXTURES / subdir
        if not directory.is_dir():
            fail(f"missing fixture directory {subdir}")
        actual.update(directory.glob("*.json"))

    unlisted = sorted(str(path.relative_to(FIXTURES)) for path in actual - listed)
    missing = sorted(str(path.relative_to(FIXTURES)) for path in listed - actual)
    if unlisted:
        fail(f"fixtures not listed in manifest: {', '.join(unlisted)}")
    if missing:
        fail(f"manifest names missing fixtures: {', '.join(missing)}")


def validate_payloads(manifest: dict) -> int:
    for entry in manifest["payloads"]:
        path = FIXTURES / entry["path"]
        document = load_json(path)
        errors = validation_errors(document, entry["schema"])
        if errors:
            fail(f"{entry['path']} should be valid: {format_errors(errors)}")
    return len(manifest["payloads"])


def validate_invalid_payloads(manifest: dict) -> int:
    for entry in manifest["invalidPayloads"]:
        path = FIXTURES / entry["path"]
        document = load_json(path)
        errors = validation_errors(document, entry["schema"])
        if not errors:
            fail(f"{entry['path']} should be rejected ({entry['reason']})")
    return len(manifest["invalidPayloads"])


def validate_rpc(manifest: dict) -> int:
    for entry in manifest["rpc"]:
        path = FIXTURES / entry["path"]
        envelope = load_json(path)
        errors = validation_errors(envelope, "invoke-result.schema.json")
        if errors:
            fail(f"{entry['path']} invalid envelope: {format_errors(errors)}")

        params = envelope["params"]
        if bool(params["ok"]) != entry["expectOk"]:
            fail(f"{entry['path']}: ok={params['ok']} but expectOk={entry['expectOk']}")

        if entry["expectOk"]:
            try:
                payload = strict_loads(
                    params["payloadJSON"], f"{entry['path']} params.payloadJSON"
                )
            except ValueError as exc:
                fail(str(exc))
            if not isinstance(payload, dict):
                fail(f"{entry['path']}: payloadJSON must decode to an object")
            errors = validation_errors(payload, entry["payloadSchema"])
            if errors:
                fail(f"{entry['path']} payload invalid: {format_errors(errors)}")
        else:
            code = params["error"]["code"]
            if code != entry["expectedErrorCode"]:
                fail(
                    f"{entry['path']}: error code {code!r} != "
                    f"expected {entry['expectedErrorCode']!r}"
                )
    return len(manifest["rpc"])


def evaluate_freshness(case: dict, ttl_ms: int) -> dict:
    last = case["lastSnapshot"]
    if last is None:
        return {"state": "unknown", "ageMs": None, "rebootDetected": False}

    age = max(0, case["evaluatedAtMs"] - last["receivedAtMs"])
    previous_uptime = last.get("previousDeviceUptimeMs")
    reboot = (
        previous_uptime is not None
        and last["deviceUptimeMs"] < previous_uptime
    )
    state = "fresh" if case["linkReady"] and age <= ttl_ms else "stale"
    return {"state": state, "ageMs": age, "rebootDetected": reboot}


def validate_freshness(manifest: dict) -> int:
    relative = manifest["freshnessVectors"]
    document = load_json(FIXTURES / relative)
    errors = validation_errors(document, "freshness-vectors.schema.json")
    if errors:
        fail(f"{relative} invalid: {format_errors(errors)}")

    names = set()
    ttl_ms = document["freshnessTtlMs"]
    for case in document["cases"]:
        name = case["name"]
        if name in names:
            fail(f"{relative}: duplicate case name {name!r}")
        names.add(name)
        actual = evaluate_freshness(case, ttl_ms)
        expected = case["expected"]
        if actual != expected:
            fail(
                f"{relative} case {name!r}: expected {expected}, got {actual}"
            )
    return len(document["cases"])


def evaluate_invocation(case: dict, timeout_ms: int, supported: set) -> dict:
    submitted = case["submittedAtMs"]
    deadline = submitted + timeout_ms
    outcome = None
    applied = 0
    duplicates = 0
    late = 0
    previous_at = submitted
    for result in case["results"]:
        at_ms = result["atMs"]
        if at_ms < previous_at:
            fail(
                f"invocation case {case['name']!r}: results must be "
                "ordered and not precede submission"
            )
        previous_at = at_ms
        if at_ms > deadline:
            late += 1
            continue
        if outcome is not None:
            duplicates += 1
            continue
        if result["schema"] not in supported:
            outcome = "UNSUPPORTED_SCHEMA"
        else:
            outcome = "OK"
            applied += 1
    if outcome is None:
        if case["evaluatedAtMs"] < deadline:
            fail(
                f"invocation case {case['name']!r}: evaluated before deadline "
                "with no completion"
            )
        outcome = "REQUEST_TIMEOUT"
    return {
        "outcome": outcome,
        "appliedResults": applied,
        "duplicateResultsIgnored": duplicates,
        "lateResultsIgnored": late,
    }


def validate_invocation(manifest: dict) -> int:
    relative = manifest["invocationVectors"]
    document = load_json(FIXTURES / relative)
    errors = validation_errors(document, "invocation-vectors.schema.json")
    if errors:
        fail(f"{relative} invalid: {format_errors(errors)}")

    names = set()
    timeout_ms = document["requestTimeoutMs"]
    supported = set(document["supportedSchemas"])
    for case in document["cases"]:
        name = case["name"]
        if name in names:
            fail(f"{relative}: duplicate case name {name!r}")
        names.add(name)
        if case["evaluatedAtMs"] < case["submittedAtMs"]:
            fail(
                f"{relative} case {name!r}: evaluatedAtMs precedes submission"
            )
        actual = evaluate_invocation(case, timeout_ms, supported)
        expected = case["expected"]
        if actual != expected:
            fail(
                f"{relative} case {name!r}: expected {expected}, got {actual}"
            )
    return len(document["cases"])


def validate_inspection(manifest: dict) -> tuple[int, int]:
    valid = manifest.get("inspectionPayloads", [])
    invalid = manifest.get("invalidInspectionPayloads", [])
    for entry in valid:
        path = FIXTURES / entry["path"]
        document = load_json(path)
        errors = validation_errors(document, entry["schema"])
        if errors:
            fail(f"{entry['path']} should be valid: {format_errors(errors)}")
        dedicated = document.get("dedicatedOpenClaw") is True
        if document.get("photographicRecognition") is True:
            if not dedicated:
                fail(f"{entry['path']} photographic recognition requires dedicated OpenClaw")
            if document.get("observationClass") != "recorded-photo":
                fail(f"{entry['path']} photographic recognition requires recorded-photo")
        if document.get("executionMode") == "offline-synthetic" or document.get("simulatedPrototype") is True:
            if document.get("photographicRecognition") is True or dedicated:
                fail(f"{entry['path']} offline/simulated evidence cannot claim dedicated or photographic recognition")
        if not dedicated:
            if document.get("dedicatedOpenClaw") not in (None, False):
                fail(f"{entry['path']} dedicatedOpenClaw must be a boolean")
            if document.get("photographicRecognition") is True:
                fail(f"{entry['path']} must not claim photographic recognition")
    for entry in invalid:
        path = FIXTURES / entry["path"]
        document = load_json(path)
        errors = validation_errors(document, entry["schema"])
        if not errors:
            fail(f"{entry['path']} should be rejected ({entry['reason']})")
    return len(valid), len(invalid)


def validate_verification(manifest: dict) -> tuple[int, int]:
    valid = manifest.get("verificationPayloads", [])
    invalid = manifest.get("invalidVerificationPayloads", [])
    for entry in valid:
        path = FIXTURES / entry["path"]
        document = load_json(path)
        errors = validation_errors(document, entry["schema"])
        if errors:
            fail(f"{entry['path']} should be valid: {format_errors(errors)}")
        if document.get("evidenceKind") == "fixture" and document.get("simulated") is not True:
            fail(f"{entry['path']} fixture envelope must be simulated")
        if document.get("photographicRecognition") is True:
            if document.get("simulated") is True:
                fail(f"{entry['path']} simulated envelope cannot claim photographic recognition")
            if document.get("dedicatedOpenClaw") is not True:
                fail(f"{entry['path']} photographic recognition requires dedicated OpenClaw")
            if document.get("inspector") != "clawcopter-inspector":
                fail(f"{entry['path']} photographic recognition requires the dedicated inspector")
            if document.get("finding", {}).get("observationClass") != "recorded-photo":
                fail(f"{entry['path']} photographic recognition requires recorded-photo")
        if document.get("dedicatedOpenClaw") is True:
            if document.get("inspector") != "clawcopter-inspector":
                fail(f"{entry['path']} dedicated envelope must use the dedicated inspector")
            if document.get("simulated") is not False:
                fail(f"{entry['path']} dedicated envelope cannot be simulated")
            if document.get("evidenceKind") != "captured":
                fail(f"{entry['path']} dedicated envelope must be captured")
    for entry in invalid:
        path = FIXTURES / entry["path"]
        document = load_json(path)
        errors = validation_errors(document, entry["schema"])
        if not errors:
            fail(f"{entry['path']} should be rejected ({entry['reason']})")
    return len(valid), len(invalid)


def main() -> int:
    manifest = load_json(MANIFEST)
    if manifest.get("schema") != "clawcopter.contract-fixtures.v1":
        fail("manifest schema must be clawcopter.contract-fixtures.v1")

    expect_listed_files(manifest)
    payloads = validate_payloads(manifest)
    invalid = validate_invalid_payloads(manifest)
    rpc = validate_rpc(manifest)
    freshness = validate_freshness(manifest)
    invocation = validate_invocation(manifest)
    inspection_valid, inspection_invalid = validate_inspection(manifest)
    verification_valid, verification_invalid = validate_verification(manifest)

    print(
        f"OK: {payloads} valid payloads, {invalid} rejected invalid payloads, "
        f"{rpc} RPC envelopes, {freshness} freshness cases, "
        f"{invocation} invocation cases, {inspection_valid} inspection payloads, "
        f"{inspection_invalid} rejected inspection payloads, "
        f"{verification_valid} verification envelopes, "
        f"{verification_invalid} rejected verification envelopes"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
