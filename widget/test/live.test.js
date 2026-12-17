import test from "node:test";
import assert from "node:assert/strict";

import {
  LIVE_FRESHNESS_TTL_MS,
  buildLiveView,
  createTelemetryModel,
  isValidDiagnosticsPayload,
  isValidEstimatorPayload,
} from "../src/live.js";

import { requestWithDeadline, REQUEST_TIMEOUT_MS } from "../src/control-ui.js";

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
  simulation: {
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
    syntheticInput: { gyroZDps: 13.89, accZG: 1 },
  },
};

function fullResponse(overrides = {}) {
  return {
    online: true,
    info: INFO,
    status: STATUS,
    wifi: WIFI,
    estimator: ESTIMATOR,
    diagnostics: DIAGNOSTICS,
    ...overrides,
  };
}

test("contract fixtures validate, and unsupported schema/constants do not", () => {
  assert.equal(isValidEstimatorPayload(ESTIMATOR), true);
  assert.equal(isValidDiagnosticsPayload(DIAGNOSTICS), true);
  assert.equal(isValidEstimatorPayload({ ...ESTIMATOR, schema: "clawcopter.estimator.v2" }), false);
  assert.equal(isValidEstimatorPayload({ ...ESTIMATOR, simulated: false }), false);
  assert.equal(isValidEstimatorPayload({ ...ESTIMATOR, motorOutputs: true }), false);
  assert.equal(isValidEstimatorPayload({ ...ESTIMATOR, samples: -1 }), false);
  assert.equal(isValidEstimatorPayload({ ...ESTIMATOR, altitudeM: 1.3 }), false);
  assert.equal(isValidEstimatorPayload({ ...ESTIMATOR, phase: "fly" }), false);
  assert.equal(isValidDiagnosticsPayload({ ...DIAGNOSTICS, real: { ...DIAGNOSTICS.real, motorOutputs: true } }), true);
  assert.equal(isValidDiagnosticsPayload({ ...DIAGNOSTICS, real: { ...DIAGNOSTICS.real, gatewayAuth: "weird" } }), false);
});

test("fresh is inclusive at exactly 2000 ms and stale at 2001 ms", () => {
  assert.equal(LIVE_FRESHNESS_TTL_MS, 2000);
  const model = createTelemetryModel();
  model.applyResponse(fullResponse(), 10_000);

  const atBoundary = model.snapshot(12_000);
  assert.equal(atBoundary.state, "fresh");
  assert.equal(atBoundary.board.state, "fresh");
  assert.equal(atBoundary.simulation.state, "fresh");

  const pastBoundary = model.snapshot(12_001);
  assert.equal(pastBoundary.state, "stale");
  assert.equal(pastBoundary.board.state, "stale");
  assert.equal(pastBoundary.simulation.state, "stale");
});

test("request failure marks offline immediately and freezes retained values", () => {
  const model = createTelemetryModel();
  model.applyResponse(fullResponse(), 10_000);
  assert.equal(model.snapshot(10_300).state, "fresh");

  model.markFailure("REQUEST_TIMEOUT: no completion by the 3000 ms deadline", 10_300);
  const offline = model.snapshot(10_400);
  assert.equal(offline.state, "offline");
  assert.equal(offline.board.state, "offline");
  assert.equal(offline.simulation.state, "offline");
  assert.match(offline.lastFailureReason, /REQUEST_TIMEOUT/);

  const view = buildLiveView(offline, 10_400);
  assert.equal(view.isFixture, false);
  assert.equal(view.current, false);
  assert.match(view.board.caption, /offline/);
  assert.match(view.simulation.caption, /offline/);
  assert.equal(view.graphic.current, false);
  assert.equal(view.graphic.animating, false);
  assert.equal(view.simulation.items.find((item) => item.label === "Altitude").value, "1.20 m");
});

test("reconnect plus null payloads never refreshes old data", () => {
  const model = createTelemetryModel();
  model.applyResponse(fullResponse(), 10_000);
  model.markFailure("link dropped", 10_100);
  // Reconnect with online=true but all command payloads null.
  const accepted = model.applyResponse(
    { online: true, info: null, status: null, wifi: null, estimator: null, diagnostics: null },
    10_200,
  );
  assert.equal(accepted, false);
  const snapshot = model.snapshot(10_300);
  assert.equal(snapshot.state, "stale");
  assert.equal(snapshot.board.state, "stale");
  assert.equal(snapshot.simulation.state, "stale");
  assert.match(snapshot.lastFailureReason, /No telemetry payloads/);
});

test("a new valid payload after reconnect refreshes only its own source", () => {
  const model = createTelemetryModel();
  model.applyResponse(fullResponse(), 10_000);
  model.markFailure("link dropped", 10_100);
  model.applyResponse(
    { online: true, info: null, status: null, wifi: null, estimator: ESTIMATOR, diagnostics: null },
    10_200,
  );
  const snapshot = model.snapshot(10_300);
  // Same simulator counter after reconnect does not refresh simulated flight.
  assert.equal(snapshot.simulation.state, "stale");
  assert.equal(snapshot.board.state, "stale");
  assert.equal(snapshot.state, "stale");

  model.applyResponse(
    {
      online: true,
      info: null,
      status: null,
      wifi: null,
      estimator: { ...ESTIMATOR, samples: ESTIMATOR.samples + 1 },
      diagnostics: null,
    },
    10_400,
  );
  const advanced = model.snapshot(10_500);
  assert.equal(advanced.simulation.state, "fresh");
  assert.equal(advanced.board.state, "stale");
  assert.equal(advanced.state, "stale");
});

test("repeated equal simulator samples keep board fresh but simulation stale past TTL", () => {
  const model = createTelemetryModel();
  model.applyResponse(fullResponse(), 10_000);
  // Board diagnostics receipt refreshes, but simulator samples did not change.
  model.applyResponse(
    fullResponse({
      diagnostics: {
        ...DIAGNOSTICS,
        real: { ...DIAGNOSTICS.real, uptimeMs: DIAGNOSTICS.real.uptimeMs + 2_200 },
      },
    }),
    12_200,
  );
  const snapshot = model.snapshot(12_300);
  assert.equal(snapshot.board.state, "fresh");
  assert.equal(snapshot.simulation.state, "stale");
  assert.equal(snapshot.state, "stale");
  const view = buildLiveView(snapshot, 12_300);
  assert.equal(view.board.current, true);
  assert.equal(view.simulation.current, false);
  assert.equal(view.graphic.current, false);
  assert.equal(view.graphic.animating, false);

  model.applyResponse(
    fullResponse({
      estimator: { ...ESTIMATOR, samples: ESTIMATOR.samples + 1 },
    }),
    12_400,
  );
  const progressed = model.snapshot(12_500);
  assert.equal(progressed.board.state, "fresh");
  assert.equal(progressed.simulation.state, "fresh");
  assert.equal(progressed.state, "fresh");
});

test("confirmed reboot resets simulation advancement and is fresh", () => {
  const model = createTelemetryModel();
  model.applyResponse(fullResponse(), 10_000);
  model.markFailure("link dropped", 10_100);
  model.applyResponse(
    fullResponse({
      estimator: { ...ESTIMATOR, samples: 5 },
      diagnostics: {
        ...DIAGNOSTICS,
        real: { ...DIAGNOSTICS.real, uptimeMs: 1_000 },
        simulation: { ...DIAGNOSTICS.simulation, samples: 5 },
      },
    }),
    10_200,
  );
  const snapshot = model.snapshot(10_300);
  assert.equal(snapshot.board.state, "fresh");
  assert.equal(snapshot.simulation.state, "fresh");
  assert.equal(snapshot.state, "fresh");
  assert.equal(snapshot.board.diagnostics.real.uptimeMs, 1_000);
});

test("malformed payload is rejected, prior valid data retained and ages", () => {
  const model = createTelemetryModel();
  model.applyResponse(fullResponse(), 10_000);
  const accepted = model.applyResponse(
    fullResponse({ estimator: { ...ESTIMATOR, schema: "unsupported" } }),
    10_500,
  );
  assert.equal(accepted, true, "other valid payloads in the same response are accepted");
  const view = buildLiveView(model.snapshot(12_600), 12_600);
  assert.equal(view.state, "stale");
  assert.deepEqual(view.rejectedKeys, ["estimator"]);
  assert.match(view.simulation.sourceLabel, /clawcopter\.estimator/);
  assert.match(view.simulation.items.find((item) => item.label === "Altitude").value, /1\.20 m/);
});

test("all-malformed online response is unavailable and never uses fixtures", () => {
  const model = createTelemetryModel();
  model.applyResponse(
    { online: true, info: { bad: true }, status: null, wifi: null, estimator: { schema: "x" }, diagnostics: null },
    10_000,
  );
  const snapshot = model.snapshot(10_100);
  assert.equal(snapshot.state, "unavailable");
  const view = buildLiveView(snapshot, 10_100);
  assert.equal(view.isFixture, false);
  assert.equal(view.board.items[0].value, "Unavailable");
  assert.equal(view.graphic.available, false);
  assert.equal(view.graphic.animating, false);
});

test("estimator is preferred, diagnostics.simulation is fallback with its own freshness", () => {
  const model = createTelemetryModel();
  model.applyResponse(
    fullResponse({ estimator: null }),
    10_000,
  );
  const fallback = model.snapshot(10_500);
  assert.equal(fallback.simulation.source, "diagnostics.simulation");
  assert.equal(fallback.simulation.state, "fresh");
  const view = buildLiveView(fallback, 10_500);
  assert.equal(view.graphic.available, true);
  assert.equal(view.graphic.current, true);
  assert.equal(view.graphic.animating, true);
  assert.match(view.simulation.sourceLabel, /diagnostics\.simulation/);

  model.applyResponse(fullResponse({ estimator: ESTIMATOR, diagnostics: null }), 10_600);
  const preferred = model.snapshot(10_700);
  assert.equal(preferred.simulation.source, "estimator");
});

test("null payloads clear nothing but unavailable is shown when no source ever arrives", () => {
  const model = createTelemetryModel();
  model.applyResponse(
    { online: true, info: null, status: null, wifi: null, estimator: null, diagnostics: null },
    10_000,
  );
  const view = buildLiveView(model.snapshot(10_100), 10_100);
  assert.equal(view.state, "unavailable");
  assert.equal(view.graphic.available, false);
  assert.equal(view.graphic.animating, false);
  assert.match(view.banner, /UNAVAILABLE/);
});

test("live board and simulation labels are distinct and status.battery null is not measured", () => {
  const model = createTelemetryModel();
  model.applyResponse(fullResponse(), 10_000);
  const view = buildLiveView(model.snapshot(10_200), 10_200);
  assert.match(view.board.title, /BOARD DIAGNOSTICS — REAL/);
  assert.match(view.simulation.title, /SIMULATED FLIGHT — SYNTHETIC/);
  assert.equal(view.simulation.items.find((item) => item.label === "Battery").value, "Not reported by v1");
  assert.equal(view.board.items.find((item) => item.label === "RSSI").value, "-58 dBm");
  assert.equal(view.board.items.find((item) => item.label === "Uptime").value, "2 min 10 s");
  assert.match(view.stateLabel, /LIVE · FRESH/);
});

test("requestWithDeadline rejects at the 3000 ms default and ignores late completion", async () => {
  assert.equal(REQUEST_TIMEOUT_MS, 3000);
  let resolveLate;
  const host = { request: () => new Promise((resolve) => { resolveLate = resolve; }) };

  const started = Date.now();
  await assert.rejects(
    requestWithDeadline(host, { timeoutMs: 20 }),
    (error) => error.code === "REQUEST_TIMEOUT" && /not retried/.test(error.message),
  );
  assert.ok(Date.now() - started >= 15);
  resolveLate(fullResponse());
  await new Promise((resolve) => setTimeout(resolve, 5));
});

test("requestWithDeadline aborts cleanly and does not call wrong method", async () => {
  const calls = [];
  const controller = new AbortController();
  const host = {
    request: (method, params) => {
      calls.push([method, params]);
      return new Promise(() => {});
    },
  };
  const pending = requestWithDeadline(host, { timeoutMs: 1000, signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, (error) => error.code === "ABORTED");
  assert.deepEqual(calls, [["clawcopter.telemetry", {}]]);
});
