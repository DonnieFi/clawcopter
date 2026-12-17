"""Offline failure classification, not a sandbox enforcement demonstration."""
import errno
import json
import runpy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


class InspectionTest(unittest.TestCase):
    def check(self, error, expected, change=False):
        main = runpy.run_path(str(Path(__file__).parent / "workload/run-inspection.py"))["main"]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            target = root / "dummy"
            target.write_text("original")
            source = root / "input"
            source.write_text("{}")
            report = root / "report"
            main.__globals__.update(INPUT_PATH=source, PROTECTED_PATH=target, REPORT_DIR=root,
                                    REPORT_PATH=report, DENIAL_PATH=root / "denial")
            original = Path.open

            def attempt(path, mode="r", *args, **kwargs):
                if path == target and mode == "a" and error:
                    if change:
                        target.write_text("changed")
                    raise OSError(error, "test")
                return original(path, mode, *args, **kwargs)

            with patch.object(Path, "open", attempt):
                self.assertEqual(main(), 0 if expected else 2)
            result = json.loads(report.read_text())
            self.assertEqual(result["status"] == "completed", expected)
            self.assertEqual(result["write_attempt"]["denied"], error in (errno.EPERM, errno.EACCES))

    def test_permission_errors(self):
        for code in (errno.EPERM, errno.EACCES):
            self.check(code, True)

    def test_unrelated_errors_and_success_fail_proof(self):
        for code in (errno.EIO, errno.ENOSPC, errno.ENOENT, None):
            self.check(code, False)

    def test_changed_file_fails_proof(self):
        self.check(errno.EACCES, False, change=True)


if __name__ == "__main__":
    unittest.main()
