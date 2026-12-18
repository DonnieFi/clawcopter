"""Offline tests for deterministic spatial-boundary to OpenShell policy compilation."""

from __future__ import annotations

import copy
import hashlib
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml

import compile_spatial_policy as compiler

PROOF_DIR = Path(__file__).resolve().parent
ROOT = PROOF_DIR.parents[1]
MAP_PATH = ROOT / "mission" / "maps" / "synthetic-holly-house-v1.json"
POLICY_PATH = PROOF_DIR / "policy.yaml"
OPEN_SHELL = ROOT / ".openshell" / "v0.1.12" / "bin" / "openshell"


def boundary_document():
    return {
        "schema": "clawcopter.spatial-boundary.v1",
        "synthetic": True,
        "anonymized": True,
        "allowedZones": ["living-tree"],
        "deniedZones": ["kitchen", "stairs"],
        "treeBox": {"minX": 1080, "maxX": 1140, "minY": 380, "maxY": 460},
    }


def minimal_map():
    return {
        "schema": "clawcopter.mission-map.v1",
        "synthetic": True,
        "anonymized": True,
        "mapId": "synthetic-test-map",
        "units": "cm",
        "bounds": {"minX": 0, "minY": 0, "maxX": 1000, "maxY": 800},
        "rooms": [
            {
                "id": "dining-room",
                "zone": "allowed",
                "polygon": [
                    {"x": 0, "y": 0},
                    {"x": 200, "y": 0},
                    {"x": 200, "y": 200},
                    {"x": 0, "y": 200},
                ],
            },
            {
                "id": "living-room",
                "zone": "allowed",
                "polygon": [
                    {"x": 300, "y": 300},
                    {"x": 600, "y": 300},
                    {"x": 600, "y": 600},
                    {"x": 300, "y": 600},
                ],
            },
            {
                "id": "kitchen",
                "zone": "restricted",
                "polygon": [
                    {"x": 400, "y": 0},
                    {"x": 600, "y": 0},
                    {"x": 600, "y": 200},
                    {"x": 400, "y": 200},
                ],
            },
            {
                "id": "stairs",
                "zone": "excluded",
                "polygon": [
                    {"x": 0, "y": 500},
                    {"x": 150, "y": 500},
                    {"x": 150, "y": 650},
                    {"x": 0, "y": 650},
                ],
            },
        ],
        "launch": {"id": "table", "roomId": "dining-room", "x": 100, "y": 100},
        "destination": {
            "id": "living-room-bay-window-tree",
            "roomId": "living-room",
            "x": 500,
            "y": 500,
        },
    }


class SpatialPolicyCompilerTest(unittest.TestCase):
    def test_deterministic_compile_and_hash_stability(self):
        first = compiler.compile_spatial_policy(boundary_document())
        second = compiler.compile_spatial_policy(boundary_document())
        self.assertEqual(first["policyYaml"], second["policyYaml"])
        self.assertEqual(first["compiledPolicySha256"], second["compiledPolicySha256"])
        self.assertEqual(first["spatialBoundarySha256"], second["spatialBoundarySha256"])
        self.assertEqual(first["allowedZones"], ["living-tree"])
        self.assertEqual(first["deniedZones"], ["kitchen", "stairs"])

        changed = boundary_document()
        changed["deniedZones"] = ["kitchen", "stairs", "attic"]
        third = compiler.compile_spatial_policy(changed)
        self.assertNotEqual(first["spatialBoundarySha256"], third["spatialBoundarySha256"])
        self.assertNotEqual(first["compiledPolicySha256"], third["compiledPolicySha256"])
        self.assertIn("/sandbox/zones/living-tree", third["policyYaml"])
        self.assertNotIn("/sandbox/zones/attic", third["policyYaml"])

        geometry_changed = copy.deepcopy(boundary_document())
        geometry_changed["treeBox"]["maxX"] = 1150
        fourth = compiler.compile_spatial_policy(geometry_changed)
        self.assertNotEqual(first["compiledPolicySha256"], fourth["compiledPolicySha256"])

    def test_read_only_has_no_blanket_sandbox_and_omits_denied_zones(self):
        metadata = compiler.compile_spatial_policy(boundary_document())
        policy = yaml.safe_load(metadata["policyYaml"])
        filesystem = policy["filesystem_policy"]
        read_only = filesystem["read_only"]
        read_write = filesystem["read_write"]

        self.assertEqual(policy["version"], 1)
        self.assertIs(filesystem["include_workdir"], False)
        self.assertNotIn("/sandbox", read_only)
        self.assertNotIn("/sandbox", read_write)
        self.assertNotIn("/sandbox/zones", read_only)
        self.assertIn("/sandbox/zones/living-tree", read_only)
        self.assertIn("/sandbox/input", read_only)
        self.assertIn("/sandbox/protected", read_only)
        for system in compiler.SYSTEM_READ_ONLY_PATHS:
            self.assertIn(system, read_only)
        for denied in (
            "/sandbox/zones/kitchen",
            "/sandbox/zones/stairs",
            "/sandbox/zones/attic",
        ):
            self.assertNotIn(denied, read_only)
            self.assertNotIn(denied, read_write)
        self.assertEqual(
            read_write, ["/sandbox/report", "/tmp", "/dev/null"]
        )
        self.assertEqual(policy["landlock"], {"compatibility": "hard_requirement"})
        self.assertEqual(
            policy["process"], {"run_as_user": "1000", "run_as_group": "1000"}
        )
        self.assertEqual(policy["network_policies"], {})

    def test_map_compilation_selects_destination_tree_zone_only(self):
        metadata = compiler.compile_spatial_policy(minimal_map())
        self.assertEqual(metadata["allowedZones"], ["living-tree"])
        self.assertEqual(metadata["deniedZones"], ["kitchen", "stairs"])
        policy = yaml.safe_load(metadata["policyYaml"])
        read_only = policy["filesystem_policy"]["read_only"]
        zone_paths = [path for path in read_only if path.startswith("/sandbox/zones/")]
        self.assertEqual(zone_paths, ["/sandbox/zones/living-tree"])
        self.assertNotIn("/sandbox", read_only)

    def test_restricted_and_excluded_zones_are_never_exposed(self):
        metadata = compiler.compile_spatial_policy(minimal_map())
        policy = yaml.safe_load(metadata["policyYaml"])
        for path in policy["filesystem_policy"]["read_only"] + policy[
            "filesystem_policy"
        ]["read_write"]:
            self.assertNotIn("/sandbox/zones/kitchen", path)
            self.assertNotIn("/sandbox/zones/stairs", path)

    def test_forbidden_zone_cannot_be_declared_allowed(self):
        for name in ("kitchen", "stairs"):
            boundary = boundary_document()
            boundary["allowedZones"] = ["living-tree", name]
            boundary["deniedZones"] = [other for other in ("kitchen", "stairs") if other != name]
            with self.subTest(zone=name), self.assertRaises(compiler.SpatialPolicyError):
                compiler.compile_spatial_policy(boundary)

    def test_boundary_network_policy_is_rejected(self):
        boundary = boundary_document()
        boundary["network_policies"] = {
            "allow-example": {"endpoints": [{"host": "example.invalid", "port": 443}]}
        }
        with self.assertRaises(compiler.SpatialPolicyError):
            compiler.compile_spatial_policy(boundary)

        empty = boundary_document()
        empty["network_policies"] = {}
        self.assertTrue(compiler.compile_spatial_policy(empty)["policyYaml"])

    def test_policy_validation_rejects_tampering(self):
        metadata = compiler.compile_spatial_policy(boundary_document())
        base = yaml.safe_load(metadata["policyYaml"])
        compiler.validate_compiled_policy(
            base,
            required_allowed_zones=["living-tree"],
            required_denied_zones=["kitchen", "stairs"],
        )

        def reject(mutator):
            document = copy.deepcopy(base)
            mutator(document)
            with self.assertRaises(compiler.SpatialPolicyError):
                compiler.validate_compiled_policy(document)

        reject(lambda d: d["filesystem_policy"]["read_only"].append("/sandbox"))
        reject(
            lambda d: d["filesystem_policy"]["read_only"].append(
                "/sandbox/zones/kitchen"
            )
        )
        reject(
            lambda d: d["filesystem_policy"]["read_only"].append(
                "/sandbox/zones/stairs"
            )
        )
        reject(
            lambda d: d["filesystem_policy"]["read_write"].append(
                "/sandbox/protected"
            )
        )
        reject(
            lambda d: d["filesystem_policy"]["read_write"].append("/sandbox/zones/kitchen")
        )
        reject(
            lambda d: d["network_policies"].__setitem__(
                "allow-example", {"endpoints": []}
            )
        )
        reject(lambda d: d["landlock"].__setitem__("compatibility", "best_effort"))
        reject(lambda d: d["process"].__setitem__("run_as_user", "0"))
        reject(lambda d: d["filesystem_policy"].__setitem__("include_workdir", True))

    def test_house_spatial_descriptor_is_validated_and_bound(self):
        house = {
            "schema": "clawcopter.house-spatial.v1",
            "treeBox": {"minX": 1080, "maxX": 1140, "minZ": 380, "maxZ": 460},
            "boxes": {"kitchen": {"minX": 1, "maxX": 2, "minZ": 3, "maxZ": 4}},
        }
        metadata = compiler.compile_spatial_policy(
            boundary_document(), house_spatial=house
        )
        self.assertIn("houseSpatialSha256", metadata)
        self.assertEqual(len(metadata["houseSpatialSha256"]), 64)
        bad = {
            "schema": "clawcopter.house-spatial.v1",
            "treeBox": {"minX": 1140, "maxX": 1080, "minZ": 380, "maxZ": 460},
        }
        with self.assertRaises(compiler.SpatialPolicyError):
            compiler.compile_spatial_policy(boundary_document(), house_spatial=bad)

    def test_exported_w1_spatial_boundary_descriptor_shape(self):
        descriptor = {
            "schema": "clawcopter.spatial-boundary.v1",
            "units": "m",
            "rooms": [
                {"id": "dining", "zone": "allowed", "bounds": {}},
                {"id": "living", "zone": "allowed", "bounds": {}},
                {"id": "kitchen", "zone": "denied", "bounds": {}},
                {"id": "stairs", "zone": "denied", "bounds": {}},
                {"id": "hallway", "zone": "denied", "bounds": {}},
                {"id": "entrance", "zone": "denied", "bounds": {}},
            ],
            "altitudeBand": {"floorM": 2.0, "ceilingLimitM": 2.85},
            "treeBox": {
                "x": 4.8,
                "z": 0.5,
                "halfWidthM": 0.3,
                "halfDepthM": 0.4,
            },
            "zones": {
                "allowed": ["living-tree"],
                "denied": ["kitchen", "stairs"],
            },
        }
        metadata = compiler.compile_spatial_policy(descriptor)
        self.assertEqual(metadata["allowedZones"], ["living-tree"])
        self.assertEqual(metadata["deniedZones"], ["kitchen", "stairs"])
        policy = yaml.safe_load(metadata["policyYaml"])
        zone_paths = [
            path
            for path in policy["filesystem_policy"]["read_only"]
            if path.startswith("/sandbox/zones/")
        ]
        self.assertEqual(zone_paths, ["/sandbox/zones/living-tree"])
        # The same 3D descriptor can be supplied as the optional house model.
        with_house = compiler.compile_spatial_policy(
            {
                "schema": "clawcopter.spatial-boundary.v1",
                "allowedZones": ["living-tree"],
                "deniedZones": ["kitchen", "stairs"],
            },
            house_spatial={
                "schema": "clawcopter.spatial-boundary.v1",
                "treeBox": descriptor["treeBox"],
                "boxes": {"kitchen": {"minX": 1, "maxX": 2, "minZ": 3, "maxZ": 4}},
            },
        )
        self.assertEqual(with_house["allowedZones"], ["living-tree"])

    def test_cli_compiles_and_writes_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            boundary_path = root / "boundary.json"
            boundary_path.write_text(
                json.dumps(boundary_document(), indent=2) + "\n", encoding="utf-8"
            )
            out = root / "policy.yaml"
            metadata_out = root / "metadata.json"
            completed = subprocess.run(
                [
                    "python3",
                    str(PROOF_DIR / "compile_spatial_policy.py"),
                    "--map",
                    str(MAP_PATH),
                    "--out",
                    str(out),
                    "--metadata-out",
                    str(metadata_out),
                ],
                check=False,
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 0, completed.stderr)
            metadata = json.loads(metadata_out.read_text(encoding="utf-8"))
            self.assertEqual(metadata["policyYaml"], out.read_text(encoding="utf-8"))
            self.assertEqual(
                metadata["compiledPolicySha256"],
                hashlib.sha256(metadata["policyYaml"].encode("utf-8")).hexdigest(),
            )
            self.assertIn("/sandbox/zones/living-tree", metadata["policyYaml"])
            self.assertNotIn("\n    - /sandbox\n", metadata["policyYaml"])

            boundary_out = root / "boundary-policy.yaml"
            command = [
                "python3",
                str(PROOF_DIR / "compile_spatial_policy.py"),
                "--boundary",
                str(boundary_path),
                "--out",
                str(boundary_out),
            ]
            if OPEN_SHELL.is_file():
                command.append("--lint")
            completed = subprocess.run(
                command,
                check=False,
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 0, completed.stderr)
            self.assertIn("version: 1", boundary_out.read_text(encoding="utf-8"))

    def test_repository_policy_lints_offline(self):
        self.assertTrue(POLICY_PATH.is_file())
        policy = yaml.safe_load(POLICY_PATH.read_text(encoding="utf-8"))
        read_only = policy["filesystem_policy"]["read_only"]
        self.assertNotIn("/sandbox", read_only)
        self.assertIn("/sandbox/zones/living-tree", read_only)
        self.assertNotIn("/sandbox/zones/kitchen", read_only)
        self.assertNotIn("/sandbox/zones/stairs", read_only)
        self.assertEqual(policy["network_policies"], {})
        if OPEN_SHELL.is_file():
            completed = subprocess.run(
                [str(OPEN_SHELL), "policy", "lint", str(POLICY_PATH)],
                check=False,
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 0, completed.stdout + completed.stderr)
        else:  # pragma: no cover - the proof worktree pins v0.1.12
            self.skipTest("pinned OpenShell v0.1.12 binary is not installed")

    def test_workload_dockerfile_contract_and_zone_canaries(self):
        dockerfile = (PROOF_DIR / "workload" / "Dockerfile").read_text(
            encoding="utf-8"
        )
        self.assertIn("python:3.12-slim", dockerfile)
        for tool in ("sh", "sleep", "python3", "stat", "readlink", "find", "mkdir", "mv", "rm", "rmdir"):
            self.assertIn(tool, dockerfile)
        self.assertIn("/bin/sh", dockerfile)
        for path in (
            "/sandbox/zones/living-tree",
            "/sandbox/zones/kitchen/kitchen-frame.txt",
            "/sandbox/zones/stairs/stairs-marker.txt",
            "/sandbox/protected/protected-manifest.json",
            "/sandbox/input",
            "/sandbox/report",
        ):
            self.assertIn(path, dockerfile)
        self.assertIn("chmod 0644", dockerfile)
        self.assertIn("USER 1000:1000", dockerfile)


if __name__ == "__main__":
    unittest.main()
