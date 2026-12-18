#!/usr/bin/env python3
"""Operator-only development-photo verification harness.

This tool does not run automatically and never accesses sealed or private
inputs on its own. It accepts two explicitly supplied, authorized development
photographs, invokes the configured loopback photographic adapter once, and
writes a private trace with input hashes, provider/model/version, the neutral
prompt and the raw model output before any human comparison.

Output is a development verification record, not blind acceptance, OpenShell
evidence, or permission to publish any photograph.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "vision"))
sys.path.insert(0, str(TOOLS))

import compare_provider as provider  # noqa: E402
from run_photographic_prototype import _model_version  # noqa: E402

HUMAN_VERDICTS = {"changed", "unchanged", "insufficient_evidence", "not-assessed"}


class DevelopmentPhotoError(Exception):
    """The development-photo invocation refused or failed closed."""


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _input_record(role: str, path: Path) -> dict:
    return {
        "role": role,
        "name": path.name,
        "sha256": _sha256(path),
        "bytes": path.stat().st_size,
    }


def _resolve_private_output(path: Path) -> Path:
    candidate = path.expanduser()
    if candidate.is_symlink() or candidate.exists():
        raise DevelopmentPhotoError(f"refusing to overwrite existing output: {candidate}")
    resolved = candidate.resolve()
    if resolved.is_relative_to(ROOT.resolve()):
        raise DevelopmentPhotoError(
            "development-photo verification output must stay outside the repository"
        )
    return resolved


def _ensure_private_parent(parent: Path) -> None:
    if parent.is_symlink():
        raise DevelopmentPhotoError(
            f"refusing to write through symlinked output directory: {parent}"
        )
    missing: list[Path] = []
    cursor = parent
    while not cursor.exists():
        if cursor.is_symlink():
            raise DevelopmentPhotoError(
                f"refusing to write through symlinked output directory: {cursor}"
            )
        missing.append(cursor)
        if cursor.parent == cursor:
            break
        cursor = cursor.parent
    if cursor.is_symlink():
        raise DevelopmentPhotoError(
            f"refusing to write through symlinked output directory: {cursor}"
        )
    for directory in reversed(missing):
        directory.mkdir(mode=0o700)


def _write_private_new(path: Path, text: str) -> None:
    if path.is_symlink():
        raise DevelopmentPhotoError(f"refusing to write through symlink: {path}")
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    if hasattr(os, "O_NOFOLLOW"):
        flags |= os.O_NOFOLLOW
    try:
        descriptor = os.open(path, flags, 0o600)
    except FileExistsError as exc:
        raise DevelopmentPhotoError(
            f"refusing to overwrite existing output: {path}"
        ) from exc
    try:
        os.fchmod(descriptor, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            descriptor = -1
            handle.write(text)
    finally:
        if descriptor >= 0:
            os.close(descriptor)


def run(
    *,
    before: Path,
    after: Path,
    out: Path,
    authorize_development_processing: bool,
    human_verdict: str | None = None,
    human_notes: str | None = None,
) -> dict:
    if not authorize_development_processing:
        raise DevelopmentPhotoError(
            "refusing to process development photographs without "
            "--authorize-development-processing"
        )
    if before.resolve() == after.resolve():
        raise DevelopmentPhotoError("before and after observations must be distinct files")
    for path, role in ((before, "before"), (after, "after")):
        if not path.is_file():
            raise DevelopmentPhotoError(f"missing {role} development photograph: {path}")
        if any(part.lower() in {"sealed", "sealed-input", "blind"} for part in path.parts):
            raise DevelopmentPhotoError(
                "sealed/blind inputs are outside development-photo verification"
            )
    if human_verdict is not None and human_verdict not in HUMAN_VERDICTS:
        raise DevelopmentPhotoError(
            f"human verdict must be one of {sorted(HUMAN_VERDICTS)}"
        )
    target = _resolve_private_output(out)

    config = provider._load_photographic_config()
    metadata_error = None
    try:
        ollama_version, model_version = _model_version(config)
    except provider.ComparisonError as exc:
        # Metadata endpoints are informational (the inference call remains
        # mandatory); retain the configured model identity and surface the
        # missing server metadata rather than fabricating a version.
        ollama_version, model_version = None, None
        metadata_error = str(exc)
    before_meta = _input_record("before", before)
    after_meta = _input_record("after", after)
    started = time.monotonic()
    result = provider.compare_observations(
        before,
        after,
        provider=provider.PHOTOGRAPHIC_PROVIDER,
        observation_class="recorded-photo",
    )
    elapsed_ms = round((time.monotonic() - started) * 1000.0, 2)
    if result.get("ok") is not True or result.get("photographic") is not True:
        raise DevelopmentPhotoError(
            "photographic adapter did not return a photographic development result"
        )

    document = {
        "schema": "clawcopter.development-photo-verification.v1",
        "label": (
            "DEVELOPMENT-PHOTO VERIFICATION ONLY · NOT BLIND ACCEPTANCE · "
            "NOT PUBLICATION APPROVAL"
        ),
        "developmentOnly": True,
        "photographicAcceptance": False,
        "blindAcceptance": False,
        "sealedInput": False,
        "generatedAt": _utc_now(),
        "provider": result["provider"],
        "endpoint": config.endpoint,
        "model": config.model,
        "version": {
            "ollamaVersion": ollama_version,
            "modelVersion": model_version,
            "metadataError": metadata_error,
        },
        "prompt": {
            "text": provider.PHOTOGRAPHIC_PROMPT,
            "sha256": hashlib.sha256(
                provider.PHOTOGRAPHIC_PROMPT.encode("utf-8")
            ).hexdigest(),
            "answerHints": False,
            "containsExpectedVerdict": False,
            "interpolatesFilenames": False,
            "orderedImages": ["before (first)", "after (second)"],
        },
        "inputs": {"before": before_meta, "after": after_meta},
        "modelOutput": {
            "ok": result["ok"],
            "provider": result["provider"],
            "photographic": result["photographic"],
            "observationClass": result["observationClass"],
            "verdict": result["verdict"],
            "abstained": result["abstained"],
            "summary": result["summary"],
            "syntheticInput": result.get("syntheticInput"),
        },
        "timings": {
            "wallElapsedMs": elapsed_ms,
            **result.get("inference", {}),
        },
        "humanComparison": None,
        "notes": [
            "Model output was recorded before any human comparison.",
            "This development trace is not sealed blind acceptance and is not publication approval.",
            "Human comparison must compare the recorded output against the visible ordered photographs.",
        ],
    }

    payload = json.dumps(document, indent=2) + "\n"
    _ensure_private_parent(target.parent)
    _write_private_new(target, payload)
    result_sha = hashlib.sha256(payload.encode("utf-8")).hexdigest()

    # Human comparison is a separate, post-output record. It never rewrites the
    # model result and never accepts an expected answer before inference.
    human_document = None
    if human_verdict is not None:
        human_document = {
            "schema": "clawcopter.development-photo-human-comparison.v1",
            "label": "HUMAN COMPARISON AFTER RECORDED MODEL OUTPUT",
            "humanVerdict": human_verdict,
            "notes": human_notes or "",
            "comparedAt": _utc_now(),
            "modelResultSha256": result_sha,
            "notAcceptance": True,
        }
        human_path = target.with_name(target.stem + "-human.json")
        _write_private_new(
            human_path, json.dumps(human_document, indent=2) + "\n"
        )

    return {
        "out": str(target),
        "modelResultSha256": result_sha,
        "humanComparison": human_document,
        "verdict": result["verdict"],
        "summary": result["summary"],
        "label": document["label"],
    }


def record_human_comparison(
    result_path: Path,
    *,
    human_verdict: str,
    human_notes: str | None = None,
) -> dict:
    if human_verdict not in HUMAN_VERDICTS or human_verdict == "not-assessed":
        raise DevelopmentPhotoError(
            "recording a human comparison requires changed, unchanged or insufficient_evidence"
        )
    source = result_path.expanduser()
    if not source.is_file():
        raise DevelopmentPhotoError(f"development result is missing: {source}")
    resolved = source.resolve()
    if resolved.is_relative_to(ROOT.resolve()):
        raise DevelopmentPhotoError("development-photo result must stay outside the repository")
    try:
        document = json.loads(resolved.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise DevelopmentPhotoError("development result is not readable JSON") from exc
    if (
        not isinstance(document, dict)
        or document.get("schema") != "clawcopter.development-photo-verification.v1"
        or document.get("developmentOnly") is not True
    ):
        raise DevelopmentPhotoError("not a development-photo verification result")
    result_sha = hashlib.sha256(resolved.read_bytes()).hexdigest()
    human_path = resolved.with_name(resolved.stem + "-human.json")
    human_document = {
        "schema": "clawcopter.development-photo-human-comparison.v1",
        "label": "HUMAN COMPARISON AFTER RECORDED MODEL OUTPUT",
        "humanVerdict": human_verdict,
        "notes": human_notes or "",
        "comparedAt": _utc_now(),
        "modelResultSha256": result_sha,
        "notAcceptance": True,
    }
    _ensure_private_parent(human_path.parent)
    _write_private_new(human_path, json.dumps(human_document, indent=2) + "\n")
    return {
        "humanOut": str(human_path),
        "modelResultSha256": result_sha,
        "humanComparison": human_document,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--before", type=Path)
    parser.add_argument("--after", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument(
        "--authorize-development-processing",
        action="store_true",
        help="Explicit owner authorization for this development-photo invocation",
    )
    parser.add_argument(
        "--human-verdict",
        choices=sorted(HUMAN_VERDICTS),
        default=None,
        help="Optional human comparison recorded after the model result is written",
    )
    parser.add_argument("--human-notes", default=None)
    parser.add_argument(
        "--record-human-for",
        type=Path,
        default=None,
        help="Record a human comparison after inspecting an existing model result; no inference is run",
    )
    args = parser.parse_args(argv)
    try:
        if args.record_human_for is not None:
            if args.human_verdict is None:
                raise DevelopmentPhotoError(
                    "--record-human-for requires --human-verdict"
                )
            if args.before or args.after or args.out:
                raise DevelopmentPhotoError(
                    "--record-human-for does not accept --before, --after or --out"
                )
            result = record_human_comparison(
                args.record_human_for,
                human_verdict=args.human_verdict,
                human_notes=args.human_notes,
            )
        else:
            if args.before is None or args.after is None or args.out is None:
                raise DevelopmentPhotoError(
                    "development-photo run requires --before, --after and --out"
                )
            result = run(
                before=args.before,
                after=args.after,
                out=args.out,
                authorize_development_processing=args.authorize_development_processing,
                human_verdict=args.human_verdict,
                human_notes=args.human_notes,
            )
    except (DevelopmentPhotoError, provider.ComparisonError, OSError) as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
