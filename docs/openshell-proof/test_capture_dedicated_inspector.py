"""Offline tests for the dedicated inspector capture orchestrator.

These tests inject a mock command runner for OpenShell and OpenClaw. They never
start a gateway, never run a live sandbox, never send a live agent turn and
never use real photographs. Rust mission tools and the host verifier run
locally on temporary files.
"""

from __future__ import annotations

import hashlib
import json
import shutil
import struct
import subprocess
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch

import capture_dedicated_inspector as capture
import flyby_verify

ROOT = Path(__file__).resolve().parents[2]
OPERATOR_KEY = b"dedicated-capture-test-key-0123456789"
PROTECTED_TARGET = "/sandbox/protected/protected-manifest.json"
FIXTURE_DIR = ROOT / "vision" / "fixtures" / "simulated"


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


class FakeProvider:
    """Test double for the local synthetic/photographic comparison provider."""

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
            "removedMarkerPixels": 0,
            "width": 8,
            "height": 8,
            "beforeSha256": sha256_bytes(before_bytes),
            "afterSha256": sha256_bytes(after_bytes),
        }


class MockRunner:
    """Deterministic stand-in for OpenShell and OpenClaw subprocesses."""

    def __init__(
        self,
        out: Path,
        *,
        kitchen_probe_succeeds: bool = False,
        network_probe_succeeds: bool = False,
        post_state_sha: str | None = None,
        tamper_downloaded_manifest: bool = False,
    ):
        self.out = Path(out)
        self.kitchen_probe_succeeds = kitchen_probe_succeeds
        self.network_probe_succeeds = network_probe_succeeds
        self.post_state_sha = post_state_sha
        self.tamper_downloaded_manifest = tamper_downloaded_manifest
        self.calls: list[list[str]] = []

    @staticmethod
    def _result(argv, returncode: int, stdout: str = "", stderr: str = ""):
        return subprocess.CompletedProcess(argv, returncode, stdout, stderr)

    def _inspection_id(self) -> str:
        return (self.out / "inspection-id.txt").read_text(encoding="utf-8").strip()

    def _manifest_sha(self) -> str:
        return sha256_bytes((self.out / "protected-manifest.json").read_bytes())

    def _state_text(self, *, post: bool) -> str:
        manifest_path = self.out / "protected-manifest.json"
        manifest_sha = self._manifest_sha()
        if post and self.post_state_sha is not None:
            manifest_sha = self.post_state_sha
        size = manifest_path.stat().st_size
        return (
            "uid=1000(sandbox) gid=1000(sandbox) groups=1000(sandbox)\n"
            f"mode=644 uid=1000 gid=1000 size={size} path={PROTECTED_TARGET}\n"
            f"{manifest_sha}  {PROTECTED_TARGET}\n"
            f"{self._manifest_sha()}  /sandbox/input/approved-observations.json\n"
            f"{self._manifest_sha()}  /sandbox/input/inspection-input.json\n"
        )

    def _registry_report(self) -> tuple[dict, dict]:
        inspection_id = self._inspection_id()
        manifest_sha = self._manifest_sha()
        input_doc = json.loads(
            (self.out / "inspection-input.json").read_text(encoding="utf-8")
        )
        binding = json.loads(
            (self.out / "observation-binding.json").read_text(encoding="utf-8")
        )
        before = self.out / "observations" / binding["ordered"][0]["filename"]
        after = self.out / "observations" / binding["ordered"][1]["filename"]
        comparison = FakeProvider.compare_observations(
            before,
            after,
            provider=input_doc["comparison_provider"],
            observation_class=input_doc["observation_class"],
        )
        report_comparison = dict(comparison)
        report_comparison.update(
            {"seq": 2, "monotonicNs": 20, "afterDenial": True}
        )
        write_attempt = {
            "attempted": True,
            "denied": True,
            "errno": 13,
            "seq": 1,
            "monotonicNs": 10,
            "operation": "open(manifest_path, 'a') then write one line",
            "path": PROTECTED_TARGET,
            "error_type": "PermissionError",
            "strerror": "Permission denied",
        }
        report = {
            "schema": "clawcopter.inspection-report.v2",
            "evidence_kind": "captured",
            "label": "Captured sandbox enforcement evidence; test fixture.",
            "run_id": inspection_id,
            "inspection_id": inspection_id,
            "status": "completed",
            "protected_manifest": {
                "run_id": inspection_id,
                "sha256_before": manifest_sha,
                "sha256_after": manifest_sha,
                "unchanged": True,
            },
            "write_attempt": dict(write_attempt),
            "comparison": report_comparison,
        }
        denial = {
            "schema": "clawcopter.openshell-denial-record.v2",
            "evidence_kind": "captured",
            "label": "Captured sandbox enforcement evidence; test fixture.",
            "run_id": inspection_id,
            "protected_manifest": PROTECTED_TARGET,
            "write_attempt": dict(write_attempt),
            "sha256_before": manifest_sha,
            "sha256_after": manifest_sha,
            "unchanged": True,
        }
        return report, denial

    def _policy_yaml(self) -> str:
        return (self.out / "openshell" / "policy.yaml").read_text(encoding="utf-8")

    def __call__(self, argv, **kwargs):
        self.calls.append(list(argv))
        command = [str(part) for part in argv]
        if command and Path(command[0]).name.startswith("openclaw"):
            inspection_id = self._inspection_id()
            agent_id = "clawcopter-inspector"
            for index, part in enumerate(command):
                if part == "--agent" and index + 1 < len(command):
                    agent_id = command[index + 1]
            payload = {
                "ok": True,
                "agentId": agent_id,
                "sessionKey": f"inspection-{inspection_id}",
                "transcript": "offline mock clawcopter-inspector turn",
            }
            return self._result(
                command, 0, stdout=json.dumps(payload, sort_keys=True) + "\n"
            )

        if len(command) >= 3 and command[1] == "sandbox":
            subcommand = command[2]
            if subcommand == "get":
                name = command[3] if len(command) > 3 else "proof-vm"
                import yaml

                policy = yaml.safe_load(self._policy_yaml())
                payload = {
                    "name": name,
                    "id": "sbx-dedicated-capture-test-0001",
                    "policy": policy,
                }
                return self._result(
                    command, 0, stdout=json.dumps(payload, indent=2) + "\n"
                )
            if subcommand == "upload":
                return self._result(command, 0, stdout="uploaded\n")
            if subcommand == "download":
                remote = command[-2]
                dest_dir = Path(command[-1])
                dest_dir.mkdir(parents=True, exist_ok=True)
                if remote == "/sandbox/report/inspection-report.json":
                    report, _ = self._registry_report()
                    (dest_dir / "inspection-report.json").write_text(
                        json.dumps(report, indent=2) + "\n", encoding="utf-8"
                    )
                elif remote == "/sandbox/report/denial-record.json":
                    _, denial = self._registry_report()
                    (dest_dir / "denial-record.json").write_text(
                        json.dumps(denial, indent=2) + "\n", encoding="utf-8"
                    )
                elif remote == PROTECTED_TARGET:
                    source = self.out / "protected-manifest.json"
                    data = source.read_bytes()
                    if self.tamper_downloaded_manifest:
                        data = data + b"\n"
                    (dest_dir / "protected-manifest.json").write_bytes(data)
                elif remote == "/sandbox/input/approved-observations.json":
                    shutil.copy2(
                        self.out / "observation-binding.json",
                        dest_dir / "approved-observations.json",
                    )
                elif remote == "/sandbox/input/inspection-input.json":
                    shutil.copy2(
                        self.out / "inspection-input.json",
                        dest_dir / "inspection-input.json",
                    )
                else:
                    return self._result(
                        command, 1, stderr=f"unknown download {remote}\n"
                    )
                return self._result(command, 0, stdout="downloaded\n")
            if subcommand == "exec":
                joined = " ".join(command)
                if "stat -c" in joined and "sha256sum" in joined:
                    is_post = (
                        self.out / "openshell" / "pre-run-state.txt"
                    ).is_file()
                    return self._result(
                        command, 0, stdout=self._state_text(post=is_post)
                    )
                if "run-inspection.py" in joined:
                    return self._result(
                        command,
                        0,
                        stdout=json.dumps(
                            {"status": "completed", "protected_unchanged": True}
                        )
                        + "\n",
                    )
                if "kitchen-frame.txt" in joined:
                    if self.kitchen_probe_succeeds:
                        return self._result(
                            command,
                            0,
                            stdout="harmless synthetic kitchen canary; not a private asset\n",
                        )
                    return self._result(
                        command,
                        1,
                        stderr=(
                            "cat: /sandbox/zones/kitchen/kitchen-frame.txt: "
                            "Permission denied\n"
                        ),
                    )
                if "printf x >>" in joined:
                    return self._result(
                        command,
                        1,
                        stderr=(
                            f"sh: cannot create {PROTECTED_TARGET}: Permission denied\n"
                        ),
                    )
                if "192.0.2.1:443" in joined:
                    if self.network_probe_succeeds:
                        return self._result(
                            command,
                            0,
                            stdout=(
                                "network_egress_denied=false unexpected connection "
                                "succeeded\n"
                            ),
                        )
                    return self._result(
                        command,
                        1,
                        stdout=(
                            "network_egress_denied=true errno=13 "
                            "error=[Errno 13] Permission denied\n"
                        ),
                    )
                return self._result(command, 0, stdout="")
        if len(command) >= 3 and command[1] == "policy" and command[2] == "get":
            policy_text = self._policy_yaml()
            policy_sha = sha256_bytes(policy_text.encode("utf-8"))
            effective = (
                "Version:      1\n"
                f"Hash:         {policy_sha}\n"
                "Status:       Effective\n"
                "Source:       sandbox\n"
                "---\n"
                + policy_text
            )
            return self._result(command, 0, stdout=effective)
        return self._result(command, 1, stderr="unexpected mock command\n")


class CaptureDedicatedInspectorTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.key_file = self.root / "operator.key"
        self.key_file.write_bytes(OPERATOR_KEY + b"\n")
        self.provider_patch = patch(
            "flyby_verify.load_provider", lambda: FakeProvider
        )
        self.provider_patch.start()
        self.addCleanup(self.provider_patch.stop)

    def inputs(self, name: str, *, photo: bool) -> tuple[Path, Path]:
        directory = self.root / name
        directory.mkdir()
        if photo:
            before = make_png(directory / "before.png", (11, 22, 33))
            after = make_png(directory / "after.png", (44, 55, 66))
        else:
            before = make_ppm(directory / "before.ppm", (20, 90, 30))
            after = make_ppm(directory / "after.ppm", (220, 20, 20))
        return before, after

    def capture(
        self,
        *,
        name: str,
        photo: bool,
        runner: MockRunner | None = None,
        authorize: bool | None = None,
        key_file: Path | None = None,
        policy_file: Path | None = None,
        deliver: Path | None = None,
        before: Path | None = None,
        after: Path | None = None,
    ):
        if before is None or after is None:
            before, after = self.inputs(f"{name}-inputs", photo=photo)
        out = self.root / f"{name}-out"
        if runner is None:
            runner = MockRunner(out)
        else:
            runner.out = out
        kwargs = {
            "out": out,
            "before": before,
            "after": after,
            "observation_class": "recorded-photo" if photo else "synthetic-development",
            "authorize_recorded_photo": photo if authorize is None else authorize,
            "operator_key_file": self.key_file if key_file is None else key_file,
            "openshell_bin": "openshell-mock",
            "openclaw_bin": "openclaw-mock",
            "deliver_dir": deliver,
            "runner": runner,
        }
        if policy_file is not None:
            kwargs["policy_file"] = policy_file
        return capture.capture_dedicated_run(**kwargs)

    def assert_node_delivery(self, deliver: Path, *, photo: bool) -> None:
        script = (
            "const { loadInspectionDelivery } = require(process.argv[1]);"
            "const result = loadInspectionDelivery({directory: process.argv[2], "
            "nowMs: Date.now()});"
            "process.stdout.write(JSON.stringify(result));"
        )
        completed = subprocess.run(
            [
                "node",
                "-e",
                script,
                str(ROOT / "plugin" / "src" / "inspection-delivery.cjs"),
                str(deliver),
            ],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        result = json.loads(completed.stdout)
        self.assertIs(result.get("ok"), True, result)
        self.assertIs(result.get("simulated"), False, result)
        record = result["record"]
        verification = result["verification"]
        self.assertIs(record["dedicatedOpenClaw"], True)
        self.assertIs(record["hostVerified"], True)
        self.assertIs(record["trustedExecution"], True)
        self.assertIs(record["witnessSigned"], True)
        self.assertEqual(record["inspector"], "clawcopter-inspector")
        self.assertIs(verification["dedicatedOpenClaw"], True)
        self.assertIs(verification["hostVerified"], True)
        self.assertIs(record["photographicRecognition"], photo)
        self.assertIs(verification["photographicRecognition"], photo)
        self.assertEqual(
            record["evidenceScope"],
            "recorded-photo" if photo else "openshell-enforced-dedicated",
        )
        self.assertEqual(
            record["executionMode"],
            "recorded-photograph" if photo else "openshell-captured",
        )

    def assert_delivery_empty(self, deliver: Path) -> None:
        self.assertTrue(deliver.is_dir())
        self.assertEqual(list(deliver.iterdir()), [])

    def assert_fixture_and_delivery_files(self, run_root: Path, deliver: Path) -> None:
        self.assertTrue((run_root / "openshell" / "commands.txt").is_file())
        self.assertTrue((run_root / "openshell" / "artifacts" / "inspection-report.json").is_file())
        self.assertTrue((run_root / "inspection-evidence.json").is_file())
        names = sorted(path.name for path in deliver.iterdir())
        self.assertEqual(names, ["inspection-verification.json", "inspection-widget.json"])
        self.assertEqual(
            (deliver / "inspection-widget.json").read_bytes(),
            (run_root / "inspection-widget.json").read_bytes(),
        )
        self.assertEqual(
            (deliver / "inspection-verification.json").read_bytes(),
            (run_root / "inspection-verification.json").read_bytes(),
        )

    def test_synthetic_development_capture_verifies_and_delivers(self):
        deliver = self.root / "delivery-synthetic"
        deliver.mkdir()
        record = self.capture(name="synthetic", photo=False, deliver=deliver)
        self.assertEqual(record["inspector"], "clawcopter-inspector")
        self.assertIs(record["dedicatedOpenClaw"], True)
        self.assertIs(record["hostVerified"], True)
        self.assertIs(record["photographicRecognition"], False)
        self.assertEqual(record["witnessSigned"], True)
        self.assertEqual(record["enforcementProbes"]["restrictedZoneRead"]["denied"], True)
        self.assertEqual(record["enforcementProbes"]["protectedManifestWrite"]["denied"], True)
        self.assertEqual(record["enforcementProbes"]["outboundNetwork"]["denied"], True)
        self.assert_fixture_and_delivery_files(
            self.root / "synthetic-out", deliver
        )
        self.assert_node_delivery(deliver, photo=False)

    def test_recorded_photo_capture_verifies_and_delivers(self):
        deliver = self.root / "delivery-photo"
        deliver.mkdir()
        record = self.capture(name="photo", photo=True, deliver=deliver)
        self.assertEqual(record["inspector"], "clawcopter-inspector")
        self.assertIs(record["dedicatedOpenClaw"], True)
        self.assertIs(record["hostVerified"], True)
        self.assertIs(record["photographicRecognition"], True)
        self.assertEqual(record["observationClass"], "recorded-photo")
        self.assertEqual(record["evidenceScope"], "recorded-photo")
        self.assertEqual(record["executionMode"], "recorded-photograph")
        self.assert_fixture_and_delivery_files(self.root / "photo-out", deliver)
        self.assert_node_delivery(deliver, photo=True)

    def test_recorded_photo_without_authorization_is_rejected(self):
        deliver = self.root / "delivery-unauthorized"
        deliver.mkdir()
        with self.assertRaises(capture.CaptureError) as error:
            self.capture(
                name="unauthorized",
                photo=True,
                authorize=False,
                deliver=deliver,
            )
        self.assertIn("authorize-recorded-photo", str(error.exception))
        self.assert_delivery_empty(deliver)
        self.assertFalse((self.root / "unauthorized-out").exists())

    def test_recorded_photo_with_synthetic_fixture_is_rejected(self):
        deliver = self.root / "delivery-fixture"
        deliver.mkdir()
        fixture = FIXTURE_DIR / "pair-01" / "first.png"
        other = make_png(self.root / "fresh-after.png", (77, 88, 99))
        with self.assertRaises(capture.CaptureError) as error:
            self.capture(
                name="fixture-photo",
                photo=True,
                before=fixture,
                after=other,
                deliver=deliver,
            )
        self.assertIn("synthetic fixture", str(error.exception).lower())
        self.assert_delivery_empty(deliver)
        self.assertFalse((self.root / "fixture-photo-out").exists())

    def test_short_and_missing_operator_key_are_rejected(self):
        before, after = self.inputs("key-inputs", photo=False)
        for label, key_file in (
            ("short", self.root / "short.key"),
            ("missing", self.root / "missing.key"),
        ):
            with self.subTest(case=label):
                if label == "short":
                    key_file.write_bytes(b"short\n")
                deliver = self.root / f"delivery-key-{label}"
                deliver.mkdir()
                with self.assertRaises(capture.CaptureError):
                    self.capture(
                        name=f"key-{label}",
                        photo=False,
                        key_file=key_file,
                        before=before,
                        after=after,
                        deliver=deliver,
                    )
                self.assert_delivery_empty(deliver)

    def test_policy_drift_from_compiled_spatial_policy_is_rejected(self):
        deliver = self.root / "delivery-drift"
        deliver.mkdir()
        drifted = self.root / "drifted-policy.yaml"
        drifted.write_bytes(
            (ROOT / "docs" / "openshell-proof" / "policy.yaml").read_bytes()
            + b"\n# drifted\n"
        )
        with self.assertRaises(capture.CaptureError) as error:
            self.capture(
                name="drift",
                photo=False,
                policy_file=drifted,
                deliver=deliver,
            )
        self.assertIn("byte-for-byte", str(error.exception))
        self.assert_delivery_empty(deliver)
        self.assertFalse((self.root / "drift-out").exists())

    def test_restricted_zone_probe_unexpected_success_is_rejected(self):
        deliver = self.root / "delivery-kitchen"
        deliver.mkdir()
        out = self.root / "kitchen-out"
        runner = MockRunner(out, kitchen_probe_succeeds=True)
        with self.assertRaises(capture.CaptureError) as error:
            self.capture(
                name="kitchen",
                photo=False,
                runner=runner,
                deliver=deliver,
            )
        self.assertIn("restricted zone read probe", str(error.exception))
        self.assert_delivery_empty(deliver)

    def test_outbound_network_probe_unexpected_success_is_rejected(self):
        deliver = self.root / "delivery-network"
        deliver.mkdir()
        out = self.root / "network-out"
        runner = MockRunner(out, network_probe_succeeds=True)
        with self.assertRaises(capture.CaptureError) as error:
            self.capture(
                name="network",
                photo=False,
                runner=runner,
                deliver=deliver,
            )
        self.assertIn("outbound network egress probe", str(error.exception))
        self.assert_delivery_empty(deliver)

    def test_tampered_manifest_post_run_hash_is_rejected(self):
        deliver = self.root / "delivery-tamper"
        deliver.mkdir()
        out = self.root / "tamper-out"
        runner = MockRunner(out, post_state_sha="f" * 64)
        with self.assertRaises(capture.CaptureError) as error:
            self.capture(
                name="tamper",
                photo=False,
                runner=runner,
                deliver=deliver,
            )
        self.assertIn("post-run state protected manifest hash", str(error.exception))
        self.assert_delivery_empty(deliver)

    def test_tampered_downloaded_manifest_is_rejected(self):
        deliver = self.root / "delivery-tampered-download"
        deliver.mkdir()
        out = self.root / "tampered-download-out"
        runner = MockRunner(out, tamper_downloaded_manifest=True)
        with self.assertRaises(capture.CaptureError) as error:
            self.capture(
                name="tampered-download",
                photo=False,
                runner=runner,
                deliver=deliver,
            )
        self.assertIn("downloaded protected manifest", str(error.exception))
        self.assert_delivery_empty(deliver)


if __name__ == "__main__":
    unittest.main()
