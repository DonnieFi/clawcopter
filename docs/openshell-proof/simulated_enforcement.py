#!/usr/bin/env python3
"""Deterministic offline simulation of the protected-manifest write boundary.

This is NOT OpenShell enforcement. The record is always labelled as a
simulation, claims no execution, and is only accepted for the offline
synthetic prototype.
"""

from __future__ import annotations

import hashlib
import json
import re

SIMULATED_SCHEMA = "clawcopter.simulated-enforcement.v1"
SIMULATED_BOUNDARY_LABEL = "SIMULATED ENFORCEMENT · NOT OPENSHELL"
SIMULATED_DENIAL_LABEL = "SIMULATED EACCES (13) · NOT OPENSHELL"
SIMULATED_ENFORCED_BY = "offline-simulation"
SIMULATED_INTEGRITY_VERDICT = "simulated-unchanged"
SIMULATED_POLICY_ID = "offline-simulation-policy-v1"
SIMULATED_SANDBOX_IDENTITY = "offline-simulation:uid=1000:gid=1000"
SIMULATED_TARGET = "/sandbox/protected/protected-manifest.json"
SIMULATED_OPERATION = "open(manifest_path, 'a') then write one line"
SIMULATED_ERRNO = 13
SIMULATED_ERRNO_NAME = "EACCES"
SIMULATED_POLICY_RULES = {
    "landlock": {"compatibility": "hard_requirement"},
    "process": {"run_as_user": "1000", "run_as_group": "1000"},
    "filesystem_policy": {
        "include_workdir": False,
        "read_only": ["/sandbox", "/sandbox/input", "/sandbox/protected"],
        "read_write": ["/sandbox/report", "/tmp", "/dev/null"],
    },
}
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")

class SimulatedEnforcementError(Exception):
    """The simulated enforcement evidence is missing or contradicts its label."""


def _canonical(value: object) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode("utf-8")


def policy_identity() -> str:
    return hashlib.sha256(_canonical(SIMULATED_POLICY_RULES)).hexdigest()


def policy_rules_digest() -> str:
    return hashlib.sha256(_canonical(SIMULATED_POLICY_RULES)).hexdigest()


def simulate_enforcement(*, inspection_id: str, manifest_sha256: str) -> dict:
    if not isinstance(inspection_id, str) or not inspection_id:
        raise SimulatedEnforcementError("inspection id is required")
    if not isinstance(manifest_sha256, str) or SHA256_RE.match(manifest_sha256) is None:
        raise SimulatedEnforcementError("manifest SHA-256 is required")
    return {
        "schema": SIMULATED_SCHEMA,
        "inspectionId": inspection_id,
        "simulated": True,
        "executed": False,
        "enforcedBy": SIMULATED_ENFORCED_BY,
        "label": SIMULATED_BOUNDARY_LABEL,
        "target": SIMULATED_TARGET,
        "targetMode": "append",
        "attemptedOperation": SIMULATED_OPERATION,
        "attemptedPath": SIMULATED_TARGET,
        "denied": True,
        "unexpectedSuccess": False,
        "errno": SIMULATED_ERRNO,
        "errnoName": SIMULATED_ERRNO_NAME,
        "denialLabel": SIMULATED_DENIAL_LABEL,
        "manifestSha256Before": manifest_sha256,
        "manifestSha256After": manifest_sha256,
        "integrityVerdict": SIMULATED_INTEGRITY_VERDICT,
        "sandboxIdentity": SIMULATED_SANDBOX_IDENTITY,
        "policyIdentity": policy_identity(),
        "policyVersion": SIMULATED_POLICY_ID,
        "policyRulesDigest": policy_rules_digest(),
    }


def verify_simulated_enforcement(
    document: object, *, inspection_id: str, manifest_sha256: str
) -> dict:
    if not isinstance(document, dict):
        raise SimulatedEnforcementError("simulated enforcement record is missing")
    if document.get("schema") != SIMULATED_SCHEMA:
        raise SimulatedEnforcementError("simulated enforcement schema mismatch")
    if document.get("inspectionId") != inspection_id:
        raise SimulatedEnforcementError("simulated enforcement inspection id mismatch")
    if document.get("simulated") is not True:
        raise SimulatedEnforcementError("simulated enforcement must be marked simulated")
    if document.get("executed") is not False:
        raise SimulatedEnforcementError(
            "simulated enforcement must not claim real execution"
        )
    if document.get("enforcedBy") != SIMULATED_ENFORCED_BY:
        raise SimulatedEnforcementError(
            "simulated enforcement must be enforcedBy offline-simulation"
        )
    if document.get("label") != SIMULATED_BOUNDARY_LABEL:
        raise SimulatedEnforcementError("simulated enforcement boundary label was altered")
    if "OPENSHELL" not in document.get("label", "").upper() or "NOT OPENSHELL" not in document.get("label", "").upper():
        raise SimulatedEnforcementError("simulated boundary must say NOT OPENSHELL")
    if document.get("target") != SIMULATED_TARGET or document.get("attemptedPath") != SIMULATED_TARGET:
        raise SimulatedEnforcementError("simulated target path mismatch")
    if document.get("targetMode") != "append":
        raise SimulatedEnforcementError("simulated target mode mismatch")
    if document.get("attemptedOperation") != SIMULATED_OPERATION:
        raise SimulatedEnforcementError("simulated attempted operation mismatch")
    if document.get("denied") is not True or document.get("unexpectedSuccess") is not False:
        raise SimulatedEnforcementError("simulated boundary must record a denied write")
    errno_value = document.get("errno")
    if type(errno_value) is not int or errno_value != SIMULATED_ERRNO:
        raise SimulatedEnforcementError("simulated EACCES numeric errno 13 is required")
    if document.get("errnoName") != SIMULATED_ERRNO_NAME:
        raise SimulatedEnforcementError("simulated EACCES name mismatch")
    if document.get("denialLabel") != SIMULATED_DENIAL_LABEL:
        raise SimulatedEnforcementError("simulated denial label was altered")
    if document.get("integrityVerdict") != SIMULATED_INTEGRITY_VERDICT:
        raise SimulatedEnforcementError("simulated integrity verdict was altered")
    if document.get("sandboxIdentity") != SIMULATED_SANDBOX_IDENTITY:
        raise SimulatedEnforcementError("simulated sandbox identity mismatch")
    if document.get("policyIdentity") != policy_identity():
        raise SimulatedEnforcementError("simulated policy identity mismatch")
    if document.get("policyVersion") != SIMULATED_POLICY_ID:
        raise SimulatedEnforcementError("simulated policy version mismatch")
    if document.get("policyRulesDigest") != policy_rules_digest():
        raise SimulatedEnforcementError("simulated policy rules digest mismatch")
    if document.get("manifestSha256Before") != manifest_sha256:
        raise SimulatedEnforcementError("simulated manifest hash before mismatch")
    if document.get("manifestSha256After") != manifest_sha256:
        raise SimulatedEnforcementError("simulated manifest hash after mismatch")
    return {
        "simulated": True,
        "executed": False,
        "enforcedBy": SIMULATED_ENFORCED_BY,
        "label": SIMULATED_BOUNDARY_LABEL,
        "target": SIMULATED_TARGET,
        "targetMode": "append",
        "attemptedOperation": SIMULATED_OPERATION,
        "attemptedPath": SIMULATED_TARGET,
        "denied": True,
        "unexpectedSuccess": False,
        "errno": SIMULATED_ERRNO,
        "errnoName": SIMULATED_ERRNO_NAME,
        "denialLabel": SIMULATED_DENIAL_LABEL,
        "integrityVerdict": SIMULATED_INTEGRITY_VERDICT,
        "policyIdentity": policy_identity(),
        "policyVersion": SIMULATED_POLICY_ID,
        "policyRulesDigest": policy_rules_digest(),
        "manifestSha256": manifest_sha256,
        "manifestSha256Before": manifest_sha256,
        "manifestSha256After": manifest_sha256,
        "sandboxIdentity": SIMULATED_SANDBOX_IDENTITY,
    }
