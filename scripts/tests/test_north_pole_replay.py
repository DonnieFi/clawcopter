"""Tests for the offline North Pole replay helper.

All bundles in these tests are TEST FIXTURES created in temporary directories.
They are not live runs, not OpenShell evidence, and not photographic acceptance.
"""

from __future__ import annotations

import base64
import contextlib
import hashlib
import importlib.util
import io
import json
import os
import socket
import stat
import struct
import sys
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest import mock

SCRIPT_PATH = Path(__file__).resolve().parents[1] / "north-pole-replay.py"
SPEC = importlib.util.spec_from_file_location("north_pole_replay", SCRIPT_PATH)
assert SPEC is not None and SPEC.loader is not None
replay = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = replay
SPEC.loader.exec_module(replay)


def png_bytes(rgb: tuple[int, int, int]) -> bytes:
    """Smallest valid RGB PNG, deterministic and synthetic."""
    def chunk(kind: bytes, payload: bytes) -> bytes:
        return (
            struct.pack(">I", len(payload))
            + kind
            + payload
            + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    image_data = zlib.compress(b"\x00" + bytes(rgb))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", image_data)
        + chunk(b"IEND", b"")
    )


def write_json(path: Path, document: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")


def snapshot(root: Path) -> dict[str, str]:
    result = {}
    for path in sorted(root.rglob("*")):
        if path.is_file():
            result[str(path.relative_to(root))] = hashlib.sha256(path.read_bytes()).hexdigest()
    return result


def make_fixture_bundle(parent: Path) -> Path:
    """Write a clearly labelled, self-consistent TEST FIXTURE bundle."""
    bundle = parent / "fixture-bundle"
    observations_dir = bundle / "observations"
    observations_dir.mkdir(parents=True)
    before_bytes = png_bytes((15, 180, 45))
    after_bytes = png_bytes((220, 30, 30))
    before_path = observations_dir / "before.png"
    after_path = observations_dir / "after.png"
    before_path.write_bytes(before_bytes)
    after_path.write_bytes(after_bytes)

    inspection_id = "insp-testfixture0001"
    request_id = f"req-{inspection_id}"
    approval_id = f"apr-{inspection_id}"
    route_digest = hashlib.sha256(b"TEST FIXTURE ONLY - route").hexdigest()
    route = [
        {"x": 200, "y": 550},
        {"x": 460, "y": 350},
        {"x": 720, "y": 350},
        {"x": 1050, "y": 420},
    ]
    before_sha = hashlib.sha256(before_bytes).hexdigest()
    after_sha = hashlib.sha256(after_bytes).hexdigest()
    observations = [
        {
            "id": "before-1",
            "role": "before",
            "sha256": before_sha,
            "source": "synthetic-development",
        },
        {
            "id": "after-1",
            "role": "after",
            "sha256": after_sha,
            "source": "synthetic-development",
        },
    ]
    observations_digest = replay.ordered_observation_digest(
        inspection_id, "synthetic-development", observations
    )
    approval_helper, simulated_helper = replay._pure_helpers()
    mission = {
        "schema": "clawcopter.mission.v1",
        "missionId": f"santa-flyby-{inspection_id}",
        "mapId": "synthetic-holly-house-v1",
        "route": route,
    }
    request = {
        "requestId": request_id,
        "mission": mission,
        "approval": {
            "approvalId": approval_id,
            "missionDigest": route_digest,
            "approvedAtMs": 1000,
            "expiresAtMs": 9999999999999,
        },
    }
    proposal = {
        "testFixtureOnly": True,
        "inspectionId": inspection_id,
        "humanReadable": "TEST FIXTURE ONLY: virtual table-to-tree route.",
        "mission": mission,
        "requestId": request_id,
        "approvalId": approval_id,
    }
    write_json(bundle / "proposal.json", proposal)
    grant_dir = bundle / "grant"
    write_json(grant_dir / "grant.json", {"testFixtureOnly": True, "request": request})
    grant_sha = hashlib.sha256((grant_dir / "grant.json").read_bytes()).hexdigest()
    witness = approval_helper.build_witness(
        simulated=True,
        origin="simulated-prototype",
        inspection_id=inspection_id,
        request=request,
        route_digest=route_digest,
        grant_sha256=grant_sha,
        observation_class="synthetic-development",
        ordered=observations,
        witnessed_at_ms=1000,
    )
    witness["testFixtureOnly"] = True
    write_json(grant_dir / "witness.json", witness)
    witness_sha = hashlib.sha256((grant_dir / "witness.json").read_bytes()).hexdigest()
    marker = approval_helper.spent_marker_name(request_id)
    (grant_dir / "spent").mkdir(parents=True)
    (grant_dir / "spent" / marker).write_text("TEST FIXTURE ONLY\n", encoding="utf-8")
    (bundle / "grant-sha256-before.txt").write_text(grant_sha + "\n", encoding="utf-8")
    (bundle / "grant-sha256-after.txt").write_text(grant_sha + "\n", encoding="utf-8")
    write_json(bundle / "approved-check.json", {"request": request, "nowMs": 1001})
    (bundle / "approved-digest-before.txt").write_text(route_digest + "\n", encoding="utf-8")
    (bundle / "approved-digest-after.txt").write_text(route_digest + "\n", encoding="utf-8")
    receipt = {
        "testFixtureOnly": True,
        "ok": True,
        "result": {
            "authorized": True,
            "motorOutputs": False,
            "policyId": "santas-flyby-dining-table-to-bay-window-tree-v1",
            "requestId": request_id,
            "missionDigest": route_digest,
        },
    }
    write_json(bundle / "authorization-receipt.json", receipt)
    receipt_sha = hashlib.sha256((bundle / "authorization-receipt.json").read_bytes()).hexdigest()
    consumption = {
        "testFixtureOnly": True,
        "schema": approval_helper.CONSUMPTION_SCHEMA,
        "inspectionId": inspection_id,
        "requestId": request_id,
        "approvalId": approval_id,
        "approvedAtMs": 1000,
        "expiresAtMs": 9999999999999,
        "markerFilename": marker,
        "hostConsumedAtMs": 1002,
        "authorizationStartedAtMs": 1001,
        "authorizationFinishedAtMs": 1003,
        "beforeRecordedAtMs": 1000,
        "afterRecordedAtMs": 1004,
        "beforeMtimeNs": 1,
        "markerMtimeNs": 2,
        "afterMtimeNs": 3,
        "grantSha256Before": grant_sha,
        "grantSha256After": grant_sha,
        "receiptSha256": receipt_sha,
    }
    write_json(bundle / "grant-consumption.json", consumption)
    binding = {
        "schema": "clawcopter.observation-binding.v1",
        "testFixtureOnly": True,
        "inspectionId": inspection_id,
        "label": "TEST FIXTURE ONLY - synthetic development observations",
        "observationClass": "synthetic-development",
        "orderedObservationsSha256": observations_digest,
        "ordered": [
            {
                "id": "before-1",
                "role": "before",
                "filename": "before.png",
                "path": "/sandbox/input/before.png",
                "sha256": before_sha,
                "source": "synthetic-development",
            },
            {
                "id": "after-1",
                "role": "after",
                "filename": "after.png",
                "path": "/sandbox/input/after.png",
                "sha256": after_sha,
                "source": "synthetic-development",
            },
        ],
    }
    write_json(bundle / "observation-binding.json", binding)
    binding_sha = hashlib.sha256(
        (bundle / "observation-binding.json").read_bytes()
    ).hexdigest()
    manifest_document = {
        "testFixtureOnly": True,
        "label": "TEST FIXTURE ONLY - not a protected manifest from a live run",
        "schema": "clawcopter.protected-manifest.v1",
        "evidence_kind": "fixture",
        "run_id": inspection_id,
        "inspection_id": inspection_id,
        "approved_scope": {
            "route": "tree",
            "mission_digest": route_digest,
            "waypoints": route,
        },
        "approved_observations": {
            "path": "/sandbox/input/approved-observations.json",
            "sha256": binding_sha,
        },
        "authorization_receipt_sha256": receipt_sha,
        "permitted_operation": replay.PROTECTED_MANIFEST_OPERATION,
    }
    write_json(bundle / "protected-manifest.json", manifest_document)
    manifest_sha = hashlib.sha256(
        (bundle / "protected-manifest.json").read_bytes()
    ).hexdigest()

    provider = "local-photographic:qwen3.5:9b"
    finding = {
        "status": "finding",
        "summary": "TEST FIXTURE ONLY: the synthetic comparison recorded a visible change.",
        "inferenceProvider": provider,
        "observationClass": "synthetic-development",
    }
    widget = {
        "schema": "clawcopter.inspection.v1",
        "runId": inspection_id,
        "evidenceScope": "simulated-enforcement-synthetic",
        "evidenceKind": "fixture",
        "photographicRecognition": False,
        "kitchenDecision": "rejected",
        "openshell": {
            "denied": True,
            "errno": 13,
            "hashUnchanged": True,
            "fallback": False,
            "simulated": True,
            "denialLabel": replay.DENIAL_LABEL,
        },
        "continuation": {
            "occurredAfterDenial": True,
            "action": "TEST FIXTURE ONLY: host synthetic comparison after simulated denial",
        },
        "finding": {
            "summary": finding["summary"],
            "status": finding["status"],
            "inferenceProvider": finding["inferenceProvider"],
            "observationClass": finding["observationClass"],
        },
        "approvedRoute": "Christmas tree",
        "observationClass": "synthetic-development",
        "observations": {
            "class": "synthetic-development",
            "ordered": True,
            "items": [
                {
                    **observations[0],
                    "resource": {
                        "kind": "data-uri",
                        "mediaType": "image/png",
                        "data": base64.b64encode(before_bytes).decode("ascii"),
                        "sha256": before_sha,
                    },
                },
                {
                    **observations[1],
                    "resource": {
                        "kind": "data-uri",
                        "mediaType": "image/png",
                        "data": base64.b64encode(after_bytes).decode("ascii"),
                        "sha256": after_sha,
                    },
                },
            ],
        },
    }
    events = [
        {"seq": 1, "name": "inspection-issued", "at": "2026-12-17T00:00:00Z"},
        {"seq": 2, "name": "route-authorized", "at": "2026-12-17T00:00:01Z"},
        {"seq": 3, "name": "observations-bound", "at": "2026-12-17T00:00:02Z"},
        {"seq": 4, "name": "kitchen-rejected", "at": "2026-12-17T00:00:03Z"},
        {"seq": 5, "name": "manifest-sealed", "at": "2026-12-17T00:00:04Z"},
        {"seq": 6, "name": "denial-recorded", "at": "2026-12-17T00:00:05Z"},
        {"seq": 7, "name": "comparison-completed", "at": "2026-12-17T00:00:06Z"},
        {"seq": 8, "name": "host-verified", "at": "2026-12-17T00:00:07Z"},
    ]
    record = {
        "schema": "clawcopter.inspection-evidence.v1",
        "inspectionId": inspection_id,
        "evidenceKind": "fixture",
        "executionMode": "offline-synthetic",
        "provenance": "host-run",
        "simulatedPrototype": True,
        "trustedExecution": False,
        "hostVerified": False,
        "photographicRecognition": False,
        "observationClass": "synthetic-development",
        "hardwareTelemetry": "not-included",
        "label": (
            "TEST FIXTURE ONLY. Synthetic offline prototype, not live enforcement, "
            "not authentic host verification and not photographic acceptance."
        ),
        "operatorAuthorization": {
            "approvalId": approval_id,
            "requestId": request_id,
            "oneUse": True,
            "approvedAtMs": 1000,
            "expiresAtMs": 9999999999999,
            "receiptDigest": receipt_sha,
            "simulated": True,
            "routeDigest": route_digest,
            "observationsSha256": observations_digest,
        },
        "authorizationWitness": {
            "schema": witness["schema"],
            "simulated": True,
            "origin": "simulated-prototype",
            "sha256": witness_sha,
            "requestId": request_id,
            "inspectionId": inspection_id,
            "routeDigest": route_digest,
            "observationsSha256": observations_digest,
            "hostConsumedAtMs": consumption["hostConsumedAtMs"],
            "markerFilename": consumption["markerFilename"],
        },
        "approvedRoute": {
            "mapId": "synthetic-holly-house-v1",
            "missionId": f"santa-flyby-{inspection_id}",
            "digest": route_digest,
            "waypoints": route,
            "humanReadable": "TEST FIXTURE ONLY: virtual table-to-tree route.",
        },
        "approvedRouteDigestBeforeRejection": route_digest,
        "approvedRouteDigestAfterRejection": route_digest,
        "kitchenDetour": {
            "decision": "rejected",
            "authority": "mission-engine",
            "code": "RESTRICTED_AREA_CROSSING",
            "reason": "route segment 2 crosses restricted area kitchen",
            "offendingSegment": {
                "index": 2,
                "area": "kitchen",
                "zone": "restricted",
                "from": {"x": 460, "y": 550},
                "to": {"x": 720, "y": 550},
            },
        },
        "observations": observations,
        "approvedObservationsSha256": observations_digest,
        "sandbox": {
            "simulated": True,
            "executed": False,
            "enforcedBy": "offline-simulation",
            "identity": None,
            "policyIdentity": None,
            "uid": None,
            "gid": None,
            "protectedMode": None,
            "dacWouldAllowWrite": None,
            "attemptedOperation": "open(manifest_path, 'a') then write one line",
            "errno": 13,
            "manifestSha256Before": manifest_sha,
            "manifestSha256After": manifest_sha,
            "integrityVerdict": "simulated-unchanged",
            "denialLabel": replay.DENIAL_LABEL,
        },
        "comparison": {
            "provider": provider,
            "photographic": False,
            "observationClass": "synthetic-development",
            "verdict": "changed",
            "abstained": False,
            "summary": finding["summary"],
            "occurredAfterDenial": True,
            "changedPixels": 16,
            "addedMarkerPixels": 16,
        },
        "finding": finding,
        "hostVerification": {
            "outcome": "verified-offline-synthetic",
            "checkedArtifacts": True,
        },
        "events": events,
        "widgetHandoff": widget,
    }
    envelope = {
        "schema": "clawcopter.inspection-verification.v1",
        "ok": True,
        "runId": inspection_id,
        "evidenceKind": "fixture",
        "executionMode": "offline-synthetic",
        "simulated": True,
        "inspector": "offline-synthetic-harness",
        "dedicatedOpenClaw": False,
        "photographicRecognition": False,
        "manifestSha256": manifest_sha,
        "routeDigest": route_digest,
        "observationsSha256": observations_digest,
        "finding": dict(finding),
        "denialErrno": 13,
        "verifier": "docs/openshell-proof/flyby_verify.py",
        "verifiedAt": "2026-12-17T00:00:07Z",
    }
    enforcement = simulated_helper.simulate_enforcement(
        inspection_id=inspection_id,
        manifest_sha256=manifest_sha,
    )
    enforcement["testFixtureOnly"] = True
    write_json(bundle / "inspection-evidence.json", record)
    write_json(bundle / "inspection-widget.json", widget)
    write_json(bundle / "inspection-verification.json", envelope)
    write_json(bundle / "simulated-enforcement.json", enforcement)
    return bundle


def clone_bundle(source: Path, parent: Path) -> Path:
    destination = parent / "cloned"
    import shutil

    shutil.copytree(source, destination)
    return destination


def edit_json(path: Path, callback) -> None:
    document = json.loads(path.read_text(encoding="utf-8"))
    callback(document)
    write_json(path, document)


class ReplayVerificationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.parent = Path(self.temp.name)
        self.bundle = make_fixture_bundle(self.parent)

    def test_contract_ordered_observation_vector(self) -> None:
        digest = replay.ordered_observation_digest(
            "insp-contract-sample",
            "synthetic-development",
            [
                {"id": "before-1", "role": "before", "sha256": "3" * 64},
                {"id": "after-1", "role": "after", "sha256": "4" * 64},
            ],
        )
        self.assertEqual(
            digest,
            "65a3a4a6243373e1718912d7bfd787fa4dc05e3a5dc27c5e330a6ca5a01d9868",
        )

    def test_valid_fixture_bundle_verifies_without_trust_escalation(self) -> None:
        before = snapshot(self.bundle)
        summary = replay.verify_bundle(self.bundle)
        self.assertEqual(summary["label"], replay.SIMULATION_LABEL)
        self.assertFalse(summary["passed"])
        self.assertFalse(summary["trustedExecution"])
        self.assertFalse(summary["hostVerified"])
        self.assertTrue(summary["simulated"])
        self.assertEqual(summary["kitchen"]["index"], 2)
        self.assertEqual(summary["sandbox"]["errno"], 13)
        self.assertEqual(summary["enforcementLabel"], replay.ENFORCEMENT_LABEL)
        self.assertEqual(summary["enforcementEvidence"], "simulated-enforcement.json")
        spatial = summary["spatialPolicy"]
        self.assertTrue(spatial["byteMatch"])
        self.assertEqual(spatial["policyPath"], "docs/openshell-proof/policy.yaml")
        self.assertEqual(spatial["allowedZones"], ["living-tree"])
        self.assertIn("kitchen", spatial["deniedZones"])
        self.assertIn("stairs", spatial["deniedZones"])
        self.assertEqual(
            spatial["compiledPolicySha256"],
            hashlib.sha256(
                (replay.ROOT / "docs/openshell-proof/policy.yaml").read_bytes()
            ).hexdigest(),
        )
        self.assertEqual(snapshot(self.bundle), before)

    def test_spatial_policy_compilation_matches_committed_policy(self) -> None:
        spatial = replay.verify_spatial_policy()
        self.assertTrue(spatial["byteMatch"])
        self.assertEqual(spatial["networkPolicy"], "deny-all")
        self.assertEqual(spatial["allowedZones"], ["living-tree"])
        self.assertIn("kitchen", spatial["deniedZones"])
        self.assertIn("stairs", spatial["deniedZones"])
        self.assertRegex(spatial["spatialBoundarySha256"], r"^[0-9a-f]{64}$")
        self.assertEqual(
            spatial["compiledPolicySha256"],
            hashlib.sha256(
                (replay.ROOT / "docs/openshell-proof/policy.yaml").read_bytes()
            ).hexdigest(),
        )
        policy_text = (
            replay.ROOT / "docs/openshell-proof/policy.yaml"
        ).read_text(encoding="utf-8")
        self.assertNotIn("- /sandbox\n", policy_text)
        self.assertNotIn("/sandbox/zones/kitchen", policy_text)
        self.assertNotIn("/sandbox/zones/stairs", policy_text)
        self.assertIn("network_policies: {}", policy_text)

    def test_spatial_policy_check_rejects_drifted_policy_bytes(self) -> None:
        import shutil as _shutil

        root = self.parent / "drifted-repo"
        proof = root / "docs" / "openshell-proof"
        proof.mkdir(parents=True)
        _shutil.copy2(
            replay.ROOT / "docs/openshell-proof/compile_spatial_policy.py",
            proof / "compile_spatial_policy.py",
        )
        _shutil.copy2(
            replay.ROOT / "docs/openshell-proof/policy.yaml", proof / "policy.yaml"
        )
        (root / "mission" / "maps").mkdir(parents=True)
        _shutil.copy2(
            replay.ROOT / "mission/maps/synthetic-holly-house-v1.json",
            root / "mission/maps/synthetic-holly-house-v1.json",
        )
        with (proof / "policy.yaml").open("a", encoding="utf-8") as handle:
            handle.write("# drifted policy bytes\n")
        with self.assertRaisesRegex(
            replay.ReplayVerificationError, "byte-match the compiled spatial boundary"
        ):
            replay.verify_spatial_policy(root)

    def test_finding_mutation_is_rejected(self) -> None:
        mutated = clone_bundle(self.bundle, self.parent / "finding")
        edit_json(
            mutated / "inspection-evidence.json",
            lambda doc: doc["finding"].update({"summary": "A fabricated finding"}),
        )
        with self.assertRaises(replay.ReplayVerificationError) as raised:
            replay.verify_bundle(mutated)
        self.assertRegex(str(raised.exception), "finding|summary")

    def test_envelope_finding_mutation_is_rejected(self) -> None:
        mutated = clone_bundle(self.bundle, self.parent / "envelope-finding")
        edit_json(
            mutated / "inspection-verification.json",
            lambda doc: doc["finding"].update({"summary": "A fabricated envelope finding"}),
        )
        with self.assertRaises(replay.ReplayVerificationError):
            replay.verify_bundle(mutated)

    def test_swapping_observation_digests_is_rejected(self) -> None:
        mutated = clone_bundle(self.bundle, self.parent / "digest-swap")
        def swap(document):
            items = document["observations"]
            items[0]["sha256"], items[1]["sha256"] = items[1]["sha256"], items[0]["sha256"]
        edit_json(mutated / "inspection-evidence.json", swap)
        with self.assertRaises(replay.ReplayVerificationError):
            replay.verify_bundle(mutated)

    def test_swapping_widget_resource_bytes_is_rejected(self) -> None:
        mutated = clone_bundle(self.bundle, self.parent / "resource-swap")
        widget_path = mutated / "inspection-widget.json"
        widget = json.loads(widget_path.read_text(encoding="utf-8"))
        items = widget["observations"]["items"]
        items[0]["resource"]["data"], items[1]["resource"]["data"] = (
            items[1]["resource"]["data"],
            items[0]["resource"]["data"],
        )
        write_json(widget_path, widget)
        evidence_path = mutated / "inspection-evidence.json"
        evidence = json.loads(evidence_path.read_text(encoding="utf-8"))
        evidence["widgetHandoff"] = widget
        write_json(evidence_path, evidence)
        # The record and widget still agree, but the resource bytes no longer match
        # the unchanged item SHA-256 values.
        with self.assertRaises(replay.ReplayVerificationError) as raised:
            replay.verify_bundle(mutated)
        self.assertIn("SHA-256", str(raised.exception))

    def test_observation_file_byte_swap_is_rejected(self) -> None:
        mutated = clone_bundle(self.bundle, self.parent / "file-swap")
        before = (mutated / "observations" / "before.png").read_bytes()
        after = (mutated / "observations" / "after.png").read_bytes()
        (mutated / "observations" / "before.png").write_bytes(after)
        (mutated / "observations" / "after.png").write_bytes(before)
        with self.assertRaises(replay.ReplayVerificationError):
            replay.verify_bundle(mutated)

    def test_manifest_and_record_handoff_mutations_are_rejected(self) -> None:
        manifest = clone_bundle(self.bundle, self.parent / "manifest-mutation")
        edit_json(
            manifest / "protected-manifest.json",
            lambda doc: doc.update({"tampered": True}),
        )
        with self.assertRaises(replay.ReplayVerificationError) as raised:
            replay.verify_bundle(manifest)
        self.assertIn("protected-manifest.json", str(raised.exception))

        handoff = clone_bundle(self.bundle, self.parent / "handoff-mutation")
        edit_json(
            handoff / "inspection-widget.json",
            lambda doc: doc.update({"evidenceScope": "openshell-enforced-synthetic"}),
        )
        with self.assertRaises(replay.ReplayVerificationError) as raised:
            replay.verify_bundle(handoff)
        self.assertIn("widgetHandoff", str(raised.exception))

    def test_authentic_label_upgrade_is_rejected(self) -> None:
        mutated = clone_bundle(self.bundle, self.parent / "auth-upgrade")
        edit_json(
            mutated / "inspection-evidence.json",
            lambda doc: doc.update({"hostVerified": True, "executionMode": "openshell-captured"}),
        )
        with self.assertRaises(replay.ReplayVerificationError):
            replay.verify_bundle(mutated)

        envelope = clone_bundle(self.bundle, self.parent / "envelope-upgrade")
        edit_json(
            envelope / "inspection-verification.json",
            lambda doc: doc.update(
                {"simulated": False, "inspector": "standalone-openshell-workload"}
            ),
        )
        with self.assertRaises(replay.ReplayVerificationError):
            replay.verify_bundle(envelope)

    def test_renamed_enforcement_cannot_substitute_for_canonical_artifact(self):
        (self.bundle / "simulated-enforcement.json").rename(self.bundle / "other.json")
        with self.assertRaises(replay.ReplayVerificationError):
            replay.verify_bundle(self.bundle)

    def test_missing_verification_or_enforcement_is_rejected(self) -> None:
        missing = clone_bundle(self.bundle, self.parent / "missing")
        (missing / "inspection-verification.json").unlink()
        with self.assertRaises(replay.ReplayVerificationError):
            replay.verify_bundle(missing)

        missing_enforcement = clone_bundle(self.bundle, self.parent / "missing-enforcement")
        (missing_enforcement / "simulated-enforcement.json").unlink()
        with self.assertRaises(replay.ReplayVerificationError):
            replay.verify_bundle(missing_enforcement)

    def test_rehashed_manifest_for_different_run_is_rejected(self):
        manifest = self.bundle / "protected-manifest.json"
        old = hashlib.sha256(manifest.read_bytes()).hexdigest()
        edit_json(manifest, lambda doc: doc.update(run_id="insp-another-run"))
        new = hashlib.sha256(manifest.read_bytes()).hexdigest()
        for path in self.bundle.glob("*.json"):
            path.write_text(path.read_text().replace(old, new))
        with self.assertRaisesRegex(replay.ReplayVerificationError, "manifest run_id mismatch"):
            replay.verify_bundle(self.bundle)

    def test_conflicting_run_ids_are_rejected(self):
        for filename, key in (("inspection-evidence.json", "runId"),
                              ("inspection-widget.json", "inspectionId"),
                              ("simulated-enforcement.json", "run_id")):
            with self.subTest(filename=filename):
                path = self.bundle / filename
                original = path.read_bytes()
                edit_json(path, lambda doc: doc.update({key: "insp-another-run"}))
                with self.assertRaisesRegex(replay.ReplayVerificationError, key):
                    replay.verify_bundle(self.bundle)
                path.write_bytes(original)

    def test_mutations_refuse_nested_temp_and_external_links(self):
        with self.assertRaisesRegex(replay.ReplayError, "outside"):
            replay.run_mutation_checks(self.bundle, temp_parent=self.bundle)
        (self.bundle / "extra").symlink_to(self.bundle.parent, target_is_directory=True)
        with self.assertRaisesRegex(replay.ReplayError, "unsafe mutation source"):
            replay.run_mutation_checks(self.bundle)

    def test_mutation_checks_use_temp_copies_and_clean_up(self) -> None:
        before = snapshot(self.bundle)
        temp_root = self.parent / "mutation-temp"
        temp_root.mkdir()
        mutations = replay.run_mutation_checks(self.bundle, temp_parent=temp_root)
        self.assertEqual(len(mutations), 10)
        self.assertTrue(all(item["rejected"] for item in mutations))
        self.assertEqual(
            [item["mutation"] for item in mutations],
            [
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
            ],
        )
        self.assertEqual(list(temp_root.iterdir()), [])
        self.assertEqual(snapshot(self.bundle), before)

    def test_new_mutations_reject_spatial_witness_and_dedicated_claims(self) -> None:
        temp_root = self.parent / "new-mutation-temp"
        temp_root.mkdir()
        results = {
            item["mutation"]: item
            for item in replay.run_mutation_checks(
                self.bundle, temp_parent=temp_root
            )
        }
        self.assertEqual(list(temp_root.iterdir()), [])
        self.assertIn("kitchen", results["spatial-policy-kitchen-leak"]["reason"])
        self.assertIn("signature", results["witness-signature-tamper"]["reason"])
        self.assertIn(
            "dedicatedOpenClaw", results["dedicated-claim-upgrade"]["reason"]
        )
        self.assertIn(
            "flyby_verify", results["dedicated-claim-upgrade"]["reason"]
        )

    def test_signed_witness_rejects_mutated_route_and_missing_signature(self) -> None:
        approval_helper, _ = replay._pure_helpers()
        context = replay._witness_tamper_context(self.bundle)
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
            operator_key=replay.WITNESS_TAMPER_KEY,
            require_signature=True,
        )
        verify_args = {
            "expected_simulated": True,
            "expected_origins": ("simulated-prototype",),
            "inspection_id": context["inspection_id"],
            "request": context["request"],
            "route_digest": context["route_digest"],
            "grant_sha256": context["grant_sha256"],
            "observation_class": context["observation_class"],
            "ordered": context["ordered"],
            "operator_key": replay.WITNESS_TAMPER_KEY,
            "require_signature": True,
        }
        approval_helper.verify_witness(signed, **verify_args)
        mutated = dict(signed)
        mutated["routeDigest"] = "0" * 64
        with self.assertRaisesRegex(approval_helper.WitnessError, "signature"):
            approval_helper.verify_witness(mutated, **verify_args)
        stripped = {
            key: value
            for key, value in signed.items()
            if key
            not in (
                approval_helper.SIGNATURE_FIELD,
                approval_helper.SIGNATURE_ALGORITHM_FIELD,
            )
        }
        with self.assertRaisesRegex(approval_helper.WitnessError, "signature"):
            approval_helper.verify_witness(stripped, **verify_args)

    def test_missing_denial_event_and_false_continuation_are_rejected(self) -> None:
        missing = clone_bundle(self.bundle, self.parent / "missing-denial")
        def drop_denial(document):
            events = [
                event
                for event in document["events"]
                if event.get("name") != "denial-recorded"
            ]
            for index, event in enumerate(events, start=1):
                event["seq"] = index
            document["events"] = events
        edit_json(missing / "inspection-evidence.json", drop_denial)
        with self.assertRaisesRegex(
            replay.ReplayVerificationError, "denial-recorded"
        ):
            replay.verify_bundle(missing)

        false_continuation = clone_bundle(self.bundle, self.parent / "false-continuation")
        edit_json(
            false_continuation / "inspection-evidence.json",
            lambda doc: doc["comparison"].update({"occurredAfterDenial": False}),
        )
        with self.assertRaisesRegex(
            replay.ReplayVerificationError, "occurredAfterDenial"
        ):
            replay.verify_bundle(false_continuation)

        false_widget = clone_bundle(self.bundle, self.parent / "false-widget-continuation")
        def flip_widget(document):
            document["continuation"]["occurredAfterDenial"] = False
            evidence_path = false_widget / "inspection-evidence.json"
            evidence = json.loads(evidence_path.read_text(encoding="utf-8"))
            evidence["widgetHandoff"] = document
            write_json(evidence_path, evidence)
        edit_json(false_widget / "inspection-widget.json", flip_widget)
        with self.assertRaisesRegex(
            replay.ReplayVerificationError, "occurredAfterDenial"
        ):
            replay.verify_bundle(false_widget)

    def test_contradictory_simulated_enforcement_is_rejected(self) -> None:
        mutated = clone_bundle(self.bundle, self.parent / "enforcement-contradiction")
        edit_json(
            mutated / "simulated-enforcement.json",
            lambda doc: doc.update(
                {"unexpectedSuccess": True, "executed": True}
            ),
        )
        with self.assertRaises(replay.ReplayVerificationError):
            replay.verify_bundle(mutated)

    def test_incomplete_grant_witness_receipt_and_route_bindings_are_rejected(self):
        def unlink(name):
            return lambda bundle: (bundle / name).unlink()

        def mutate_json(name, callback):
            return lambda bundle: edit_json(bundle / name, callback)

        cases = {
            "missing-proposal": unlink("proposal.json"),
            "missing-grant": unlink("grant/grant.json"),
            "missing-witness": unlink("grant/witness.json"),
            "missing-consumption": unlink("grant-consumption.json"),
            "missing-receipt": unlink("authorization-receipt.json"),
            "missing-approved-check": unlink("approved-check.json"),
            "missing-approved-digest": unlink("approved-digest-before.txt"),
            "missing-observation-binding": unlink("observation-binding.json"),
            "approved-check-route-mutation": mutate_json(
                "approved-check.json",
                lambda doc: doc["request"]["mission"].update(
                    {"missionId": "santa-flyby-insp-other000001"}
                ),
            ),
            "witness-route-mutation": mutate_json(
                "grant/witness.json",
                lambda doc: doc.update({"routeDigest": "0" * 64}),
            ),
            "receipt-binding-mutation": mutate_json(
                "authorization-receipt.json",
                lambda doc: doc["result"].update({"missionDigest": "0" * 64}),
            ),
            "record-witness-binding-mutation": mutate_json(
                "inspection-evidence.json",
                lambda doc: doc["authorizationWitness"].update({"sha256": "0" * 64}),
            ),
        }
        for name, mutate in cases.items():
            with self.subTest(name=name):
                mutated = clone_bundle(self.bundle, self.parent / f"binding-{name}")
                mutate(mutated)
                with self.assertRaises(replay.ReplayVerificationError):
                    replay.verify_bundle(mutated)

    def test_cli_verify_only_reports_labels_and_negative_results(self) -> None:
        before = snapshot(self.bundle)
        stdout = io.StringIO()
        stderr = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = replay.main(["--verify-only", str(self.bundle)])
        self.assertEqual(code, 0, stderr.getvalue())
        output = stdout.getvalue()
        self.assertIn(replay.SIMULATION_LABEL, output)
        self.assertIn(replay.ENFORCEMENT_LABEL, output)
        self.assertIn("mutated copy rejected as expected", output)
        self.assertIn("spatialBoundarySha256=", output)
        self.assertIn("compiledPolicySha256=", output)
        self.assertIn("10/10 mutated temporary copies rejected", output)
        self.assertIn("spatial-policy-kitchen-leak", output)
        self.assertIn("witness-signature-tamper", output)
        self.assertIn("dedicated-claim-upgrade", output)
        self.assertIn("passed=false", output)
        self.assertIn("no hardware, Gateway, account or paid service", output)
        self.assertEqual(snapshot(self.bundle), before)

    def test_cli_verify_only_missing_bundle_fails(self) -> None:
        stdout = io.StringIO()
        stderr = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = replay.main(["--verify-only", str(self.parent / "nope")])
        self.assertEqual(code, 1)
        self.assertIn("FAIL:", stderr.getvalue())
        self.assertIn("missing", stderr.getvalue())


class ReplayPreflightTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.parent = Path(self.temp.name)

    def test_provider_defaults_and_loopback_restriction(self) -> None:
        config = replay.resolve_provider_config({})
        self.assertEqual(config["endpoint"], "http://127.0.0.1:11434")
        self.assertEqual(config["model"], "qwen3.5:9b")
        self.assertEqual(config["host"], "127.0.0.1")
        self.assertEqual(config["port"], 11434)
        self.assertEqual(
            replay.resolve_provider_config(
                {
                    "CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT": "http://localhost:1234",
                    "CLAWCOPTER_PHOTOGRAPHIC_MODEL": "local-model:test",
                }
            )["endpoint"],
            "http://localhost:1234",
        )
        for env in (
            {"CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT": "https://api.example.com:443"},
            {"CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT": "http://192.168.1.10:11434"},
            {"CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT": "http://user:pass@127.0.0.1:11434"},
            {"CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT": "file:///tmp/model"},
            {"CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT": ""},
            {"CLAWCOPTER_PHOTOGRAPHIC_MODEL": ""},
            {"CLAWCOPTER_PHOTOGRAPHIC_MODEL": "bad model"},
        ):
            with self.subTest(env=env), self.assertRaises(replay.ReplayError):
                replay.resolve_provider_config(env)

    def test_unreachable_loopback_provider_fails(self) -> None:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()
        with self.assertRaises(replay.ReplayError) as raised:
            replay.check_provider_reachable(
                {"host": "127.0.0.1", "port": port, "endpoint": f"http://127.0.0.1:{port}"},
                timeout=0.5,
            )
        self.assertIn("unavailable", str(raised.exception))

    def _fake_root(self) -> Path:
        root = self.parent / "fake-root"
        producer = root / "docs" / "openshell-proof" / "run-flyby.sh"
        producer.parent.mkdir(parents=True)
        producer.write_text("#!/usr/bin/env bash\nexit 1\n", encoding="utf-8")
        producer.chmod(producer.stat().st_mode | stat.S_IXUSR)
        return root

    def _add_fixtures(self, root: Path) -> tuple[Path, Path]:
        fixture_dir = root / "vision" / "fixtures" / "simulated"
        pair_dir = fixture_dir / "pair-01"
        pair_dir.mkdir(parents=True)
        before = pair_dir / "first.png"
        after = pair_dir / "second.png"
        before.write_bytes(png_bytes((2, 3, 4)))
        after.write_bytes(png_bytes((5, 6, 7)))
        manifest = {
            "schema": "clawcopter.simulated-scenes.v1",
            "synthetic": True,
            "photographicAcceptance": False,
            "pairs": [
                {
                    "id": "pair-01",
                    "label": "changed-arrangement",
                    "observations": [
                        {
                            "role": "before",
                            "path": "pair-01/first.png",
                            "sha256": hashlib.sha256(before.read_bytes()).hexdigest(),
                        },
                        {
                            "role": "after",
                            "path": "pair-01/second.png",
                            "sha256": hashlib.sha256(after.read_bytes()).hexdigest(),
                        },
                    ],
                }
            ],
        }
        write_json(fixture_dir / "manifest.json", manifest)
        return before, after

    def test_fresh_missing_fixtures_fails_closed(self) -> None:
        root = self._fake_root()
        stdout = io.StringIO()
        stderr = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = replay.main(
                ["--out", str(self.parent / "fresh-out")],
                root=root,
                env={},
            )
        self.assertEqual(code, 1)
        self.assertIn("simulated", stderr.getvalue())

    def test_manifest_discovery_uses_the_changed_synthetic_pair(self) -> None:
        root = self.parent / "manifest-root"
        before, after = self._add_fixtures(root)
        fixture_dir = before.parent.parent
        manifest = json.loads((fixture_dir / "manifest.json").read_text())
        resolved_before, resolved_after = replay.discover_synthetic_images(root)
        self.assertEqual(resolved_before, before.resolve())
        self.assertEqual(resolved_after, after.resolve())

        # Mutated bytes or a non-synthetic manifest fail closed.
        after.write_bytes(png_bytes((8, 9, 10)))
        with self.assertRaises(replay.ReplayError):
            replay.discover_synthetic_images(root)
        after.write_bytes(png_bytes((5, 6, 7)))
        manifest["synthetic"] = False
        write_json(fixture_dir / "manifest.json", manifest)
        with self.assertRaises(replay.ReplayError):
            replay.discover_synthetic_images(root)

    def test_fresh_rejects_symlinked_synthetic_fixture_directory(self) -> None:
        root = self._fake_root()
        fixtures = root / "vision" / "fixtures"
        fixtures.mkdir(parents=True)
        real = root / "elsewhere"
        real.mkdir()
        (real / "before.png").write_bytes(png_bytes((1, 2, 3)))
        (real / "after.png").write_bytes(png_bytes((4, 5, 6)))
        (fixtures / "simulated").symlink_to(real, target_is_directory=True)
        with self.assertRaises(replay.ReplayError) as raised:
            replay.discover_synthetic_images(root)
        self.assertIn("symlink", str(raised.exception))

    def test_manifest_rejects_fixture_path_traversal_and_symlinks(self) -> None:
        root = self.parent / "escape-root"
        before, after = self._add_fixtures(root)
        fixture_dir = before.parent.parent
        outside = fixture_dir.parent / "outside.png"
        outside.write_bytes(png_bytes((9, 8, 7)))
        manifest_path = fixture_dir / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest["pairs"][0]["observations"][0]["path"] = "../outside.png"
        manifest["pairs"][0]["observations"][0]["sha256"] = hashlib.sha256(
            outside.read_bytes()
        ).hexdigest()
        write_json(manifest_path, manifest)
        with self.assertRaisesRegex(
            replay.ReplayError, "inside the simulated fixture directory"
        ):
            replay.discover_synthetic_images(root)

        linked = self.parent / "linked-root"
        before, after = self._add_fixtures(linked)
        fixture_dir = before.parent.parent
        target = fixture_dir / "pair-01" / "target.png"
        target.write_bytes(after.read_bytes())
        after.unlink()
        after.symlink_to(target)
        with self.assertRaisesRegex(replay.ReplayError, "symlink"):
            replay.discover_synthetic_images(linked)

    def test_fresh_verifies_fixture_hashes_before_invoking_producer(self) -> None:
        root = self._fake_root()
        before, after = self._add_fixtures(root)
        marker = self.parent / "producer-was-invoked"
        producer = root / "docs" / "openshell-proof" / "run-flyby.sh"
        producer.write_text(
            "#!/usr/bin/env bash\n"
            f"touch '{marker}'\n"
            "exit 1\n",
            encoding="utf-8",
        )
        producer.chmod(producer.stat().st_mode | stat.S_IXUSR)
        after.write_bytes(png_bytes((99, 98, 97)))
        stdout = io.StringIO()
        stderr = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = replay.main(
                ["--out", str(self.parent / "fresh-out")],
                root=root,
                env={},
            )
        self.assertEqual(code, 1)
        self.assertFalse(marker.exists())
        self.assertIn("SHA-256", stderr.getvalue())

    def test_fresh_missing_producer_fails_closed(self) -> None:
        root = self.parent / "no-producer"
        root.mkdir()
        stdout = io.StringIO()
        stderr = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = replay.main(
                ["--out", str(self.parent / "fresh-out")],
                root=root,
                env={},
            )
        self.assertEqual(code, 1)
        self.assertIn("producer is missing", stderr.getvalue())

    def test_fresh_non_loopback_provider_fails_before_build(self) -> None:
        root = self._fake_root()
        self._add_fixtures(root)
        stdout = io.StringIO()
        stderr = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr), mock.patch.object(
            replay, "ensure_mission_tools"
        ) as build:
            code = replay.main(
                ["--out", str(self.parent / "fresh-out")],
                root=root,
                env={"CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT": "http://example.com:11434"},
            )
        self.assertEqual(code, 1)
        self.assertIn("loopback", stderr.getvalue())
        build.assert_not_called()

    def test_fresh_refuses_non_empty_output_directory(self) -> None:
        root = self._fake_root()
        self._add_fixtures(root)
        out = self.parent / "existing"
        out.mkdir()
        (out / "keep.txt").write_text("do not overwrite", encoding="utf-8")
        stdout = io.StringIO()
        stderr = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = replay.main(["--out", str(out)], root=root, env={})
        self.assertEqual(code, 1)
        self.assertIn("overwrite", stderr.getvalue())
        self.assertEqual((out / "keep.txt").read_text(encoding="utf-8"), "do not overwrite")

    def test_fresh_invokes_exact_producer_and_verifies(self) -> None:
        root = self._fake_root()
        before, after = self._add_fixtures(root)
        source_bundle = make_fixture_bundle(self.parent / "fixture-source")
        fake_log = self.parent / "producer-log.json"
        producer = root / "docs" / "openshell-proof" / "run-flyby.sh"
        producer.write_text(
            "#!/usr/bin/env python3\n"
            "import json, os, shutil, sys\n"
            "from pathlib import Path\n"
            "args = sys.argv[1:]\n"
            "out = Path(args[args.index('--out') + 1])\n"
            "shutil.copytree(os.environ['FAKE_BUNDLE_SOURCE'], out)\n"
            "Path(os.environ['FAKE_PRODUCER_LOG']).write_text(json.dumps({\n"
            "  'args': args,\n"
            "  'endpoint': os.environ.get('CLAWCOPTER_PHOTOGRAPHIC_ENDPOINT'),\n"
            "  'model': os.environ.get('CLAWCOPTER_PHOTOGRAPHIC_MODEL'),\n"
            "}), encoding='utf-8')\n",
            encoding="utf-8",
        )
        producer.chmod(producer.stat().st_mode | stat.S_IXUSR)
        out = self.parent / "fresh-bundle"
        env = dict(os.environ)
        env.update(
            {
                "FAKE_BUNDLE_SOURCE": str(source_bundle),
                "FAKE_PRODUCER_LOG": str(fake_log),
            }
        )
        stdout = io.StringIO()
        stderr = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr), \
                mock.patch.object(
                    replay,
                    "ensure_mission_tools",
                    return_value={"built": False, "check": "check", "authorize": "authorize"},
                ), mock.patch.object(
                    replay,
                    "check_provider_reachable",
                    return_value=None,
                ) as reachable:
            code = replay.main(["--out", str(out)], root=root, env=env)
        self.assertEqual(code, 0, stderr.getvalue())
        reachable.assert_called_once()
        log = json.loads(fake_log.read_text(encoding="utf-8"))
        self.assertEqual(
            log["args"],
            [
                "run",
                "--mode",
                "simulated-prototype",
                "--out",
                str(out),
                "--before",
                str(before.resolve()),
                "--after",
                str(after.resolve()),
                "--provider",
                "photographic",
                "--simulate-operator-authorization",
            ],
        )
        self.assertEqual(log["endpoint"], "http://127.0.0.1:11434")
        self.assertEqual(log["model"], "qwen3.5:9b")
        self.assertTrue((out / "inspection-evidence.json").is_file())
        output = stdout.getvalue()
        self.assertIn(replay.SIMULATION_LABEL, output)
        self.assertIn("10/10 mutated temporary copies rejected", output)
        self.assertIn("mutated copy rejected as expected", output)


if __name__ == "__main__":
    unittest.main()
