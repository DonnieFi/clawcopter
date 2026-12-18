#!/usr/bin/env python3
"""Run the loopback photographic provider prototype on synthetic scenes.

This tool is a prototype harness only. It sends generated, visibly labelled
synthetic images to an explicitly configured loopback vision endpoint and
retains the input hashes, provider/model/version, neutral prompt, raw model
output and timings. Results are never photographic acceptance.
"""
from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import compare_provider as provider  # noqa: E402

LABEL_EXPECTATIONS = {
    "changed-arrangement": "changed",
    "unchanged-arrangement": "unchanged",
    "unusable-view": "insufficient_evidence",
}


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _get_local_json(config: provider.PhotographicConfig, path: str) -> dict:
    connection = http.client.HTTPConnection(
        config.host, config.port, timeout=min(config.timeout, 15.0)
    )
    try:
        connection.request("GET", path, headers={"Accept": "application/json", "Connection": "close"})
        response = connection.getresponse()
        raw = response.read(provider.PHOTOGRAPHIC_MAX_RESPONSE_BYTES + 1)
        status = response.status
    except TimeoutError as exc:
        raise provider.PhotographicTimeoutError(
            f"local vision endpoint metadata timed out: {path}"
        ) from exc
    except (OSError, http.client.HTTPException) as exc:
        raise provider.PhotographicEndpointError(
            f"local vision endpoint metadata unreachable: {exc}"
        ) from exc
    finally:
        connection.close()
    if status != 200:
        raise provider.PhotographicHTTPError(
            f"local vision endpoint metadata returned HTTP {status}"
        )
    if len(raw) > provider.PHOTOGRAPHIC_MAX_RESPONSE_BYTES:
        raise provider.PhotographicResponseError("metadata response exceeds bound")
    try:
        parsed = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise provider.MalformedPhotographicResponse(
            "metadata response is not valid JSON"
        ) from exc
    if not isinstance(parsed, dict):
        raise provider.MalformedPhotographicResponse("metadata is not an object")
    return parsed


def _model_version(config: provider.PhotographicConfig) -> tuple[str | None, dict | None]:
    version_doc = _get_local_json(config, "/api/version")
    tags_doc = _get_local_json(config, "/api/tags")
    version = version_doc.get("version") if isinstance(version_doc.get("version"), str) else None
    models = tags_doc.get("models")
    selected = None
    if isinstance(models, list):
        for entry in models:
            if not isinstance(entry, dict):
                continue
            name = entry.get("name")
            if name == config.model:
                selected = entry
                break
        if selected is None:
            # An untagged Ollama model name means the implicit ":latest" tag.
            # Never fall back to a different tag, whose digest is a different
            # model artifact.
            expected_name = (
                config.model
                if ":" in config.model
                else f"{config.model}:latest"
            )
            for entry in models:
                if (
                    isinstance(entry, dict)
                    and entry.get("name") == expected_name
                ):
                    selected = entry
                    break
    if selected is None:
        return version, None
    details = selected.get("details") if isinstance(selected.get("details"), dict) else {}
    return version, {
        "name": selected.get("name"),
        "digest": selected.get("digest"),
        "modifiedAt": selected.get("modified_at"),
        "size": selected.get("size"),
        "format": details.get("format"),
        "family": details.get("family"),
        "parameterSize": details.get("parameter_size"),
        "quantizationLevel": details.get("quantization_level"),
        "capabilities": selected.get("capabilities"),
    }


def build_results(
    manifest_path: Path,
    manifest: dict,
) -> dict:
    config = provider._load_photographic_config()
    ollama_version, model_version = _model_version(config)
    prompt_text = provider.PHOTOGRAPHIC_PROMPT
    prompt_sha256 = hashlib.sha256(prompt_text.encode("utf-8")).hexdigest()

    runs = []
    for pair in manifest.get("pairs", []):
        observations = pair.get("observations")
        if not isinstance(observations, list) or [item.get("role") for item in observations] != ["before", "after"]:
            raise provider.PhotographicInputError(
                f"simulated manifest pair {pair.get('id')!r} lacks ordered observations"
            )
        before_meta, after_meta = observations
        before_path = manifest_path.parent / before_meta["path"]
        after_path = manifest_path.parent / after_meta["path"]
        manifest_hashes_match = (
            provider.sha256_file(before_path) == before_meta.get("sha256")
            and provider.sha256_file(after_path) == after_meta.get("sha256")
        )
        if not manifest_hashes_match:
            raise provider.PhotographicInputError(
                f"simulated fixture hashes do not match manifest for {pair.get('id')!r}"
            )
        wall_started = time.monotonic()
        result = provider.compare_observations(
            before_path,
            after_path,
            provider=provider.PHOTOGRAPHIC_PROVIDER,
            observation_class=pair.get("observationClass", "synthetic-development"),
        )
        wall_elapsed_ms = round((time.monotonic() - wall_started) * 1000.0, 2)
        label = pair.get("label")
        expected_from_label = LABEL_EXPECTATIONS.get(label)
        output = {
            "verdict": result["verdict"],
            "summary": result["summary"],
            "abstained": result["abstained"],
            "ok": result["ok"],
            "provider": result["provider"],
            "photographic": result["photographic"],
            "observationClass": result["observationClass"],
            "syntheticInput": result.get("syntheticInput"),
        }
        runs.append(
            {
                "pairId": pair.get("id"),
                "synthetic": True,
                "observationClass": result["observationClass"],
                "inputs": {
                    "before": {
                        "role": "before",
                        "path": before_meta["path"],
                        "sha256": before_meta["sha256"],
                        "manifestHashMatched": manifest_hashes_match,
                    },
                    "after": {
                        "role": "after",
                        "path": after_meta["path"],
                        "sha256": after_meta["sha256"],
                        "manifestHashMatched": manifest_hashes_match,
                    },
                },
                "modelOutput": output,
                "timings": {
                    "wallElapsedMs": wall_elapsed_ms,
                    **result.get("inference", {}),
                },
                "prototypeCheck": {
                    "label": label,
                    "expectedFromLabel": expected_from_label,
                    "matchesPrototypeLabel": (
                        expected_from_label is not None
                        and output["verdict"] == expected_from_label
                    ),
                    "note": (
                        "Prototype label comparison only; not photographic "
                        "acceptance, scoring or a blind evaluation."
                    ),
                },
            }
        )

    return {
        "schema": "clawcopter.photographic-prototype-results.v1",
        "label": "PROTOTYPE ONLY - SYNTHETIC SIMULATED IMAGES - NOT PHOTOGRAPHIC ACCEPTANCE",
        "prototype": True,
        "synthetic": True,
        "photographicRecognition": False,
        "photographicAcceptance": False,
        "acceptanceClaim": "none",
        "generatedAt": _utc_now(),
        "provider": provider.PHOTOGRAPHIC_PROVIDER,
        "adapter": "vision/compare_provider.py",
        "endpoint": config.endpoint,
        "model": config.model,
        "version": {
            "ollamaVersion": ollama_version,
            "modelVersion": model_version,
        },
        "prompt": {
            "text": prompt_text,
            "sha256": prompt_sha256,
            "answerHints": False,
            "containsExpectedVerdict": False,
            "interpolatesFilenames": False,
            "orderedImages": ["before (first)", "after (second)"],
        },
        "fixtures": {
            "manifest": str(manifest_path.name),
            "synthetic": True,
            "watermark": manifest.get("watermark"),
            "label": manifest.get("label"),
        },
        "runs": runs,
        "prototypeLabelMatches": sum(
            1 for run in runs if run["prototypeCheck"]["matchesPrototypeLabel"]
        ),
        "pairCount": len(runs),
        "notes": [
            "All inputs are generated PIL drawings carrying a visible synthetic watermark and a sidecar manifest.",
            "The provider called only the explicitly configured loopback HTTP endpoint with ordered raw image bytes.",
            "The prompt contains no expected verdict, answer key, scenario label, filename or fixture metadata.",
            "Outputs were captured before comparing them to the prototype labels; this is not a blind test or photographic acceptance.",
        ],
        "limitations": [
            "Prototype harness on three synthetic pairs only; not a benchmark.",
            "No real photographs, sealed inputs, cloud services or paid providers were used.",
            "The model can be inconsistent; a label match here proves only that the local inference path executed and returned bounded structured output.",
            "Synthetic observations keep photographic:false and synthetic-development; this is never photographic acceptance.",
        ],
    }


def render_markdown(results: dict) -> str:
    lines = [
        "# Photographic provider prototype results (synthetic only)",
        "",
        "> **PROTOTYPE ONLY - SYNTHETIC SIMULATED IMAGES - NOT PHOTOGRAPHIC ACCEPTANCE**",
        "",
        "This run exercised the real local HTTP vision adapter on generated, visibly",
        "labelled synthetic scenes. It did not process real photographs and makes no",
        "photographic acceptance, blind-evaluation or enforcement claim.",
        "",
        f"- Generated: `{results['generatedAt']}`",
        f"- Provider: `{results['provider']}` (`{results['adapter']}`)",
        f"- Endpoint: `{results['endpoint']}` (loopback only)",
        f"- Model: `{results['model']}`",
        f"- Ollama version: `{results['version'].get('ollamaVersion')}`",
        f"- Model digest: `{(results['version'].get('modelVersion') or {}).get('digest')}`",
        f"- Prompt SHA-256: `{results['prompt']['sha256']}`",
        f"- Fixtures: `vision/fixtures/simulated/{results['fixtures']['manifest']}` (synthetic)",
        f"- Label matches (prototype check only): {results['prototypeLabelMatches']}/{results['pairCount']}",
        "",
        "## Prompt (no answer hints)",
        "",
        "```text",
        results["prompt"]["text"],
        "```",
        "",
        "## Runs",
        "",
    ]
    for run in results["runs"]:
        timings = run["timings"]
        output = run["modelOutput"]
        lines.extend(
            [
                f"### {run['pairId']} - prototype label `{run['prototypeCheck']['label']}`",
                "",
                f"- Synthetic: `{run['synthetic']}`; observationClass: `{run['observationClass']}`",
                f"- Before SHA-256: `{run['inputs']['before']['sha256']}`",
                f"- After SHA-256: `{run['inputs']['after']['sha256']}`",
                f"- Verdict: `{output['verdict']}`; abstained: `{output['abstained']}`",
                f"- Photographic flag: `{output['photographic']}`; provider: `{output['provider']}`",
                f"- Summary: {output['summary']}",
                f"- Timings (ms): wall `{timings['wallElapsedMs']}`, adapter `{timings.get('elapsedMs')}`, "
                f"Ollama total `{timings.get('totalDurationMs')}`, load `{timings.get('loadDurationMs')}`, "
                f"prompt eval `{timings.get('promptEvalDurationMs')}`, eval `{timings.get('evalDurationMs')}`",
                f"- Tokens: prompt `{timings.get('promptEvalCount')}`, eval `{timings.get('evalCount')}`; "
                f"doneReason `{timings.get('doneReason')}`",
                f"- Prototype label match: `{run['prototypeCheck']['matchesPrototypeLabel']}` "
                f"(expected-from-label `{run['prototypeCheck']['expectedFromLabel']}`; not acceptance)",
                "",
            ]
        )
    lines.extend(["## Limitations", ""])
    lines.extend(f"- {item}" for item in results["limitations"])
    lines.append("")
    return "\n".join(lines)


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--manifest",
        type=Path,
        default=root / "fixtures" / "simulated" / "manifest.json",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=root / "photographic-prototype-results.json",
    )
    parser.add_argument(
        "--markdown-out",
        type=Path,
        default=root / "PHOTOGRAPHIC-PROTOTYPE.md",
    )
    parser.add_argument("--endpoint", default=None, help="loopback Ollama base URL")
    parser.add_argument("--model", default=None, help="vision model name")
    parser.add_argument("--timeout", default=None, help="timeout seconds")
    args = parser.parse_args()

    if args.endpoint is not None:
        os.environ[provider.PHOTOGRAPHIC_ENDPOINT_ENV] = args.endpoint
    if args.model is not None:
        os.environ[provider.PHOTOGRAPHIC_MODEL_ENV] = args.model
    if args.timeout is not None:
        os.environ[provider.PHOTOGRAPHIC_TIMEOUT_ENV] = args.timeout

    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    if manifest.get("synthetic") is not True:
        raise provider.PhotographicInputError(
            "prototype tool only accepts a manifest marked synthetic:true"
        )
    results = build_results(args.manifest, manifest)
    args.out.write_text(
        json.dumps(results, indent=2, sort_keys=False) + "\n", encoding="utf-8"
    )
    args.markdown_out.write_text(render_markdown(results), encoding="utf-8")
    print(
        json.dumps(
            {
                "out": str(args.out),
                "markdownOut": str(args.markdown_out),
                "prototypeLabelMatches": results["prototypeLabelMatches"],
                "pairCount": results["pairCount"],
                "label": results["label"],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
