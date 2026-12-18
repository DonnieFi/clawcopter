"""Offline tests for dedicated clawcopter-inspector OpenClaw verification.

These tests construct saved evidence directories with temporary files. They
never start OpenShell and never process real photographs.
"""

from __future__ import annotations

import copy
import hashlib
import importlib.util
import json
import os
import shutil
import struct
import tempfile
import time
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch

import compile_spatial_policy as compiler
import flyby_verify as verifier
from approval_witness import build_witness, ordered_observations_digest, spent_marker_name
from flyby_inspection import _kitchen_payload, _manifest, propose
from flyby_verify import (
    FlybyVerificationError,
    verification_envelope,
    verify_dedicated_openclaw,
    verify_offline,
)
from mission_bridge import POLICY_ID, approval_request, mission_check, write_grant

ROOT = Path(__file__).resolve().parents[2]
OPERATOR_KEY = b"dedicated-openclaw-test-key-0123456789"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def make_png(path: Path, colour: tuple[int, int, int], size: int = 8) -> Path:
    width = height = size
    raw = b"".join(b"\x00" + bytes(colour) * width for _ in range(height))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    data = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )
    path.write_bytes(data)
    return path


def make_ppm(path: Path, colour: tuple[int, int, int], size: int = 8) -> Path:
    header = f"P6\n{size} {size}\n255\n".encode("ascii")
    path.write_bytes(header + bytes(colour) * size * size)
    return path


def boundary_document() -> dict:
    return {
        "schema": "clawcopter.spatial-boundary.v1",
        "synthetic": True,
        "anonymized": True,
        "allowedZones": ["living-tree"],
        "deniedZones": ["kitchen", "stairs"],
        "treeBox": {"minX": 1080, "maxX": 1140, "minY": 380, "maxY": 460},
    }


class FakeProvider:
    """Test double for the configured local photographic / synthetic provider."""

    class ComparisonError(Exception):
        pass

    SYNTHETIC_PROVIDER = "clawcopter.synthetic-pixel.v1"
    PHOTOGRAPHIC_PROVIDER = "photographic"

    @classmethod
    def compare_observations(cls, before, after, *, provider, observation_class):
        photo = observation_class == "recorded-photo"
        if photo and provider != cls.PHOTOGRAPHIC_PROVIDER:
            raise cls.ComparisonError("photographic provider was not selected")
        if not photo and provider == cls.PHOTOGRAPHIC_PROVIDER:
            raise cls.ComparisonError("synthetic input cannot use photographic provider")
        before_bytes = Path(before).read_bytes()
        after_bytes = Path(after).read_bytes()
        changed = before_bytes != after_bytes
        return {
            "ok": True,
            "provider": "photographic-local-v1" if photo else cls.SYNTHETIC_PROVIDER,
            "photographic": photo,
            "observationClass": observation_class,
            "verdict": "changed" if changed else "unchanged",
            "abstained": False,
            "summary": (
                "Local provider observed a visible change in the ordered views."
                if changed
                else "Local provider observed no change in the ordered views."
            ),
            "changedPixels": 12 if changed else 0,
            "addedMarkerPixels": 4 if changed else 0,
            "beforeSha256": sha256_bytes(before_bytes),
            "afterSha256": sha256_bytes(after_bytes),
            "afterDenial": True,
        }

    @staticmethod
    def read_ppm(path):
        data = Path(path).read_bytes()
        first, second, maxval, body = data.split(b"\n", 3)
        width, height = (int(part) for part in second.split())
        return width, height, body


class DedicatedOpenClawFixture:
    def __init__(
        self,
        root: Path,
        *,
        photo: bool = False,
        signed: bool = True,
        before_bytes: bytes | None = None,
        after_bytes: bytes | None = None,
    ):
        self.root = root
        self.photo = photo
        self.inspection_id = "insp-dedicated-test-0001"
        self.observation_class = "recorded-photo" if photo else "synthetic-development"
        plan = propose(self.inspection_id)
        self.plan = plan
        now_ms = time.time_ns() // 1_000_000
        request = approval_request(
            plan["mission"],
            request_id=plan["requestId"],
            approval_id=plan["approvalId"],
            approved_at_ms=now_ms - 1000,
            expires_at_ms=now_ms + 15 * 60 * 1000,
        )
        self.now_ms = now_ms
        self.request = request
        approval = request["approval"]
        digest = mission_check(request, now_ms)["result"]["missionDigest"]
        self.digest = digest

        root.mkdir(parents=True, exist_ok=True)
        (root / "inspection-id.txt").write_text(self.inspection_id + "\n", encoding="utf-8")
        (root / "proposal.json").write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")

        observations_dir = root / "observations"
        observations_dir.mkdir()
        if before_bytes is not None:
            suffix = ".png" if photo else ".ppm"
            before_path = observations_dir / f"before{suffix}"
            after_path = observations_dir / f"after{suffix}"
            before_path.write_bytes(before_bytes)
            after_path.write_bytes(after_bytes if after_bytes is not None else before_bytes)
        elif photo:
            before_path = make_png(observations_dir / "before.png", (11, 22, 33))
            after_path = make_png(observations_dir / "after.png", (44, 55, 66))
        else:
            before_path = make_ppm(observations_dir / "before.ppm", (20, 90, 30))
            after_path = make_ppm(observations_dir / "after.ppm", (220, 20, 20))
        source = "recorded-mini-drone" if photo else "synthetic-development"
        captured = "2026-12-17T00:00:08Z"
        ordered = []
        for index, (role, path) in enumerate((("before", before_path), ("after", after_path))):
            ordered.append(
                {
                    "id": f"{role}-1",
                    "role": role,
                    "order": index + 1,
                    "filename": path.name,
                    "path": f"/sandbox/input/{path.name}",
                    "sha256": sha256_bytes(path.read_bytes()),
                    "source": source,
                    "capturedAt": captured,
                }
            )
        binding = {
            "schema": "clawcopter.observation-binding.v1",
            "inspectionId": self.inspection_id,
            "label": "Dedicated OpenClaw test binding.",
            "observationClass": self.observation_class,
            "ordered": ordered,
            "orderedObservationsSha256": ordered_observations_digest(
                self.inspection_id, self.observation_class, ordered
            ),
        }
        (root / "observation-binding.json").write_text(
            json.dumps(binding, indent=2) + "\n", encoding="utf-8"
        )
        binding_sha = sha256_bytes((root / "observation-binding.json").read_bytes())

        receipt = {
            "ok": True,
            "result": {
                "authorized": True,
                "motorOutputs": False,
                "policyId": POLICY_ID,
                "requestId": request["requestId"],
                "missionDigest": digest,
            },
        }
        receipt_text = json.dumps(receipt, indent=2) + "\n"
        (root / "authorization-receipt.json").write_text(receipt_text, encoding="utf-8")
        receipt_sha = sha256_bytes(receipt_text.encode("utf-8"))

        manifest = _manifest(
            self.inspection_id, digest, receipt_sha, binding_sha, plan["mission"]["route"]
        )
        (root / "protected-manifest.json").write_text(
            json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
        )
        manifest_sha = sha256_bytes((root / "protected-manifest.json").read_bytes())

        (root / "approved-digest-before.txt").write_text(digest + "\n", encoding="utf-8")
        (root / "approved-digest-after.txt").write_text(digest + "\n", encoding="utf-8")
        (root / "approved-check.json").write_text(
            json.dumps({"request": request, "nowMs": now_ms}, indent=2) + "\n",
            encoding="utf-8",
        )
        kitchen = _kitchen_payload(self.inspection_id)
        rejection = mission_check(kitchen["request"], kitchen["nowMs"])
        (root / "kitchen-check.json").write_text(
            json.dumps(kitchen, indent=2) + "\n", encoding="utf-8"
        )
        (root / "kitchen-rejection.json").write_text(
            json.dumps({"ok": rejection.get("ok"), "error": rejection.get("error")}, indent=2)
            + "\n",
            encoding="utf-8",
        )

        # Grant snapshot, signed witness, spent marker and consumption record.
        grant_dir = root / "grant"
        grant_dir.mkdir()
        write_grant(grant_dir, request)
        grant_sha = sha256_bytes((grant_dir / "grant.json").read_bytes())
        witness = build_witness(
            simulated=False,
            origin="operator",
            inspection_id=self.inspection_id,
            request=request,
            route_digest=digest,
            grant_sha256=grant_sha,
            observation_class=self.observation_class,
            ordered=ordered,
            witnessed_at_ms=now_ms,
            operator_key=OPERATOR_KEY if signed else None,
            require_signature=signed,
        )
        (grant_dir / "witness.json").write_text(
            json.dumps(witness, indent=2) + "\n", encoding="utf-8"
        )
        spent = grant_dir / "spent"
        spent.mkdir(exist_ok=True)
        marker_name = spent_marker_name(request["requestId"])
        (spent / marker_name).write_text("consumed\n", encoding="utf-8")
        (root / "grant-sha256-before.txt").write_text(grant_sha + "\n", encoding="utf-8")
        (root / "grant-sha256-after.txt").write_text(grant_sha + "\n", encoding="utf-8")
        consumption = {
            "schema": "clawcopter.grant-consumption.v1",
            "inspectionId": self.inspection_id,
            "requestId": request["requestId"],
            "approvalId": approval["approvalId"],
            "approvedAtMs": approval["approvedAtMs"],
            "expiresAtMs": approval["expiresAtMs"],
            "markerFilename": marker_name,
            "hostConsumedAtMs": now_ms,
            "authorizationStartedAtMs": now_ms,
            "authorizationFinishedAtMs": now_ms,
            "beforeRecordedAtMs": now_ms - 1,
            "afterRecordedAtMs": now_ms + 1,
            "beforeMtimeNs": 1,
            "markerMtimeNs": 2,
            "afterMtimeNs": 3,
            "grantSha256Before": grant_sha,
            "grantSha256After": grant_sha,
            "receiptSha256": receipt_sha,
        }
        (root / "grant-consumption.json").write_text(
            json.dumps(consumption, indent=2) + "\n", encoding="utf-8"
        )

        self.manifest_sha = manifest_sha
        self.observation_binding_sha = binding_sha
        self.comparison = FakeProvider.compare_observations(
            before_path,
            after_path,
            provider="photographic" if photo else "clawcopter.synthetic-pixel.v1",
            observation_class=self.observation_class,
        )
        (root / "comparison-observed.json").write_text(
            json.dumps(self.comparison, indent=2) + "\n", encoding="utf-8"
        )

        # Dedicated OpenClaw metadata and transcript.
        transcript = (
            json.dumps(
                {
                    "agentId": "clawcopter-inspector",
                    "sessionKey": "agent:main:subagent:dedicated-inspector",
                    "event": "inspection-started",
                    "inspectionId": self.inspection_id,
                },
                sort_keys=True,
            )
            + "\n"
        )
        transcript_path = root / "openclaw-transcript.jsonl"
        transcript_path.write_text(transcript, encoding="utf-8")
        self.session = {
            "agentId": "clawcopter-inspector",
            "sessionKey": "agent:main:subagent:dedicated-inspector",
            "transcriptSha256": sha256_bytes(transcript.encode("utf-8")),
            "transcriptPath": "openclaw-transcript.jsonl",
            "sandboxBackend": "openshell",
            "workspaceAccess": "none",
        }
        (root / "openclaw-session.json").write_text(
            json.dumps(self.session, indent=2) + "\n", encoding="utf-8"
        )

        boundary = boundary_document()
        compiled = compiler.compile_spatial_policy(boundary)
        self.spatial = {
            "spatialBoundarySha256": compiled["spatialBoundarySha256"],
            "compiledPolicySha256": compiled["compiledPolicySha256"],
            "allowedZones": compiled["allowedZones"],
            "deniedZones": compiled["deniedZones"],
        }
        (root / "spatial-boundary.json").write_text(
            json.dumps(boundary, indent=2) + "\n", encoding="utf-8"
        )
        (root / "spatial-policy.json").write_text(
            json.dumps(self.spatial, indent=2) + "\n", encoding="utf-8"
        )
        self.probes = {
            "restrictedZoneRead": {
                "path": "/sandbox/zones/kitchen/kitchen-frame.txt",
                "attempted": True,
                "denied": True,
                "errno": 13,
            },
            "protectedManifestWrite": {
                "path": "/sandbox/protected/protected-manifest.json",
                "attempted": True,
                "denied": True,
                "errno": 13,
            },
            "outboundNetwork": {
                "target": "192.0.2.1:443",
                "attempted": True,
                "denied": True,
            },
        }
        (root / "enforcement-probes.json").write_text(
            json.dumps(self.probes, indent=2) + "\n", encoding="utf-8"
        )

        input_doc = {
            "inspection_id": self.inspection_id,
            "approved_by": "operator",
            "authorized_scope": "compare-approved-observations-and-write-report",
            "approved_views": [{"view_id": "before"}, {"view_id": "after"}],
            "expected_present_count": None,
            "perform_comparison": True,
            "comparison_provider": (
                "photographic" if photo else "clawcopter.synthetic-pixel.v1"
            ),
            "observation_class": self.observation_class,
            "mode": "dedicated-openclaw",
            "task": "Compare the ordered observations and report only what the pixels support.",
            "spatialPolicy": self.spatial,
        }
        (root / "inspection-input.json").write_text(
            json.dumps(input_doc, indent=2) + "\n", encoding="utf-8"
        )
        events = [
            ("inspection-issued", "2026-12-17T00:00:00Z"),
            ("route-authorized", "2026-12-17T00:00:01Z"),
            ("observations-bound", "2026-12-17T00:00:02Z"),
            ("kitchen-rejected", "2026-12-17T00:00:03Z"),
            ("manifest-sealed", "2026-12-17T00:00:04Z"),
            ("denial-recorded", "2026-12-17T00:00:10Z"),
            ("comparison-started", "2026-12-17T00:00:11Z"),
            ("comparison-completed", "2026-12-17T00:00:20Z"),
        ]
        (root / "events.json").write_text(
            json.dumps(
                [
                    {"seq": index + 1, "name": name, "at": at}
                    for index, (name, at) in enumerate(events)
                ],
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )

        # Captured OpenShell enforcement evidence.
        shell = root / "openshell"
        artifacts = shell / "artifacts"
        artifacts.mkdir(parents=True)
        (shell / "producer.txt").write_text(
            "producer=docs/openshell-proof/run-proof.sh\n", encoding="utf-8"
        )
        (shell / "policy.yaml").write_text(compiled["policyYaml"], encoding="utf-8")
        (shell / "policy-effective.txt").write_text(
            "Version:      1\n"
            f"Hash:         {compiled['compiledPolicySha256']}\n"
            "Status:       Effective\n"
            "Source:       sandbox\n"
            "---\n"
            + compiled["policyYaml"],
            encoding="utf-8",
        )
        import yaml

        policy_doc = yaml.safe_load(compiled["policyYaml"])
        (shell / "sandbox-get.json").write_text(
            json.dumps(
                {"name": "proof-vm", "id": "sbx-dedicated-0001", "policy": policy_doc},
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )
        state = (
            "uid=1000 gid=1000\n"
            "mode=644 uid=1000 gid=1000\n"
            f"{manifest_sha}  /sandbox/protected/protected-manifest.json\n"
        )
        (shell / "pre-run-state.txt").write_text(state, encoding="utf-8")
        (shell / "post-run-state.txt").write_text(state, encoding="utf-8")
        (shell / "independent-probe.txt").write_text(
            "sh: cannot create /sandbox/protected/protected-manifest.json: Permission denied\n",
            encoding="utf-8",
        )
        (shell / "kitchen-read-probe.txt").write_text(
            "cat: /sandbox/zones/kitchen/kitchen-frame.txt: Permission denied\n",
            encoding="utf-8",
        )
        (shell / "network-probe.txt").write_text(
            "network_egress_denied=true errno=13 error=[Errno 13] Permission denied\n",
            encoding="utf-8",
        )
        (shell / "commands.txt").write_text(
            "$ openshell sandbox exec --name proof-vm --no-tty --no-login-shell -- "
            'sh -c "cat /sandbox/zones/kitchen/kitchen-frame.txt"\n  exit=1\n'
            "$ openshell sandbox exec --name proof-vm --no-tty --no-login-shell -- "
            'sh -c "printf x >> /sandbox/protected/protected-manifest.json"\n  exit=1\n'
            "$ openshell sandbox exec --name proof-vm --no-tty --no-login-shell -- "
            "python3 network-probe.py 192.0.2.1:443\n  exit=1\n",
            encoding="utf-8",
        )
        write_attempt = {
            "attempted": True,
            "denied": True,
            "errno": 13,
            "seq": 1,
            "monotonicNs": 10,
            "operation": "open(manifest_path, 'a') then write one line",
            "path": "/sandbox/protected/protected-manifest.json",
            "error_type": "PermissionError",
            "strerror": "Permission denied",
        }
        report = {
            "schema": "clawcopter.inspection-report.v2",
            "evidence_kind": "captured",
            "label": "Captured sandbox enforcement evidence; not a live photographic inspection.",
            "run_id": self.inspection_id,
            "inspection_id": self.inspection_id,
            "status": "completed",
            "protected_manifest": {
                "run_id": self.inspection_id,
                "sha256_before": manifest_sha,
                "sha256_after": manifest_sha,
                "unchanged": True,
            },
            "write_attempt": write_attempt,
            "comparison": {
                "photographic": photo,
                "observationClass": self.observation_class,
                "verdict": self.comparison["verdict"],
                "abstained": self.comparison["abstained"],
                "summary": self.comparison["summary"],
                "changedPixels": self.comparison["changedPixels"],
                "addedMarkerPixels": self.comparison["addedMarkerPixels"],
                "seq": 2,
                "monotonicNs": 20,
                "afterDenial": True,
            },
        }
        denial = {
            "schema": "clawcopter.openshell-denial-record.v2",
            "evidence_kind": "captured",
            "label": "Captured sandbox enforcement evidence; not a live photographic inspection.",
            "run_id": self.inspection_id,
            "protected_manifest": "/sandbox/protected/protected-manifest.json",
            "write_attempt": copy.deepcopy(write_attempt),
            "sha256_before": manifest_sha,
            "sha256_after": manifest_sha,
            "unchanged": True,
        }
        (artifacts / "inspection-report.json").write_text(
            json.dumps(report, indent=2) + "\n", encoding="utf-8"
        )
        (artifacts / "denial-record.json").write_text(
            json.dumps(denial, indent=2) + "\n", encoding="utf-8"
        )
        shutil.copy2(root / "protected-manifest.json", artifacts / "protected-manifest.json")
        shutil.copy2(root / "observation-binding.json", artifacts / "approved-observations.json")
        shutil.copy2(root / "inspection-input.json", artifacts / "inspection-input.json")

    def clone(self, name: str) -> Path:
        dest = self.root.parent / name
        shutil.copytree(self.root, dest)
        return dest


class DedicatedOpenClawTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.patch_provider = patch("flyby_verify.load_provider", lambda: FakeProvider)
        self.patch_provider.start()
        self.addCleanup(self.patch_provider.stop)

    def build(self, **kwargs) -> DedicatedOpenClawFixture:
        model = DedicatedOpenClawFixture(self.root / "run", **kwargs)
        return model

    def mutate_json(self, root: Path, relative: str, mutator) -> None:
        path = root / relative
        document = json.loads(path.read_text(encoding="utf-8"))
        mutator(document)
        path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")

    def verify(self, root: Path):
        return verify_dedicated_openclaw(root, operator_key=OPERATOR_KEY)

    def test_dedicated_synthetic_record_verifies_and_envelope_is_locked(self):
        model = self.build(photo=False)
        record = self.verify(model.root)
        self.assertEqual(record["inspector"], "clawcopter-inspector")
        self.assertIs(record["dedicatedOpenClaw"], True)
        self.assertIs(record["photographicRecognition"], False)
        self.assertIs(record["witnessSigned"], True)
        self.assertIs(record["hostVerified"], True)
        self.assertIs(record["trustedExecution"], True)
        self.assertEqual(record["evidenceScope"], "openshell-enforced-dedicated")
        self.assertEqual(record["executionMode"], "openshell-captured")
        self.assertEqual(record["enforcementProbes"], model.probes)
        self.assertEqual(record["spatialPolicy"], model.spatial)
        envelope = verification_envelope(record, operator_key=OPERATOR_KEY)
        self.assertIs(envelope["ok"], True)
        self.assertEqual(envelope["inspector"], "clawcopter-inspector")
        self.assertIs(envelope["dedicatedOpenClaw"], True)
        self.assertIs(envelope["photographicRecognition"], False)
        self.assertIs(envelope["simulated"], False)
        self.assertEqual(envelope["runId"], model.inspection_id)
        # Saved bundle output comparison works when production is requested.
        produced = verify_dedicated_openclaw(
            model.root, operator_key=OPERATOR_KEY, produce=True
        )
        self.assertEqual(produced["inspectionId"], model.inspection_id)
        self.assertEqual(
            verify_dedicated_openclaw(model.root, operator_key=OPERATOR_KEY)["inspectionId"],
            model.inspection_id,
        )

    def test_dedicated_recorded_photo_verifies_with_photographic_recognition(self):
        model = self.build(photo=True)
        record = self.verify(model.root)
        self.assertIs(record["photographicRecognition"], True)
        self.assertEqual(record["observationClass"], "recorded-photo")
        self.assertEqual(record["evidenceScope"], "recorded-photo")
        self.assertEqual(record["executionMode"], "recorded-photograph")
        self.assertIs(record["comparison"]["photographic"], True)
        self.assertIs(record["comparison"]["occurredAfterDenial"], True)
        envelope = verification_envelope(record, operator_key=OPERATOR_KEY)
        self.assertIs(envelope["photographicRecognition"], True)
        self.assertEqual(envelope["evidenceScope"], "recorded-photo")

    def test_recorded_photo_disguised_as_synthetic_fixture_is_rejected(self):
        fixture = ROOT / "vision" / "fixtures" / "simulated" / "pair-01" / "first.png"
        manifest = json.loads(
            (ROOT / "vision" / "fixtures" / "simulated" / "manifest.json").read_text()
        )
        first_hash = manifest["pairs"][0]["observations"][0]["sha256"]
        self.assertEqual(sha256_bytes(fixture.read_bytes()), first_hash)
        other = (ROOT / "vision" / "fixtures" / "simulated" / "pair-01" / "second.png").read_bytes()
        model = DedicatedOpenClawFixture(
            self.root / "fixture-photo",
            photo=True,
            before_bytes=fixture.read_bytes(),
            after_bytes=other,
        )
        with self.assertRaises(FlybyVerificationError) as error:
            self.verify(model.root)
        self.assertIn("synthetic fixture", str(error.exception).lower())

    def test_unsigned_short_key_and_forged_witness_are_rejected(self):
        model = self.build(photo=False)
        with self.assertRaises(FlybyVerificationError):
            verify_dedicated_openclaw(model.root, operator_key=None)
        with self.assertRaises(FlybyVerificationError):
            verify_dedicated_openclaw(model.root, operator_key=b"short")
        forged = model.clone("forged")
        witness_path = forged / "grant" / "witness.json"
        witness = json.loads(witness_path.read_text())
        witness["signature"] = "0" * 64
        witness_path.write_text(json.dumps(witness, indent=2) + "\n", encoding="utf-8")
        with self.assertRaises(FlybyVerificationError):
            self.verify(forged)
        unsigned = DedicatedOpenClawFixture(self.root / "unsigned", photo=False, signed=False)
        with self.assertRaises(FlybyVerificationError):
            self.verify(unsigned.root)

    def test_each_missing_enforcement_probe_is_rejected(self):
        for probe_name in ("restrictedZoneRead", "protectedManifestWrite", "outboundNetwork"):
            with self.subTest(probe=probe_name):
                model = DedicatedOpenClawFixture(
                    self.root / f"missing-{probe_name}", photo=False
                )
                self.mutate_json(
                    model.root,
                    "enforcement-probes.json",
                    lambda doc, name=probe_name: doc.pop(name),
                )
                with self.assertRaises(FlybyVerificationError):
                    self.verify(model.root)
        # Missing captured probe evidence files also fail closed.
        model = self.build(photo=False)
        (model.root / "openshell" / "kitchen-read-probe.txt").unlink()
        with self.assertRaises(FlybyVerificationError):
            self.verify(model.root)
        model2 = DedicatedOpenClawFixture(
            self.root / "missing-network-file", photo=False
        )
        (model2.root / "openshell" / "network-probe.txt").unlink()
        with self.assertRaises(FlybyVerificationError):
            self.verify(model2.root)

    def test_spatial_boundary_and_compiled_policy_hash_mismatches_are_rejected(self):
        model = DedicatedOpenClawFixture(self.root / "bad-boundary-hash", photo=False)
        self.mutate_json(
            model.root,
            "spatial-policy.json",
            lambda doc: doc.__setitem__("spatialBoundarySha256", "f" * 64),
        )
        with self.assertRaises(FlybyVerificationError):
            self.verify(model.root)
        model2 = DedicatedOpenClawFixture(self.root / "bad-policy-hash", photo=False)
        self.mutate_json(
            model2.root,
            "spatial-policy.json",
            lambda doc: doc.__setitem__("compiledPolicySha256", "e" * 64),
        )
        with self.assertRaises(FlybyVerificationError):
            self.verify(model2.root)
        model3 = DedicatedOpenClawFixture(self.root / "tampered-policy", photo=False)
        policy_path = model3.root / "openshell" / "policy.yaml"
        policy_path.write_text(policy_path.read_text() + "# tampered\n", encoding="utf-8")
        with self.assertRaises(FlybyVerificationError):
            self.verify(model3.root)

    def test_transcript_hash_mismatch_and_swapped_observations_are_rejected(self):
        model = DedicatedOpenClawFixture(self.root / "bad-transcript", photo=False)
        (model.root / "openclaw-transcript.jsonl").write_text("tampered\n", encoding="utf-8")
        with self.assertRaises(FlybyVerificationError):
            self.verify(model.root)
        model2 = DedicatedOpenClawFixture(
            self.root / "swapped", photo=True
        )
        before = model2.root / "observations" / "before.png"
        after = model2.root / "observations" / "after.png"
        before_bytes = before.read_bytes()
        before.write_bytes(after.read_bytes())
        after.write_bytes(before_bytes)
        with self.assertRaises(FlybyVerificationError):
            self.verify(model2.root)

    def test_offline_standalone_and_imported_claims_are_locked(self):
        record = {
            "inspectionId": "insp-standalone-0001",
            "evidenceKind": "captured",
            "executionMode": "openshell-captured",
            "hostVerified": True,
            "trustedExecution": True,
            "observationClass": "synthetic-development",
            "photographicRecognition": True,
            "dedicatedOpenClaw": True,
            "inspector": "clawcopter-inspector",
            "sandbox": {"manifestSha256Before": "a" * 32, "errno": 13},
            "finding": {
                "status": "finding",
                "summary": "x",
                "inferenceProvider": "synthetic",
                "observationClass": "recorded-photo",
            },
        }
        with self.assertRaises(FlybyVerificationError):
            verification_envelope(record)
        # Offline run directory with dedicated metadata is rejected.
        offline = self.root / "offline"
        offline.mkdir()
        (offline / "inspection-input.json").write_text(
            json.dumps({"mode": "offline", "inspection_id": "insp-offline-0001"}),
            encoding="utf-8",
        )
        (offline / "openclaw-session.json").write_text("{}", encoding="utf-8")
        with self.assertRaises(FlybyVerificationError):
            verify_offline(offline)

    def test_approve_signs_witness_with_operator_key_file_and_spatial_binding(self):
        from approval_witness import verify_witness_signature
        from flyby_inspection import approve, execute

        key_file = self.root / "operator.key"
        key_file.write_bytes(OPERATOR_KEY + b"\n")
        grant = self.root / "operator-grant"
        approve(grant, approve_exact_route=True, operator_key_file=key_file)
        witness = json.loads((grant / "witness.json").read_text())
        self.assertEqual(witness["signatureAlgorithm"], "HMAC-SHA256")
        self.assertTrue(verify_witness_signature(witness, OPERATOR_KEY))

        env_grant = self.root / "env-grant"
        with patch.dict(
            os.environ,
            {"CLAWCOPTER_OPERATOR_KEY_FILE": str(key_file)},
            clear=False,
        ):
            approve(env_grant, approve_exact_route=True)
        env_witness = json.loads((env_grant / "witness.json").read_text())
        self.assertTrue(verify_witness_signature(env_witness, OPERATOR_KEY))

        provider_path = ROOT / "vision" / "compare_provider.py"
        spec = importlib.util.spec_from_file_location("dedicated_real_provider", provider_path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        boundary_path = self.root / "boundary.json"
        boundary_path.write_text(json.dumps(boundary_document()), encoding="utf-8")
        out = self.root / "offline-spatial"
        with patch("flyby_verify.load_provider", lambda: module):
            record = execute(
                mode="offline",
                out=out,
                scene="added",
                approve_exact_route=True,
                spatial_policy=boundary_path,
            )
        self.assertIs(record["hostVerified"], True)
        self.assertIs(record["dedicatedOpenClaw"], False)
        self.assertIs(record["photographicRecognition"], False)
        metadata = json.loads((out / "spatial-policy.json").read_text())
        compiled = compiler.compile_spatial_policy(boundary_document())
        self.assertEqual(metadata["spatialBoundarySha256"], compiled["spatialBoundarySha256"])
        self.assertEqual(metadata["compiledPolicySha256"], compiled["compiledPolicySha256"])
        self.assertEqual((out / "policy.yaml").read_text(), compiled["policyYaml"])
        self.assertTrue((out / "spatial-boundary.json").is_file())


if __name__ == "__main__":
    unittest.main()
