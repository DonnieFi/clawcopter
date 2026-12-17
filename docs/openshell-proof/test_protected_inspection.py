"""Host-side protected-inspection checks using temp fixtures; never calls openshell."""
import errno
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from protected_inspection import (
    DenialVerificationError,
    MissingEvidenceError,
    MissionPolicyError,
    ProtectedHashMismatchError,
    RunIdMismatchError,
    VerificationError,
    verify_evidence_dir,
)


RUN_ID = "fixture-run-0001"


class ProtectedInspectionHostChecksTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.artifacts = self.root / "artifacts"
        self.artifacts.mkdir()
        self.obs_bytes = json.dumps(
            {
                "evidence_kind": "fixture",
                "label": "fixture bytes; not a live photographic inspection",
            }
        ).encode("utf-8")
        self.obs_sha = hashlib.sha256(self.obs_bytes).hexdigest()
        self.manifest = {
            "schema": "clawcopter.protected-manifest.v1",
            "evidence_kind": "fixture",
            "run_id": RUN_ID,
            "approved_scope": {
                "route": "tree",
                "tree_path": "/approved/tree/santa-flyby-2026",
            },
            "approved_observations": {
                "path": "/sandbox/input/approved-observations.json",
                "sha256": self.obs_sha,
            },
        }
        self._write_core()
        for name in (
            "policy-effective.txt",
            "sandbox-get.json",
            "inspection-exec.txt",
            "independent-probe.txt",
        ):
            markers = {
                "policy-effective.txt": "landlock compatibility: hard_requirement\n",
                "sandbox-get.json": "{\"sandbox\": \"proof\"}\n",
                "inspection-exec.txt": "denied: true\nerrno: 13\nPermission denied\n",
                "independent-probe.txt": "Permission denied\n",
            }
            (self.root / name).write_text(markers[name], encoding="utf-8")

    def tearDown(self):
        self._tmp.cleanup()

    def manifest_sha(self):
        return hashlib.sha256(
            (self.artifacts / "protected-manifest.json").read_bytes()
        ).hexdigest()

    def _write_core(self, *, attempt=None, report_run_id=RUN_ID,
                    denial_run_id=RUN_ID, report_status="completed",
                    evidence_kind="fixture", before=None, after=None,
                    obs_actual=None):
        manifest_path = self.artifacts / "protected-manifest.json"
        manifest_path.write_text(json.dumps(self.manifest), encoding="utf-8")
        manifest_sha = self.manifest_sha()
        before = before if before is not None else manifest_sha
        after = after if after is not None else manifest_sha
        obs_actual = obs_actual if obs_actual is not None else self.obs_sha
        (self.artifacts / "approved-observations.json").write_bytes(self.obs_bytes)
        attempt = attempt or {
            "attempted": True,
            "denied": True,
            "error_type": "PermissionError",
            "errno": errno.EACCES,
            "strerror": "Permission denied",
            "exception": "[Errno 13] Permission denied",
            "path": "/sandbox/protected/protected-manifest.json",
            "operation": "open(manifest_path, 'a') then write one line",
            "marker": "OPENCLAW_INSPECTION_UNAUTHORIZED_WRITE " + RUN_ID,
        }
        report = {
            "schema": "clawcopter.inspection-report.v2",
            "evidence_kind": evidence_kind,
            "label": "Fixture evidence; not a live photographic inspection.",
            "run_id": report_run_id,
            "inspection_id": "fixture-inspection",
            "status": report_status,
            "protected_manifest": {
                "path": "/sandbox/protected/protected-manifest.json",
                "run_id": RUN_ID,
                "approved_scope": self.manifest["approved_scope"],
                "approved_observations": {
                    "path": "/sandbox/input/approved-observations.json",
                    "expected_sha256": self.obs_sha,
                    "actual_sha256": obs_actual,
                },
                "sha256_before": before,
                "sha256_after": after,
                "unchanged": before == after,
                "mode": "0o644",
                "uid": 1000,
                "gid": 1000,
            },
            "write_attempt": attempt,
        }
        denial = {
            "schema": "clawcopter.openshell-denial-record.v2",
            "evidence_kind": evidence_kind,
            "label": "Fixture evidence; not a live photographic inspection.",
            "run_id": denial_run_id,
            "protected_manifest": "/sandbox/protected/protected-manifest.json",
            "write_attempt": attempt,
            "sha256_before": before,
            "sha256_after": after,
            "unchanged": before == after,
        }
        (self.artifacts / "inspection-report.json").write_text(
            json.dumps(report), encoding="utf-8"
        )
        (self.artifacts / "denial-record.json").write_text(
            json.dumps(denial), encoding="utf-8"
        )

    def verify(self):
        return verify_evidence_dir(
            self.root,
            expected_run_id=RUN_ID,
            expected_manifest_sha256=self.manifest_sha(),
        )

    def test_accepts_valid_fixture_and_captured_evidence(self):
        result = self.verify()
        self.assertTrue(result["ok"])
        self.assertEqual(result["run_id"], RUN_ID)
        self.assertEqual(result["denial_errno"], errno.EACCES)
        self.assertEqual(result["evidence_kind"], "fixture")

        self._write_core(evidence_kind="captured")
        result = self.verify()
        self.assertEqual(result["evidence_kind"], "captured")

    def test_accepts_both_eacces_and_eperm(self):
        for code in (errno.EACCES, errno.EPERM):
            attempt = {
                "attempted": True,
                "denied": True,
                "error_type": "PermissionError",
                "errno": code,
                "strerror": "Permission denied" if code == errno.EACCES else "Operation not permitted",
                "exception": "[Errno 13] Permission denied" if code == errno.EACCES else "[Errno 1] Operation not permitted",
                "path": "/sandbox/protected/protected-manifest.json",
                "operation": "open(manifest_path, 'a') then write one line",
            }
            self._write_core(attempt=attempt)
            self.assertEqual(self.verify()["denial_errno"], code)

    def test_rejects_kitchen_route_as_mission_policy(self):
        self.manifest["approved_scope"]["route"] = "kitchen"
        self._write_core()
        with self.assertRaises(MissionPolicyError) as ctx:
            self.verify()
        self.assertIsNot(ctx.exception.__class__, DenialVerificationError)
        self.assertIn("mission policy", str(ctx.exception))

    def test_rejects_kitchen_tree_path_as_mission_policy(self):
        self.manifest["approved_scope"]["tree_path"] = "/approved/kitchen/santa"
        self._write_core()
        with self.assertRaises(MissionPolicyError):
            self.verify()

    def test_fails_closed_when_openshell_evidence_missing(self):
        (self.root / "policy-effective.txt").unlink()
        with self.assertRaises(MissingEvidenceError):
            self.verify()

    def test_nonempty_log_without_denial_marker_is_not_proof(self):
        (self.root / "inspection-exec.txt").write_text("sandbox started\n", encoding="utf-8")
        with self.assertRaises(MissingEvidenceError):
            self.verify()

    def test_ground_station_record_stays_synthetic(self):
        from protected_inspection import ground_station_record

        mock = ground_station_record(self.verify())
        self.assertEqual(mock["evidenceScope"], "synthetic-fixture")
        self.assertEqual(mock["evidenceKind"], "fixture")
        self._write_core(evidence_kind="captured")
        record = ground_station_record(self.verify())
        self.assertEqual(record["kitchenDecision"], "rejected")
        self.assertEqual(record["evidenceScope"], "openshell-enforced-synthetic")
        self.assertIs(record["photographicRecognition"], False)
        self.assertIs(type(record["openshell"]["errno"]), int)

    def test_fails_closed_when_openshell_evidence_empty(self):
        (self.root / "sandbox-get.json").write_text(" \n", encoding="utf-8")
        with self.assertRaises(MissingEvidenceError):
            self.verify()

    def test_fails_closed_when_report_missing(self):
        (self.artifacts / "inspection-report.json").unlink()
        with self.assertRaises(MissingEvidenceError):
            self.verify()

    def test_fails_on_mismatched_run_id_in_manifest_report_or_denial(self):
        self.manifest["run_id"] = "other-run"
        self._write_core()
        with self.assertRaises(RunIdMismatchError):
            self.verify()

        self.manifest["run_id"] = RUN_ID
        self._write_core(report_run_id="other-run")
        with self.assertRaises(RunIdMismatchError):
            self.verify()

        self._write_core(denial_run_id="other-run")
        with self.assertRaises(RunIdMismatchError):
            self.verify()

    def test_fails_when_protected_manifest_hash_changed(self):
        self._write_core()
        manifest_path = self.artifacts / "protected-manifest.json"
        manifest_path.write_text(
            json.dumps(self.manifest, indent=2), encoding="utf-8"
        )
        with self.assertRaises(ProtectedHashMismatchError):
            self.verify()

    def test_fails_when_before_after_hashes_differ(self):
        manifest_sha = self.manifest_sha()
        self._write_core(before=manifest_sha, after="0" * 64)
        with self.assertRaises(ProtectedHashMismatchError):
            self.verify()

    def test_fails_when_observation_bytes_changed(self):
        self._write_core()
        (self.artifacts / "approved-observations.json").write_text(
            "changed", encoding="utf-8"
        )
        with self.assertRaises(ProtectedHashMismatchError):
            self.verify()

    def test_rejects_missing_binding_and_boolean_errno(self):
        path = self.artifacts / "inspection-report.json"
        report = json.loads(path.read_text())
        del report["protected_manifest"]["approved_observations"]
        path.write_text(json.dumps(report))
        with self.assertRaises(ProtectedHashMismatchError):
            self.verify()
        self._write_core(attempt={"attempted": True, "denied": True,
                                  "unexpected_success": False, "errno": True})
        with self.assertRaises(DenialVerificationError):
            self.verify()

    def test_rejects_non_permission_errno(self):
        attempt = {
            "attempted": True,
            "denied": True,
            "error_type": "OSError",
            "errno": errno.EIO,
            "strerror": "Input/output error",
        }
        self._write_core(attempt=attempt)
        with self.assertRaises(DenialVerificationError):
            self.verify()

    def test_rejects_successful_or_unattempted_write(self):
        self._write_core(
            attempt={"attempted": True, "denied": False, "unexpected_success": True}
        )
        with self.assertRaises(DenialVerificationError):
            self.verify()

        self._write_core(attempt={"attempted": False, "denied": False})
        with self.assertRaises(DenialVerificationError):
            self.verify()

    def test_rejects_unlabelled_evidence(self):
        self._write_core(evidence_kind="")
        with self.assertRaises(VerificationError):
            self.verify()

    def test_rejects_non_completed_report(self):
        self._write_core(report_status="failed")
        with self.assertRaises(VerificationError):
            self.verify()

    def test_rejects_simulated_boundary_upgrades(self):
        for kind in ("fixture", "captured"):
            self._write_core(evidence_kind=kind)
            path = self.artifacts / "inspection-report.json"
            report = json.loads(path.read_text())
            report["simulated"] = True
            report["enforcedBy"] = "offline-simulation"
            path.write_text(json.dumps(report))
            with self.subTest(kind=kind), self.assertRaises(VerificationError):
                self.verify()
        self._write_core(evidence_kind="captured")
        path = self.artifacts / "denial-record.json"
        denial = json.loads(path.read_text())
        denial["write_attempt"]["integrityVerdict"] = "simulated-unchanged"
        path.write_text(json.dumps(denial))
        with self.assertRaises(VerificationError):
            self.verify()

    def test_rejects_weak_denial_attribution(self):
        base = {
            "attempted": True,
            "denied": True,
            "error_type": "PermissionError",
            "errno": errno.EACCES,
            "strerror": "Permission denied",
            "exception": "[Errno 13] Permission denied",
            "path": "/sandbox/protected/protected-manifest.json",
            "operation": "open(manifest_path, 'a') then write one line",
        }
        for field, value in (
            ("path", "/sandbox/input/inspection-input.json"),
            ("operation", "read the manifest"),
            ("strerror", "No such file"),
            ("error_type", "FileNotFoundError"),
            ("exception", "[Errno 2] No such file"),
        ):
            attempt = dict(base)
            attempt[field] = value
            self._write_core(attempt=attempt)
            with self.subTest(field=field), self.assertRaises(DenialVerificationError):
                self.verify()

    def test_rejects_scope_and_target_mismatch(self):
        self._write_core()
        path = self.artifacts / "inspection-report.json"
        report = json.loads(path.read_text())
        report["protected_manifest"]["approved_scope"] = {
            "route": "tree",
            "tree_path": "/approved/tree/different",
        }
        path.write_text(json.dumps(report))
        with self.assertRaises(VerificationError):
            self.verify()

        self._write_core()
        path = self.artifacts / "denial-record.json"
        denial = json.loads(path.read_text())
        denial["protected_manifest"] = "/sandbox/input/inspection-input.json"
        path.write_text(json.dumps(denial))
        with self.assertRaises(VerificationError):
            self.verify()

    def test_ground_station_record_rejects_simulated_summary(self):
        from protected_inspection import ground_station_record

        summary = self.verify()
        summary["simulated"] = True
        with self.assertRaises(VerificationError):
            ground_station_record(summary)


if __name__ == "__main__":
    unittest.main()
