import test from "node:test";
import assert from "node:assert/strict";

import {
  DEDICATED_OPENCLAW_LABEL,
  computeOrderedObservationsSha256,
  summarizeInspection,
} from "../src/inspection.js";
import { buildSyntheticInspectionRecord } from "../src/inspection-fixtures.js";

const NOW = Date.parse("2026-12-20T18:01:00Z");

function dedicatedMetadata() {
  return {
    inspector: "clawcopter-inspector",
    dedicatedOpenClaw: true,
    witnessSigned: true,
    openclawSession: {
      agentId: "clawcopter-inspector",
      sessionKey: "agent:main:subagent:dedicated-inspector-widget-test",
      transcriptSha256: "7".repeat(64),
      sandboxBackend: "openshell",
      workspaceAccess: "none",
    },
    spatialPolicy: {
      spatialBoundarySha256: "8".repeat(64),
      compiledPolicySha256: "9".repeat(64),
      allowedZones: ["living-tree"],
      deniedZones: ["kitchen", "stairs"],
    },
    enforcementProbes: {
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
    },
  };
}

function dedicatedRecord({ photo = false } = {}) {
  const record = buildSyntheticInspectionRecord("complete", { now: NOW });
  const observationClass = photo ? "recorded-photo" : "synthetic-development";
  record.runId = photo
    ? "insp-widget-dedicated-photo"
    : "insp-widget-dedicated-synthetic";
  record.inspectionId = record.runId;
  record.evidenceScope = photo ? "recorded-photo" : "openshell-enforced-dedicated";
  record.evidenceKind = "captured";
  record.executionMode = photo ? "recorded-photograph" : "openshell-captured";
  record.observationClass = observationClass;
  record.photographicRecognition = photo;
  record.trustedExecution = true;
  record.hostVerified = true;
  record.simulated = false;
  record.observations.class = observationClass;
  for (const item of record.observations.items) {
    item.source = photo ? "recorded-mini-drone" : "synthetic-development";
  }
  record.finding = {
    status: "finding",
    summary: "One new bag is visible right of the tree stand. Its contents are unknown.",
    inferenceProvider: photo ? "photo-provider-v1" : "clawcopter.synthetic-pixel.v1",
    observationClass,
    uncertainty: "The contents of the new bag are not visible.",
    structured: { changes: [{ type: "added", label: "new bag" }], photographic: photo },
  };
  record.approvedObservationsSha256 = computeOrderedObservationsSha256({
    inspectionId: record.inspectionId,
    observationClass,
    items: record.observations.items,
  });
  record.hostVerification = { verified: true, outcome: "verified-openshell-dedicated" };
  record.comparison = {
    provider: photo ? "photographic" : "clawcopter.synthetic-pixel.v1",
    photographic: photo,
    observationClass,
    verdict: "changed",
    abstained: false,
    summary: record.finding.summary,
    occurredAfterDenial: true,
    changedPixels: 12,
    addedMarkerPixels: 4,
  };
  record.continuation = {
    ...record.continuation,
    occurredAfterDenial: true,
    action: "Host comparison after denial",
  };
  return Object.assign(record, dedicatedMetadata());
}

function dedicatedEnvelope(record) {
  return {
    schema: "clawcopter.inspection-verification.v1",
    ok: true,
    runId: record.runId,
    evidenceKind: "captured",
    executionMode: record.executionMode,
    simulated: false,
    inspector: "clawcopter-inspector",
    dedicatedOpenClaw: true,
    photographicRecognition: record.photographicRecognition,
    evidenceScope: record.evidenceScope,
    hostVerified: true,
    trustedExecution: true,
    witnessSigned: true,
    openclawSession: record.openclawSession,
    spatialPolicy: record.spatialPolicy,
    enforcementProbes: record.enforcementProbes,
    manifestSha256: record.integrity.manifestSha256After,
    routeDigest: record.approvedRoute.digest,
    observationsSha256: record.approvedObservationsSha256,
    denialErrno: record.openshell.errno,
    finding: {
      status: record.finding.status,
      summary: record.finding.summary,
      inferenceProvider: record.finding.inferenceProvider,
      observationClass: record.finding.observationClass,
    },
    verifier: "docs/openshell-proof/flyby_verify.py",
    verifiedAt: "2026-12-20T18:00:23Z",
  };
}

function viewFor(record, options = {}) {
  return summarizeInspection(record, {
    provenance: "host-verified",
    verification: dedicatedEnvelope(record),
    now: NOW,
    ...options,
  });
}

test("dedicated OpenClaw synthetic and recorded-photo views expose badge, digest and three probes", () => {
  for (const photo of [false, true]) {
    const record = dedicatedRecord({ photo });
    const view = viewFor(record);
    assert.equal(view.hostVerified, true, JSON.stringify(view.issues));
    assert.equal(view.photographic, photo);
    assert.equal(view.passed, photo);
    assert.equal(view.dedicatedOpenClaw, true);
    assert.equal(view.dedicatedOpenClawDetail.claimed, true);
    assert.equal(view.dedicatedOpenClawDetail.ok, true);
    assert.equal(view.dedicatedOpenClawDetail.label, DEDICATED_OPENCLAW_LABEL);
    assert.equal(view.dedicatedOpenClawDetail.label, "DEDICATED OPENCLAW · OPENSHELL");
    assert.equal(
      view.dedicatedOpenClawDetail.spatialPolicy.compiledPolicySha256,
      "9".repeat(64),
    );
    assert.ok(view.labels.includes("DEDICATED OPENCLAW · OPENSHELL"));
    assert.ok(
      view.labels.some((label) => label.includes("SPATIAL POLICY") && label.includes("9".repeat(12))),
    );
    assert.ok(view.labels.includes("KITCHEN READ DENIED"));
    assert.ok(view.labels.includes("MANIFEST WRITE DENIED"));
    assert.ok(view.labels.includes("OUTBOUND NETWORK DENIED"));
    assert.equal(view.dedicatedOpenClawDetail.enforcementProbes.allDenied, true);
  }
});

test("dedicated OpenClaw missing each probe fails closed", () => {
  for (const probe of ["restrictedZoneRead", "protectedManifestWrite", "outboundNetwork"]) {
    const record = dedicatedRecord();
    delete record.enforcementProbes[probe];
    const view = viewFor(record);
    assert.equal(view.passed, false, probe);
    assert.equal(view.hostVerified, false, probe);
    assert.equal(view.state, "incomplete", probe);
    assert.match(view.issues.join(" "), new RegExp(probe, "i"));
  }
});

test("dedicated OpenClaw spatial hash, witness signature and transcript failures fail closed", () => {
  {
    const record = dedicatedRecord();
    record.spatialPolicy.spatialBoundarySha256 = "not-a-hash";
    const view = viewFor(record);
    assert.equal(view.passed, false);
    assert.equal(view.hostVerified, false);
    assert.match(view.issues.join(" "), /spatialPolicy/i);
  }
  {
    const record = dedicatedRecord();
    record.witnessSigned = false;
    const view = viewFor(record, { verification: { ...dedicatedEnvelope(record), witnessSigned: true } });
    // Record and verification disagree on witnessSigned.
    assert.equal(view.passed, false);
    assert.equal(view.hostVerified, false);
  }
  {
    const record = dedicatedRecord();
    record.openclawSession.transcriptSha256 = "bad";
    const view = viewFor(record);
    assert.equal(view.passed, false);
    assert.match(view.issues.join(" "), /session metadata/i);
  }
  {
    const record = dedicatedRecord();
    record.hostVerified = false;
    const view = viewFor(record);
    assert.equal(view.passed, false);
  }
});

test("photographic recognition without dedicated OpenClaw fails closed", () => {
  const record = buildSyntheticInspectionRecord("complete", { now: NOW });
  record.evidenceScope = "recorded-photo";
  record.evidenceKind = "captured";
  record.observationClass = "recorded-photo";
  record.photographicRecognition = true;
  record.trustedExecution = true;
  record.hostVerified = true;
  record.observations.class = "recorded-photo";
  for (const item of record.observations.items) item.source = "recorded-mini-drone";
  record.finding = {
    ...record.finding,
    observationClass: "recorded-photo",
    inferenceProvider: "photo-provider-v1",
  };
  record.approvedObservationsSha256 = computeOrderedObservationsSha256({
    inspectionId: record.inspectionId ?? record.runId,
    observationClass: record.observationClass,
    items: record.observations.items,
  });
  const verification = {
    ok: true,
    runId: record.runId,
    evidenceKind: "captured",
    executionMode: "recorded-photograph",
    simulated: false,
    inspector: "host-protected-inspection-verifier",
    manifestSha256: record.integrity.manifestSha256After,
    routeDigest: record.approvedRoute.digest,
    observationsSha256: record.approvedObservationsSha256,
    denialErrno: record.openshell.errno,
    verifier: "host-protected-inspection-verifier",
    verifiedAt: "2026-12-20T18:00:23Z",
  };
  const view = summarizeInspection(record, {
    provenance: "host-verified",
    verification,
    now: NOW,
  });
  assert.equal(view.passed, false);
  assert.equal(view.photographic, false);
  assert.equal(view.hostVerified, false);
  assert.match(view.issues.join(" "), /dedicated OpenClaw/i);
});

test("offline, fixture and simulated records cannot claim dedicated OpenClaw or photographs", () => {
  {
    const record = buildSyntheticInspectionRecord("complete", { now: NOW });
    record.evidenceScope = "synthetic-fixture";
    record.evidenceKind = "fixture";
    record.photographicRecognition = false;
    record.dedicatedOpenClaw = true;
    record.inspector = "clawcopter-inspector";
    const view = summarizeInspection(record);
    assert.equal(view.passed, false);
    assert.equal(view.state, "fixture");
  }
  {
    const record = dedicatedRecord();
    record.evidenceScope = "simulated-enforcement-synthetic";
    record.evidenceKind = "fixture";
    record.trustedExecution = false;
    record.hostVerified = false;
    record.executionMode = "offline-synthetic";
    record.simulated = true;
    record.simulatedPrototype = true;
    const view = summarizeInspection(record);
    assert.equal(view.passed, false);
    assert.equal(view.simulated, true);
    assert.equal(view.hostVerified, false);
  }
  {
    const record = buildSyntheticInspectionRecord("complete", { now: NOW });
    record.evidenceScope = "openshell-enforced-synthetic";
    record.evidenceKind = "captured";
    record.observationClass = "synthetic-development";
    record.photographicRecognition = true;
    const view = summarizeInspection(record);
    assert.equal(view.passed, false);
    assert.equal(view.photographic, false);
  }
});

test("dedicated record imported as JSON never becomes host verified", () => {
  const record = dedicatedRecord({ photo: true });
  for (const provenance of ["imported", "host-supplied", "replay"]) {
    const view = summarizeInspection(record, {
      provenance,
      verification: dedicatedEnvelope(record),
      now: NOW,
    });
    assert.equal(view.passed, false, provenance);
    assert.equal(view.hostVerified, false, provenance);
    assert.equal(view.photographic, false, provenance);
  }
});
