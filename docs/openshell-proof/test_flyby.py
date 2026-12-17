"""Host tests for mission authority, synthetic comparison, and fail-closed verification.

These tests do not call openshell and are not a live sandbox demonstration.
"""

from __future__ import annotations

import errno
import importlib.util
import json
import os
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from flyby_inspection import FlybyError, approve, execute
from flyby_verify import (
    FlybyVerificationError,
    evaluate_denial,
    policy_protects_manifest,
    reject_imported_claim,
    verification_envelope,
    verify_offline,
    verify_openshell,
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

        malformed = cloned("malformed")
        (malformed / "inspection-id.txt").write_text("not-an-id\n", encoding="utf-8")
        with self.assertRaises(FlybyVerificationError):
            verify_offline(malformed)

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
            "pre_state": "uid=1000 gid=1000\nmode=644 uid=1000 gid=1000\n",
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
        self.assertEqual(policy_protects_manifest(cli)["protectedTarget"],
                         "/sandbox/protected/protected-manifest.json")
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
        envelope = verification_envelope(record)
        self.assertFalse(envelope["dedicatedOpenClaw"])
        self.assertEqual(envelope["inspector"], "standalone-openshell-workload")
        self.assertFalse(envelope["photographicRecognition"])
        self.assertTrue(envelope["ok"])


if __name__ == "__main__":
    unittest.main()
