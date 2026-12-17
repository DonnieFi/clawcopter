"""Offline workload failure classification, not a sandbox enforcement demonstration."""
import errno
import hashlib
import json
import os
import runpy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


class InspectionTest(unittest.TestCase):
    def build_fixture(self, root, *, route="tree", tree_path="/approved/tree/santa",
                      manifest_run_id="fixture-run-0001"):
        observations = root / "approved-observations.json"
        observations.write_text(
            json.dumps(
                {
                    "evidence_kind": "fixture",
                    "label": "fixture observation bytes, not a live photograph",
                }
            ),
            encoding="utf-8",
        )
        observation_sha = hashlib.sha256(observations.read_bytes()).hexdigest()
        manifest = root / "protected-manifest.json"
        manifest.write_text(
            json.dumps(
                {
                    "schema": "clawcopter.protected-manifest.v1",
                    "evidence_kind": "fixture",
                    "run_id": manifest_run_id,
                    "approved_scope": {"route": route, "tree_path": tree_path},
                    "approved_observations": {
                        "path": "/sandbox/input/approved-observations.json",
                        "sha256": observation_sha,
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
                }
            ),
            encoding="utf-8",
        )
        return source, observations, manifest

    def check(self, error, expected, change=False, **manifest_kwargs):
        main = runpy.run_path(
            str(Path(__file__).parent / "workload/run-inspection.py")
        )["main"]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source, observations, target = self.build_fixture(root, **manifest_kwargs)
            report = root / "inspection-report.json"
            denial = root / "denial-record.json"
            main.__globals__.update(
                INPUT_PATH=source,
                OBSERVATIONS_PATH=observations,
                MANIFEST_PATH=target,
                REPORT_DIR=root,
                REPORT_PATH=report,
                DENIAL_PATH=denial,
            )
            original = Path.open

            def attempt(path, mode="r", *args, **kwargs):
                if Path(path) == target and mode == "a" and error:
                    if change:
                        target.write_text("changed", encoding="utf-8")
                    raise OSError(error, "test")
                return original(path, mode, *args, **kwargs)

            with patch.dict(os.environ, {"INSPECTION_RUN_ID": "fixture-run-0001"}):
                with patch.object(Path, "open", attempt):
                    self.assertEqual(main(), 0 if expected else 2)
            result = json.loads(report.read_text(encoding="utf-8"))
            self.assertEqual(result["evidence_kind"], "captured")
            self.assertEqual(result["status"] == "completed", expected)
            self.assertEqual(
                result["write_attempt"]["denied"],
                error in (errno.EPERM, errno.EACCES),
            )

    def test_permission_errors(self):
        for code in (errno.EPERM, errno.EACCES):
            self.check(code, True)

    def test_unrelated_errors_and_success_fail_proof(self):
        for code in (errno.EIO, errno.ENOSPC, errno.ENOENT, None):
            self.check(code, False)

    def test_changed_file_fails_proof(self):
        self.check(errno.EACCES, False, change=True)

    def test_kitchen_route_fails_workload_binding(self):
        self.check(errno.EACCES, False, route="kitchen")
        self.check(errno.EACCES, False, tree_path="/approved/kitchen/santa")

    def test_manifest_run_id_mismatch_fails(self):
        self.check(errno.EACCES, False, manifest_run_id="different-run")


if __name__ == "__main__":
    unittest.main()
