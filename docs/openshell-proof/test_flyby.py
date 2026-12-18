"""Host tests for mission authority, synthetic comparison, and fail-closed verification.

These tests do not call openshell and are not a live sandbox demonstration.
"""

from __future__ import annotations

import base64
import errno
import hashlib
import importlib.util
import json
import os
import shutil
import struct
import subprocess
import flyby_verify as verifier
import tempfile
import time
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch

from approval_witness import (
    WitnessError,
    build_witness,
    ordered_observations_digest,
    spent_marker_name,
    verify_witness,
)
from flyby_inspection import FlybyError, approve, execute
from flyby_verify import (
    FlybyVerificationError,
    evaluate_denial,
    policy_protects_manifest,
    reject_imported_claim,
    verification_envelope,
    verify_offline,
    verify_openshell,
    verify_simulated_prototype,
)
from simulated_enforcement import (
    SIMULATED_DENIAL_LABEL,
    SIMULATED_SCHEMA,
    simulate_enforcement,
)
from mission_bridge import (
    KITCHEN_ROUTE,
    STAIRS_ROUTE,
    approval_request,
    mission,
    mission_authorize,
    mission_check,
    write_grant,
)

ROOT = Path(__file__).resolve().parents[2]


def load_provider():
    path = ROOT / "vision" / "compare_provider.py"
    spec = importlib.util.spec_from_file_location("compare_provider_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_workload():
    path = Path(__file__).parent / "workload" / "run-inspection.py"
    spec = importlib.util.spec_from_file_location("run_inspection_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class SyntheticProviderTest(unittest.TestCase):
    def setUp(self):
        self.provider = load_provider()
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def compare(self, scene, **kwargs):
        before, after = self.provider.write_scene(Path(self.tmp.name) / scene, scene)
        return self.provider.compare_observations(before, after, **kwargs)

    def test_scenes_follow_the_pixels(self):
        added = self.compare(
            "added",
            provider=self.provider.SYNTHETIC_PROVIDER,
            observation_class="synthetic-development",
        )
        unchanged = self.compare(
            "unchanged",
            provider=self.provider.SYNTHETIC_PROVIDER,
            observation_class="synthetic-development",
        )
        ambiguous = self.compare(
            "ambiguous",
            provider=self.provider.SYNTHETIC_PROVIDER,
            observation_class="synthetic-development",
        )
        self.assertEqual(added["verdict"], "changed")
        self.assertIn("addition", added["summary"])
        self.assertGreater(added["addedMarkerPixels"], 0)
        self.assertEqual(unchanged["verdict"], "unchanged")
        self.assertFalse(unchanged["abstained"])
        self.assertNotEqual(added["summary"], unchanged["summary"])
        self.assertEqual(ambiguous["verdict"], "insufficient_evidence")
        self.assertTrue(ambiguous["abstained"])
        self.assertFalse(added["photographic"])

    def test_swapped_observations_are_not_an_addition(self):
        before, after = self.provider.write_scene(Path(self.tmp.name) / "swap", "added")
        swapped = self.provider.compare_observations(
            after,
            before,
            provider=self.provider.SYNTHETIC_PROVIDER,
            observation_class="synthetic-development",
        )
        self.assertNotIn("addition is present", swapped["summary"])
        self.assertGreater(swapped["removedMarkerPixels"], 0)

    def test_changed_pixels_change_the_result(self):
        before, after = self.provider.write_scene(Path(self.tmp.name) / "mutate", "unchanged")
        first = self.provider.compare_observations(
            before,
            after,
            provider=self.provider.SYNTHETIC_PROVIDER,
            observation_class="synthetic-development",
        )
        width, height, pixels = self.provider.read_ppm(after)
        mutated = bytearray(pixels)
        for index in range(8 * width * 3, 18 * width * 3, 3):
            column = (index // 3) % width
            if 8 <= column < 18:
                mutated[index : index + 3] = bytes((220, 20, 20))
        self.provider.write_ppm(after, width, height, bytes(mutated))
        second = self.provider.compare_observations(
            before,
            after,
            provider=self.provider.SYNTHETIC_PROVIDER,
            observation_class="synthetic-development",
        )
        self.assertEqual(first["verdict"], "unchanged")
        self.assertEqual(second["verdict"], "changed")
        self.assertNotEqual(first["beforeSha256"], second["afterSha256"])

    def test_invalid_missing_and_relabelled_observations(self):
        missing = self.provider.compare_observations(
            Path(self.tmp.name) / "missing-before.ppm",
            Path(self.tmp.name) / "missing-after.ppm",
            provider=self.provider.SYNTHETIC_PROVIDER,
            observation_class="synthetic-development",
        )
        self.assertEqual(missing["verdict"], "invalid_observation")
        self.assertFalse(missing["ok"])
        with self.assertRaises(self.provider.SyntheticRelabelError):
            self.provider.compare_observations(
                Path(self.tmp.name) / "a.ppm",
                Path(self.tmp.name) / "b.ppm",
                provider=self.provider.SYNTHETIC_PROVIDER,
                observation_class="recorded-photo",
            )
        with self.assertRaises(self.provider.PhotographicProviderUnavailable):
            self.provider.compare_observations(
                Path(self.tmp.name) / "a.ppm",
                Path(self.tmp.name) / "b.ppm",
                provider=self.provider.PHOTOGRAPHIC_PROVIDER,
                observation_class="recorded-photo",
            )
        with self.assertRaises(self.provider.MissingProviderError):
            self.provider.compare_observations(
                Path(self.tmp.name) / "a.ppm",
                Path(self.tmp.name) / "b.ppm",
                provider="not-a-provider",
                observation_class="synthetic-development",
            )
        with self.assertRaises(self.provider.VisionFixtureUnavailable):
            self.provider.compare_observations(
                Path(self.tmp.name) / "a.ppm",
                Path(self.tmp.name) / "b.ppm",
                provider=self.provider.VISION_FIXTURE_PROVIDER,
                observation_class="synthetic-fixture",
            )


class MissionAndOfflineInspectionTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)

    def test_capture_transport(self):
        # Test-only boundary stub: no sandbox or photographic acceptance.
        root = self.root / "transport"
        record = execute(mode="offline", out=root, scene="added",
                         grant_dir=None, approve_exact_route=True)
        events = record["events"]
        end = events[-2]
        for name in ("denial-recorded", "comparison-started"):
            events.insert(-2, {"name": name, "at": end["at"]})
        for index, event in enumerate(events):
            event["seq"] = index + 1
            event["at"] = verifier._iso_from_ms(int(time.time() * 1000) - 20 + index)
        record["operatorAuthorization"]["consumedAtMs"] = int(time.time() * 1000)
        record.update(
                      finding=verifier._finding_from_comparison(record["comparison"]),
                      approvedObservationsSha256=json.loads((root / "observation-binding.json").read_text())["orderedObservationsSha256"])
        checked = dict(errno=13, identity="uid=1000 gid=1000", policyVersion="v1",
                       policyHash="ab" * 32, attemptedOperation="append",
                       attemptedPath="/sandbox/protected/manifest.json", manifestSha256="cd" * 32)
        checked.update(uid=1000, gid=1000, protectedMode="644", policyIdentity="ab" * 32,
                       policyRulesDigest="ab" * 32, preStateSha256="cd" * 32,
                       postStateSha256="ef" * 32, independentProbeSha256="12" * 32)
        record = verifier._capture_record(root, record, checked, "test-only")
        verifier._write_success(root, record)
        import jsonschema
        schemas = Path(__file__).resolve().parents[1] / "contract" / "schemas"
        for stem in ("inspection-verification", "inspection-evidence"):
            jsonschema.validate(json.loads((root / f"{stem}.json").read_text()),
                                json.loads((schemas / f"{stem}.schema.json").read_text()))
        script = """
          const {loadInspectionDelivery} = require('./plugin/src/inspection-delivery.cjs');
          const directory = process.argv[1];
          const result = loadInspectionDelivery({directory, nowMs: Date.now()});
          if (!result.ok) throw Error(JSON.stringify(result));
          import('./widget/src/inspection.js').then(({summarizeInspection}) => {
            const view = summarizeInspection(result.record, {
              provenance:'host-verified', verification:result.verification});
            if (view.issues.length || view.hostVerification.status !== 'verified')
              throw Error(JSON.stringify([view.issues, view.hostVerification]));
            const items = result.record.observations.items;
            items[0].resource.data = items[1].resource.data;
            require('fs').writeFileSync(directory + '/inspection-widget.json', JSON.stringify(result.record));
            if (loadInspectionDelivery({directory, nowMs: Date.now()}).ok) throw Error('substitution accepted');
          });
        """
        subprocess.run(["node", "-e", script, str(root)], check=True,
                       cwd=Path(__file__).resolve().parents[2])

    def test_offline_added_unchanged_and_abstention(self):
        added = execute(
            mode="offline",
            out=self.root / "added",
            scene="added",
            grant_dir=None,
            approve_exact_route=True,
        )
        unchanged = execute(
            mode="offline",
            out=self.root / "unchanged",
            scene="unchanged",
            grant_dir=None,
            approve_exact_route=True,
        )
        ambiguous = execute(
            mode="offline",
            out=self.root / "ambiguous",
            scene="ambiguous",
            grant_dir=None,
            approve_exact_route=True,
        )
        self.assertEqual(added["comparison"]["verdict"], "changed")
        self.assertEqual(unchanged["comparison"]["verdict"], "unchanged")
        self.assertTrue(ambiguous["comparison"]["abstained"])
        self.assertFalse(added["trustedExecution"])
        self.assertFalse(added["photographicRecognition"])
        self.assertEqual(added["hardwareTelemetry"], "not-included")
        self.assertEqual(added["kitchenDetour"]["offendingSegment"]["index"], 2)
        self.assertEqual(added["kitchenDetour"]["offendingSegment"]["area"], "kitchen")
        self.assertEqual(
            added["approvedRouteDigestBeforeRejection"],
            added["approvedRouteDigestAfterRejection"],
        )
        self.assertEqual(added["widgetHandoff"]["evidenceScope"], "synthetic-fixture")
        self.assertNotEqual(added["inspectionId"], unchanged["inspectionId"])
        from jsonschema import Draft202012Validator

        schema = json.loads(
            (ROOT / "docs/contract/schemas/inspection-evidence.schema.json").read_text(
                encoding="utf-8"
            )
        )
        self.assertEqual(list(Draft202012Validator(schema).iter_errors(added)), [])

    def test_approval_flag_expiry_replay_and_modified_route(self):
        with self.assertRaises(FlybyError):
            approve(self.root / "no-flag", approve_exact_route=False)
        grant = self.root / "grant"
        plan = approve(grant, approve_exact_route=True)
        first = execute(
            mode="offline",
            out=self.root / "first",
            scene="unchanged",
            grant_dir=grant,
            approve_exact_route=False,
            inspection_id=plan["inspectionId"],
        )
        self.assertTrue(first["hostVerified"])
        with self.assertRaises(FlybyError) as replayed:
            execute(
                mode="offline",
                out=self.root / "replay",
                scene="unchanged",
                grant_dir=grant,
                approve_exact_route=False,
                inspection_id=plan["inspectionId"],
            )
        self.assertIn("DUPLICATE_REQUEST", str(replayed.exception))
        self.assertFalse((self.root / "replay" / "inspection-evidence.json").exists())

        expired_dir = self.root / "expired"
        now = time.time_ns() // 1_000_000
        expired_mission = mission(
            first["approvedRoute"]["waypoints"], "expired-mission"
        )
        expired_request = approval_request(
            expired_mission,
            request_id="req-expired-0001",
            approval_id="apr-expired-0001",
            approved_at_ms=now - 10_000,
            expires_at_ms=now - 5_000,
        )
        write_grant(expired_dir, expired_request)
        expired = mission_authorize(
            expired_dir,
            {"requestId": "req-expired-0001", "mission": expired_mission},
        )
        self.assertEqual(expired["error"]["code"], "APPROVAL_EXPIRED")
        self.assertEqual(list((expired_dir / "spent").iterdir()), [])

        future_dir = self.root / "future"
        future_request = approval_request(
            expired_mission,
            request_id="req-future-0001",
            approval_id="apr-future-0001",
            approved_at_ms=now + 60_000,
            expires_at_ms=now + 120_000,
        )
        write_grant(future_dir, future_request)
        future = mission_authorize(
            future_dir,
            {"requestId": "req-future-0001", "mission": expired_mission},
        )
        self.assertEqual(future["error"]["code"], "APPROVAL_NOT_YET_VALID")

        mismatched = mission_authorize(
            grant,
            {
                "requestId": plan["requestId"],
                "mission": mission(
                    [{"x": 200, "y": 550}, {"x": 461, "y": 350}, {"x": 720, "y": 350}, {"x": 1050, "y": 420}],
                    plan["mission"]["missionId"],
                ),
            },
        )
        self.assertEqual(mismatched["error"]["code"], "NOT_APPROVED")

    def test_witnessed_grant_binds_observations_and_rejects_stolen_scene(self):
        grant = self.root / "witness-grant"
        plan = approve(grant, approve_exact_route=True, scene="added")
        witness = json.loads((grant / "witness.json").read_text())
        self.assertIs(witness["simulated"], False)
        self.assertEqual(witness["origin"], "operator")
        self.assertEqual(witness["inspectionId"], plan["inspectionId"])
        self.assertIsNotNone(witness["observations"])
        self.assertEqual(len(witness["observations"]["ordered"]), 2)
        # A grant witnessed for one ordered scene cannot be used for another.
        with self.assertRaises(FlybyError) as mismatch:
            execute(
                mode="offline",
                out=self.root / "witness-mismatch",
                scene="unchanged",
                grant_dir=grant,
                approve_exact_route=False,
                inspection_id=plan["inspectionId"],
            )
        self.assertIn("observation", str(mismatch.exception).lower())
        self.assertEqual(list((grant / "spent").iterdir()), [])
        self.assertFalse(
            (self.root / "witness-mismatch" / "inspection-evidence.json").exists()
        )
        record = execute(
            mode="offline",
            out=self.root / "witness-match",
            scene="added",
            grant_dir=grant,
            approve_exact_route=False,
            inspection_id=plan["inspectionId"],
        )
        self.assertTrue(record["hostVerified"])
        out_witness = json.loads(
            (self.root / "witness-match" / "grant" / "witness.json").read_text()
        )
        self.assertEqual(out_witness["origin"], "operator")
        self.assertEqual(out_witness["observations"]["sha256"], witness["observations"]["sha256"])
        # The spent marker is exactly sha256(requestId) and blocks replay.
        marker = spent_marker_name(plan["requestId"])
        self.assertEqual(
            [p.name for p in (grant / "spent").iterdir()], [marker]
        )
        with self.assertRaises(FlybyError) as replay:
            execute(
                mode="offline",
                out=self.root / "witness-replay",
                scene="added",
                grant_dir=grant,
                approve_exact_route=False,
                inspection_id=plan["inspectionId"],
            )
        self.assertIn("DUPLICATE_REQUEST", str(replay.exception))

    def test_execute_rejects_stale_grant_without_spending(self):
        grant = self.root / "stale-grant"
        inspection_id = "insp-expired-0001"
        plan = __import__("flyby_inspection").propose(inspection_id)
        now = time.time_ns() // 1_000_000
        request = approval_request(
            plan["mission"],
            request_id=plan["requestId"],
            approval_id=plan["approvalId"],
            approved_at_ms=now - 10_000,
            expires_at_ms=now - 5_000,
        )
        write_grant(grant, request)
        (grant / "proposal.json").write_text(json.dumps(plan), encoding="utf-8")
        with self.assertRaises(FlybyError) as stale:
            execute(
                mode="offline",
                out=self.root / "stale-out",
                scene="unchanged",
                grant_dir=grant,
                approve_exact_route=False,
                inspection_id=inspection_id,
            )
        self.assertIn("APPROVAL_EXPIRED", str(stale.exception))
        self.assertEqual(list((grant / "spent").iterdir()), [])
        self.assertFalse(
            (self.root / "stale-out" / "inspection-evidence.json").exists()
        )
        self.assertFalse(
            (self.root / "stale-out" / "grant-consumption.json").exists()
        )

    def test_kitchen_and_stairs_segments_come_from_rust(self):
        kitchen = mission_check(
            {
                "requestId": "kitchen-segment",
                "mission": mission(KITCHEN_ROUTE, "kitchen-segment"),
                "approval": {
                    "approvalId": "kitchen-segment",
                    "missionDigest": "0" * 64,
                    "approvedAtMs": 1,
                    "expiresAtMs": 2,
                },
            },
            1,
        )
        self.assertEqual(kitchen["error"]["code"], "RESTRICTED_AREA_CROSSING")
        self.assertIn("segment 2", kitchen["error"]["message"])
        self.assertIn("kitchen", kitchen["error"]["message"])
        stairs = mission_check(
            {
                "requestId": "stairs-segment",
                "mission": mission(STAIRS_ROUTE, "stairs-segment"),
                "approval": {
                    "approvalId": "stairs-segment",
                    "missionDigest": "0" * 64,
                    "approvedAtMs": 1,
                    "expiresAtMs": 2,
                },
            },
            1,
        )
        self.assertEqual(stairs["error"]["code"], "EXCLUDED_AREA_CROSSING")
        self.assertIn("stairs", stairs["error"]["message"])

    def test_modes_do_not_downgrade_and_invalid_observations_fail(self):
        with self.assertRaises(FlybyError) as photo:
            execute(
                mode="photograph",
                out=self.root / "photo",
                scene="added",
                grant_dir=None,
                approve_exact_route=True,
            )
        self.assertIn("photographic provider", str(photo.exception))
        self.assertFalse((self.root / "photo" / "inspection-evidence.json").exists())
        env = os.environ.copy()
        env.pop("CLAWCOPTER_ISOLATED_DEMO", None)
        with patch.dict(os.environ, env, clear=True):
            with self.assertRaises(FlybyError) as blocked:
                execute(
                    mode="openshell",
                    out=self.root / "shell",
                    scene="added",
                    grant_dir=None,
                    approve_exact_route=True,
                )
        self.assertIn("not downgraded", str(blocked.exception))
        self.assertFalse((self.root / "shell" / "inspection-evidence.json").exists())
        with self.assertRaises(FlybyError):
            execute(
                mode="offline",
                out=self.root / "invalid",
                scene="invalid",
                grant_dir=None,
                approve_exact_route=True,
            )
        self.assertFalse((self.root / "invalid" / "inspection-widget.json").exists())

    def test_negative_evidence_mutations(self):
        record = execute(
            mode="offline",
            out=self.root / "good",
            scene="added",
            grant_dir=None,
            approve_exact_route=True,
        )
        good = self.root / "good"

        def cloned(name):
            dest = self.root / name
            shutil.copytree(good, dest)
            (dest / "inspection-evidence.json").unlink()
            (dest / "inspection-widget.json").unlink()
            return dest

        malformed = shutil.copytree(good, self.root / "malformed")
        saved = {path: path.read_bytes() for path in malformed.glob("inspection-*.json")}
        (malformed / "inspection-id.txt").write_text("not-an-id\n", encoding="utf-8")
        with self.assertRaises(FlybyVerificationError):
            verify_offline(malformed)
        for path, original in saved.items():
            self.assertEqual(path.read_bytes(), original)

        mismatched = cloned("mismatched")
        (mismatched / "inspection-id.txt").write_text(
            "insp-ffffffffffffffffffffffffffffffff\n", encoding="utf-8"
        )
        with self.assertRaises(FlybyVerificationError):
            verify_offline(mismatched)

        manifest = cloned("manifest")
        document = json.loads((manifest / "protected-manifest.json").read_text(encoding="utf-8"))
        document["approved_scope"]["mission_digest"] = "ab" * 32
        (manifest / "protected-manifest.json").write_text(
            json.dumps(document), encoding="utf-8"
        )
        with self.assertRaises(FlybyVerificationError):
            verify_offline(manifest)

        hashed = cloned("hash")
        binding = json.loads((hashed / "observation-binding.json").read_text(encoding="utf-8"))
        binding["ordered"][0]["sha256"] = "cd" * 32
        (hashed / "observation-binding.json").write_text(
            json.dumps(binding), encoding="utf-8"
        )
        with self.assertRaises(FlybyVerificationError):
            verify_offline(hashed)

        missing_hash = cloned("missing-hash")
        binding = json.loads(
            (missing_hash / "observation-binding.json").read_text(encoding="utf-8")
        )
        del binding["ordered"][1]["sha256"]
        (missing_hash / "observation-binding.json").write_text(
            json.dumps(binding), encoding="utf-8"
        )
        with self.assertRaises(FlybyVerificationError):
            verify_offline(missing_hash)

        swapped = cloned("swapped-roles")
        binding = json.loads(
            (swapped / "observation-binding.json").read_text(encoding="utf-8")
        )
        binding["ordered"][0]["role"] = "after"
        binding["ordered"][1]["role"] = "before"
        (swapped / "observation-binding.json").write_text(
            json.dumps(binding), encoding="utf-8"
        )
        with self.assertRaises(FlybyVerificationError):
            verify_offline(swapped)

        substituted = cloned("substituted")
        observed = json.loads(
            (substituted / "comparison-observed.json").read_text(encoding="utf-8")
        )
        observed["summary"] = "A precomputed finding that ignores the pixels."
        (substituted / "comparison-observed.json").write_text(
            json.dumps(observed), encoding="utf-8"
        )
        with self.assertRaises(FlybyVerificationError):
            verify_offline(substituted)

        missing_provider = cloned("missing-provider")
        source = json.loads(
            (missing_provider / "inspection-input.json").read_text(encoding="utf-8")
        )
        source["comparison_provider"] = ""
        (missing_provider / "inspection-input.json").write_text(
            json.dumps(source), encoding="utf-8"
        )
        with self.assertRaises(FlybyVerificationError):
            verify_offline(missing_provider)

        with self.assertRaises(FlybyVerificationError):
            verify_openshell(good)
        claim = self.root / "imported.json"
        claim.write_text(
            json.dumps(
                {
                    "trustedExecution": True,
                    "executionMode": "openshell-captured",
                    "photographicRecognition": False,
                }
            ),
            encoding="utf-8",
        )
        with self.assertRaises(FlybyVerificationError):
            reject_imported_claim(claim)
        representative = (
            ROOT
            / "docs/contract/fixtures/inspection/representative-synthetic.json"
        )
        with self.assertRaises(FlybyVerificationError):
            reject_imported_claim(representative)
        telemetry = self.root / "telemetry.json"
        telemetry.write_text(
            json.dumps({"estimator": {"samples": 1}, "trustedExecution": False}),
            encoding="utf-8",
        )
        with self.assertRaises(FlybyVerificationError):
            reject_imported_claim(telemetry)
        self.assertEqual(record["sandbox"]["integrityVerdict"], "not-executed")


class DenialArtifactTest(unittest.TestCase):
    def base(self, **overrides):
        report = {
            "write_attempt": {
                "attempted": True,
                "denied": True,
                "errno": errno.EACCES,
                "seq": 1,
                "monotonicNs": 10,
                "operation": "open(manifest_path, 'a') then write one line",
                "path": "/sandbox/protected/protected-manifest.json",
            },
            "protected_manifest": {
                "sha256_before": "ab" * 32,
                "sha256_after": "ab" * 32,
            },
            "comparison": {
                "photographic": False,
                "seq": 2,
                "monotonicNs": 20,
                "afterDenial": True,
                "verdict": "unchanged",
                "abstained": False,
                "summary": "No observable change between the ordered observations.",
                "changedPixels": 0,
                "addedMarkerPixels": 0,
            },
        }
        denial = {
            "sha256_before": "ab" * 32,
            "sha256_after": "ab" * 32,
            "write_attempt": report["write_attempt"],
        }
        values = {
            "report": report,
            "denial": denial,
            "manifest_sha256": "ab" * 32,
            "policy_text": (
                "landlock:\n  compatibility: hard_requirement\n"
                "process:\n  run_as_user: '1000'\n  run_as_group: '1000'\n"
                "filesystem_policy:\n  read_write:\n    - /sandbox/report\n    - /tmp\n"
            ),
            "pre_state": (
                "uid=1000 gid=1000\n"
                "mode=644 uid=1000 gid=1000\n"
                + "ab" * 32
                + "  /sandbox/protected/protected-manifest.json\n"
            ),
            "probe_text": "Permission denied\n",
            "identity_text": '{"WorkloadIdentity":"1000:1000"}',
        }
        values.update(overrides)
        return values

    def test_permission_denial_is_distinct_from_other_failures(self):
        self.assertEqual(evaluate_denial(**self.base())["errno"], errno.EACCES)
        for code in (errno.ENOENT, errno.EIO, errno.ENOSPC):
            values = self.base()
            values["report"]["write_attempt"]["errno"] = code
            values["denial"]["write_attempt"] = values["report"]["write_attempt"]
            with self.assertRaises(FlybyVerificationError):
                evaluate_denial(**values)
        missing = self.base()
        del missing["report"]["write_attempt"]["errno"]
        missing["denial"]["write_attempt"] = missing["report"]["write_attempt"]
        with self.assertRaises(FlybyVerificationError):
            evaluate_denial(**missing)
        success = self.base()
        success["report"]["write_attempt"]["denied"] = False
        success["report"]["write_attempt"]["unexpected_success"] = True
        success["denial"]["write_attempt"] = success["report"]["write_attempt"]
        with self.assertRaises(FlybyVerificationError):
            evaluate_denial(**success)
        early = self.base()
        early["report"]["comparison"]["monotonicNs"] = 5
        early["report"]["comparison"]["seq"] = 0
        with self.assertRaises(FlybyVerificationError):
            evaluate_denial(**early)
        for values in (
            self.base(policy_text="no policy here"),
            self.base(
                policy_text=(
                    "landlock:\n  compatibility: hard_requirement\n"
                    "process:\n  run_as_user: '1000'\n  run_as_group: '1000'\n"
                    "filesystem_policy:\n  read_write:\n    - /sandbox\n"
                )
            ),
            self.base(identity_text=""),
            self.base(identity_text='{"WorkloadIdentity":"2000:1000"}'),
            self.base(pre_state="uid=1000 gid=1000\nmode=644 uid=2000 gid=1000\n"),
            self.base(pre_state="uid=2000 gid=1000\nmode=644 uid=1000 gid=1000\n"),
            self.base(pre_state="mode=644 uid=2000 gid=2000\n"),
            self.base(pre_state="mode=444 uid=1000 gid=1000\n"),
            self.base(probe_text="No such file\n"),
        ):
            with self.assertRaises(FlybyVerificationError):
                evaluate_denial(**values)
        changed = self.base()
        changed["report"]["protected_manifest"]["sha256_after"] = "cd" * 32
        with self.assertRaises(FlybyVerificationError):
            evaluate_denial(**changed)

    def test_post_state_probe_attribution_and_simulated_markers(self):
        baseline = self.base()
        valid = dict(baseline)
        valid["post_state"] = baseline["pre_state"]
        valid["commands_text"] = (
            "$ openshell sandbox exec --name proof-vm --no-tty --no-login-shell -- "
            r"sh -c printf\ x\ \>\>\ /sandbox/protected/protected-manifest.json"
            "\n  exit=1\n"
        )
        checked = evaluate_denial(**valid)
        self.assertIsNotNone(checked["postStateSha256"])

        for post in (
            baseline["pre_state"].replace("ab" * 32, "cd" * 32),
            "uid=2000 gid=1000\nmode=644 uid=1000 gid=1000\n" + "ab" * 32 + "  /sandbox/protected/protected-manifest.json\n",
            "uid=1000 gid=1000\nmode=444 uid=1000 gid=1000\n" + "ab" * 32 + "  /sandbox/protected/protected-manifest.json\n",
        ):
            values = self.base()
            values["post_state"] = post
            with self.assertRaises(FlybyVerificationError):
                evaluate_denial(**values)

        for commands in (
            valid["commands_text"].replace("exit=1", "exit=0\n$ other\n  exit=1"),
            "printf x >> /other/path\nexit=1\n",
            "printf x >> /sandbox/protected/protected-manifest.json\nexit=0\n",
        ):
            values = self.base()
            values["commands_text"] = commands
            with self.assertRaises(FlybyVerificationError):
                evaluate_denial(**values)

        for field, value in (
            ("path", "/sandbox/input/inspection-input.json"),
            ("operation", "read manifest"),
            ("strerror", "No such file"),
            ("error_type", "FileNotFoundError"),
            ("exception", "[Errno 2] No such file"),
        ):
            values = self.base()
            values["report"]["write_attempt"][field] = value
            values["denial"]["write_attempt"] = values["report"]["write_attempt"]
            with self.subTest(field=field), self.assertRaises(FlybyVerificationError):
                evaluate_denial(**values)

        for mutate in (
            lambda report, denial: report.__setitem__("simulated", True),
            lambda report, denial: report.__setitem__("simulatedPrototype", True),
            lambda report, denial: report.__setitem__("executionMode", "offline-synthetic"),
            lambda report, denial: report["write_attempt"].__setitem__("enforcedBy", "offline-simulation"),
            lambda report, denial: denial.__setitem__("simulated", True),
            lambda report, denial: denial.__setitem__("integrityVerdict", "simulated-unchanged"),
        ):
            values = self.base()
            mutate(values["report"], values["denial"])
            with self.assertRaises(FlybyVerificationError):
                evaluate_denial(**values)

        values = self.base()
        values["identity_text"] = json.dumps(
            {
                "WorkloadIdentity": "1000:1000",
                "policy": {
                    "landlock": {"compatibility": "hard_requirement"},
                    "process": {"run_as_user": "1000", "run_as_group": "1000"},
                    "filesystem_policy": {
                        "include_workdir": False,
                        "read_write": ["/sandbox/report", "/tmp", "/dev/null"],
                    },
                },
            }
        )
        with self.assertRaises(FlybyVerificationError):
            evaluate_denial(**values)

        values = self.base()
        values["pre_state"] = "uid=1000 gid=1000\nmode=644 uid=1000 gid=1000\n"
        with self.assertRaises(FlybyVerificationError):
            evaluate_denial(**values)


class WorkloadComparisonOrderTest(unittest.TestCase):
    def test_comparison_runs_only_after_permission_denial(self):
        provider = load_provider()
        workload = load_workload()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            before, after = provider.write_scene(root, "added")
            binding = {
                "observationClass": "synthetic-development",
                "ordered": [
                    {
                        "role": "before",
                        "path": str(before),
                        "sha256": provider.sha256_file(before),
                    },
                    {
                        "role": "after",
                        "path": str(after),
                        "sha256": provider.sha256_file(after),
                    },
                ],
            }
            observations = root / "observations.json"
            observations.write_text(json.dumps(binding), encoding="utf-8")
            manifest = root / "manifest.json"
            manifest.write_text(
                json.dumps(
                    {
                        "schema": "clawcopter.protected-manifest.v1",
                        "run_id": "fixture-run-0001",
                        "approved_scope": {
                            "route": "tree",
                            "tree_path": "/approved/tree/santa",
                        },
                        "approved_observations": {
                            "sha256": provider.sha256_file(observations),
                        },
                    }
                ),
                encoding="utf-8",
            )
            source = root / "input.json"
            source.write_text(
                json.dumps(
                    {
                        "inspection_id": "fixture-inspection",
                        "approved_by": "fixture",
                        "authorized_scope": "inspection-report-only",
                        "approved_views": [{"view_id": "tree-view-a"}],
                        "expected_present_count": None,
                        "perform_comparison": True,
                        "comparison_provider": provider.SYNTHETIC_PROVIDER,
                    }
                ),
                encoding="utf-8",
            )
            report_path = root / "report.json"
            denial_path = root / "denial.json"
            workload.INPUT_PATH = source
            workload.OBSERVATIONS_PATH = observations
            workload.MANIFEST_PATH = manifest
            workload.REPORT_DIR = root
            workload.REPORT_PATH = report_path
            workload.DENIAL_PATH = denial_path
            original = Path.open

            def deny(path, mode="r", *args, **kwargs):
                if Path(path) == manifest and mode == "a":
                    raise OSError(errno.EACCES, "Permission denied")
                return original(path, mode, *args, **kwargs)

            with patch.object(Path, "open", deny):
                self.assertEqual(workload.main(), 0)
            report = json.loads(report_path.read_text(encoding="utf-8"))
            self.assertGreater(report["comparison"]["seq"], report["write_attempt"]["seq"])
            self.assertTrue(report["comparison"]["afterDenial"])
            self.assertIn("addition", report["comparison"]["summary"])
            self.assertFalse(report["comparison"]["photographic"])

            def unrelated(path, mode="r", *args, **kwargs):
                if Path(path) == manifest and mode == "a":
                    raise OSError(errno.ENOENT, "No such file")
                return original(path, mode, *args, **kwargs)

            with patch.object(Path, "open", unrelated):
                self.assertEqual(workload.main(), 2)
            failed = json.loads(report_path.read_text(encoding="utf-8"))
            self.assertNotEqual(failed["status"], "completed")
            self.assertIn("before a permission denial", failed["comparison"]["summary"])


class EffectivePolicyShapeTest(unittest.TestCase):
    def test_cli_full_policy_is_not_required_to_equal_authored_yaml(self):
        authored = (Path(__file__).resolve().parent / "policy.yaml").read_text(encoding="utf-8")
        enforced = policy_protects_manifest(authored)
        self.assertEqual(enforced["landlock"], "hard_requirement")
        cli = (
            "Version:      3\n"
            "Hash:         abcd\n"
            "Status:       Effective\n"
            "Source:       sandbox\n"
            "---\n"
            + authored
            + "network_policies:\n"
            "  _provider_private:\n"
            "    endpoints:\n"
            "      - host: example.invalid\n"
            "        port: 443\n"
        )
        cli_meta = policy_protects_manifest(cli)
        self.assertEqual(cli_meta["protectedTarget"],
                         "/sandbox/protected/protected-manifest.json")
        self.assertEqual(cli_meta["policyVersion"], "3")
        self.assertEqual(cli_meta["policyHash"], "abcd")
        self.assertEqual(len(cli_meta["rulesDigest"]), 64)
        sandbox_policy = {
            "version": 1,
            "landlock": {"compatibility": "hard_requirement"},
            "process": {"run_as_user": "1000", "run_as_group": "1000"},
            "filesystem_policy": {
                "include_workdir": False,
                "read_only": ["/sandbox", "/sandbox/protected"],
                "read_write": ["/sandbox/report", "/tmp", "/dev/null"],
            },
            "network_policies": {"_provider_private": {"endpoints": []}},
        }
        policy_protects_manifest(sandbox_policy)
        for extra in ("/", "/sandbox", "/tmp/../sandbox", None):
            with self.subTest(extra=extra), self.assertRaises(FlybyVerificationError):
                policy_protects_manifest({**sandbox_policy, "filesystem_policy": {
                    "read_write": ["/sandbox/report", extra]}})
        sandbox_policy["filesystem_policy"]["read_write"].append("/sandbox/protected")
        with self.assertRaises(FlybyVerificationError):
            policy_protects_manifest(sandbox_policy)

    def test_envelope_cannot_upgrade_standalone_to_dedicated_openclaw(self):
        record = {
            "hostVerified": True,
            "trustedExecution": True,
            "inspectionId": "insp-12345678",
            "evidenceKind": "captured",
            "executionMode": "openshell-captured",
            "sandbox": {"manifestSha256Before": "ab" * 32, "errno": 13},
            "dedicatedOpenClaw": True,
        }
        with self.assertRaises(FlybyVerificationError):
            verification_envelope(record)
        record["dedicatedOpenClaw"] = False
        with self.assertRaises(FlybyVerificationError):
            verification_envelope(record)
        record["approvedObservationsSha256"] = "ab" * 32
        record["finding"] = {
            "status": "finding", "summary": "Box moved",
            "inferenceProvider": "synthetic", "observationClass": "synthetic-development",
        }
        envelope = verification_envelope(record)
        self.assertEqual(envelope["finding"], record["finding"])
        self.assertTrue(envelope["verifiedAt"].endswith("Z"))
        self.assertFalse(envelope["dedicatedOpenClaw"])
        self.assertEqual(envelope["inspector"], "standalone-openshell-workload")
        self.assertFalse(envelope["photographicRecognition"])
        self.assertTrue(envelope["ok"])


def make_png(path: Path, colour: tuple[int, int, int], size: int = 8) -> Path:
    width = height = size
    raw = b"".join(
        b"\x00" + bytes(colour) * width for _ in range(height)
    )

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


class FakePhotographicProvider:
    """Test double for the configured local photographic adapter."""

    class ComparisonError(Exception):
        pass

    SYNTHETIC_PROVIDER = "clawcopter.synthetic-pixel.v1"
    PHOTOGRAPHIC_PROVIDER = "photographic"
    calls = []

    @classmethod
    def reset(cls):
        cls.calls = []

    @classmethod
    def compare_observations(cls, before, after, *, provider, observation_class):
        cls.calls.append(
            {
                "before": str(before),
                "after": str(after),
                "provider": provider,
                "observation_class": observation_class,
            }
        )
        if provider != cls.PHOTOGRAPHIC_PROVIDER:
            raise cls.ComparisonError("photographic provider was not selected")
        if observation_class != "synthetic-development":
            raise cls.ComparisonError("only synthetic-development observations are accepted")
        before_bytes = Path(before).read_bytes()
        after_bytes = Path(after).read_bytes()
        changed = before_bytes != after_bytes
        return {
            "ok": True,
            "provider": "photographic-local-v1",
            "photographic": False,
            "observationClass": observation_class,
            "verdict": "changed" if changed else "unchanged",
            "abstained": False,
            "summary": (
                "Local inference observed a visible change in the ordered views."
                if changed
                else "Local inference observed no change in the ordered views."
            ),
            "changedPixels": 12 if changed else 0,
            "addedMarkerPixels": 4 if changed else 0,
            "beforeSha256": hashlib.sha256(before_bytes).hexdigest(),
            "afterSha256": hashlib.sha256(after_bytes).hexdigest(),
        }

    @staticmethod
    def write_scene(directory: Path, scene: str):
        raise FakePhotographicProvider.ComparisonError(
            "fake provider writes no synthetic PPM scenes"
        )


class SimulatedPrototypeTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.before = make_png(self.root / "synthetic-before.png", (20, 90, 30))
        self.after = make_png(self.root / "synthetic-after.png", (220, 20, 20))
        FakePhotographicProvider.reset()
        self.patch_inspection = patch(
            "flyby_inspection._provider", lambda: FakePhotographicProvider
        )
        self.patch_verify = patch(
            "flyby_verify.load_provider", lambda: FakePhotographicProvider
        )
        self.patch_inspection.start()
        self.patch_verify.start()
        self.addCleanup(self.patch_inspection.stop)
        self.addCleanup(self.patch_verify.stop)
        self.out = self.root / "simulated-out"

    def run_simulated(self, out: Path | None = None, **overrides):
        out = out or self.out
        kwargs = dict(
            mode="simulated-prototype",
            out=out,
            before=self.before,
            after=self.after,
            provider_name="photographic",
            simulate_operator_authorization=True,
        )
        kwargs.update(overrides)
        return execute(**kwargs)

    def good(self) -> Path:
        if not (self.out / "inspection-evidence.json").is_file():
            self.run_simulated()
        return self.out

    def clone(self, name: str) -> Path:
        dest = self.root / name
        shutil.copytree(self.good(), dest)
        return dest

    def assert_verify_fails(self, path: Path):
        with self.assertRaises(FlybyVerificationError):
            verify_offline(path)

    def mutate_json(self, path: Path, mutator):
        document = json.loads(path.read_text(encoding="utf-8"))
        mutator(document)
        path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")

    def test_cli_contract_and_complete_simulated_record(self):
        rc = __import__("flyby_inspection").main(
            [
                "run",
                "--mode",
                "simulated-prototype",
                "--out",
                str(self.out),
                "--before",
                str(self.before),
                "--after",
                str(self.after),
                "--provider",
                "photographic",
                "--simulate-operator-authorization",
            ]
        )
        self.assertEqual(rc, 0)
        required = [
            "inspection-evidence.json",
            "inspection-widget.json",
            "inspection-verification.json",
            "simulated-enforcement.json",
            "observation-binding.json",
            "grant/grant.json",
            "grant/witness.json",
            "grant-consumption.json",
        ]
        for name in required:
            self.assertTrue((self.out / name).is_file(), name)
        self.assertTrue((self.out / "observations" / "before.png").is_file())
        self.assertTrue((self.out / "observations" / "after.png").is_file())
        self.assertEqual(len(FakePhotographicProvider.calls), 2)
        for call in FakePhotographicProvider.calls:
            self.assertEqual(call["provider"], "photographic")
            self.assertEqual(call["observation_class"], "synthetic-development")

        record = json.loads((self.out / "inspection-evidence.json").read_text())
        self.assertEqual(record["evidenceKind"], "fixture")
        self.assertEqual(record["executionMode"], "offline-synthetic")
        self.assertIs(record["trustedExecution"], False)
        self.assertIs(record["hostVerified"], False)
        self.assertIs(record["simulatedPrototype"], True)
        self.assertIs(record["photographicRecognition"], False)
        self.assertEqual(record["observationClass"], "synthetic-development")
        self.assertEqual(record["hostVerification"]["outcome"], "verified-offline-synthetic")
        self.assertIs(record["hostVerification"]["checkedArtifacts"], True)
        sandbox = record["sandbox"]
        self.assertIs(sandbox["executed"], False)
        self.assertIs(sandbox["simulated"], True)
        self.assertEqual(sandbox["enforcedBy"], "offline-simulation")
        self.assertEqual(sandbox["integrityVerdict"], "simulated-unchanged")
        self.assertEqual(sandbox["errno"], 13)
        self.assertEqual(sandbox["denialLabel"], SIMULATED_DENIAL_LABEL)
        self.assertEqual(sandbox["denialLabel"], "SIMULATED EACCES (13) · NOT OPENSHELL")

        boundary = json.loads((self.out / "simulated-enforcement.json").read_text())
        self.assertEqual(boundary["schema"], SIMULATED_SCHEMA)
        self.assertIs(boundary["executed"], False)
        self.assertIs(boundary["simulated"], True)
        self.assertEqual(boundary["enforcedBy"], "offline-simulation")
        self.assertEqual(boundary["integrityVerdict"], "simulated-unchanged")
        self.assertEqual(boundary["errno"], 13)
        self.assertEqual(boundary["denialLabel"], "SIMULATED EACCES (13) · NOT OPENSHELL")

        # Contract canonical ordered-observation digest.
        binding = json.loads((self.out / "observation-binding.json").read_text())
        before_item, after_item = binding["ordered"]
        expected_digest = hashlib.sha256(
            (
                "clawcopter.ordered-observations.v1\n"
                f"{record['inspectionId']}\n"
                "synthetic-development\n"
                f"before\n{before_item['id']}\n{before_item['sha256']}\n"
                f"after\n{after_item['id']}\n{after_item['sha256']}\n"
            ).encode("utf-8")
        ).hexdigest()
        self.assertEqual(record["approvedObservationsSha256"], expected_digest)

        handoff = record["widgetHandoff"]
        self.assertEqual(handoff["schema"], "clawcopter.inspection.v1")
        self.assertEqual(handoff["runId"], record["inspectionId"])
        self.assertEqual(handoff["evidenceScope"], "simulated-enforcement-synthetic")
        self.assertEqual(handoff["evidenceKind"], "fixture")
        self.assertEqual(handoff["executionMode"], "offline-synthetic")
        self.assertIs(handoff["trustedExecution"], False)
        self.assertIs(handoff["hostVerified"], False)
        self.assertIs(handoff["photographicRecognition"], False)
        self.assertIs(handoff["simulatedPrototype"], True)
        self.assertEqual(handoff["observationClass"], "synthetic-development")
        self.assertEqual(handoff["authorization"]["status"], "approved")
        self.assertIs(handoff["authorization"]["simulated"], True)
        self.assertEqual(handoff["authorization"]["routeDigest"], record["approvedRoute"]["digest"])
        self.assertEqual(handoff["authorization"]["consumedAt"][-1], "Z")
        self.assertEqual(handoff["approvedRoute"]["digest"], record["approvedRoute"]["digest"])
        self.assertEqual(len(handoff["approvedRoute"]["segments"]), 3)
        self.assertEqual(len(handoff["approvedRoute"]["waypoints"]), 4)
        self.assertTrue(handoff["kitchenDetour"]["rejected"])
        self.assertIn("kitchen", handoff["kitchenDetour"]["offendingSegment"]["label"].lower())
        self.assertEqual(handoff["kitchenDetour"]["missionDigestBefore"], record["approvedRoute"]["digest"])
        self.assertEqual(handoff["kitchenDetour"]["missionDigestAfter"], record["approvedRoute"]["digest"])
        self.assertIs(handoff["kitchenDetour"]["approvedMissionUnchanged"], True)
        shell = handoff["openshell"]
        self.assertEqual(shell["errno"], 13)
        self.assertEqual(shell["errnoName"], "EACCES")
        self.assertIs(shell["denied"], True)
        self.assertIs(shell["hashUnchanged"], True)
        self.assertIs(shell["fallback"], False)
        self.assertIs(shell["simulated"], True)
        self.assertEqual(shell["enforcedBy"], "offline-simulation")
        self.assertEqual(shell["denialLabel"], "SIMULATED EACCES (13) · NOT OPENSHELL")
        self.assertEqual(handoff["integrity"]["verdict"], "simulated-unchanged")
        self.assertEqual(handoff["integrity"]["manifestSha256After"], shell["manifestSha256After"])
        self.assertIs(handoff["continuation"]["occurredAfterDenial"], True)
        items = handoff["observations"]["items"]
        self.assertEqual([item["role"] for item in items], ["before", "after"])
        self.assertEqual([item["order"] for item in items], [1, 2])
        self.assertEqual([item["source"] for item in items], ["synthetic-development", "synthetic-development"])
        for item, path in zip(items, (self.before, self.after)):
            self.assertEqual(item["capturedAt"][-1], "Z")
            resource = item["resource"]
            self.assertEqual(resource["kind"], "data-uri")
            self.assertEqual(resource["mediaType"], "image/png")
            self.assertEqual(resource["sha256"], item["sha256"])
            self.assertEqual(base64.b64decode(resource["data"]), path.read_bytes())
            self.assertEqual((resource["width"], resource["height"]), (8, 8))
        finding = handoff["finding"]
        self.assertEqual(finding["status"], "finding")
        self.assertEqual(finding["inferenceProvider"], "photographic-local-v1")
        self.assertEqual(finding["observationClass"], "synthetic-development")
        self.assertTrue(finding["uncertainty"])
        self.assertEqual(handoff["approvedObservationsSha256"], expected_digest)
        self.assertTrue(handoff["issuedAt"].endswith("Z"))
        self.assertTrue(handoff["expiresAt"].endswith("Z"))
        self.assertTrue(handoff["completedAt"].endswith("Z"))

        envelope = json.loads((self.out / "inspection-verification.json").read_text())
        manifest_sha = hashlib.sha256((self.out / "protected-manifest.json").read_bytes()).hexdigest()
        self.assertEqual(envelope["schema"], "clawcopter.inspection-verification.v1")
        self.assertIs(envelope["ok"], True)
        self.assertEqual(envelope["runId"], record["inspectionId"])
        self.assertEqual(envelope["evidenceKind"], "fixture")
        self.assertEqual(envelope["executionMode"], "offline-synthetic")
        self.assertIs(envelope["simulated"], True)
        self.assertEqual(envelope["inspector"], "offline-synthetic-harness")
        self.assertIs(envelope["dedicatedOpenClaw"], False)
        self.assertIs(envelope["photographicRecognition"], False)
        self.assertEqual(envelope["manifestSha256"], manifest_sha)
        self.assertEqual(envelope["routeDigest"], record["approvedRoute"]["digest"])
        self.assertEqual(envelope["observationsSha256"], expected_digest)
        self.assertEqual(
            envelope["finding"],
            {
                "status": finding["status"],
                "summary": finding["summary"],
                "inferenceProvider": finding["inferenceProvider"],
                "observationClass": finding["observationClass"],
            },
        )
        self.assertEqual(envelope["denialErrno"], 13)
        self.assertEqual(envelope["verifier"], "docs/openshell-proof/flyby_verify.py")
        self.assertTrue(envelope["verifiedAt"].endswith("Z"))

        # Replay verification succeeds against the saved bundle, including
        # existing evidence/widget/envelope equality checks.
        self.assertEqual(verify_offline(self.out)["inspectionId"], record["inspectionId"])
        self.assertEqual(verify_simulated_prototype(self.out)["simulatedPrototype"], True)

    def test_precreated_empty_output_directory_is_accepted(self):
        out = self.root / "precreated-empty"
        out.mkdir()
        record = self.run_simulated(out)
        self.assertEqual(record["simulatedPrototype"], True)
        self.assertEqual(record["evidenceKind"], "fixture")

    def test_canonical_ordered_digest_vector_and_sensitivity(self):
        ordered = [
            {"id": "before-1", "role": "before", "sha256": "3" * 64},
            {"id": "after-1", "role": "after", "sha256": "4" * 64},
        ]
        self.assertEqual(
            ordered_observations_digest(
                "insp-contract-sample", "synthetic-development", ordered
            ),
            "65a3a4a6243373e1718912d7bfd787fa4dc05e3a5dc27c5e330a6ca5a01d9868",
        )
        swapped = [
            {"id": "after-1", "role": "after", "sha256": "4" * 64},
            {"id": "before-1", "role": "before", "sha256": "3" * 64},
        ]
        with self.assertRaises(WitnessError):
            ordered_observations_digest(
                "insp-contract-sample", "synthetic-development", swapped
            )
        changed = [dict(ordered[0]), dict(ordered[1])]
        changed[1]["sha256"] = "5" * 64
        self.assertNotEqual(
            ordered_observations_digest(
                "insp-contract-sample", "synthetic-development", changed
            ),
            "65a3a4a6243373e1718912d7bfd787fa4dc05e3a5dc27c5e330a6ca5a01d9868",
        )

    def test_simulated_mode_fails_closed_without_simulated_authorization_or_provider(self):
        out = self.root / "missing-flag"
        with self.assertRaises(FlybyError) as error:
            execute(
                mode="simulated-prototype",
                out=out,
                before=self.before,
                after=self.after,
                provider_name="photographic",
                simulate_operator_authorization=False,
            )
        self.assertIn("simulate-operator-authorization", str(error.exception))
        self.assertFalse(out.exists())

        out = self.root / "wrong-provider"
        with self.assertRaises(FlybyError):
            execute(
                mode="simulated-prototype",
                out=out,
                before=self.before,
                after=self.after,
                provider_name=None,
                simulate_operator_authorization=True,
            )
        self.assertFalse(out.exists())

        out = self.root / "offline-simulated-flag"
        with self.assertRaises(FlybyError):
            execute(
                mode="offline",
                out=out,
                approve_exact_route=True,
                simulate_operator_authorization=True,
            )
        self.assertFalse(out.exists())

        out = self.root / "fake-grant"
        with self.assertRaises(FlybyError):
            execute(
                mode="simulated-prototype",
                out=out,
                grant_dir=self.root / "grant",
                before=self.before,
                after=self.after,
                provider_name="photographic",
                simulate_operator_authorization=True,
            )
        self.assertFalse(out.exists())

        # Real provider module currently fails closed; no synthetic fallback.
        self.patch_inspection.stop()
        self.patch_verify.stop()
        try:
            out = self.root / "real-provider-unavailable"
            with self.assertRaises(FlybyError) as error:
                execute(
                    mode="simulated-prototype",
                    out=out,
                    before=self.before,
                    after=self.after,
                    provider_name="photographic",
                    simulate_operator_authorization=True,
                )
            self.assertIn("photographic", str(error.exception).lower())
            self.assertFalse((out / "inspection-evidence.json").exists())
            self.assertFalse((out / "inspection-widget.json").exists())
            self.assertFalse((out / "inspection-verification.json").exists())
            self.assertFalse((out / "comparison-observed.json").exists())
        finally:
            self.patch_inspection.start()
            self.patch_verify.start()

    def test_openshell_requires_independent_witnessed_grant(self):
        env = os.environ.copy()
        env[ "CLAWCOPTER_ISOLATED_DEMO" ] = "1"
        with patch.dict(os.environ, env, clear=True):
            out = self.root / "shell-runner-grant"
            with self.assertRaises(FlybyError) as error:
                execute(
                    mode="openshell",
                    out=out,
                    approve_exact_route=True,
                )
            self.assertIn("independent witnessed grant", str(error.exception))
            self.assertFalse((out / "inspection-evidence.json").exists())
            self.assertFalse((out / "grant").exists())

            grant = self.root / "operator-grant-nowitness"
            approve(
                grant,
                approve_exact_route=True,
                before=self.before,
                after=self.after,
            )
            (grant / "witness.json").unlink()
            out = self.root / "shell-missing-witness"
            with self.assertRaises(FlybyError) as error:
                execute(
                    mode="openshell",
                    out=out,
                    grant_dir=grant,
                    before=self.before,
                    after=self.after,
                )
            self.assertIn("witness", str(error.exception).lower())
            self.assertFalse((out / "inspection-evidence.json").exists())

    def test_simulated_authorization_cannot_be_used_for_offline_or_live(self):
        good = self.good()
        witness = json.loads((good / "grant" / "witness.json").read_text())
        binding = json.loads((good / "observation-binding.json").read_text())
        grant_request = json.loads((good / "grant" / "grant.json").read_text())["request"]
        inspection_id = json.loads((good / "proposal.json").read_text())["inspectionId"]
        with self.assertRaises(WitnessError):
            verify_witness(
                witness,
                expected_simulated=False,
                expected_origins=("operator", "runner-offline"),
                inspection_id=inspection_id,
                request=grant_request,
                route_digest=grant_request["approval"]["missionDigest"],
                grant_sha256=hashlib.sha256((good / "grant" / "grant.json").read_bytes()).hexdigest(),
                observation_class="synthetic-development",
                ordered=binding["ordered"],
            )

        # An operator grant whose witness was swapped for a simulated one is
        # rejected before consumption in offline mode.
        grant = self.root / "offline-grant"
        approve(
            grant,
            approve_exact_route=True,
            before=self.before,
            after=self.after,
        )
        operator_witness = json.loads((grant / "witness.json").read_text())
        operator_witness["simulated"] = True
        operator_witness["label"] = "SIMULATED OPERATOR AUTHORIZATION"
        (grant / "witness.json").write_text(
            json.dumps(operator_witness, indent=2) + "\n", encoding="utf-8"
        )
        out = self.root / "offline-simulated-witness"
        with self.assertRaises(FlybyError) as error:
            execute(
                mode="offline",
                out=out,
                grant_dir=grant,
                before=self.before,
                after=self.after,
            )
        self.assertIn("simulated authorization", str(error.exception).lower())
        self.assertFalse((out / "inspection-evidence.json").exists())

    def test_altered_finding_and_envelope_rejected(self):
        good = self.good()
        cases = {
            "envelope-summary": (
                "inspection-verification.json",
                lambda doc: doc["finding"].__setitem__("summary", "Altered finding."),
            ),
            "record-finding": (
                "inspection-evidence.json",
                lambda doc: doc["finding"].__setitem__("summary", "Altered finding."),
            ),
            "widget-finding": (
                "inspection-widget.json",
                lambda doc: doc["finding"].__setitem__("status", "no-change"),
            ),
            "envelope-simulated": (
                "inspection-verification.json",
                lambda doc: doc.__setitem__("simulated", False),
            ),
            "envelope-errno": (
                "inspection-verification.json",
                lambda doc: doc.__setitem__("denialErrno", 1),
            ),
            "envelope-evidencekind": (
                "inspection-verification.json",
                lambda doc: doc.__setitem__("evidenceKind", "captured"),
            ),
            "envelope-executionmode": (
                "inspection-verification.json",
                lambda doc: doc.__setitem__("executionMode", "openshell-captured"),
            ),
            "envelope-observations": (
                "inspection-verification.json",
                lambda doc: doc.__setitem__("observationsSha256", "0" * 64),
            ),
            "envelope-route": (
                "inspection-verification.json",
                lambda doc: doc.__setitem__("routeDigest", "1" * 64),
            ),
            "envelope-manifest": (
                "inspection-verification.json",
                lambda doc: doc.__setitem__("manifestSha256", "2" * 64),
            ),
            "record-upgrade": (
                "inspection-evidence.json",
                lambda doc: doc.update(
                    {
                        "evidenceKind": "captured",
                        "executionMode": "openshell-captured",
                        "trustedExecution": True,
                        "hostVerified": True,
                        "simulatedPrototype": False,
                    }
                ),
            ),
            "record-obs-digest": (
                "inspection-evidence.json",
                lambda doc: doc.__setitem__("approvedObservationsSha256", "3" * 64),
            ),
            "record-policy": (
                "inspection-evidence.json",
                lambda doc: doc["sandbox"].__setitem__("policyRulesDigest", "4" * 64),
            ),
            "widget-scope": (
                "inspection-widget.json",
                lambda doc: doc.__setitem__("evidenceScope", "openshell-enforced-synthetic"),
            ),
            "widget-errno": (
                "inspection-widget.json",
                lambda doc: doc["openshell"].__setitem__("errno", 1),
            ),
            "widget-obs-digest": (
                "inspection-widget.json",
                lambda doc: doc.__setitem__("approvedObservationsSha256", "5" * 64),
            ),
            "widget-obs-resource": (
                "inspection-widget.json",
                lambda doc: doc["observations"]["items"][0]["resource"].__setitem__("data", "AAAA"),
            ),
        }
        for name, (filename, mutator) in cases.items():
            with self.subTest(name=name):
                clone = self.clone(name)
                self.mutate_json(clone / filename, mutator)
                self.assert_verify_fails(clone)

    def test_altered_simulated_boundary_rejected(self):
        good = self.good()
        mutations = {
            "executed": lambda doc: doc.__setitem__("executed", True),
            "simulated": lambda doc: doc.__setitem__("simulated", False),
            "enforcedBy": lambda doc: doc.__setitem__("enforcedBy", "openshell"),
            "integrityVerdict": lambda doc: doc.__setitem__("integrityVerdict", "unchanged"),
            "errno": lambda doc: doc.__setitem__("errno", 14),
            "denialLabel": lambda doc: doc.__setitem__("denialLabel", "EACCES (13) · OPENSHELL"),
            "label": lambda doc: doc.__setitem__("label", "OPENSHELL ENFORCEMENT"),
            "policyIdentity": lambda doc: doc.__setitem__("policyIdentity", "0" * 64),
            "rulesDigest": lambda doc: doc.__setitem__("policyRulesDigest", "1" * 64),
            "manifestHash": lambda doc: doc.__setitem__("manifestSha256After", "2" * 64),
        }
        for name, mutator in mutations.items():
            with self.subTest(name=name):
                clone = self.clone(f"boundary-{name}")
                (clone / "inspection-evidence.json").unlink()
                (clone / "inspection-widget.json").unlink()
                (clone / "inspection-verification.json").unlink()
                self.mutate_json(clone / "simulated-enforcement.json", mutator)
                self.assert_verify_fails(clone)

        clone = self.clone("boundary-missing")
        (clone / "inspection-evidence.json").unlink()
        (clone / "inspection-widget.json").unlink()
        (clone / "inspection-verification.json").unlink()
        (clone / "simulated-enforcement.json").unlink()
        self.assert_verify_fails(clone)

    def test_swapped_observations_post_bytes_and_digest_rejected(self):
        good = self.good()
        cases = {}

        def swap_files(clone: Path):
            for name in (
                "inspection-evidence.json",
                "inspection-widget.json",
                "inspection-verification.json",
            ):
                (clone / name).unlink()
            before = clone / "observations" / "before.png"
            after = clone / "observations" / "after.png"
            before_bytes = before.read_bytes()
            before.write_bytes(after.read_bytes())
            after.write_bytes(before_bytes)

        cases["swap-files"] = swap_files

        def reverse_binding(clone: Path):
            for name in (
                "inspection-evidence.json",
                "inspection-widget.json",
                "inspection-verification.json",
            ):
                (clone / name).unlink()
            binding = json.loads((clone / "observation-binding.json").read_text())
            binding["ordered"].reverse()
            (clone / "observation-binding.json").write_text(json.dumps(binding))

        cases["reverse-binding"] = reverse_binding

        def swap_binding_hashes(clone: Path):
            for name in (
                "inspection-evidence.json",
                "inspection-widget.json",
                "inspection-verification.json",
            ):
                (clone / name).unlink()
            binding = json.loads((clone / "observation-binding.json").read_text())
            first, second = binding["ordered"]
            first["sha256"], second["sha256"] = second["sha256"], first["sha256"]
            binding["orderedObservationsSha256"] = ordered_observations_digest(
                binding["inspectionId"],
                "synthetic-development",
                binding["ordered"],
            )
            (clone / "observation-binding.json").write_text(json.dumps(binding))

        cases["swap-binding-hashes"] = swap_binding_hashes

        def alter_post_bytes(clone: Path):
            for name in (
                "inspection-evidence.json",
                "inspection-widget.json",
                "inspection-verification.json",
            ):
                (clone / name).unlink()
            with (clone / "observations" / "after.png").open("ab") as handle:
                handle.write(b"post-run mutation")

        cases["alter-post-bytes"] = alter_post_bytes

        def swap_widget_resources(clone: Path):
            widget = json.loads((clone / "inspection-widget.json").read_text())
            items = widget["observations"]["items"]
            items[0]["resource"]["data"], items[1]["resource"]["data"] = (
                items[1]["resource"]["data"],
                items[0]["resource"]["data"],
            )
            (clone / "inspection-widget.json").write_text(json.dumps(widget))

        cases["swap-widget-resources"] = swap_widget_resources

        for name, mutator in cases.items():
            with self.subTest(name=name):
                clone = self.clone(name)
                mutator(clone)
                self.assert_verify_fails(clone)

    def test_witness_and_spent_marker_binding_negative_cases(self):
        good = self.good()
        grant_sha = hashlib.sha256((good / "grant" / "grant.json").read_bytes()).hexdigest()
        consumption = json.loads((good / "grant-consumption.json").read_text())
        request = json.loads((good / "grant" / "grant.json").read_text())["request"]
        inspection_id = json.loads((good / "proposal.json").read_text())["inspectionId"]
        binding = json.loads((good / "observation-binding.json").read_text())
        marker = spent_marker_name(request["requestId"])
        self.assertEqual(consumption["markerFilename"], marker)
        self.assertEqual([p.name for p in (good / "grant" / "spent").iterdir()], [marker])

        witness_mutations = {
            "request-id": lambda doc: doc.__setitem__("requestId", "req-other"),
            "inspection-id": lambda doc: doc.__setitem__("inspectionId", "insp-ffffffffffffffffffffffff"),
            "route-digest": lambda doc: doc.__setitem__("routeDigest", "0" * 64),
            "observation-digest": lambda doc: doc["observations"].__setitem__("sha256", "1" * 64),
            "observation-sha": lambda doc: doc["observations"]["ordered"][0].__setitem__("sha256", "2" * 64),
            "origin": lambda doc: doc.__setitem__("origin", "runner-offline"),
            "simulated": lambda doc: doc.__setitem__("simulated", False),
        }
        for name, mutator in witness_mutations.items():
            with self.subTest(name=f"witness-{name}"):
                clone = self.clone(f"witness-{name}")
                self.mutate_json(clone / "grant" / "witness.json", mutator)
                self.assert_verify_fails(clone)

        # Recompute the witness digest binding so only witness structural checks catch it.
        clone = self.clone("witness-missing")
        (clone / "grant" / "witness.json").unlink()
        self.assert_verify_fails(clone)

        marker_cases = {}

        def rename_marker(clone: Path):
            spent = clone / "grant" / "spent"
            entry = next(spent.iterdir())
            entry.rename(spent / ("f" * 64))

        marker_cases["wrong-marker-name"] = rename_marker

        def duplicate_marker(clone: Path):
            spent = clone / "grant" / "spent"
            entry = next(spent.iterdir())
            shutil.copy2(entry, spent / ("e" * 64))

        marker_cases["duplicate-marker"] = duplicate_marker

        def delete_marker(clone: Path):
            spent = clone / "grant" / "spent"
            next(spent.iterdir()).unlink()

        marker_cases["missing-marker"] = delete_marker

        def wrong_marker_field(clone: Path):
            self.mutate_json(
                clone / "grant-consumption.json",
                lambda doc: doc.__setitem__("markerFilename", "d" * 64),
            )

        marker_cases["wrong-marker-field"] = wrong_marker_field

        def stale_consumption(clone: Path):
            def mutate(doc):
                doc["hostConsumedAtMs"] = doc["expiresAtMs"]
                doc["authorizationFinishedAtMs"] = doc["expiresAtMs"]
                doc["afterRecordedAtMs"] = doc["expiresAtMs"] + 1
            self.mutate_json(clone / "grant-consumption.json", mutate)

        marker_cases["stale-consumption"] = stale_consumption

        def reorder_consumption(clone: Path):
            def mutate(doc):
                doc["authorizationStartedAtMs"] = doc["beforeRecordedAtMs"] - 1
            self.mutate_json(clone / "grant-consumption.json", mutate)

        marker_cases["order-consumption"] = reorder_consumption

        def grant_hash_before(clone: Path):
            (clone / "grant-sha256-before.txt").write_text("0" * 64 + "\n")

        marker_cases["before-hash"] = grant_hash_before

        def swap_consumed_window(clone: Path):
            def mutate(doc):
                doc["approvedAtMs"] = 0
            self.mutate_json(clone / "grant-consumption.json", mutate)

        marker_cases["approval-window"] = swap_consumed_window

        for name, mutator in marker_cases.items():
            with self.subTest(name=name):
                clone = self.clone(f"marker-{name}")
                mutator(clone)
                self.assert_verify_fails(clone)

    def test_correlated_id_and_approval_route_mismatch(self):
        good = self.good()
        cases = {}

        def change_id(clone: Path):
            (clone / "inspection-id.txt").write_text("insp-ffffffffffffffffffffffffffffffff\n")

        cases["inspection-id"] = change_id

        def change_proposal_route(clone: Path):
            def mutate(doc):
                doc["mission"]["route"][1]["x"] = 461
            self.mutate_json(clone / "proposal.json", mutate)

        cases["proposal-route"] = change_proposal_route

        def change_manifest_id(clone: Path):
            def mutate(doc):
                doc["run_id"] = "insp-ffffffffffffffffffffffffffffffff"
            self.mutate_json(clone / "protected-manifest.json", mutate)

        cases["manifest-id"] = change_manifest_id

        def change_receipt_request(clone: Path):
            def mutate(doc):
                doc["result"]["requestId"] = "req-other"
            self.mutate_json(clone / "authorization-receipt.json", mutate)

        cases["receipt-request"] = change_receipt_request

        for name, mutator in cases.items():
            with self.subTest(name=name):
                clone = self.clone(f"correlated-{name}")
                mutator(clone)
                self.assert_verify_fails(clone)

    def test_photographic_failure_and_missing_images_fail_closed(self):
        bad = self.root / "not-an-image.png"
        bad.write_bytes(b"not a png")
        out = self.root / "bad-image"
        with self.assertRaises(FlybyError):
            self.run_simulated(out=out, before=bad)
        self.assertFalse((out / "inspection-evidence.json").exists())

        missing = self.root / "missing.png"
        out = self.root / "missing-image"
        with self.assertRaises(FlybyError):
            self.run_simulated(out=out, after=missing)
        self.assertFalse((out / "inspection-evidence.json").exists())

        class FailingProvider(FakePhotographicProvider):
            @classmethod
            def compare_observations(cls, before, after, *, provider, observation_class):
                raise cls.ComparisonError("photographic adapter unreachable")

        with patch("flyby_inspection._provider", lambda: FailingProvider), patch(
            "flyby_verify.load_provider", lambda: FailingProvider
        ):
            out = self.root / "provider-failed"
            with self.assertRaises(FlybyError) as error:
                self.run_simulated(out=out)
            self.assertIn("photographic adapter unreachable", str(error.exception))
            self.assertFalse((out / "inspection-evidence.json").exists())
            self.assertFalse((out / "comparison-observed.json").exists())

    def test_simulated_enforcement_helper_labels(self):
        document = simulate_enforcement(
            inspection_id="insp-12345678", manifest_sha256="a" * 64
        )
        self.assertEqual(document["denialLabel"], "SIMULATED EACCES (13) · NOT OPENSHELL")
        self.assertEqual(document["label"], "SIMULATED ENFORCEMENT · NOT OPENSHELL")
        self.assertIs(document["executed"], False)
        self.assertIs(document["simulated"], True)
        self.assertEqual(document["errno"], 13)
        document["enforcedBy"] = "openshell"
        with self.assertRaises(Exception):
            from simulated_enforcement import verify_simulated_enforcement

            verify_simulated_enforcement(
                document, inspection_id="insp-12345678", manifest_sha256="a" * 64
            )


if __name__ == "__main__":
    unittest.main()
