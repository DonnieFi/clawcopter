#!/usr/bin/env python3
"""Run the vision CLI over synthetic pairs and score detector/comparison output.

Ground truth lives only in manifest.json and is never passed to the pipeline.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path


def find_binary(explicit: str | None) -> Path:
    if explicit:
        return Path(explicit)
    candidates = []
    target_dir = os.environ.get("CARGO_TARGET_DIR")
    if target_dir:
        candidates.append(Path(target_dir) / "release" / "clawcopter-vision")
    candidates += [
        Path(__file__).resolve().parents[1] / "target" / "release" / "clawcopter-vision",
        Path(__file__).resolve().parents[1] / "target" / "debug" / "clawcopter-vision",
    ]
    for c in candidates:
        if c.exists():
            return c
    raise SystemExit("vision binary not found; build with `cargo build --release` or pass --binary")


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser()
    parser.add_argument("--split", default="heldout")
    parser.add_argument("--fixtures", default=str(root / "fixtures"))
    parser.add_argument("--model", default=str(root / "models" / "tiny_fixture.onnx"))
    parser.add_argument("--binary")
    parser.add_argument("--json-out")
    parser.add_argument("--markdown-out")
    args = parser.parse_args()

    binary = find_binary(args.binary)
    split_dir = Path(args.fixtures) / args.split
    manifest = json.loads((split_dir / "manifest.json").read_text())
    model_meta = json.loads(Path(args.model).with_suffix(".json").read_text())

    pair_results = []
    errors = []
    by_category = defaultdict(lambda: {"total": 0, "correct": 0, "verdicts": Counter()})
    expected_change_counts: Counter = Counter()
    predicted_change_counts: Counter = Counter()
    change_exact_pairs = 0
    verdict_correct = 0
    count_exact_pairs = 0
    observable_pairs = 0
    count_errors = 0
    abstentions = 0
    expected_abstentions = 0
    false_abstentions = 0
    missed_abstentions = 0

    for pair in manifest["pairs"]:
        cmd = [
            str(binary),
            "inspect",
            "--before",
            str(split_dir / pair["before"]),
            "--after",
            str(split_dir / pair["after"]),
            "--model",
            args.model,
            "--json",
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=True)
        report = json.loads(proc.stdout)

        summary = report["summary"]
        verdict = summary["verdict"]
        expected_verdict = pair["expectedVerdict"]
        predicted_changes = Counter(
            c["status"] for c in report["comparisons"] if c["status"] != "present"
        )
        expected_changes = Counter(c["type"] for c in pair["expectedChanges"])

        verdict_ok = verdict == expected_verdict
        if verdict_ok:
            verdict_correct += 1
        if expected_verdict == "insufficient_evidence":
            changes_ok = verdict == "insufficient_evidence"
        else:
            changes_ok = predicted_changes == expected_changes
        if changes_ok:
            change_exact_pairs += 1

        cat = by_category[pair["category"]]
        cat["total"] += 1
        cat["correct"] += int(verdict_ok)
        cat["verdicts"][verdict] += 1

        expected_change_counts.update(expected_changes)
        if expected_verdict != "insufficient_evidence":
            predicted_change_counts.update(predicted_changes)

        abstained = bool(summary["abstained"])
        exp_abstain = expected_verdict in {"uncertain", "insufficient_evidence"}
        if abstained:
            abstentions += 1
        if exp_abstain:
            expected_abstentions += 1
        if abstained and not exp_abstain:
            false_abstentions += 1
        if exp_abstain and not abstained:
            missed_abstentions += 1

        # Gift-count and visibility scoring only on non-abstained-expected views;
        # an intentionally unusable view cannot be expected to count objects.
        count_ok = None
        visibility_ok = None
        if expected_verdict != "insufficient_evidence":
            observable_pairs += 1
            before_count = summary["beforeGiftCount"]
            after_count = summary["afterGiftCount"]
            count_ok = (
                before_count == pair["beforeVisibleGiftCount"]
                and after_count == pair["afterVisibleGiftCount"]
            )
            if count_ok:
                count_exact_pairs += 1
            else:
                count_errors += abs(before_count - pair["beforeVisibleGiftCount"]) + abs(
                    after_count - pair["afterVisibleGiftCount"]
                )
            visibility_ok = (
                report["observations"]["before"]["giftVisibility"]
                == pair["expectedBeforeVisibility"]
                and report["observations"]["after"]["giftVisibility"]
                == pair["expectedAfterVisibility"]
            )

        result = {
            "id": pair["id"],
            "category": pair["category"],
            "expectedVerdict": expected_verdict,
            "predictedVerdict": verdict,
            "verdictCorrect": verdict_ok,
            "expectedChanges": dict(expected_changes),
            "predictedChanges": dict(predicted_changes),
            "changesExact": changes_ok,
            "expectedGiftCounts": [pair["beforeVisibleGiftCount"], pair["afterVisibleGiftCount"]],
            "predictedGiftCounts": [summary["beforeGiftCount"], summary["afterGiftCount"]],
            "giftCountsCorrect": count_ok,
            "visibilityCorrect": visibility_ok,
            "abstained": abstained,
            "expectedAbstain": exp_abstain,
            "expectedBeforeVisibility": pair["expectedBeforeVisibility"],
            "predictedBeforeVisibility": report["observations"]["before"]["giftVisibility"],
            "expectedAfterVisibility": pair["expectedAfterVisibility"],
            "predictedAfterVisibility": report["observations"]["after"]["giftVisibility"],
            "quality": [
                report["observations"]["before"]["quality"]["status"],
                report["observations"]["after"]["quality"]["status"],
            ],
            "qualityReasons": [
                report["observations"]["before"]["quality"]["reasons"],
                report["observations"]["after"]["quality"]["reasons"],
            ],
            "comparisons": report["comparisons"],
            "beforeGifts": [
                {"class": g["class"], "partial": g["partial"], "confidence": g["confidence"]}
                for g in report["observations"]["before"]["gifts"]
            ],
            "afterGifts": [
                {"class": g["class"], "partial": g["partial"], "confidence": g["confidence"]}
                for g in report["observations"]["after"]["gifts"]
            ],
        }
        pair_results.append(result)
        if not verdict_ok or not changes_ok:
            errors.append(
                {
                    "id": pair["id"],
                    "category": pair["category"],
                    "expectedVerdict": expected_verdict,
                    "predictedVerdict": verdict,
                    "expectedChanges": dict(expected_changes),
                    "predictedChanges": dict(predicted_changes),
                    "verdictCorrect": verdict_ok,
                    "changesExact": changes_ok,
                }
            )

    total = len(pair_results)
    results = {
        "schema": "clawcopter.vision.benchmark.v1",
        "split": args.split,
        "fixtureSet": str(split_dir.relative_to(root)),
        "model": model_meta["model"],
        "evidence": {
            "kind": "synthetic_fixture",
            "generatedFixtureModel": model_meta.get("generatedFixture", False),
            "modelOrigin": model_meta.get("weightOrigin"),
        },
        "totals": {
            "pairs": total,
            "verdictCorrect": verdict_correct,
            "verdictErrors": total - verdict_correct,
            "verdictAccuracy": round(verdict_correct / total, 4) if total else 0.0,
            "changeSetExactPairs": change_exact_pairs,
            "changeSetErrors": total - change_exact_pairs,
            "observablePairsForCounts": observable_pairs,
            "giftCountExactPairs": count_exact_pairs,
            "giftCountErrorsTotalAbs": count_errors,
            "abstentions": abstentions,
            "expectedAbstentions": expected_abstentions,
            "falseAbstentions": false_abstentions,
            "missedAbstentions": missed_abstentions,
        },
        "byExpectedCategory": {
            cat: {
                "total": v["total"],
                "verdictCorrect": v["correct"],
                "verdicts": dict(v["verdicts"]),
            }
            for cat, v in sorted(by_category.items())
        },
        "changeTypes": {
            "expected": dict(sorted(expected_change_counts.items())),
            "predicted": dict(sorted(predicted_change_counts.items())),
            "exactMatchPairs": change_exact_pairs,
            "pairErrors": total - change_exact_pairs,
        },
        "errors": errors,
        "pairs": pair_results,
    }

    if args.json_out:
        Path(args.json_out).write_text(json.dumps(results, indent=2) + "\n")
    if args.markdown_out:
        Path(args.markdown_out).write_text(render_markdown(results) + "\n")
    print(
        f"{args.split}: {total} pairs; verdict {verdict_correct}/{total} "
        f"({results['totals']['verdictAccuracy']*100:.1f}%); "
        f"change-set exact {change_exact_pairs}/{total}; "
        f"abstentions {abstentions} (expected {expected_abstentions}, "
        f"false {false_abstentions}, missed {missed_abstentions})"
    )
    if errors:
        print(f"errors: {len(errors)} (see JSON/markdown)")


def render_markdown(results: dict) -> str:
    t = results["totals"]
    lines = [
        f"# Vision benchmark — {results['split']} synthetic pairs",
        "",
        "**Evidence label:** synthetic fixtures only. No private ASC-2680 footage or live camera data was used.",
        "",
        f"- Fixture set: `{results['fixtureSet']}`",
        f"- Model: `{results['model']}` (generated fixture model: {results['evidence']['generatedFixtureModel']})",
        f"- Model origin: {results['evidence']['modelOrigin']}",
        "",
        "## Totals",
        "",
        f"- Pairs evaluated: **{t['pairs']}**",
        f"- Verdict correct: **{t['verdictCorrect']}/{t['pairs']}** ({t['verdictAccuracy']*100:.1f}%)",
        f"- Verdict errors: **{t['verdictErrors']}**",
        f"- Change-set exact matches: **{t['changeSetExactPairs']}/{t['pairs']}**",
        f"- Change-set errors: **{t['changeSetErrors']}**",
        f"- Gift-count exact pairs (excluding expected insufficient views): **{t['giftCountExactPairs']}/{t['observablePairsForCounts']}**; total absolute count error **{t['giftCountErrorsTotalAbs']}**",
        f"- Abstentions (verdict `uncertain` or `insufficient_evidence`): **{t['abstentions']}**",
        f"  - Expected abstentions: {t['expectedAbstentions']}",
        f"  - False abstentions (abstained when a firm answer was expected): {t['falseAbstentions']}",
        f"  - Missed abstentions (firm answer when abstention was expected): {t['missedAbstentions']}",
        "",
        "## By expected category",
        "",
        "| Category | Pairs | Verdict correct | Predicted verdicts |",
        "| --- | ---: | ---: | --- |",
    ]
    for cat, v in results["byExpectedCategory"].items():
        verdicts = ", ".join(f"{k}={n}" for k, n in sorted(v["verdicts"].items()))
        lines.append(f"| {cat} | {v['total']} | {v['verdictCorrect']} | {verdicts} |")

    lines += [
        "",
        "## Change-type counts",
        "",
        "```json",
        json.dumps(results["changeTypes"], indent=2),
        "```",
        "",
        "## Errors",
        "",
    ]
    if not results["errors"]:
        lines.append("None in this split.")
    else:
        for err in results["errors"]:
            lines.append(
                f"- `{err['id']}` ({err['category']}): expected verdict "
                f"`{err['expectedVerdict']}` changes {err['expectedChanges']}; got verdict "
                f"`{err['predictedVerdict']}` changes {err['predictedChanges']}"
            )
    lines += [
        "",
        "## Reproduce",
        "",
        "```sh",
        "cd vision && cargo build --release",
        f"python3 tools/benchmark.py --split {results['split']}",
        "```",
        "",
        "Ground truth lives in `fixtures/<split>/manifest.json` and is never read by the detector. "
        "The dev split is used only for threshold calibration; this held-out report is generated from separate seeds.",
    ]
    return "\n".join(lines)


if __name__ == "__main__":
    main()
