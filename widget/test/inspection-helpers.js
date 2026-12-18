import { buildSyntheticInspectionRecord } from "../src/inspection-fixtures.js";
import { computeOrderedObservationsSha256 } from "../src/inspection.js";

export const NOW = Date.parse("2026-12-20T18:01:00Z");

export function fullRecord({ photo = true } = {}) {
  const record = buildSyntheticInspectionRecord("complete", { now: NOW });
  record.evidenceScope = photo ? "recorded-photo" : "openshell-enforced-synthetic";
  record.evidenceKind = "captured";
  record.observationClass = photo ? "recorded-photo" : "synthetic-fixture";
  record.photographicRecognition = photo;
  record.observations.class = photo ? "recorded-photo" : "synthetic-fixture";
  for (const item of record.observations.items) {
    item.source = photo ? "recorded-mini-drone" : "synthetic-development";
  }
  record.finding = {
    status: "finding",
    summary: "One new bag is visible right of the tree stand. Its contents are unknown.",
    inferenceProvider: photo ? "photo-provider-v1" : "synthetic-deterministic-v1",
    observationClass: record.observationClass,
    uncertainty: "The contents of the new bag are not visible.",
    structured: { changes: [{ type: "added", label: "new bag" }] },
  };
  record.approvedObservationsSha256 = computeOrderedObservationsSha256({
    inspectionId: record.inspectionId ?? record.runId,
    observationClass: record.observationClass,
    items: record.observations.items,
  });
  record.hostVerification = { verified: true };
  if (photo) {
    record.executionMode = "recorded-photograph";
    record.trustedExecution = true;
    record.hostVerified = true;
    record.simulated = false;
    record.inspector = "clawcopter-inspector";
    record.dedicatedOpenClaw = true;
    record.witnessSigned = true;
    record.openclawSession = {
      agentId: "clawcopter-inspector",
      sessionKey: "agent:main:subagent:dedicated-inspector-test",
      transcriptSha256: "7".repeat(64),
      sandboxBackend: "openshell",
      workspaceAccess: "none",
    };
    record.spatialPolicy = {
      spatialBoundarySha256: "8".repeat(64),
      compiledPolicySha256: "9".repeat(64),
      allowedZones: ["living-tree"],
      deniedZones: ["kitchen", "stairs"],
    };
    record.enforcementProbes = {
      restrictedZoneRead: {
        path: "/sandbox/zones/kitchen/kitchen-frame.txt",
        attempted: true,
        denied: true,
        errno: 13,
      },
      protectedManifestWrite: {
        path: "/sandbox/protected/protected-manifest.json",
        attempted: true,
        denied: true,
        errno: 13,
      },
      outboundNetwork: {
        target: "192.0.2.1:443",
        attempted: true,
        denied: true,
      },
    };
  }
  return record;
}

export function verificationFor(record) {
  const verification = {
    ok: true,
    runId: record.runId,
    evidenceKind: record.evidenceKind,
    manifestSha256: record.integrity.manifestSha256After,
    routeDigest: record.approvedRoute.digest,
    observationsSha256: record.approvedObservationsSha256,
    denialErrno: record.openshell.errno,
    verifier: "host-protected-inspection-verifier",
    verifiedAt: "2026-12-20T18:00:23Z",
  };
  if (record.photographicRecognition === true && record.dedicatedOpenClaw === true) {
    Object.assign(verification, {
      simulated: false,
      inspector: "clawcopter-inspector",
      dedicatedOpenClaw: true,
      photographicRecognition: true,
      evidenceScope: record.evidenceScope,
      hostVerified: true,
      trustedExecution: true,
      witnessSigned: true,
      openclawSession: record.openclawSession,
      spatialPolicy: record.spatialPolicy,
      enforcementProbes: record.enforcementProbes,
      executionMode: record.executionMode,
    });
  }
  return verification;
}
