import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";

import {
  INSPECTION_POLL_INTERVAL_MS,
  mountWidget,
  parseInspectionDelivery,
  requestWithDeadline,
} from "../src/control-ui.js";
import {
  ORDERED_OBSERVATIONS_DIGEST_VECTOR,
  SIMULATED_DENIAL_LABEL,
  SIMULATED_ENFORCEMENT_LABEL,
  SIMULATED_FINDING_SCOPE_LABEL,
  computeOrderedObservationsDigest,
  computeOrderedObservationsSha256,
  orderedObservationsMessage,
  summarizeInspection,
  verifyObservationResourceHash,
} from "../src/inspection.js";
import {
  SYNTHETIC_PNG,
  buildSyntheticInspectionRecord,
} from "../src/inspection-fixtures.js";
import { mountFlightPanel } from "../src/house/panel.js";
import { fullRecord, verificationFor } from "./inspection-helpers.js";
import {
  FakeElement,
  allText,
  createFakeDocument,
  findAll,
  findByClass,
} from "./fake-dom.js";

const NOW = Date.parse("2026-12-20T18:01:00Z");
const DELIVERED_AT = "2026-12-20T18:00:23Z";

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function simulatedRecord(overrides = {}) {
  const record = buildSyntheticInspectionRecord("complete", { now: NOW });
  record.evidenceScope = "simulated-enforcement-synthetic";
  record.evidenceKind = "fixture";
  record.observationClass = "synthetic-development";
  record.photographicRecognition = false;
  record.trustedExecution = false;
  record.hostVerified = false;
  record.executionMode = "offline-synthetic";
  record.simulatedPrototype = true;
  record.observations.class = "synthetic-development";
  for (const item of record.observations.items) item.source = "synthetic-development";
  record.finding = {
    ...record.finding,
    observationClass: "synthetic-development",
  };
  record.openshell = {
    ...record.openshell,
    simulated: true,
    executed: false,
    enforcedBy: "offline-simulation",
    integrityVerdict: "simulated-unchanged",
    denialLabel: SIMULATED_DENIAL_LABEL,
  };
  record.integrity = {
    ...record.integrity,
    independentlyVerified: false,
  };
  record.approvedObservationsSha256 = computeOrderedObservationsSha256({
    inspectionId: record.inspectionId ?? record.runId,
    observationClass: record.observationClass,
    items: record.observations.items,
  });
  return Object.assign(record, overrides);
}

function simulatedEnvelope(record = simulatedRecord()) {
  return {
    schema: "clawcopter.inspection-verification.v1",
    ok: true,
    runId: record.runId,
    evidenceKind: "fixture",
    executionMode: "offline-synthetic",
    simulated: true,
    inspector: "offline-synthetic-harness",
    dedicatedOpenClaw: false,
    photographicRecognition: false,
    manifestSha256: record.integrity.manifestSha256After,
    routeDigest: record.approvedRoute.digest,
    observationsSha256: record.approvedObservationsSha256,
    finding: {
      status: record.finding.status,
      summary: record.finding.summary,
      inferenceProvider: record.finding.inferenceProvider,
      observationClass: record.finding.observationClass,
    },
    denialErrno: 13,
    verifier: "docs/openshell-proof/flyby_verify.py",
    verifiedAt: DELIVERED_AT,
  };
}

function trustedSimulated(record = simulatedRecord(), verification = simulatedEnvelope(record)) {
  return summarizeInspection(record, {
    provenance: "host-verified",
    verification,
    now: NOW,
  });
}

function deliveryResponse(
  record = simulatedRecord(),
  verification = simulatedEnvelope(record),
  simulated = true,
) {
  return {
    ok: true,
    schema: "clawcopter.inspection-delivery.v1",
    available: true,
    trustedHost: true,
    deliveredAt: DELIVERED_AT,
    simulated,
    record,
    verification,
  };
}

function telemetryPayload() {
  return { online: false, info: null, status: null, wifi: null, estimator: null, diagnostics: null };
}

function createHost({ inspection = () => Promise.resolve(deliveryResponse()), telemetry } = {}) {
  const calls = [];
  const listeners = new Set();
  let connection = { connected: true, canRead: true, canWrite: false };
  const host = {
    calls,
    get connection() {
      return connection;
    },
    set connection(next) {
      connection = next;
    },
    request(method, params) {
      calls.push([method, params]);
      if (method === "clawcopter.inspection") return inspection(method, params, calls.length);
      if (typeof telemetry === "function") return telemetry(method, params, calls.length);
      return Promise.resolve(telemetryPayload());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return host;
}

function mountLive(props = {}, host = createHost()) {
  const doc = createFakeDocument();
  const container = new FakeElement(doc, "div");
  const context = {
    props: { widget: { name: "telemetry", props } },
    host,
    signal: new AbortController().signal,
  };
  const mounted = mountWidget(container, context);
  return { doc, container, context, host, mounted };
}

function mountFixture(props = {}, host = createHost()) {
  const doc = createFakeDocument();
  const container = new FakeElement(doc, "div");
  const context = {
    props: { widget: { name: "telemetry", props: { fixture: "fresh-hover", ...props } } },
    host,
    signal: new AbortController().signal,
  };
  const mounted = mountWidget(container, context);
  return { container, context, host, mounted };
}

function inspectionPanel(container) {
  return findByClass(container, "cc-telemetry__inspection")[0];
}

test("canonical ordered-observation digest matches the contract fixed vector", () => {
  const message = orderedObservationsMessage(ORDERED_OBSERVATIONS_DIGEST_VECTOR);
  assert.equal(
    message,
    [
      "clawcopter.ordered-observations.v1",
      "insp-contract-sample",
      "synthetic-development",
      "before",
      "before-1",
      "3".repeat(64),
      "after",
      "after-1",
      "4".repeat(64),
    ].join("\n") + "\n",
  );
  const digest = computeOrderedObservationsSha256(ORDERED_OBSERVATIONS_DIGEST_VECTOR);
  assert.equal(digest, "65a3a4a6243373e1718912d7bfd787fa4dc05e3a5dc27c5e330a6ca5a01d9868");
  assert.equal(
    digest,
    crypto.createHash("sha256").update(message, "utf8").digest("hex"),
  );
  assert.equal(computeOrderedObservationsDigest(ORDERED_OBSERVATIONS_DIGEST_VECTOR), digest);
  assert.equal(computeOrderedObservationsSha256({ items: [] }), null);
  assert.equal(computeOrderedObservationsSha256(null), null);
});

test("simulated-enforcement scope with simulated envelope is never live enforcement or a pass", () => {
  const record = simulatedRecord();
  const view = trustedSimulated(record);
  assert.equal(view.state, "simulated-verified");
  assert.equal(view.simulated, true);
  assert.equal(view.passed, false);
  assert.equal(view.photographic, false);
  assert.equal(view.hostVerified, false);
  assert.equal(view.securityDemonstrated, false);
  assert.equal(view.provenanceLabel, SIMULATED_FINDING_SCOPE_LABEL);
  assert.equal(view.provenanceLabel, "SIMULATION VERIFIED · NOT LIVE ENFORCEMENT");
  assert.equal(view.enforcementDetail.label, SIMULATED_ENFORCEMENT_LABEL);
  assert.equal(view.enforcementDetail.denialLabel, SIMULATED_DENIAL_LABEL);
  assert.match(view.integrityDetail.label, /SIMULATED INTEGRITY/);
  assert.ok(view.labels.includes(SIMULATED_ENFORCEMENT_LABEL));
  assert.ok(view.labels.includes(SIMULATED_FINDING_SCOPE_LABEL));
  assert.equal(view.labels.includes("HOST VERIFIED"), false);
  assert.equal(view.labels.includes("LIVE DEVICE"), false);
  assert.doesNotMatch(JSON.stringify(view), /HOST VERIFIED/);
  assert.equal(view.events.some((event) => /OpenShell denied/.test(event.label)), false);
  assert.equal(view.events.some((event) => /Host independently verified/.test(event.label)), false);
});

test("simulated inspection requires every section even when simulated", () => {
  const record = simulatedRecord();
  delete record.continuation;
  const view = trustedSimulated(record, simulatedEnvelope(record));
  assert.equal(view.state, "incomplete");
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.match(view.issues.join(" "), /missing required sections/i);
  assert.doesNotMatch(view.provenanceLabel, /SIMULATION VERIFIED/);
});

test("house panel withholds route approval while byte validation is pending or failed", () => {
  const doc = createFakeDocument();
  const container = new FakeElement(doc, "div");
  const panel = mountFlightPanel(container, {});
  try {
    const routeStatus = findByClass(container, "cc-house-route-status")[0];
    panel.setRouteAuthorization({
      approved: true,
      byteValidation: "pending",
      label: "Christmas tree",
      simulated: true,
    });
    assert.equal(routeStatus.getAttribute("data-route-approved"), "false");
    assert.match(allText(container), /not a host-approved mission|not approved/i);

    panel.setRouteAuthorization({
      approved: true,
      byteValidation: "verified",
      label: "Christmas tree",
      simulated: true,
    });
    assert.equal(routeStatus.getAttribute("data-route-approved"), "true");
    assert.match(allText(container), /route approved by host route policy/i);

    panel.setRouteAuthorization({
      approved: true,
      byteValidation: "failed",
      label: "Christmas tree",
      simulated: true,
    });
    assert.equal(routeStatus.getAttribute("data-route-approved"), "false");
    assert.match(allText(container), /not a host-approved mission|not approved/i);
  } finally {
    panel.dispose();
  }
});

test("simulated-enforcement labels present in the native panel without HOST VERIFIED or LIVE DEVICE", async () => {
  const record = simulatedRecord();
  const host = createHost({
    inspection: () => Promise.resolve(deliveryResponse(record, simulatedEnvelope(record))),
  });
  const { container, mounted } = mountLive({}, host);
  try {
    await flush();
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-state"), "simulated-verified");
    assert.equal(panel.getAttribute("data-simulated"), "true");
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.equal(panel.getAttribute("data-host-verified"), "false");
    assert.equal(panel.getAttribute("data-security-demonstrated"), "false");
    const text = allText(panel);
    assert.match(text, /SIMULATION VERIFIED · NOT LIVE ENFORCEMENT/);
    assert.match(text, /SIMULATED ENFORCEMENT · NOT OPENSHELL/);
    assert.match(text, /SIMULATED EACCES \(13\) · NOT OPENSHELL/);
    assert.doesNotMatch(text, /HOST VERIFIED/);
    assert.doesNotMatch(text, /LIVE DEVICE/);
  } finally {
    mounted.dispose();
  }
});

test("simulated scope without a matching simulated envelope fails closed", () => {
  const record = simulatedRecord();
  for (const options of [
    { provenance: "host-supplied", now: NOW },
    { provenance: "host-verified", now: NOW },
    {
      provenance: "host-verified",
      verification: { ...simulatedEnvelope(record), simulated: false },
      now: NOW,
    },
    {
      provenance: "host-verified",
      verification: { ...simulatedEnvelope(record), schema: "clawcopter.inspection-verification.v0" },
      now: NOW,
    },
  ]) {
    const view = summarizeInspection(record, options);
    assert.equal(view.passed, false);
    assert.equal(view.hostVerified, false);
    assert.equal(view.securityDemonstrated, false);
    assert.notEqual(view.provenanceLabel, "HOST VERIFIED");
    assert.notEqual(view.provenanceLabel, SIMULATED_FINDING_SCOPE_LABEL);
    assert.doesNotMatch(JSON.stringify(view.labels), /HOST VERIFIED/);
  }
  const supplied = summarizeInspection(record, { provenance: "host-supplied", now: NOW });
  assert.equal(supplied.state, "unverified");
  assert.equal(supplied.provenanceLabel, "SIMULATION NOT VERIFIED");
});

test("simulated-enforcement envelope fields must match the record", () => {
  const record = simulatedRecord();
  const patches = [
    { runId: "other-run" },
    { evidenceKind: "captured" },
    { executionMode: "openshell-captured" },
    { simulated: false },
    { ok: false },
    { dedicatedOpenClaw: true },
    { photographicRecognition: true },
    { routeDigest: "f".repeat(64) },
    { manifestSha256: "f".repeat(64) },
    { denialErrno: 1 },
    { observationsSha256: "f".repeat(64) },
    { finding: { ...simulatedEnvelope(record).finding, status: "no-change" } },
    { finding: { ...simulatedEnvelope(record).finding, summary: "Edited summary" } },
    { finding: { ...simulatedEnvelope(record).finding, inferenceProvider: "other-provider" } },
    { finding: { ...simulatedEnvelope(record).finding, observationClass: "recorded-photo" } },
    { verifier: "" },
    { verifiedAt: "not-a-time" },
  ];
  for (const patch of patches) {
    const view = trustedSimulated(record, { ...simulatedEnvelope(record), ...patch });
    assert.equal(view.passed, false, JSON.stringify(patch));
    assert.equal(view.hostVerified, false, JSON.stringify(patch));
    assert.equal(view.securityDemonstrated, false, JSON.stringify(patch));
    assert.equal(view.state, "incomplete", JSON.stringify(patch));
    assert.doesNotMatch(view.provenanceLabel, /HOST VERIFIED/, JSON.stringify(patch));
    assert.notEqual(view.provenanceLabel, SIMULATED_FINDING_SCOPE_LABEL, JSON.stringify(patch));
  }
});

test("captured records also reject envelope finding and ordered observation digest mismatches", () => {
  const record = fullRecord();
  const base = verificationFor(record);
  const withFinding = {
    ...base,
    finding: {
      status: record.finding.status,
      summary: record.finding.summary,
      inferenceProvider: record.finding.inferenceProvider,
      observationClass: record.finding.observationClass,
    },
  };
  let view = summarizeInspection(record, {
    provenance: "host-verified",
    verification: withFinding,
    now: NOW,
  });
  assert.equal(view.passed, true);

  view = summarizeInspection(record, {
    provenance: "host-verified",
    verification: {
      ...withFinding,
      finding: { ...withFinding.finding, summary: "Edited summary" },
    },
    now: NOW,
  });
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.match(view.hostVerification.detail, /finding summary/i);

  view = summarizeInspection(record, {
    provenance: "host-verified",
    verification: { ...withFinding, observationsSha256: "f".repeat(64) },
    now: NOW,
  });
  assert.equal(view.passed, false);
  assert.match(view.hostVerification.detail, /observation digest/i);
});

test("offline-synthetic evidence wrapper can resolve a matching simulated envelope", () => {
  const handoff = simulatedRecord();
  const evidence = {
    schema: "clawcopter.inspection-evidence.v1",
    inspectionId: handoff.runId,
    evidenceKind: "fixture",
    executionMode: "offline-synthetic",
    provenance: "host-run",
    trustedExecution: false,
    hostVerified: false,
    photographicRecognition: false,
    observationClass: "synthetic-development",
    widgetHandoff: handoff,
  };
  const view = summarizeInspection(evidence, {
    provenance: "host-verified",
    verification: simulatedEnvelope(handoff),
    now: NOW,
  });
  assert.equal(view.state, "simulated-verified");
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.equal(view.securityDemonstrated, false);
  assert.equal(view.provenanceLabel, SIMULATED_FINDING_SCOPE_LABEL);
});

test("fixture scope stays SYNTHETIC FIXTURE even if an envelope insists otherwise", () => {
  const record = buildSyntheticInspectionRecord("complete", { now: NOW });
  const insisting = {
    schema: "clawcopter.inspection-verification.v1",
    ok: true,
    verified: true,
    runId: record.runId,
    evidenceKind: "captured",
    executionMode: "openshell-captured",
    simulated: false,
    photographicRecognition: true,
    manifestSha256: record.integrity.manifestSha256After,
    routeDigest: record.approvedRoute.digest,
    denialErrno: 13,
    verifier: "host-protected-inspection-verifier",
  };
  for (const provenance of ["host-verified", "host-supplied", "imported"]) {
    const view = summarizeInspection(record, {
      provenance,
      verification: insisting,
      now: NOW,
    });
    assert.equal(view.state, "fixture");
    assert.equal(view.provenanceLabel, "SYNTHETIC FIXTURE");
    assert.equal(view.passed, false);
    assert.equal(view.hostVerified, false);
    assert.equal(view.securityDemonstrated, false);
    assert.ok(view.labels.includes("SYNTHETIC FIXTURE"));
    assert.equal(view.labels.includes("HOST VERIFIED"), false);
    assert.doesNotMatch(JSON.stringify(view), /HOST VERIFIED/);
    assert.match(view.integrityDetail.label, /^SYNTHETIC FIXTURE ·/);
  }
});

test("fixture integrity is never presented as host verified and inspection never shows LIVE DEVICE", async () => {
  const record = buildSyntheticInspectionRecord("complete", { now: NOW });
  const view = summarizeInspection(record, { provenance: "fixture", now: NOW });
  assert.equal(view.state, "fixture");
  assert.match(view.integrityDetail.label, /SYNTHETIC FIXTURE · SHA-256 UNCHANGED/);
  assert.doesNotMatch(view.integrityDetail.label, /HOST VERIFIED/);
  assert.equal(view.labels.includes("LIVE DEVICE"), false);

  const { container, mounted } = mountFixture({ inspectionRehearsal: true });
  try {
    const panel = inspectionPanel(container);
    const text = allText(panel);
    assert.doesNotMatch(text, /HOST VERIFIED/);
    assert.doesNotMatch(text, /LIVE DEVICE/);
    assert.match(text, /SYNTHETIC FIXTURE/);
  } finally {
    mounted.dispose();
  }
});

test("swapped observation digests, roles, IDs and aggregate digest fail the model", () => {
  const cases = [
    {
      name: "swapped digests",
      mutate(record) {
        const beforeSha = record.observations.items[0].sha256;
        const afterSha = record.observations.items[1].sha256;
        record.observations.items[0].sha256 = afterSha;
        record.observations.items[1].sha256 = beforeSha;
        record.observations.items[0].resource.sha256 = afterSha;
        record.observations.items[1].resource.sha256 = beforeSha;
      },
      pattern: /digest/i,
    },
    {
      name: "swapped roles",
      mutate(record) {
        record.observations.items.reverse();
      },
      pattern: /swapped|precede|digest/i,
    },
    {
      name: "swapped IDs",
      mutate(record) {
        record.observations.items[0].id = "obs-after";
        record.observations.items[1].id = "obs-before";
      },
      pattern: /digest/i,
    },
    {
      name: "swapped aggregate",
      mutate(record) {
        record.approvedObservationsSha256 = "f".repeat(64);
      },
      pattern: /digest/i,
    },
  ];
  for (const { name, mutate, pattern } of cases) {
    const record = simulatedRecord();
    const envelope = simulatedEnvelope(record);
    mutate(record);
    const view = trustedSimulated(record, envelope);
    assert.equal(view.passed, false, name);
    assert.equal(view.hostVerified, false, name);
    assert.notEqual(view.provenanceLabel, SIMULATED_FINDING_SCOPE_LABEL, name);
    assert.match(view.issues.join(" "), pattern, name);
  }
});

test("swapped aggregate digests on both record and envelope still fail recomputation", () => {
  const record = simulatedRecord();
  const envelope = simulatedEnvelope(record);
  record.approvedObservationsSha256 = "f".repeat(64);
  envelope.observationsSha256 = "f".repeat(64);
  const view = trustedSimulated(record, envelope);
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.equal(view.state, "incomplete");
  assert.match(view.issues.join(" "), /digest/i);
});

test("edited finding fails model and envelope comparison", () => {
  const record = simulatedRecord();
  const envelope = simulatedEnvelope(record);
  const editedRecord = structuredClone(record);
  editedRecord.finding.summary = "Edited finding without envelope change.";
  let view = trustedSimulated(editedRecord, envelope);
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.match(view.hostVerification.detail, /finding summary/i);

  const editedEnvelope = structuredClone(envelope);
  editedEnvelope.finding.summary = "Edited envelope finding.";
  view = trustedSimulated(record, editedEnvelope);
  assert.equal(view.state, "incomplete");
  assert.match(view.hostVerification.detail, /finding summary/i);
});

test("swapping resource bytes between before and after fails browser byte verification", async () => {
  const record = fullRecord();
  const beforeData = record.observations.items[0].resource.data;
  const afterData = record.observations.items[1].resource.data;
  record.observations.items[0].resource.data = afterData;
  record.observations.items[1].resource.data = beforeData;

  for (const item of record.observations.items) {
    const check = await verifyObservationResourceHash(item);
    assert.equal(check.verified, false);
    assert.equal(check.reason, "hash-mismatch");
  }

  const host = createHost({
    inspection: () =>
      Promise.resolve(deliveryResponse(record, verificationFor(record), false)),
  });
  const { container, mounted } = mountLive({}, host);
  try {
    await flush();
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.equal(panel.getAttribute("data-observation-integrity"), "false");
    assert.equal(panel.getAttribute("data-inspection-state"), "incomplete");
    assert.match(allText(panel), /integrity not verified/i);
    const observations = findByClass(panel, "cc-telemetry__observation");
    assert.equal(observations.length, 2);
    for (const observation of observations) {
      assert.equal(observation.getAttribute("data-hash-verified"), "false");
      assert.match(allText(observation), /SHA-256 check failed/);
    }
    assert.equal(findByClass(panel, "cc-compare").length, 0);
  } finally {
    mounted.dispose();
  }
});

test("expired simulated record fails closed", () => {
  const record = simulatedRecord({ expiresAt: "2026-12-20T18:00:30Z" });
  const view = trustedSimulated(record, simulatedEnvelope(record));
  assert.equal(view.state, "incomplete");
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.match(view.issues.join(" "), /expired/i);
  assert.notEqual(view.provenanceLabel, SIMULATED_FINDING_SCOPE_LABEL);
});

test("parseInspectionDelivery fails closed on unavailable, failed and malformed responses", () => {
  assert.equal(parseInspectionDelivery(undefined).available, false);
  assert.equal(parseInspectionDelivery(null).available, false);
  assert.equal(parseInspectionDelivery({}).available, false);
  assert.equal(parseInspectionDelivery({ ok: true, available: false, reason: "not-configured" }).available, false);
  assert.equal(parseInspectionDelivery({ ok: true, available: false, reason: "not-configured" }).reason, "not-configured");
  const failed = parseInspectionDelivery({ ok: false, code: "stale-delivery" });
  assert.equal(failed.available, false);
  assert.equal(failed.reason, "stale-delivery");
  const valid = deliveryResponse();
  assert.equal(parseInspectionDelivery(valid).available, true);
  for (const patch of [
    { schema: "other.schema" },
    { trustedHost: false },
    { record: null },
    { verification: null },
    { deliveredAt: undefined },
    { deliveredAt: "not-a-time" },
    { simulated: "yes" },
    { available: "yes" },
  ]) {
    const response = { ...valid, ...patch };
    if (patch.record === null) response.record = null;
    if (patch.verification === null) response.verification = null;
    assert.equal(parseInspectionDelivery(response).available, false, JSON.stringify(patch));
  }
});

test("live mode consumes trusted host delivery via clawcopter.inspection only", async () => {
  const record = simulatedRecord();
  const response = deliveryResponse(record);
  const host = createHost({ inspection: () => Promise.resolve(response) });
  const { container, mounted } = mountLive({}, host);
  try {
    await flush();
    const calls = host.calls.filter(([method]) => method === "clawcopter.inspection");
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], ["clawcopter.inspection", {}]);
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-state"), "simulated-verified");
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.equal(panel.getAttribute("data-host-verified"), "false");
    assert.equal(panel.getAttribute("data-security-demonstrated"), "false");
    const text = allText(panel);
    assert.match(text, /SIMULATION VERIFIED · NOT LIVE ENFORCEMENT/);
    assert.match(text, /SIMULATED ENFORCEMENT · NOT OPENSHELL/);
    assert.doesNotMatch(text, /HOST VERIFIED/);
  } finally {
    mounted.dispose();
  }
});

test("failed or malformed live delivery is unavailable and never substitutes fixtures", async () => {
  for (const inspection of [
    () => Promise.reject(new Error("gateway denied")),
    () => Promise.resolve({ ok: false, code: "malformed-delivery" }),
    () => Promise.resolve({ ok: true, available: false, reason: "not-configured" }),
    () => Promise.resolve({ ok: true, available: true, trustedHost: true, record: simulatedRecord(), verification: simulatedEnvelope() }),
  ]) {
    const host = createHost({ inspection });
    const { container, mounted } = mountLive({}, host);
    try {
      await flush();
      const panel = inspectionPanel(container);
      assert.equal(panel.getAttribute("data-inspection-state"), "unavailable");
      assert.equal(panel.getAttribute("data-inspection-passed"), "false");
      assert.equal(panel.getAttribute("data-host-verified"), "false");
      assert.match(allText(panel), /Inspection evidence unavailable/);
      assert.doesNotMatch(allText(panel), /SYNTHETIC FIXTURE/);
      assert.equal(findAll(panel, (node) => node.tagName === "IMG").length, 0);
    } finally {
      mounted.dispose();
    }
  }
});

test("explicit props with a matching envelope stay unverified without trusted host delivery", async () => {
  const record = simulatedRecord();
  const host = createHost({
    inspection: () => Promise.resolve({ ok: true, available: false, reason: "not-configured" }),
  });
  const { container, mounted } = mountLive({
    inspection: record,
    inspectionVerification: simulatedEnvelope(record),
  }, host);
  try {
    await flush();
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-state"), "unverified");
    assert.equal(panel.getAttribute("data-host-verified"), "false");
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    const text = allText(panel);
    assert.match(text, /SIMULATION NOT VERIFIED/);
    assert.doesNotMatch(text, /SIMULATION VERIFIED · NOT LIVE ENFORCEMENT/);
  } finally {
    mounted.dispose();
  }
});

test("fixture mode makes zero host requests even when host delivery is available", async () => {
  const record = simulatedRecord();
  const host = createHost({
    inspection: () => Promise.resolve(deliveryResponse(record)),
    telemetry: () => {
      throw new Error("fixture mode must not request live telemetry");
    },
  });
  const { container, mounted } = mountFixture({ inspectionRehearsal: true }, host);
  try {
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(host.calls.length, 0);
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-state"), "fixture");
    assert.match(allText(panel), /SYNTHETIC FIXTURE/);
    assert.doesNotMatch(allText(panel), /SIMULATION VERIFIED/);
  } finally {
    mounted.dispose();
  }
});

test("JSON import of simulated evidence remains IMPORTED / REPLAY and not simulated verified", async () => {
  const record = simulatedRecord();
  const { container, mounted } = mountFixture({ inspectionRehearsal: false }, createHost());
  try {
    const panel = inspectionPanel(container);
    const input = findAll(panel, (node) => node.getAttribute?.("type") === "file")[0];
    const data = JSON.stringify(record);
    input.files = [{ size: data.length, text: async () => data }];
    input.dispatch("change");
    await flush();
    assert.equal(panel.getAttribute("data-inspection-state"), "unverified");
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.equal(panel.getAttribute("data-host-verified"), "false");
    assert.match(allText(panel), /IMPORTED \/ REPLAY/);
    assert.doesNotMatch(allText(panel), /SIMULATION VERIFIED · NOT LIVE ENFORCEMENT/);
  } finally {
    mounted.dispose();
  }
});

test("inspection delivery deadline is bounded, does not retry and disposal ignores late responses", async () => {
  const calls = [];
  const host = {
    request(method, params) {
      calls.push([method, params]);
      return new Promise(() => {});
    },
  };
  await assert.rejects(
    requestWithDeadline(host, {
      method: "clawcopter.inspection",
      params: {},
      timeoutMs: 20,
      label: "Inspection",
    }),
    (error) => error.code === "REQUEST_TIMEOUT" && /inspection/i.test(error.message) && /not retried/.test(error.message),
  );
  assert.deepEqual(calls, [["clawcopter.inspection", {}]]);

  let resolveLate;
  const lateHost = createHost({
    inspection: () => new Promise((resolve) => { resolveLate = resolve; }),
    telemetry: () => Promise.resolve(telemetryPayload()),
  });
  const controller = new AbortController();
  const { container, mounted } = mountLive({}, lateHost);
  try {
    await flush();
    assert.equal(lateHost.calls.filter(([method]) => method === "clawcopter.inspection").length, 1);
    mounted.dispose();
    assert.equal(findByClass(container, "cc-telemetry").length, 0);
    if (resolveLate) resolveLate(deliveryResponse());
    await flush();
    assert.equal(findByClass(container, "cc-telemetry").length, 0);
    assert.ok(INSPECTION_POLL_INTERVAL_MS > 0);
  } finally {
    if (findByClass(container, "cc-telemetry").length > 0) mounted.dispose();
  }
});

test("host-authorised virtual route removes the not-approved contradiction without claiming physical flight", async () => {
  const record = simulatedRecord();
  const host = createHost({
    inspection: () =>
      Promise.resolve(deliveryResponse(record, simulatedEnvelope(record))),
  });
  const { container, mounted } = mountLive({}, host);
  try {
    await flush();
    const house = findByClass(container, "cc-house-panel")[0];
    assert.ok(house, "house panel should exist");
    const text = allText(house);
    assert.doesNotMatch(text, /not approved/i);
    assert.doesNotMatch(text, /not approved for simulated flight/i);
    assert.match(text, /route approved by host route policy/i);
    assert.match(text, /authorized for simulated playback/i);
    assert.match(text, /kitchen and stairs remain denied/i);
    assert.match(text, /no physical flight/i);
    assert.match(text, /simulated playback/i);
    const routeStatus = findByClass(house, "cc-house-route-status")[0];
    assert.equal(routeStatus.getAttribute("data-route-approved"), "true");
    assert.equal(house.getAttribute("data-route-approved"), "true");

    const kitchen = findByClass(house, "cc-house-kitchen")[0];
    kitchen.dispatch("click");
    assert.match(allText(house), /Simulated command \(denied\)/);
    assert.match(allText(house), /RESTRICTED_ZONE/);
  } finally {
    mounted.dispose();
  }
});

test("default replay without host authorization still states the route is not approved", async () => {
  const host = createHost({ inspection: () => Promise.resolve({ ok: true, available: false, reason: "not-configured" }) });
  const { container, mounted } = mountLive({}, host);
  try {
    await flush();
    const house = findByClass(container, "cc-house-panel")[0];
    const routeStatus = findByClass(house, "cc-house-route-status")[0];
    assert.equal(routeStatus.getAttribute("data-route-approved"), "false");
    assert.match(allText(house), /not approved for simulated flight/i);
  } finally {
    mounted.dispose();
  }
});

test("narrow tile CSS uses root container queries, wrapping badges/hashes and single-column decision rows", () => {
  const source = fs.readFileSync(new URL("../src/control-ui.js", import.meta.url), "utf8");
  assert.match(source, /container-type:\s*inline-size/);
  assert.match(source, /container-name:\s*cc-telemetry/);
  assert.match(source, /@container cc-telemetry \(max-width:\s*420px\)/);
  assert.match(source, /min-width:\s*0/);
  assert.match(source, /overflow-wrap:\s*anywhere/);
  assert.match(
    source,
    /@container cc-telemetry \(max-width:\s*420px\)[\s\S]*\.cc-telemetry__decision-row[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)/,
  );
  assert.match(source, /\.cc-telemetry__inspection-badge[\s\S]*?white-space:\s*normal/);
  assert.match(source, /\.cc-telemetry__inspection-badge[\s\S]*?overflow-wrap:\s*anywhere/);
  assert.match(source, /\.cc-telemetry__decision-badge[\s\S]*?max-width:\s*100%/);
  assert.match(source, /\.cc-house-controls button[\s\S]*?white-space:\s*normal/);
  assert.match(source, /@media \(max-width:\s*420px\)/);
});
