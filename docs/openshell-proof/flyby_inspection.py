#!/usr/bin/env python3
"""One correlated Santa's Flyby inspection.

Offline mode exercises Rust authorization, the kitchen-segment rejection, and
a synthetic comparison. It does not claim OpenShell enforcement. OpenShell
mode refuses to continue as offline when the sandbox cannot run. Photographic
mode fails until a real provider exists.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path

from flyby_verify import FlybyVerificationError, verify_offline, _finish_live_capture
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

ROOT = Path(__file__).resolve().parents[2]
PROOF = Path(__file__).resolve().parent
WINDOW_MS = 15 * 60 * 1000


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


def _dump(path: Path, document) -> None:
    path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")


def _sha_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class EventLog:
    def __init__(self, path: Path):
        self.path = path
        self.events = []

    def add(self, name: str) -> None:
        stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        self.events.append({"seq": len(self.events) + 1, "name": name, "at": stamp})
        _dump(self.path, self.events)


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


def approve(directory: Path, *, approve_exact_route: bool, inspection_id: str | None = None) -> dict:
    """Write a one-use grant. This does not consume it."""
    if not approve_exact_route:
        raise FlybyError(
            "refusing to authorize without --approve-exact-route. "
            + describe_route(DEMO_ROUTE)
        )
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
    return plan


def _snapshot_grant(source: Path, dest: Path) -> None:
    if dest.exists():
        raise FlybyError(f"grant snapshot already exists: {dest}")
    dest.mkdir(parents=True, mode=0o700)
    shutil.copy2(source / "grant.json", dest / "grant.json")
    spent = dest / "spent"
    spent.mkdir(mode=0o700)
    os.chmod(spent, 0o700)
    for entry in (source / "spent").iterdir():
        shutil.copy2(entry, spent / entry.name)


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


def _binding(inspection_id: str, before: Path, after: Path) -> dict:
    ordered = []
    for role, path in (("before", before), ("after", after)):
        ordered.append(
            {
                "id": role,
                "role": role,
                "filename": path.name,
                "path": f"/sandbox/input/{path.name}",
                "sha256": _sha_file(path),
                "source": "synthetic-development",
            }
        )
    return {
        "schema": "clawcopter.observation-binding.v1",
        "inspectionId": inspection_id,
        "label": "Synthetic development observations. Not photographs.",
        "observationClass": "synthetic-development",
        "ordered": ordered,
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


def _input(inspection_id: str, *, perform_comparison: bool) -> dict:
    provider = _provider()
    return {
        "inspection_id": inspection_id,
        "approved_by": "operator",
        "authorized_scope": "compare-approved-observations-and-write-report",
        "approved_views": [{"view_id": "before"}, {"view_id": "after"}],
        "expected_present_count": None,
        "perform_comparison": perform_comparison,
        "comparison_provider": provider.SYNTHETIC_PROVIDER,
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
 && chmod 0755 /opt/inspection/run-inspection.py /opt/inspection/compare_provider.py \\
 /sandbox/report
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


def execute(
    *,
    mode: str,
    out: Path,
    scene: str,
    grant_dir: Path | None,
    approve_exact_route: bool,
    before: Path | None = None,
    after: Path | None = None,
    inspection_id: str | None = None,
) -> dict:
    if mode not in {"offline", "openshell", "photograph"}:
        raise FlybyError(f"unknown mode {mode}")
    if (before is None) != (after is None):
        raise FlybyError("file observations require both paths")
    if out.exists() and any(out.iterdir()):
        raise FlybyError(f"refusing to overwrite {out}")
    out.mkdir(parents=True, mode=0o700)
    if mode == "photograph":
        raise FlybyError(
            "photographic provider is not available; refusing synthetic fallback"
        )
    if mode == "openshell" and os.environ.get("CLAWCOPTER_ISOLATED_DEMO") != "1":
        raise FlybyError(
            "OpenShell mode refused to start. It was not downgraded to offline synthetic."
        )

    events = EventLog(out / "events.json")
    if grant_dir is not None and inspection_id is None:
        proposal_path = grant_dir / "proposal.json"
        if not proposal_path.is_file():
            raise FlybyError("grant is missing proposal.json from approve")
        inspection_id = json.loads(proposal_path.read_text(encoding="utf-8"))["inspectionId"]
    plan = propose(inspection_id)
    inspection_id = plan["inspectionId"]
    (out / "inspection-id.txt").write_text(inspection_id + "\n", encoding="utf-8")
    _dump(out / "proposal.json", plan)
    events.add("inspection-issued")

    created_grant = False
    if grant_dir is None:
        if not approve_exact_route:
            raise FlybyError(
                "explicit --approve-exact-route is required. " + plan["humanReadable"]
            )
        grant_dir = out / "operator-grant"
        approve(grant_dir, approve_exact_route=True, inspection_id=inspection_id)
        created_grant = True
    elif not (grant_dir / "grant.json").is_file():
        raise FlybyError("grant.json is missing")

    request = json.loads((grant_dir / "grant.json").read_text(encoding="utf-8"))["request"]
    if request["mission"] != plan["mission"] or request["requestId"] != plan["requestId"]:
        raise FlybyError("grant is not bound to this exact route and inspection")
    proposal = {"requestId": plan["requestId"], "mission": plan["mission"]}
    receipt = mission_authorize(grant_dir, proposal)
    (out / "authorization-receipt.json").write_text(receipt["_raw"], encoding="utf-8")
    if receipt.get("ok") is not True or "validationOnly" in receipt:
        raise FlybyError(
            "mission authority rejected the approved route: "
            + json.dumps(receipt.get("error"), sort_keys=True)
        )
    digest = receipt["result"]["missionDigest"]
    if digest != canonical_digest(plan["mission"]):
        raise FlybyError("authorization digest does not match the Rust canonical digest")
    events.add("route-authorized")

    _place_scene(out, scene, before, after)
    before_path = out / "observations" / "before.ppm"
    after_path = out / "observations" / "after.ppm"
    binding = _binding(inspection_id, before_path, after_path)
    _dump(out / "observation-binding.json", binding)
    events.add("observations-bound")

    (out / "approved-digest-before.txt").write_text(digest + "\n", encoding="utf-8")
    (out / "grant-sha256-before.txt").write_text(_sha_file(grant_dir / "grant.json") + "\n", encoding="utf-8")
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
    (out / "grant-sha256-after.txt").write_text(
        _sha_file(grant_dir / "grant.json") + "\n", encoding="utf-8"
    )
    if after_digest != digest:
        raise FlybyError("approved route digest changed after the kitchen rejection")
    events.add("kitchen-rejected")

    midpoint = (request["approval"]["approvedAtMs"] + request["approval"]["expiresAtMs"]) // 2
    _dump(out / "approved-check.json", {"request": request, "nowMs": midpoint})
    if created_grant:
        if grant_dir != out / "operator-grant":
            raise FlybyError("internal grant path mismatch")
        shutil.move(str(grant_dir), str(out / "grant"))
    else:
        _snapshot_grant(grant_dir, out / "grant")

    receipt_sha = _sha_file(out / "authorization-receipt.json")
    _dump(out / "inspection-input.json", _input(inspection_id, perform_comparison=mode == "openshell"))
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

    provider = _provider()
    if mode == "openshell":
        context = _stage_workload(out)
        _run_openshell(out, inspection_id, context)
        events.add("denial-recorded")

    compared = provider.compare_observations(
        before_path,
        after_path,
        provider=provider.SYNTHETIC_PROVIDER,
        observation_class="synthetic-development",
    )
    _dump(out / "comparison-observed.json", compared)
    if compared.get("ok") is not True:
        raise FlybyError(compared.get("summary") or "comparison failed")
    events.add("comparison-completed")

    if mode == "openshell":
        return _finish_live_capture(out, inspection_id)
    return verify_offline(out)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run one Santa's Flyby inspection.")
    sub = parser.add_subparsers(dest="command", required=True)

    propose_cmd = sub.add_parser("propose", help="print the exact virtual route")
    propose_cmd.add_argument("--out", type=Path)

    approve_cmd = sub.add_parser("approve", help="write a one-use grant for the exact route")
    approve_cmd.add_argument("--out", type=Path, required=True)
    approve_cmd.add_argument("--approve-exact-route", action="store_true")

    run_cmd = sub.add_parser("run", help="authorize, reject the kitchen segment, and compare")
    run_cmd.add_argument("--mode", choices=("offline", "openshell", "photograph"), required=True)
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
            plan = approve(args.out, approve_exact_route=args.approve_exact_route)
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
        )
    except (FlybyError, FlybyVerificationError, MissionBridgeError, OSError) as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1
    print(record["inspectionId"])
    print(record["hostVerification"]["outcome"])
    print(record["comparison"]["summary"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
