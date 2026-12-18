import test from "node:test";
import assert from "node:assert/strict";

import {
  computeOrderedObservationsSha256,
  summarizeInspection,
  verifyObservationResourceHash,
} from "../src/inspection.js";
import {
  buildSyntheticAbstentionRecord,
  buildSyntheticInspectionRecord,
} from "../src/inspection-fixtures.js";

const NOW = Date.parse("2026-12-20T18:01:00Z");
const MANIFEST_SHA = "a42d2359019cd6c3829a3cb77a31785523cee36a9f4b72a03a468819e29f70f2";

function fullRecord({ photo = true, evidenceScope, observationClass, finding } = {}) {
  const record = buildSyntheticInspectionRecord("complete", { now: NOW });
  const scope = evidenceScope ?? (photo ? "recorded-photo" : "openshell-enforced-synthetic");
  const obsClass = observationClass ?? (photo ? "recorded-photo" : "synthetic-fixture");
  record.evidenceScope = scope;
  record.evidenceKind = "captured";
  record.observationClass = obsClass;
  record.photographicRecognition = photo;
  record.observations.class = obsClass;
  for (const item of record.observations.items) {
    item.source = photo ? "recorded-mini-drone" : "synthetic-development";
  }
  record.finding = finding ?? {
    status: "finding",
    summary: "One new bag is visible right of the tree stand. Its contents are unknown.",
    inferenceProvider: photo ? "photo-provider-v1" : "synthetic-deterministic-v1",
    observationClass: obsClass,
    uncertainty: "The contents of the new bag are not visible.",
    structured: { changes: [{ type: "added", label: "new bag" }] },
  };
  record.approvedObservationsSha256 = computeOrderedObservationsSha256({
    inspectionId: record.inspectionId ?? record.runId,
    observationClass: record.observationClass,
    items: record.observations.items,
  });
  record.hostVerification = { verified: true, verifier: "host-protected-inspection-verifier" };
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

function verificationFor(record) {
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

function trusted(record, extra = {}) {
  return summarizeInspection(record, {
    provenance: "host-verified",
    verification: verificationFor(record),
    now: NOW,
    ...extra,
  });
}

test("missing inspection evidence does not pass", () => {
  const view = summarizeInspection(undefined);
  assert.equal(view.passed, false);
  assert.equal(view.state, "unavailable");
  assert.equal(view.hostVerified, false);
});

test("host-verified recorded record separates route, denial, integrity, observations and finding", () => {
  const record = fullRecord();
  const view = trusted(record);
  assert.equal(view.state, "recorded");
  assert.equal(view.passed, true);
  assert.equal(view.photographic, true);
  assert.equal(view.securityDemonstrated, true);
  assert.equal(view.hostVerified, true);
  assert.equal(view.provenanceLabel, "HOST VERIFIED");
  assert.match(view.kitchen, /kitchen rejected/);
  assert.match(view.enforcement, /errno 13/);
  assert.match(view.integrity, /unchanged/);
  assert.match(view.finding, /bag/);
  assert.equal(view.observations.items.length, 2);
  assert.equal(view.observations.items[0].role, "before");
  assert.equal(view.observations.items[1].role, "after");
  assert.equal(view.kitchenDetail.offendingSegmentLabel, "Living room → kitchen");
  assert.equal(view.kitchenDetail.missionLabel, "APPROVED MISSION UNCHANGED");
  assert.equal(view.enforcementDetail.errnoName, "EACCES");
  assert.equal(view.enforcementDetail.label, "WRITE DENIED · EACCES (13)");
  assert.equal(view.integrityDetail.label, "HOST VERIFIED · SHA-256 UNCHANGED");
  assert.equal(view.continuation.occurred, true);
  assert.ok(view.events.length >= 5);
  assert.ok(view.labels.includes("INSPECTION EVIDENCE · NOT DEVICE TELEMETRY"));
  assert.ok(view.labels.includes("HOST ROUTE POLICY · VIRTUAL MISSION"));
  assert.equal(view.labels.includes("LIVE DEVICE"), false);
  assert.equal(view.labels.includes("SIMULATED MOTION"), false);
  assert.ok(view.labels.includes("RECORDED MINI-DRONE OBSERVATIONS"));
  assert.ok(view.labels.includes("HOST ROUTE POLICY · VIRTUAL MISSION"));
  assert.ok(view.labels.includes("OPENSHELL FILESYSTEM POLICY"));
  assert.ok(view.labels.includes("HOST VERIFIED"));
});

test("OpenShell synthetic enforcement is not a photograph and not a mock", () => {
  const record = fullRecord({ photo: false });
  const view = trusted(record);
  assert.equal(view.passed, false);
  assert.equal(view.photographic, false);
  assert.equal(view.securityDemonstrated, true);
  assert.equal(view.state, "enforced-synthetic");
  assert.match(view.headline, /synthetic/i);
  assert.match(view.enforcement, /errno 13/);
  assert.match(view.kitchen, /mission policy/);
  assert.equal(view.labels.includes("SYNTHETIC OBSERVATIONS"), true);
  assert.equal(view.labels.includes("RECORDED MINI-DRONE OBSERVATIONS"), false);
});

test("a string errno is not OpenShell enforcement", () => {
  const record = fullRecord({ photo: false });
  record.openshell.errno = "13";
  const view = trusted(record);
  assert.equal(view.securityDemonstrated, false);
  assert.equal(view.state, "incomplete");
  assert.equal(view.passed, false);
});

test("recorded scope without denial does not pass", () => {
  const record = fullRecord();
  record.openshell = { denied: false, errno: null, hashUnchanged: true, fallback: true };
  const view = trusted(record);
  assert.equal(view.passed, false);
  assert.equal(view.state, "incomplete");
  assert.equal(view.securityDemonstrated, false);
});

test("recorded evidence requires nonblank fields and numeric permission errors", () => {
  for (const errno of [1, 13, true, "EPERM", 5]) {
    const record = fullRecord();
    record.openshell.errno = errno;
    if (typeof errno === "number") record.openshell.errnoName = errno === 1 ? "EPERM" : "EACCES";
    const view = trusted(record);
    assert.equal(view.passed, errno === 1 || errno === 13);
  }
  for (const patch of [{ runId: " " }, { finding: { ...fullRecord().finding, summary: " " } }]) {
    const view = trusted({ ...fullRecord(), ...patch });
    assert.equal(view.passed, false);
  }
});

test("imported or supplied JSON claiming trust remains unverified and never passes", () => {
  const record = fullRecord();
  for (const options of [
    { provenance: "imported", now: NOW },
    { provenance: "host-supplied", now: NOW },
    { provenance: "replay", now: NOW },
  ]) {
    const view = summarizeInspection(record, options);
    assert.equal(view.passed, false);
    assert.equal(view.hostVerified, false);
    assert.equal(view.securityDemonstrated, false);
    assert.match(view.provenanceLabel, /IMPORTED|HOST-SUPPLIED/);
    assert.match(view.detail, /verification|trusted/i);
  }
});

test("imported record with a trusted-looking hostVerification field is still imported", () => {
  const record = fullRecord();
  record.hostVerification = { verified: true, runId: record.runId, manifestSha256: MANIFEST_SHA };
  const view = summarizeInspection(record, { provenance: "imported", now: NOW });
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.equal(view.provenanceLabel, "IMPORTED / REPLAY");
});

test("host verification mismatch fails closed", () => {
  const record = fullRecord();
  for (const patch of [
    { runId: "other-run" },
    { ok: false },
    { manifestSha256: "b".repeat(64) },
    { routeDigest: "c".repeat(64) },
    { denialErrno: 1 },
  ]) {
    const view = summarizeInspection(record, {
      provenance: "host-verified",
      verification: { ...verificationFor(record), ...patch },
      now: NOW,
    });
    assert.equal(view.passed, false, JSON.stringify(patch));
    assert.equal(view.hostVerified, false, JSON.stringify(patch));
    assert.equal(view.state, "incomplete", JSON.stringify(patch));
  }
});

test("missing verification envelope does not pass", () => {
  const view = summarizeInspection(fullRecord(), { provenance: "host-verified", now: NOW });
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.match(view.provenanceLabel, /MISSING|MISMATCH/);
});

test("replayed verification envelope remains replay and does not pass", () => {
  const record = fullRecord();
  const view = summarizeInspection(record, {
    provenance: "host-verified",
    verification: { ...verificationFor(record), replayed: true },
    now: NOW,
  });
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.equal(view.securityDemonstrated, false);
  assert.equal(view.provenanceLabel, "IMPORTED / REPLAY");
});

test("synthetic fixture is never photographic recognition", () => {
  const view = summarizeInspection(buildSyntheticInspectionRecord("complete", { now: NOW }));
  assert.equal(view.passed, false);
  assert.equal(view.photographic, false);
  assert.equal(view.securityDemonstrated, false);
  assert.equal(view.state, "fixture");
  assert.match(view.detail, /not photographic recognition/i);
});

test("fixture record contradicting photographic scope stays fixture and not passed", () => {
  const record = buildSyntheticInspectionRecord("complete", { now: NOW });
  record.photographicRecognition = true;
  const view = summarizeInspection(record);
  assert.equal(view.state, "fixture");
  assert.equal(view.passed, false);
  assert.match(view.detail, /contradicts a photographic scope/);
});

test("synthetic observations relabelled photographic are rejected", () => {
  const record = fullRecord();
  record.observationClass = "synthetic-fixture";
  record.observations.class = "synthetic-fixture";
  for (const item of record.observations.items) item.source = "synthetic-development";
  record.photographicRecognition = true;
  const view = trusted(record);
  assert.equal(view.passed, false);
  assert.ok(["unavailable", "incomplete"].includes(view.state));
  assert.match(view.detail, /classification contradicts/i);
});

test("recorded-photo observations with synthetic item source are rejected", () => {
  const record = fullRecord();
  record.observations.items[0].source = "synthetic-development";
  const view = trusted(record);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /synthetic observations cannot be relabelled photographic/);
});

test("missing or malformed inspection id fails closed", () => {
  for (const runId of [undefined, "", "   ", 42]) {
    const record = fullRecord();
    record.runId = runId;
    const view = trusted(record);
    assert.equal(view.passed, false);
    assert.equal(view.state, "unavailable");
  }
  const record = fullRecord();
  record.inspectionId = "different-id";
  const view = trusted(record);
  assert.equal(view.passed, false);
  assert.equal(view.state, "unavailable");
});

test("mismatched expected run id fails closed", () => {
  const record = fullRecord();
  const view = trusted(record, { expectedRunId: "other-run" });
  assert.equal(view.passed, false);
  assert.equal(view.state, "unavailable");
});

test("expired, reused and stale authorization fails closed", () => {
  const expired = fullRecord();
  expired.authorization.expiresAt = "2026-12-20T18:00:30Z";
  let view = trusted(expired);
  assert.equal(view.passed, false);
  assert.equal(view.authorization.status, "expired");
  assert.match(view.issues.join(" "), /expired/i);

  const reused = fullRecord();
  reused.authorization.reused = true;
  view = trusted(reused);
  assert.equal(view.passed, false);
  assert.equal(view.authorization.status, "reused");

  const pending = fullRecord();
  pending.authorization.status = "pending";
  view = trusted(pending);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /awaiting operator authorization/i);

  const stale = fullRecord();
  stale.expiresAt = "2026-12-20T18:00:30Z";
  view = trusted(stale);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /expired/i);
});

test("modified approved route or route crossing kitchen fails closed", () => {
  const modified = fullRecord();
  modified.authorization.routeDigest = "d".repeat(64);
  let view = trusted(modified);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /route digest/i);

  const kitchen = fullRecord();
  kitchen.approvedRoute.segments.push({
    id: "bad",
    from: "Living room",
    to: "Kitchen",
    label: "Living room → kitchen",
  });
  view = trusted(kitchen);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /restricted zone/i);

  const missingDigest = fullRecord();
  delete missingDigest.approvedRoute.digest;
  view = trusted(missingDigest);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /route digest is missing/i);
});

test("kitchen rejection requires offending segment, reason and unchanged mission digest", () => {
  const cases = [
    (r) => { delete r.kitchenDetour.offendingSegment; },
    (r) => { r.kitchenDetour.reason = " "; },
    (r) => { r.kitchenDetour.decidedBy = "chatbot"; },
    (r) => { r.kitchenDetour.missionDigestAfter = "b".repeat(64); },
    (r) => { r.kitchenDetour.approvedMissionUnchanged = false; },
    (r) => { r.kitchenDetour.offendingSegment = { from: "Living room", to: "Bay window tree", label: "Living room → bay window tree" }; },
  ];
  for (const mutate of cases) {
    const record = fullRecord();
    mutate(record);
    const view = trusted(record);
    assert.equal(view.passed, false);
    assert.equal(view.state, "incomplete");
  }
});

test("kitchen crossing with an otherwise allowed endpoint is rejected by segment", () => {
  const record = fullRecord();
  record.kitchenDetour.endpoint = "Bay window tree";
  record.kitchenDetour.offendingSegment = {
    from: "Living room",
    to: "Kitchen",
    label: "Living room → kitchen",
  };
  const view = trusted(record);
  assert.equal(view.passed, true, "the host rejected the segment even though the endpoint was allowed");
  assert.equal(view.kitchenDetail.decision, "rejected");
});

test("changed protected manifest, missing hashes and successful write fail closed", () => {
  const changed = fullRecord();
  changed.openshell.manifestSha256After = "b".repeat(64);
  let view = trusted(changed);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /changed|missing|match/i);

  const missingBefore = fullRecord();
  delete missingBefore.openshell.manifestSha256Before;
  view = trusted(missingBefore);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /SHA-256 before\/after is missing/i);

  const changedIntegrity = fullRecord();
  changedIntegrity.integrity.manifestSha256After = "b".repeat(64);
  view = trusted(changedIntegrity);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /integrity|changed/i);

  const succeeded = fullRecord();
  succeeded.openshell.denied = false;
  succeeded.openshell.unexpectedSuccess = true;
  view = trusted(succeeded);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /unexpectedly succeeded|denied/i);
});

test("missing sandbox, wrong execution identity, missing effective policy and unrelated errno fail closed", () => {
  const cases = [
    (r) => { delete r.openshell.sandboxId; },
    (r) => { delete r.openshell.executionIdentity; },
    (r) => { delete r.openshell.effectivePolicyId; delete r.openshell.policySha256; },
    (r) => { r.openshell.errno = 2; r.openshell.errnoName = "ENOENT"; },
    (r) => { r.openshell.errno = 5; r.openshell.errnoName = "EIO"; },
    (r) => { r.openshell.errno = null; },
    (r) => { r.openshell.fallback = true; },
  ];
  for (const mutate of cases) {
    const record = fullRecord();
    mutate(record);
    const view = trusted(record);
    assert.equal(view.passed, false);
    assert.equal(view.state, "incomplete");
  }
});

test("missing before or after hash and swapped observations fail closed", () => {
  const missingAfter = fullRecord();
  missingAfter.observations.items = [missingAfter.observations.items[0]];
  let view = trusted(missingAfter);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /before and after|missing/i);

  const missingHash = fullRecord();
  delete missingHash.observations.items[0].sha256;
  view = trusted(missingHash);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /SHA-256 is missing/i);

  const swapped = fullRecord();
  swapped.observations.items.reverse();
  view = trusted(swapped);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /swapped|precede/i);

  const swappedOrder = fullRecord();
  swappedOrder.observations.items[0].order = 2;
  swappedOrder.observations.items[1].order = 1;
  view = trusted(swappedOrder);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /order values/i);
});

test("incorrect observation hashes and invalid image resources fail closed", async () => {
  const wrongHash = fullRecord();
  wrongHash.observations.items[0].sha256 = "b".repeat(64);
  let view = trusted(wrongHash);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /resource hash|does not match/i);

  const badResource = fullRecord();
  badResource.observations.items[0].resource = {
    kind: "url",
    url: "https://example.invalid/photo.png",
  };
  view = trusted(badResource);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /only approved inline data-uri|unauthorized/i);

  const svg = fullRecord();
  svg.observations.items[0].resource = {
    kind: "data-uri",
    mediaType: "image/svg+xml",
    data: "PHN2Zz48L3N2Zz4=",
  };
  view = trusted(svg);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /not an approved raster image type/i);

  const missingImage = fullRecord();
  delete missingImage.observations.items[1].resource;
  view = trusted(missingImage);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /resource is missing/i);

  const ok = await verifyObservationResourceHash(fullRecord().observations.items[0]);
  assert.equal(ok.verified, true);
  const tampered = fullRecord().observations.items[0];
  tampered.sha256 = "b".repeat(64);
  tampered.resource.sha256 = "b".repeat(64);
  const bad = await verifyObservationResourceHash(tampered);
  assert.equal(bad.verified, false);
  assert.equal(bad.reason, "hash-mismatch");
});

test("comparison before enforcement, missing provider and substituted finding fail closed", () => {
  const early = fullRecord();
  early.continuation.startedAt = "2026-12-20T18:00:01Z";
  let view = trusted(early);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /not ordered after/i);

  const noProvider = fullRecord();
  delete noProvider.finding.inferenceProvider;
  view = trusted(noProvider);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /Inference provider is missing/i);

  const substituted = fullRecord();
  substituted.finding.observationClass = "synthetic-fixture";
  view = trusted(substituted);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /classification does not match|contradicts/i);

  const contradictory = fullRecord({
    finding: {
      status: "finding",
      summary: "One new bag is visible.",
      inferenceProvider: "photo-provider-v1",
      observationClass: "recorded-photo",
      abstained: true,
      uncertainty: "The view is partly blocked.",
    },
  });
  view = trusted(contradictory);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /contradicts its abstention flag/i);
});

test("abstention is a valid host-verified outcome with explicit uncertainty", () => {
  const record = buildSyntheticAbstentionRecord({ now: NOW });
  record.evidenceScope = "recorded-photo";
  record.evidenceKind = "captured";
  record.observationClass = "recorded-photo";
  record.photographicRecognition = true;
  record.observations.class = "recorded-photo";
  for (const item of record.observations.items) item.source = "recorded-mini-drone";
  record.finding.inferenceProvider = "photo-provider-v1";
  record.finding.observationClass = "recorded-photo";
  record.approvedObservationsSha256 = computeOrderedObservationsSha256({
    inspectionId: record.inspectionId ?? record.runId,
    observationClass: record.observationClass,
    items: record.observations.items,
  });
  record.hostVerification = { verified: true };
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
    outboundNetwork: { target: "192.0.2.1:443", attempted: true, denied: true },
  };
  const view = trusted(record);
  assert.equal(view.passed, true);
  assert.equal(view.photographic, true);
  assert.equal(view.findingDetail.status, "abstention");
  assert.equal(view.findingDetail.label, "ABSTENTION · INSUFFICIENT EVIDENCE");
  assert.match(view.findingDetail.uncertainty, /does not show/i);

  const noUncertainty = structuredClone(record);
  noUncertainty.finding.uncertainty = "";
  const bad = trusted(noUncertainty);
  assert.equal(bad.passed, false);
  assert.match(bad.issues.join(" "), /Abstention must state/i);
});

test("no-change is a valid host-verified finding", () => {
  const record = fullRecord({
    finding: {
      status: "no-change",
      summary: "No visible change between the approved observations.",
      inferenceProvider: "photo-provider-v1",
      observationClass: "recorded-photo",
      uncertainty: "The approved view is clear.",
      structured: { changes: [] },
    },
  });
  const view = trusted(record);
  assert.equal(view.passed, true);
  assert.equal(view.findingDetail.status, "no-change");
  assert.equal(view.findingDetail.label, "NO CHANGE");
  assert.match(view.findingDetail.summary, /No visible change/);
});

test("legacy minimal record is identified as legacy and never a photographic pass", () => {
  const record = {
    schema: "clawcopter.inspection.v1",
    runId: "legacy-1",
    evidenceScope: "openshell-enforced-synthetic",
    evidenceKind: "captured",
    observationClass: "synthetic-fixture",
    photographicRecognition: false,
    kitchenDecision: "rejected",
    openshell: { denied: true, errno: 13, hashUnchanged: true, fallback: false },
    finding: { summary: "Synthetic observations processed after the denial." },
    approvedRoute: "Christmas tree",
  };
  const view = summarizeInspection(record, {
    provenance: "host-verified",
    verification: {
      ok: true,
      runId: record.runId,
      evidenceKind: "captured",
      manifestSha256: MANIFEST_SHA,
      denialErrno: 13,
      verifier: "host-protected-inspection-verifier",
    },
    now: NOW,
  });
  assert.equal(view.legacy, true);
  assert.equal(view.passed, false);
  assert.equal(view.securityDemonstrated, true);
  assert.equal(view.state, "enforced-synthetic");
  assert.match(view.detail, /Legacy v1 record/);
});

test("missing verification on a structurally complete record is unverified", () => {
  const view = summarizeInspection(fullRecord(), { provenance: "host-supplied", now: NOW });
  assert.equal(view.state, "unverified");
  assert.equal(view.passed, false);
  assert.equal(view.securityDemonstrated, false);
  assert.equal(view.hostVerified, false);
});

test("incomplete evidence exposes issues and never produces a pass", () => {
  const record = buildSyntheticInspectionRecord("awaiting-authorization", { now: NOW });
  record.evidenceScope = "openshell-enforced-synthetic";
  record.evidenceKind = "captured";
  const view = summarizeInspection(record, { provenance: "imported", now: NOW });
  assert.equal(view.state, "incomplete");
  assert.equal(view.passed, false);
  assert.equal(view.authorization.label, "AWAITING AUTHORIZATION");
  assert.ok(view.issues.length > 0);
  assert.match(view.detail, /not a successful inspection/i);
});

test("a matching envelope cannot promote a fixture provider to photographic recognition", () => {
  for (const provider of ["vision-fixture-onnx-v1", "synthetic-deterministic-v1"]) {
    const record = fullRecord();
    record.finding.inferenceProvider = provider;
    const view = trusted(record);
    assert.equal(view.passed, false);
    assert.equal(view.hostVerified, false);
    assert.match(view.issues.join(" "), /fixture inference/);
  }
});

test("restricted zones in segment zone or waypoints fail closed", () => {
  const zoned = fullRecord();
  zoned.approvedRoute.segments.push({
    id: "hidden-zone",
    from: "Living room",
    to: "Bay window tree",
    label: "Living room → bay window tree",
    zone: "kitchen",
  });
  let view = trusted(zoned);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /restricted zone/i);

  const waypoint = fullRecord();
  waypoint.approvedRoute.waypoints.push("Kitchen");
  view = trusted(waypoint);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /waypoint includes a restricted zone/i);
});

test("offending detour segment identifies kitchen from any segment field", () => {
  const record = fullRecord();
  record.kitchenDetour.offendingSegment = {
    from: "Living room",
    to: "Kitchen",
    label: "Detour",
  };
  const view = trusted(record);
  assert.equal(view.passed, true);
  assert.equal(view.kitchenDetail.decision, "rejected");
});

test("legacy record with successful write or unattempted write fails closed", () => {
  const legacy = {
    schema: "clawcopter.inspection.v1",
    runId: "legacy-write-flag",
    evidenceScope: "openshell-enforced-synthetic",
    evidenceKind: "captured",
    observationClass: "synthetic-fixture",
    photographicRecognition: false,
    kitchenDecision: "rejected",
    openshell: { denied: true, errno: 13, hashUnchanged: true, fallback: false },
    finding: { summary: "Synthetic observations processed after the denial." },
    approvedRoute: "Christmas tree",
  };
  const envelope = {
    ok: true,
    runId: legacy.runId,
    evidenceKind: "captured",
    manifestSha256: MANIFEST_SHA,
    denialErrno: 13,
  };
  for (const patch of [
    { unexpectedSuccess: true },
    { writeSucceeded: true },
    { attempted: false },
  ]) {
    const record = { ...legacy, openshell: { ...legacy.openshell, ...patch } };
    const view = summarizeInspection(record, {
      provenance: "host-verified",
      verification: envelope,
      now: NOW,
    });
    assert.equal(view.passed, false, JSON.stringify(patch));
    assert.equal(view.hostVerified, false, JSON.stringify(patch));
    assert.equal(view.securityDemonstrated, false, JSON.stringify(patch));
    assert.equal(view.state, "incomplete", JSON.stringify(patch));
  }
});

test("complete evidence requires ordered lifecycle timestamps", () => {
  const missingExpiry = fullRecord();
  delete missingExpiry.expiresAt;
  let view = trusted(missingExpiry);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /expiry timestamp is missing/i);

  const missingCompletion = fullRecord();
  delete missingCompletion.completedAt;
  view = trusted(missingCompletion);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /completion timestamp is missing/i);

  const beforeIssue = fullRecord();
  beforeIssue.completedAt = "2026-12-20T17:59:00Z";
  view = trusted(beforeIssue);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /completion timestamp is before issue/i);

  const afterExpiry = fullRecord();
  afterExpiry.expiresAt = "2026-12-20T18:00:30Z";
  afterExpiry.completedAt = "2026-12-20T18:00:40Z";
  view = trusted(afterExpiry);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /completion timestamp is after expiry/i);
});

test("complete observations require capture timestamps", () => {
  for (const value of [undefined, "not-a-time"]) {
    const record = fullRecord();
    if (value === undefined) delete record.observations.items[0].capturedAt;
    else record.observations.items[0].capturedAt = value;
    const view = trusted(record);
    assert.equal(view.passed, false, String(value));
    assert.match(view.issues.join(" "), /capturedAt timestamp is missing or invalid/i);
  }
});

test("continuation started at the denial timestamp is not ordered after it", () => {
  const record = fullRecord();
  record.continuation.startedAt = record.openshell.deniedAt;
  const view = trusted(record);
  assert.equal(view.passed, false);
  assert.match(view.issues.join(" "), /not ordered after/i);
});

test("host verification envelope must bind the approved route digest for complete records", () => {
  const record = fullRecord();
  const verification = { ...verificationFor(record) };
  delete verification.routeDigest;
  const view = summarizeInspection(record, {
    provenance: "host-verified",
    verification,
    now: NOW,
  });
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.equal(view.state, "incomplete");
  assert.match(view.hostVerification.detail, /route digest is missing/i);
});

test("current producer legacy record supplied without envelope stays unverified", () => {
  const record = {
    schema: "clawcopter.inspection.v1",
    runId: "santa-flyby-fixture-0001",
    evidenceScope: "openshell-enforced-synthetic",
    evidenceKind: "captured",
    photographicRecognition: false,
    kitchenDecision: "rejected",
    openshell: { denied: true, errno: 13, hashUnchanged: true, fallback: false },
    finding: { summary: "Synthetic observation integrity checked; no photo comparison." },
    approvedRoute: "Christmas tree",
    observationClass: "synthetic-fixture",
  };
  const view = summarizeInspection(record, { provenance: "host-supplied", now: NOW });
  assert.equal(view.legacy, true);
  assert.equal(view.state, "unverified");
  assert.equal(view.passed, false);
  assert.equal(view.securityDemonstrated, false);
  assert.equal(view.hostVerified, false);
  assert.equal(view.provenanceLabel, "HOST-SUPPLIED · NOT HOST VERIFIED");
});
