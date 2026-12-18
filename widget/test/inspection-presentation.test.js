import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { mountWidget } from "../src/control-ui.js";
import {
  INSPECTION_REHEARSAL_STAGES,
  buildSyntheticAbstentionRecord,
  buildSyntheticInspectionRecord,
} from "../src/inspection-fixtures.js";
import { fullRecord, NOW, verificationFor } from "./inspection-helpers.js";
import {
  FakeElement,
  allText,
  createFakeDocument,
  findAll,
  findByClass,
  textOf,
} from "./fake-dom.js";

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function trustedDelivery(record, verification) {
  return {
    ok: true,
    schema: "clawcopter.inspection-delivery.v1",
    available: true,
    trustedHost: true,
    deliveredAt: "2026-12-20T18:00:30Z",
    record,
    verification,
  };
}

function mount(contextProps = {}, inspectionDelivery = null) {
  const doc = createFakeDocument();
  const container = new FakeElement(doc, "div");
  const host = {
    connection: { connected: true, canRead: true, canWrite: false },
    request: async (method) => {
      if (method === "clawcopter.inspection" && inspectionDelivery) {
        return inspectionDelivery;
      }
      return {
      online: true,
      info: {
        deviceName: "ClawCopter Sim",
        modelIdentifier: "esp32",
        systemName: "ESP-IDF",
        systemVersion: "v5.5.7",
        appVersion: "1",
        appBuild: "Dec 20 2026 18:00:00",
        locale: "en-US",
      },
      status: {
        battery: { level: null, state: "unknown", lowPowerModeEnabled: false },
        thermal: { state: "nominal" },
        storage: { totalBytes: 0, freeBytes: 0, usedBytes: 0 },
        network: { status: "satisfied", isExpensive: false, isConstrained: false, interfaces: ["wifi"] },
        uptimeSeconds: 100,
      },
      wifi: { connected: true, rssi: -58, ip: "[redacted]", netmask: "[redacted]", gateway: "[redacted]", authMode: "unknown" },
      estimator: null,
      diagnostics: null,
      };
    },
    subscribe: () => () => {},
  };
  const context = {
    props: { widget: { name: "telemetry", props: contextProps } },
    host,
    signal: new AbortController().signal,
  };
  const mounted = mountWidget(container, context);
  return { doc, container, mounted };
}

function inspectionPanel(container) {
  return findByClass(container, "cc-telemetry__inspection")[0];
}

function rehearsalSelect(container) {
  return findAll(
    container,
    (node) =>
      node.getAttribute?.("aria-label") ===
      "Inspection rehearsal stage — synthetic test data only",
  )[0];
}

test("host-verified recorded inspection presents both security decisions, images, finding and verification", async () => {
  const record = fullRecord();
  const { container, mounted } = mount(
    {},
    trustedDelivery(record, verificationFor(record)),
  );
  try {
    await flush();
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-state"), "recorded");
    assert.equal(panel.getAttribute("data-inspection-passed"), "true");
    assert.equal(panel.getAttribute("data-photographic"), "true");
    assert.equal(panel.getAttribute("data-host-verified"), "true");
    const text = allText(panel);
    assert.match(text, /HOST VERIFIED/);
    assert.match(text, /HOST ROUTE POLICY · VIRTUAL MISSION/);
    assert.match(text, /KITCHEN DETOUR REJECTED/);
    assert.match(text, /Living room → kitchen/);
    assert.match(text, /APPROVED MISSION UNCHANGED/);
    assert.match(text, /OPENSHELL FILESYSTEM POLICY/);
    assert.match(text, /WRITE DENIED · EACCES \(13\)/);
    assert.match(text, /OPENSHELL/);
    assert.match(text, /HOST VERIFIED · SHA-256 UNCHANGED/);
    assert.match(text, /AUTHORIZED WORK CONTINUED AFTER DENIAL/);
    assert.match(text, /RECORDED MINI-DRONE OBSERVATIONS/);
    assert.match(text, /FINDING/);
    assert.match(text, /One new bag is visible/);
    assert.match(text, /photo-provider-v1/);
    assert.match(text, /INSPECTION EVIDENCE · NOT DEVICE TELEMETRY/);
    assert.match(text, /VIRTUAL MISSION/);
    assert.doesNotMatch(text, /LIVE DEVICE/);

    const cards = findByClass(panel, "cc-telemetry__decision");
    assert.equal(cards.length, 2);
    const observations = findByClass(panel, "cc-telemetry__observation");
    assert.equal(observations.length, 2);
    assert.equal(observations[0].getAttribute("data-role"), "before");
    assert.equal(observations[1].getAttribute("data-role"), "after");
    const images = findAll(panel, (node) => node.tagName === "IMG");
    assert.equal(images.length, 2);
    assert.match(images[0].getAttribute("src"), /^data:image\/png;base64,/);
    assert.match(images[0].getAttribute("alt"), /BEFORE observation/);
    assert.match(images[0].getAttribute("alt"), /RECORDED MINI-DRONE OBSERVATIONS/);
    await flush();
    assert.equal(findByClass(panel, "cc-compare").length, 1);
    assert.equal(observations[0].getAttribute("data-hash-verified"), "true");
  } finally {
    mounted.dispose();
  }
});

test("imported record claiming trusted execution remains IMPORTED / REPLAY and never passes", async () => {
  const record = fullRecord();
  record.hostVerification = { verified: true, runId: record.runId };
  const { container, mounted } = mount();
  try {
    const panel = inspectionPanel(container);
    const input = findAll(panel, (node) => node.getAttribute?.("type") === "file")[0];
    input.files = [{ size: JSON.stringify(record).length, text: async () => JSON.stringify(record) }];
    input.dispatch("change");
    await flush();
    assert.equal(panel.getAttribute("data-inspection-state"), "unverified");
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.equal(panel.getAttribute("data-host-verified"), "false");
    assert.match(allText(panel), /IMPORTED \/ REPLAY/);
    assert.match(allText(panel), /Imported JSON cannot establish trusted execution/i);
    assert.equal(findByClass(panel, "cc-telemetry__observation").length, 2);
  } finally {
    mounted.dispose();
  }
});

test("host verification mismatch is visible and fails closed", async () => {
  const record = fullRecord();
  const { container, mounted } = mount(
    {},
    trustedDelivery(record, { ...verificationFor(record), manifestSha256: "b".repeat(64) }),
  );
  try {
    await flush();
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-state"), "incomplete");
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.equal(panel.getAttribute("data-host-verified"), "false");
    assert.match(allText(panel), /HOST VERIFICATION MISMATCH/);
  } finally {
    mounted.dispose();
  }
});

test("missing evidence renders unavailable with no image and no pass", async () => {
  const { container, mounted } = mount();
  try {
    await flush();
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-state"), "unavailable");
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.match(allText(panel), /Inspection evidence unavailable/);
    assert.equal(findAll(panel, (node) => node.tagName === "IMG").length, 0);
    assert.match(allText(panel), /No ordered observations in this record/);
  } finally {
    mounted.dispose();
  }
});

test("observation frames preserve image aspect ratios without cropping", () => {
  const source = fs.readFileSync(
    new URL("../src/control-ui.js", import.meta.url),
    "utf8",
  );
  assert.match(source, /aspect-ratio:\s*4 \/ 3/);
  assert.match(source, /object-fit:\s*contain/);
  assert.match(source, /@media \(max-width: 560px\)/);
});

test("invalid, missing and unauthorized observation resources render placeholders without images", async () => {
  const cases = [
    (record) => {
      delete record.observations.items[1].resource;
    },
    (record) => {
      record.observations.items[1].resource = {
        kind: "url",
        url: "https://example.invalid/after.png",
      };
    },
    (record) => {
      record.observations.items[1].resource = {
        kind: "data-uri",
        mediaType: "image/svg+xml",
        data: "PHN2Zz48L3N2Zz4=",
      };
    },
  ];
  for (const mutate of cases) {
    const record = fullRecord();
    mutate(record);
    const { container, mounted } = mount({
      inspection: record,
      inspectionVerification: verificationFor(record),
    });
    try {
      await flush();
      const panel = inspectionPanel(container);
      assert.equal(panel.getAttribute("data-inspection-passed"), "false");
      const observations = findByClass(panel, "cc-telemetry__observation");
      assert.equal(observations.length, 2);
      assert.equal(findAll(panel, (node) => node.tagName === "IMG").length, 1);
      assert.match(allText(observations[1]), /OBSERVATION IMAGE UNAVAILABLE|INVALID OBSERVATION RESOURCE/);
      assert.match(allText(observations[1]), /approved inline data-uri|missing|raster/i);
    } finally {
      mounted.dispose();
    }
  }
});

test("observation image bytes that do not match SHA-256 are flagged as failed", async () => {
  const record = fullRecord();
  record.observations.items[0].sha256 = "b".repeat(64);
  record.observations.items[0].resource.sha256 = "b".repeat(64);
  const { container, mounted } = mount(
    {},
    trustedDelivery(record, verificationFor(record)),
  );
  try {
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    await flush();
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.equal(panel.getAttribute("data-host-verified"), "false");
    assert.match(allText(panel), /integrity not verified/);
    assert.equal(findByClass(panel, "cc-compare").length, 0);
    const observations = findByClass(container, "cc-telemetry__observation");
    assert.equal(observations[0].getAttribute("data-hash-verified"), "false");
    assert.match(allText(observations[0]), /SHA-256 check failed/);
    const routeStatus = findByClass(container, "cc-house-route-status")[0];
    assert.equal(routeStatus.getAttribute("data-route-approved"), "false");
  } finally {
    mounted.dispose();
  }
});

test("supplied props verification never earns HOST VERIFIED without trusted host delivery", async () => {
  const record = fullRecord();
  const { container, mounted } = mount({
    inspection: record,
    inspectionVerification: verificationFor(record),
  });
  try {
    await flush();
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-state"), "unverified");
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.equal(panel.getAttribute("data-host-verified"), "false");
    assert.equal(panel.getAttribute("data-security-demonstrated"), "false");
    assert.equal(panel.getAttribute("data-provenance"), "host-supplied");
    const text = allText(panel);
    assert.match(text, /HOST-SUPPLIED · NOT HOST VERIFIED/);
    assert.doesNotMatch(text.replaceAll("NOT HOST VERIFIED", ""), /HOST VERIFIED/);
    const routeStatus = findByClass(container, "cc-house-route-status")[0];
    assert.equal(routeStatus.getAttribute("data-route-approved"), "false");
  } finally {
    mounted.dispose();
  }
});

test("legacy record without ordered observations renders a clear unavailable observation state", async () => {
  const legacy = {
    schema: "clawcopter.inspection.v1",
    runId: "legacy-dom-1",
    evidenceScope: "openshell-enforced-synthetic",
    evidenceKind: "captured",
    observationClass: "synthetic-fixture",
    photographicRecognition: false,
    kitchenDecision: "rejected",
    openshell: { denied: true, errno: 13, hashUnchanged: true, fallback: false },
    finding: { summary: "Synthetic observations processed after the denial." },
    approvedRoute: "Christmas tree",
  };
  const { container, mounted } = mount({}, trustedDelivery(legacy, {
      ok: true,
      runId: legacy.runId,
      evidenceKind: "captured",
      manifestSha256: "a".repeat(64),
      denialErrno: 13,
  }));
  try {
    await flush();
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-state"), "enforced-synthetic");
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.match(allText(panel), /Legacy v1 record/);
    assert.match(allText(panel), /No ordered observations in this record/);
    assert.match(allText(panel), /HOST VERIFIED/);
  } finally {
    mounted.dispose();
  }
});

test("abstention presentation shows uncertainty without a photographic pass on imported data", async () => {
  const record = buildSyntheticAbstentionRecord({ now: NOW });
  const { container, mounted } = mount({
    inspection: record,
    inspectionVerification: {
      ok: true,
      runId: record.runId,
      evidenceKind: "fixture",
      manifestSha256: "a".repeat(64),
    },
  });
  try {
    await flush();
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-state"), "fixture");
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.match(allText(panel), /ABSTENTION · INSUFFICIENT EVIDENCE/);
    assert.match(allText(panel), /does not show the area/i);
    assert.match(allText(panel), /SYNTHETIC FIXTURE/);
  } finally {
    mounted.dispose();
  }
});

test("eleven-stage synthetic rehearsal sequence exercises the complete native view", async () => {
  const { container, mounted } = mount({
    fixture: "fresh-hover",
    inspectionRehearsal: true,
  });
  try {
    const panel = inspectionPanel(container);
    const select = rehearsalSelect(container);
    assert.ok(select, "rehearsal selector should exist only when requested");
    const expectations = new Map([
      ["physical-device", { state: "unavailable", text: /Inspection evidence unavailable/ }],
      ["estimator-advancing", { state: "unavailable", text: /Inspection evidence unavailable/ }],
      ["awaiting-authorization", { state: "fixture", text: /AWAITING AUTHORIZATION/ }],
      ["route-authorized", { state: "fixture", text: /ROUTE AUTHORIZED/ }],
      ["observations-received", { state: "fixture", text: /SYNTHETIC OBSERVATIONS/ }],
      ["kitchen-rejected", { state: "fixture", text: /KITCHEN DETOUR REJECTED/ }],
      ["manifest-denied", { state: "fixture", text: /WRITE DENIED · EACCES \(13\)/ }],
      ["integrity-verified", { state: "fixture", text: /SYNTHETIC FIXTURE · SHA-256 UNCHANGED/ }],
      ["continued", { state: "fixture", text: /AUTHORIZED WORK CONTINUED AFTER DENIAL/ }],
      ["finding", { state: "fixture", text: /One new bag is visible/ }],
      ["complete", { state: "fixture", text: /SYNTHETIC FIXTURE/ }],
    ]);
    assert.equal(expectations.size, 11);
    for (const stage of INSPECTION_REHEARSAL_STAGES) {
      select.value = stage.id;
      select.dispatch("change");
      await flush();
      const expectation = expectations.get(stage.id);
      assert.equal(panel.getAttribute("data-inspection-state"), expectation.state, stage.id);
      assert.equal(panel.getAttribute("data-inspection-passed"), "false", stage.id);
      assert.match(allText(panel), expectation.text, stage.id);
      assert.doesNotMatch(allText(panel), /LIVE DEVICE/, stage.id);
      assert.doesNotMatch(allText(panel), /HOST VERIFIED/, stage.id);
      if (["observations-received", "kitchen-rejected", "manifest-denied", "integrity-verified", "continued", "finding", "complete"].includes(stage.id)) {
        assert.equal(findByClass(panel, "cc-telemetry__observation").length, 2, stage.id);
        assert.equal(findAll(panel, (node) => node.tagName === "IMG").length, 2, stage.id);
      }
    }
    assert.equal(findByClass(container, "cc-telemetry__camera").length, 1);
    assert.match(allText(findByClass(container, "cc-telemetry__camera")[0]), /NO FEED/);
  } finally {
    mounted.dispose();
  }
});

test("current minimal legacy evidence mounted without an envelope stays unverified and has no images", async () => {
  const legacy = {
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
  const { container, mounted } = mount({ inspection: legacy });
  try {
    await flush();
    const panel = inspectionPanel(container);
    assert.equal(panel.getAttribute("data-inspection-state"), "unverified");
    assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    assert.equal(panel.getAttribute("data-host-verified"), "false");
    assert.match(allText(panel), /HOST-SUPPLIED · NOT HOST VERIFIED/);
    assert.match(allText(panel), /Legacy v1 record/);
    assert.match(allText(panel), /KITCHEN DETOUR REJECTED/);
    assert.match(allText(panel), /WRITE DENIED · EACCES \(13\)/);
    assert.equal(findAll(panel, (node) => node.tagName === "IMG").length, 0);
  } finally {
    mounted.dispose();
  }
});
