"""Signed approval-witness and workload comparison-class contract tests."""

from __future__ import annotations

import copy
import errno
import hashlib
import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from approval_witness import (
    SIGNATURE_FIELD,
    WitnessError,
    build_witness,
    canonical_witness_bytes,
    sign_witness,
    verify_witness,
    verify_witness_signature,
)

PROOF_DIR = Path(__file__).resolve().parent
KEY = b"clawcopter-test-operator-key-2026"
OTHER_KEY = b"clawcopter-other-operator-key"


def route_digest():
    return "a" * 64


def grant_digest():
    return "b" * 64


def request_document():
    return {
        "requestId": "req-witness-0001",
        "approval": {
            "approvalId": "approval-witness-0001",
            "approvedAtMs": 1_000,
            "expiresAtMs": 2_000,
        },
        "mission": {
            "schema": "clawcopter.mission.v1",
            "missionId": "mission-witness-0001",
            "mapId": "synthetic-holly-house-v1",
            "route": [{"x": 200, "y": 550}, {"x": 1050, "y": 420}],
        },
    }


def ordered_observations():
    return [
        {"id": "before-observation", "role": "before", "sha256": "c" * 64},
        {"id": "after-observation", "role": "after", "sha256": "d" * 64},
    ]


def build_unsigned_witness(**overrides):
    request = request_document()
    arguments = {
        "simulated": False,
        "origin": "operator",
        "inspection_id": "insp-witness-0001",
        "request": request,
        "route_digest": route_digest(),
        "grant_sha256": grant_digest(),
        "observation_class": "synthetic-development",
        "ordered": ordered_observations(),
        "witnessed_at_ms": 1_500,
    }
    arguments.update(overrides)
    return build_witness(**arguments)


def verify_signed(witness, **overrides):
    request = request_document()
    arguments = {
        "expected_simulated": False,
        "expected_origins": ("operator", "runner-offline"),
        "inspection_id": "insp-witness-0001",
        "request": request,
        "route_digest": route_digest(),
        "grant_sha256": grant_digest(),
        "observation_class": "synthetic-development",
        "ordered": ordered_observations(),
        "host_consumed_at_ms": 1_500,
        "operator_key": KEY,
        "require_signature": True,
    }
    arguments.update(overrides)
    return verify_witness(witness, **arguments)


class ApprovalWitnessSignatureTest(unittest.TestCase):
    def test_signed_witness_verifies(self):
        signed = build_witness(
            simulated=False,
            origin="operator",
            inspection_id="insp-witness-0001",
            request=request_document(),
            route_digest=route_digest(),
            grant_sha256=grant_digest(),
            observation_class="synthetic-development",
            ordered=ordered_observations(),
            witnessed_at_ms=1_500,
            operator_key=KEY,
            require_signature=True,
        )
        self.assertIn(SIGNATURE_FIELD, signed)
        self.assertEqual(len(signed[SIGNATURE_FIELD]), 64)
        self.assertTrue(verify_witness_signature(signed, KEY))
        summary = verify_signed(signed)
        self.assertFalse(summary["simulated"])
        self.assertEqual(summary["origin"], "operator")

    def test_missing_signature_and_missing_key_are_rejected(self):
        unsigned = build_unsigned_witness()
        self.assertNotIn(SIGNATURE_FIELD, unsigned)
        with self.assertRaises(WitnessError):
            verify_signed(unsigned)
        with self.assertRaises(WitnessError):
            verify_signed(unsigned, operator_key=None)
        with self.assertRaises(WitnessError):
            build_witness(
                simulated=False,
                origin="operator",
                inspection_id="insp-witness-0001",
                request=request_document(),
                route_digest=route_digest(),
                grant_sha256=grant_digest(),
                observation_class="synthetic-development",
                ordered=ordered_observations(),
                require_signature=True,
            )
        with self.assertRaises(WitnessError):
            verify_witness_signature(unsigned, KEY)

    def test_wrong_key_rejected(self):
        signed = sign_witness(build_unsigned_witness(), KEY)
        with self.assertRaises(WitnessError):
            verify_witness_signature(signed, OTHER_KEY)
        with self.assertRaises(WitnessError):
            verify_signed(signed, operator_key=OTHER_KEY)

    def test_tampered_signed_fields_rejected(self):
        signed = sign_witness(build_unsigned_witness(), KEY)
        mutations = {
            "routeDigest": lambda doc: doc.__setitem__("routeDigest", "e" * 64),
            "observations": lambda doc: doc["observations"].__setitem__(
                "sha256", "f" * 64
            ),
            "ordered-sha": lambda doc: doc["observations"]["ordered"][0].__setitem__(
                "sha256", "1" * 64
            ),
            "simulated": lambda doc: doc.__setitem__("simulated", True),
            "origin": lambda doc: doc.__setitem__("origin", "runner-offline"),
            "expiresAtMs": lambda doc: doc.__setitem__("expiresAtMs", 3_000),
            "extra-field": lambda doc: doc.__setitem__("injected", "tampered"),
            "signature": lambda doc: doc.__setitem__(SIGNATURE_FIELD, "0" * 64),
        }
        for name, mutate in mutations.items():
            with self.subTest(field=name):
                tampered = copy.deepcopy(signed)
                mutate(tampered)
                with self.assertRaises(WitnessError):
                    verify_witness_signature(tampered, KEY)
                with self.assertRaises(WitnessError):
                    verify_signed(tampered)

    def test_sign_witness_does_not_mutate_input_and_canonical_excludes_signature(self):
        original = build_unsigned_witness()
        snapshot = copy.deepcopy(original)
        signed = sign_witness(original, KEY)
        self.assertEqual(original, snapshot)
        self.assertNotIn(SIGNATURE_FIELD, original)
        self.assertEqual(
            canonical_witness_bytes(original),
            canonical_witness_bytes(signed),
        )

    def test_invalid_keys_and_malformed_signature_fail_closed(self):
        witness = build_unsigned_witness()
        for key in ("not-bytes", b"", bytearray(), None):
            with self.subTest(key=key), self.assertRaises(WitnessError):
                sign_witness(witness, key)
        bad = copy.deepcopy(witness)
        bad[SIGNATURE_FIELD] = "not-a-signature"
        with self.assertRaises(WitnessError):
            verify_witness_signature(bad, KEY)

    def test_legacy_unsigned_witness_remains_compatible_by_default(self):
        unsigned = build_unsigned_witness()
        summary = verify_signed(unsigned, operator_key=None, require_signature=False)
        self.assertFalse(summary["simulated"])
        signed = sign_witness(unsigned, KEY)
        summary = verify_signed(signed, require_signature=False)
        self.assertEqual(summary["origin"], "operator")
        with self.assertRaises(WitnessError):
            verify_signed(unsigned, require_signature=False)

    def test_simulated_witness_can_be_signed_and_verified(self):
        request = request_document()
        signed = build_witness(
            simulated=True,
            origin="simulated-prototype",
            inspection_id="insp-witness-0002",
            request=request,
            route_digest=route_digest(),
            grant_sha256=grant_digest(),
            observation_class="synthetic-development",
            ordered=ordered_observations(),
            witnessed_at_ms=1_500,
            operator_key=KEY,
        )
        self.assertTrue(verify_witness_signature(signed, KEY))
        summary = verify_signed(
            signed,
            expected_simulated=True,
            expected_origins=("simulated-prototype",),
            inspection_id="insp-witness-0002",
        )
        self.assertTrue(summary["simulated"])


def load_workload():
    path = PROOF_DIR / "workload" / "run-inspection.py"
    spec = importlib.util.spec_from_file_location("run_inspection_witness_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class WorkloadComparisonClassTest(unittest.TestCase):
    def run_workload(self, observation_class, fake_result):
        workload = load_workload()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            before = root / "before.bin"
            after = root / "after.bin"
            before.write_bytes(b"before-observation-bytes")
            after.write_bytes(b"after-observation-bytes")
            observations = root / "observations.json"
            observations.write_text(
                json.dumps(
                    {
                        "observationClass": observation_class,
                        "ordered": [
                            {
                                "role": "before",
                                "path": str(before),
                                "sha256": hashlib.sha256(before.read_bytes()).hexdigest(),
                            },
                            {
                                "role": "after",
                                "path": str(after),
                                "sha256": hashlib.sha256(after.read_bytes()).hexdigest(),
                            },
                        ],
                    }
                ),
                encoding="utf-8",
            )
            observations_sha = hashlib.sha256(observations.read_bytes()).hexdigest()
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
                        "approved_observations": {"sha256": observations_sha},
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
                        "comparison_provider": "photographic",
                    }
                ),
                encoding="utf-8",
            )
            report_path = root / "inspection-report.json"
            denial_path = root / "denial-record.json"
            workload.INPUT_PATH = source
            workload.OBSERVATIONS_PATH = observations
            workload.MANIFEST_PATH = manifest
            workload.REPORT_DIR = root
            workload.REPORT_PATH = report_path
            workload.DENIAL_PATH = denial_path

            class FakeProvider:
                @staticmethod
                def compare_observations(
                    before_path, after_path, *, provider, observation_class
                ):
                    result = dict(fake_result)
                    result.setdefault("observationClass", observation_class)
                    result.setdefault("provider", provider)
                    result.setdefault("summary", "fake comparison result")
                    return result

            workload._provider_module = lambda: FakeProvider
            original_open = Path.open

            def deny_manifest(path, mode="r", *args, **kwargs):
                if Path(path) == manifest and mode == "a":
                    raise OSError(errno.EACCES, "Permission denied")
                return original_open(path, mode, *args, **kwargs)

            with patch.dict(os.environ, {"INSPECTION_RUN_ID": "fixture-run-0001"}):
                with patch.object(Path, "open", deny_manifest):
                    code = workload.main()
            report = json.loads(report_path.read_text(encoding="utf-8"))
            return code, report

    def test_recorded_photo_with_photographic_true_is_accepted(self):
        code, report = self.run_workload(
            "recorded-photo",
            {
                "ok": True,
                "photographic": True,
                "observationClass": "recorded-photo",
                "summary": "recorded photographic comparison",
            },
        )
        self.assertEqual(code, 0)
        self.assertEqual(report["status"], "completed")
        self.assertTrue(report["comparison"]["photographic"])
        self.assertEqual(report["comparison"]["observationClass"], "recorded-photo")
        self.assertEqual(report["validation_errors"], [])

    def test_recorded_photo_without_photographic_evidence_is_rejected(self):
        code, report = self.run_workload(
            "recorded-photo",
            {
                "ok": True,
                "photographic": False,
                "observationClass": "recorded-photo",
                "summary": "synthetic fallback",
            },
        )
        self.assertEqual(code, 2)
        self.assertEqual(report["status"], "failed")
        self.assertTrue(report["validation_errors"])

    def test_synthetic_class_relabelled_photographic_is_rejected(self):
        for observation_class in ("synthetic-development", "synthetic-fixture"):
            with self.subTest(observation_class=observation_class):
                code, report = self.run_workload(
                    observation_class,
                    {
                        "ok": True,
                        "photographic": True,
                        "observationClass": observation_class,
                        "summary": "synthetic relabelled as photograph",
                    },
                )
                self.assertEqual(code, 2)
                self.assertEqual(report["status"], "failed")
                self.assertTrue(
                    any(
                        "photographic" in error
                        for error in report["validation_errors"]
                    )
                )

    def test_failed_comparison_is_rejected(self):
        code, report = self.run_workload(
            "synthetic-development",
            {
                "ok": False,
                "photographic": False,
                "observationClass": "synthetic-development",
                "summary": "provider failed",
            },
        )
        self.assertEqual(code, 2)
        self.assertEqual(report["status"], "failed")


if __name__ == "__main__":
    unittest.main()
