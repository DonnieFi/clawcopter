import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { mountWidget } from "../src/control-ui.js";
import { altitudeBandLabel, mountFlightPanel, zoneLegendEntries } from "../src/house/panel.js";
import { mountHouseScene } from "../src/house/renderer.js";
import {
  allText,
  createFakeDocument,
  FakeElement,
  findByClass,
} from "./fake-dom.js";

const INFO = {
  deviceName: "ClawCopter Sim",
  modelIdentifier: "esp32",
  systemName: "ESP-IDF",
  systemVersion: "v5.5.7",
  appVersion: "1.0.0",
  appBuild: "Dec 16 2026 12:00:00",
  locale: "en-US",
};
const STATUS = {
  battery: { level: null, state: "unknown", lowPowerModeEnabled: false },
  thermal: { state: "nominal" },
  storage: { totalBytes: 0, freeBytes: 0, usedBytes: 0 },
  network: { status: "satisfied", isExpensive: false, isConstrained: false, interfaces: ["wifi"] },
  uptimeSeconds: 100,
};
const WIFI = {
  connected: true,
  rssi: -58,
  ip: "192.168.4.2",
  netmask: "255.255.255.0",
  gateway: "192.168.4.1",
  authMode: "unknown",
};
const ESTIMATOR = {
  schema: "clawcopter.estimator.v1",
  simulated: true,
  motorOutputs: false,
  estimator: "esp-drone-sensfusion6",
  estimatorReady: true,
  commanderReady: true,
  yawDeg: 38.472,
  rollDeg: 0.031,
  pitchDeg: -0.009,
  altitudeM: 1.2,
  phase: "hover",
  samples: 64750000,
  missedDeadlines: 17,
};
const DIAGNOSTICS = {
  schema: "clawcopter.diagnostics.v1",
  simulated: true,
  motorOutputs: false,
  device: {
    deviceId: "clawcopter-sim-001",
    modelIdentifier: "esp32",
    displayName: "ClawCopter Sim",
  },
  real: {
    wifi: true,
    gateway: true,
    uptimeMs: 130000,
    freeHeapBytes: 197856,
    minFreeHeapBytes: 191520,
    rssiDbm: null,
    gatewayAuth: "shared-token",
  },
  simulation: { ...ESTIMATOR, syntheticInput: { gyroZDps: 13.89, accZG: 1 } },
};
const FULL_RESPONSE = {
  online: true,
  info: INFO,
  status: STATUS,
  wifi: WIFI,
  estimator: ESTIMATOR,
  diagnostics: DIAGNOSTICS,
};

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function mountWithHost(handler, props = {}) {
  const doc = createFakeDocument();
  const container = new FakeElement(doc, "div");
  const host = {
    connection: { connected: true, canRead: true, canWrite: false },
    request(method, params) {
      return handler(method, params);
    },
    subscribe() {
      return () => {};
    },
  };
  const mounted = mountWidget(container, {
    props: { widget: { props } },
    host,
    signal: new AbortController().signal,
  });
  return { container, mounted };
}

test("offline and fixture telemetry never show a LIVE DEVICE chip", async () => {
  const offline = mountWithHost(() => Promise.reject(new Error("gateway unavailable")));
  try {
    await flush();
    const text = allText(offline.container);
    assert.match(text, /OFFLINE — LAST KNOWN/);
    assert.doesNotMatch(text, /LIVE DEVICE/);
    const provenance = findByClass(offline.container, "cc-telemetry__source-chips")[0];
    assert.ok(provenance);
    assert.match(allText(provenance), /OFFLINE · LAST KNOWN/);
    assert.match(allText(provenance), /SIMULATED MOTION/);
  } finally {
    offline.mounted.dispose();
  }

  const fixture = mountWithHost(
    () => {
      throw new Error("fixture mode must not request live telemetry");
    },
    { fixture: "fresh-hover" },
  );
  try {
    const text = allText(fixture.container);
    assert.match(text, /FRESH FIXTURE/);
    assert.doesNotMatch(text, /LIVE DEVICE/);
    const provenance = findByClass(fixture.container, "cc-telemetry__source-chips")[0];
    assert.match(allText(provenance), /SYNTHETIC FIXTURE/);
    assert.match(allText(provenance), /NO HARDWARE/);
  } finally {
    fixture.mounted.dispose();
  }
});

test("fresh live telemetry shows distinct LIVE DEVICE and SIMULATED MOTION chips", async () => {
  const live = mountWithHost((method) =>
    method === "clawcopter.inspection"
      ? Promise.resolve({ ok: true, available: false, reason: "not-configured" })
      : Promise.resolve(FULL_RESPONSE),
  );
  try {
    await flush();
    const provenance = findByClass(live.container, "cc-telemetry__source-chips")[0];
    const text = allText(provenance);
    assert.match(text, /LIVE DEVICE/);
    assert.match(text, /SIMULATED MOTION/);
    assert.equal(provenance.getAttribute("data-mode"), "live");
    assert.equal(provenance.getAttribute("data-state"), "fresh");
  } finally {
    live.mounted.dispose();
  }
});

test("compact camera panel keeps accessible reserved copy and local media controls", () => {
  const { container, mounted } = mountWithHost(
    () => {
      throw new Error("no live request");
    },
    { fixture: "fresh-hover" },
  );
  try {
    const camera = findByClass(container, "cc-telemetry__camera")[0];
    assert.equal(camera.getAttribute("data-reserved"), "true");
    assert.equal(camera.getAttribute("data-compact"), "true");
    assert.match(allText(camera), /RESERVED FOR FUTURE CAMERA FOOTAGE/);
    assert.match(allText(container), /Choose local MP4/);
  } finally {
    mounted.dispose();
  }
});

test("CSS fixes house overflow, connection wrapping and empty camera height", () => {
  const source = fs.readFileSync(new URL("../src/control-ui.js", import.meta.url), "utf8");
  assert.match(source, /\.cc-house-panel\s*\{[\s\S]*?box-sizing:\s*border-box/);
  assert.match(source, /\.cc-house-panel\s*\{[\s\S]*?max-width:\s*100%/);
  assert.match(source, /\.cc-house-panel\s*\{[\s\S]*?overflow:\s*hidden/);
  assert.match(source, /\.cc-house-button,\s*\.cc-house-speed,\s*\.cc-house-view[\s\S]*?font:\s*inherit/);
  assert.match(
    source,
    /\.cc-telemetry__connection-list\s*\{[\s\S]*?minmax\(min\(100%,\s*140px\),\s*1fr\)/,
  );
  assert.match(source, /\.cc-telemetry__connection-list \.cc-telemetry__reading\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(source, /\.cc-telemetry__camera-frame\s*\{[\s\S]*?aspect-ratio:\s*auto/);
  assert.doesNotMatch(source, /\.cc-telemetry__camera-frame\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/);
  assert.match(source, /\.cc-telemetry__source-chip\[data-kind="live"\]/);
});

test("house panel legend names every required zone and altitude band", () => {
  const doc = createFakeDocument();
  const container = new FakeElement(doc, "div");
  const panel = mountFlightPanel(container, {});
  try {
    assert.equal(altitudeBandLabel({}), "ALTITUDE BAND (unavailable)");
    const legend = findByClass(container, "cc-house-legend")[0];
    assert.ok(legend);
    const text = allText(legend);
    for (const expected of [
      "DINING (ALLOWED)",
      "LIVING (ALLOWED)",
      "KITCHEN (DENIED)",
      "STAIRS (EXCLUDED)",
      "TREE KEEP-OUT",
      "ALTITUDE BAND (2.0–2.87 m)",
    ]) {
      assert.ok(text.includes(expected), `${expected} missing from legend`);
    }
    assert.deepEqual(
      zoneLegendEntries({
        measured: { ceilingM: 3.2004, normalMinimumFlightAltitudeM: 2 },
        estimated: { ceilingClearanceM: 0.3, defaultAircraftHeightM: 0.28, safetyMarginM: 0.05 },
      }).map(([zone, label]) => [zone, label]),
      [
        ["allowed", "DINING (ALLOWED)"],
        ["allowed", "LIVING (ALLOWED)"],
        ["denied", "KITCHEN (DENIED)"],
        ["excluded", "STAIRS (EXCLUDED)"],
        ["keep-out", "TREE KEEP-OUT"],
        ["band", "ALTITUDE BAND (2.0–2.87 m)"],
      ],
    );
  } finally {
    panel.dispose();
  }
});

test("WebGL fallback renders a compact 2D schematic with labels and denial status", () => {
  const doc = createFakeDocument();
  const host = new FakeElement(doc, "div");
  const scene = mountHouseScene(host);
  try {
    assert.equal(scene.fallback, true);
    const fallback = findByClass(host, "cc-house-fallback")[0];
    assert.ok(fallback);
    const canvas = findByClass(host, "cc-house-canvas")[0];
    assert.ok(canvas);
    assert.ok(canvas.getAttribute("hidden") !== null);
    assert.equal(host.getAttribute("data-fallback"), "true");
    const schematic = findByClass(host, "cc-house-schematic")[0];
    assert.ok(schematic, "fallback should render an SVG schematic");
    const text = allText(fallback);
    for (const label of [
      "DINING (ALLOWED)",
      "LIVING (ALLOWED)",
      "KITCHEN (DENIED)",
      "STAIRS (EXCLUDED)",
      "TREE KEEP-OUT",
      "ALTITUDE BAND (2.0–2.87 m)",
    ]) {
      assert.ok(text.includes(label), `${label} missing from fallback schematic`);
    }
    scene.showDenial({
      requested: { x: 3, y: 2, z: 5 },
      lastPermitted: { x: 3, y: 2, z: 4 },
      code: "RESTRICTED_ZONE",
      reason: "Segment enters the prohibited kitchen.",
    });
    assert.match(allText(fallback), /KITCHEN ENTRY DENIED · RESTRICTED_ZONE/);
  } finally {
    scene.dispose();
  }
  assert.equal(findByClass(host, "cc-house-fallback").length, 0);
});
