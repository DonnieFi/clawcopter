import test from "node:test";
import assert from "node:assert/strict";

import widgetPlugin, { WIDGET_ID, mountWidget } from "../src/control-ui.js";
import {
  allText,
  createFakeDocument,
  FakeElement,
  findAll,
  findByClass,
  textOf,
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
const WIFI = { connected: true, rssi: -58, ip: "192.168.4.2", netmask: "255.255.255.0", gateway: "192.168.4.1", authMode: "unknown" };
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
  device: { deviceId: "clawcopter-sim-001", modelIdentifier: "esp32", displayName: "ClawCopter Sim" },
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
const FULL_RESPONSE = { online: true, info: INFO, status: STATUS, wifi: WIFI, estimator: ESTIMATOR, diagnostics: DIAGNOSTICS };

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function createHost(handler) {
  const calls = [];
  const listeners = new Set();
  let connection = { connected: true, canRead: true, canWrite: false };
  const host = {
    connection,
    calls,
    request(method, params) {
      calls.push([method, params]);
      return handler(method, params, calls.length);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notifyConnection(next) {
      connection = { ...connection, ...next };
      host.connection = connection;
      for (const listener of listeners) listener();
    },
    listenerCount: () => listeners.size,
  };
  return host;
}

function mountWidgetWithContext(context, host) {
  const doc = createFakeDocument();
  const container = new FakeElement(doc, "div");
  const fullContext = {
    props: { widget: { name: "telemetry", props: context.props ?? {} } },
    host,
    signal: context.signal ?? new AbortController().signal,
  };
  const mounted = mountWidget(container, fullContext);
  return { doc, container, context: fullContext, mounted };
}

function statusLabel(container) {
  const node = findByClass(container, "cc-telemetry__state-label")[0];
  assert.ok(node, "status label should exist");
  return textOf(node);
}

function root(container) {
  const node = findByClass(container, "cc-telemetry")[0];
  assert.ok(node, "widget root should exist");
  return node;
}

function callsFor(host, method) {
  return host.calls.filter(([called]) => called === method);
}

function graphic(container) {
  const node = findByClass(container, "cc-telemetry__graphic")[0];
  assert.ok(node, "graphic panel should exist");
  return node;
}

test("plugin id is clawcopter and registers one native dashboard widget", () => {
  const registrations = [];
  assert.equal(widgetPlugin.id, "clawcopter");
  const dispose = widgetPlugin.activate({
    ui: {
      registerWidget(definition) {
        registrations.push(definition);
        return () => registrations.pop();
      },
    },
  });
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].id, WIDGET_ID);
  assert.equal(registrations[0].label, "ClawCopter telemetry");
  assert.equal(typeof registrations[0].mount, "function");
  assert.equal(typeof dispose, "function");
  dispose();
  assert.equal(registrations.length, 0);
});

test("fixture path is explicit and makes zero live requests", async () => {
  const host = createHost(() => {
    throw new Error("fixture mode must not request live telemetry");
  });
  const { container, mounted } = mountWidgetWithContext({ props: { fixture: "fresh-hover" } }, host);
  try {
    assert.equal(host.calls.length, 0);
    assert.equal(root(container).getAttribute("data-mode"), "fixture");
    assert.equal(root(container).getAttribute("data-fixture"), "true");
    assert.equal(statusLabel(container), "FRESH FIXTURE");
    const banner = findByClass(container, "cc-telemetry__banner")[0];
    assert.match(textOf(banner), /FIXTURE DATA/);
    assert.match(allText(findByClass(container, "cc-telemetry__graphic")[0]), /FIXTURE QUADCOPTER/);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(host.calls.length, 0);
  } finally {
    mounted.dispose();
  }
});

test("fixture selector transitions stale/offline and freezes graphic animation", () => {
  const { container, mounted } = mountWidgetWithContext({ props: { fixture: "fresh-hover" } }, createHost(() => {
    throw new Error("no live request");
  }));
  try {
    assert.equal(graphic(container).getAttribute("data-animating"), "true");
    const select = findByClass(container, "cc-telemetry__select")[0];
    select.value = "stale-hover";
    select.dispatch("change");
    assert.equal(statusLabel(container), "STALE FIXTURE — FROZEN");
    assert.equal(graphic(container).getAttribute("data-state"), "stale");
    assert.equal(graphic(container).getAttribute("data-animating"), "false");

    select.value = "offline-disconnected";
    select.dispatch("change");
    assert.equal(statusLabel(container), "OFFLINE — LAST KNOWN");
    assert.equal(graphic(container).getAttribute("data-state"), "offline");
    assert.equal(graphic(container).getAttribute("data-animating"), "false");
  } finally {
    mounted.dispose();
  }
});

test("live is the default: polls exact method/params with {} and renders labeled sections", async () => {
  const host = createHost(() => Promise.resolve(FULL_RESPONSE));
  const { container, mounted } = mountWidgetWithContext({}, host);
  try {
    await flush();
    assert.equal(callsFor(host, "clawcopter.telemetry").length, 1);
    assert.deepEqual(callsFor(host, "clawcopter.telemetry")[0], ["clawcopter.telemetry", {}]);
    assert.equal(callsFor(host, "clawcopter.inspection").length, 1);
    assert.deepEqual(callsFor(host, "clawcopter.inspection")[0], ["clawcopter.inspection", {}]);
    assert.equal(root(container).getAttribute("data-mode"), "live");
    assert.equal(root(container).getAttribute("data-fixture"), "false");
    assert.equal(statusLabel(container), "LIVE · FRESH");

    const banner = findByClass(container, "cc-telemetry__banner")[0];
    assert.match(textOf(banner), /LIVE TELEMETRY/);
    const groups = findByClass(container, "cc-telemetry__group");
    assert.equal(groups.length, 2);
    assert.match(textOf(groups[0].children[0]), /BOARD DIAGNOSTICS — REAL/);
    assert.match(textOf(groups[1].children[0]), /SIMULATED FLIGHT — SYNTHETIC/);
    assert.match(allText(groups[0]), /ClawCopter Sim/);
    assert.match(allText(groups[0]), /193.2 KiB/);
    assert.match(allText(groups[1]), /1\.20 m/);
    assert.match(allText(groups[1]), /Not reported by v1/);

    assert.equal(graphic(container).getAttribute("data-available"), "true");
    assert.equal(graphic(container).getAttribute("data-animating"), "true");
    const craft = findByClass(container, "cc-drone__craft")[0];
    assert.match(craft.getAttribute("transform"), /translate\(/);
    assert.match(craft.getAttribute("transform"), /rotate\(38\.5\)/);
    const svg = findByClass(container, "cc-drone")[0];
    assert.match(svg.getAttribute("aria-label"), /Simulated quadcopter/);
  } finally {
    mounted.dispose();
  }
});

test("request failure shows offline and never substitutes fixture values", async () => {
  const host = createHost(() => Promise.reject(new Error("gateway unavailable")));
  const { container, mounted } = mountWidgetWithContext({}, host);
  try {
    await flush();
    assert.equal(statusLabel(container), "OFFLINE — LAST KNOWN");
    assert.equal(root(container).getAttribute("data-state"), "offline");
    const banner = findByClass(container, "cc-telemetry__banner")[0];
    assert.match(textOf(banner), /OFFLINE/);
    assert.doesNotMatch(allText(container), /FIXTURE DATA/);
    assert.doesNotMatch(allText(container), /1\.24 m/);
    assert.equal(graphic(container).getAttribute("data-available"), "false");
    assert.equal(graphic(container).getAttribute("data-animating"), "false");
  } finally {
    mounted.dispose();
  }
});

test("a later failure after valid data freezes values as offline last-known", async () => {
  let fail = false;
  const host = createHost(() => {
    if (fail) return Promise.reject(new Error("REQUEST_TIMEOUT"));
    return Promise.resolve(FULL_RESPONSE);
  });
  const { container, mounted } = mountWidgetWithContext({}, host);
  try {
    await flush();
    assert.equal(statusLabel(container), "LIVE · FRESH");
    fail = true;
    host.notifyConnection({ connected: true, canRead: true });
    await flush();
    assert.equal(statusLabel(container), "OFFLINE — LAST KNOWN");
    assert.match(textOf(findByClass(container, "cc-telemetry__caption")[0]), /offline/);
    assert.match(allText(findByClass(container, "cc-telemetry__group")[1]), /1\.20 m/);
    assert.equal(graphic(container).getAttribute("data-animating"), "false");
  } finally {
    mounted.dispose();
  }
});

test("connection loss marks offline immediately; reconnect does not mark old data fresh", async () => {
  let progressed = false;
  const host = createHost(() =>
    Promise.resolve(
      progressed
        ? {
            ...FULL_RESPONSE,
            estimator: { ...ESTIMATOR, samples: ESTIMATOR.samples + 1000 },
            diagnostics: {
              ...DIAGNOSTICS,
              real: { ...DIAGNOSTICS.real, uptimeMs: DIAGNOSTICS.real.uptimeMs + 1000 },
              simulation: { ...DIAGNOSTICS.simulation, samples: DIAGNOSTICS.simulation.samples + 1000 },
            },
          }
        : FULL_RESPONSE,
    ),
  );
  const { container, mounted } = mountWidgetWithContext({}, host);
  try {
    await flush();
    assert.equal(statusLabel(container), "LIVE · FRESH");
    host.notifyConnection({ connected: false });
    assert.equal(statusLabel(container), "OFFLINE — LAST KNOWN");
    const callsBeforeReconnect = host.calls.length;

    host.notifyConnection({ connected: true });
    // A reconnect triggers a fresh request, but before it completes old data
    // stays frozen and non-current.
    assert.equal(statusLabel(container), "OFFLINE — LAST KNOWN");
    await flush();
    assert.ok(host.calls.length > callsBeforeReconnect);
    assert.equal(
      statusLabel(container),
      "STALE — FROZEN",
      "same simulator counter after reconnect stays stale",
    );
    progressed = true;
    host.notifyConnection({ connected: true });
    await flush();
    assert.equal(statusLabel(container), "LIVE · FRESH", "advanced simulator samples refresh");
  } finally {
    mounted.dispose();
  }
});

test("poll interval never overlaps an in-flight request", async () => {
  let resolveRequest;
  const host = createHost((method) => {
    if (method === "clawcopter.inspection") {
      return Promise.resolve({ ok: true, available: false, reason: "not-configured" });
    }
    return new Promise((resolve) => { resolveRequest = resolve; });
  });
  const { container, mounted } = mountWidgetWithContext({}, host);
  try {
    await flush();
    assert.equal(callsFor(host, "clawcopter.telemetry").length, 1);
    await new Promise((resolve) => setTimeout(resolve, 1_150));
    assert.equal(callsFor(host, "clawcopter.telemetry").length, 1, "pending request blocks the next 1000 ms poll");
    resolveRequest(FULL_RESPONSE);
    await flush();
    assert.equal(statusLabel(container), "LIVE · FRESH");
  } finally {
    mounted.dispose();
  }
});

test("dispose stops timers/subscription and ignores late completions", async () => {
  let resolveRequest;
  const host = createHost((method) => {
    if (method === "clawcopter.inspection") {
      return Promise.resolve({ ok: true, available: false, reason: "not-configured" });
    }
    return new Promise((resolve) => { resolveRequest = resolve; });
  });
  const controller = new AbortController();
  const { container, mounted } = mountWidgetWithContext({ signal: controller.signal }, host);
  await flush();
  assert.equal(callsFor(host, "clawcopter.telemetry").length, 1);
  assert.equal(host.listenerCount(), 1);

  controller.abort();
  assert.equal(host.listenerCount(), 0);
  assert.equal(findByClass(container, "cc-telemetry").length, 0);
  resolveRequest(FULL_RESPONSE);
  await flush();
  assert.equal(findByClass(container, "cc-telemetry").length, 0);
  mounted.dispose();
  assert.equal(callsFor(host, "clawcopter.telemetry").length, 1);
});

test("host read access denial marks offline without issuing a request", async () => {
  const host = createHost(() => Promise.resolve(FULL_RESPONSE));
  host.connection = { connected: true, canRead: false, canWrite: false };
  const { container, mounted } = mountWidgetWithContext({}, host);
  try {
    await flush();
    assert.equal(host.calls.length, 0);
    assert.equal(statusLabel(container), "OFFLINE — LAST KNOWN");
  } finally {
    mounted.dispose();
  }
});

test("live flight instruments show altitude, heading, and attitude from the estimator", async () => {
  const host = createHost(() => Promise.resolve(FULL_RESPONSE));
  const { container, mounted } = mountWidgetWithContext({}, host);
  try {
    await flush();
    const instruments = findByClass(container, "cc-telemetry__instruments")[0];
    assert.ok(instruments, "instruments panel should exist");
    assert.equal(instruments.getAttribute("data-available"), "true");
    assert.match(allText(instruments), /FLIGHT INSTRUMENTS — SIMULATED/);
    assert.match(allText(instruments), /SYNTHETIC · CURRENT/);

    const figures = findAll(
      instruments,
      (node) => node.getAttribute?.("data-instrument") != null && node.tagName === "FIGURE",
    );
    assert.deepEqual(
      figures.map((node) => node.getAttribute("data-instrument")),
      ["altitude", "heading", "attitude"],
    );
    const altitude = findByClass(instruments, "cc-telemetry__instrument-value")[0];
    assert.equal(textOf(altitude), "1.20 m");
    const heading = figures.find((node) => node.getAttribute("data-instrument") === "heading");
    assert.equal(heading.getAttribute("data-heading-deg"), "38.5");
    assert.match(allText(heading), /038°/);
    const attitude = figures.find((node) => node.getAttribute("data-instrument") === "attitude");
    assert.match(allText(attitude), /Roll \+0\.0° · Pitch -0\.0°/);
    const marker = findByClass(instruments, "cc-altitude-tape__marker")[0];
    assert.match(marker.getAttribute("style"), /bottom: 100\.0%/);
  } finally {
    mounted.dispose();
  }
});

test("live connection health reports gateway link, board status, and ESP32 network fields", async () => {
  const host = createHost(() => Promise.resolve(FULL_RESPONSE));
  const { container, mounted } = mountWidgetWithContext({}, host);
  try {
    await flush();
    const health = findByClass(container, "cc-telemetry__connection")[0];
    assert.ok(health, "connection health strip should exist");
    assert.equal(health.getAttribute("data-state"), "fresh");
    assert.match(allText(health), /CONNECTION HEALTH — LIVE LINK/);
    assert.match(allText(health), /Healthy — fresh telemetry/);
    assert.match(allText(health), /Board link/);
    assert.match(allText(health), /Online/);
    assert.match(allText(health), /Wi-Fi/);
    assert.match(allText(health), /Connected/);
    assert.match(allText(health), /-58 dBm/);
    assert.match(allText(health), /shared-token/);

    host.notifyConnection({ connected: false });
    assert.equal(health.getAttribute("data-state"), "offline");
    assert.match(allText(health), /Down — request failed or link lost/);
  } finally {
    mounted.dispose();
  }
});

test("failure clears instruments and marks them unavailable without fixture substitution", async () => {
  const host = createHost(() => Promise.reject(new Error("gateway unavailable")));
  const { container, mounted } = mountWidgetWithContext({}, host);
  try {
    await flush();
    const instruments = findByClass(container, "cc-telemetry__instruments")[0];
    assert.equal(instruments.getAttribute("data-available"), "false");
    assert.equal(instruments.getAttribute("data-state"), "offline");
    assert.match(allText(instruments), /SYNTHETIC · OFFLINE/);
    assert.match(allText(instruments), /No valid simulated altitude/);
    assert.doesNotMatch(allText(instruments), /1\.20 m/);
  } finally {
    mounted.dispose();
  }
});

test("camera viewport is reserved, labelled, and contains no video or image feed", async () => {
  const host = createHost(() => Promise.resolve(FULL_RESPONSE));
  const { container, mounted } = mountWidgetWithContext({}, host);
  try {
    await flush();
    const camera = findByClass(container, "cc-telemetry__camera")[0];
    assert.ok(camera, "reserved camera panel should exist");
    assert.equal(camera.getAttribute("data-reserved"), "true");
    assert.match(allText(camera), /CAMERA VIEWPORT — RESERVED/);
    assert.match(allText(camera), /NO FEED/);
    assert.match(allText(camera), /No video is available, replayed, or synthesized/);
    const media = findAll(
      camera,
      (node) => ["VIDEO", "IMG", "CANVAS", "IFRAME"].includes(node.tagName),
    );
    assert.equal(media.length, 0);
    assert.ok(findByClass(container, "cc-house-scene")[0], "house view is separate from the camera");
  } finally {
    mounted.dispose();
  }
});

test("fixture instruments and connection health are explicitly synthetic and make no requests", async () => {
  const host = createHost(() => {
    throw new Error("fixture mode must not request live telemetry");
  });
  const { container, mounted } = mountWidgetWithContext({ props: { fixture: "fresh-hover" } }, host);
  try {
    assert.equal(host.calls.length, 0);
    const instruments = findByClass(container, "cc-telemetry__instruments")[0];
    assert.match(allText(instruments), /FLIGHT INSTRUMENTS — FIXTURE \(SYNTHETIC\)/);
    assert.match(allText(instruments), /FIXTURE · SYNTHETIC/);
    assert.match(allText(instruments), /1\.24 m/);
    const health = findByClass(container, "cc-telemetry__connection")[0];
    assert.match(allText(health), /CONNECTION HEALTH — SYNTHETIC FIXTURE/);
    assert.match(allText(health), /Connected \(fixture\)/);
    const camera = findByClass(container, "cc-telemetry__camera")[0];
    assert.match(allText(camera), /RESERVED FOR FUTURE CAMERA FOOTAGE/);
    assert.equal(host.calls.length, 0);
  } finally {
    mounted.dispose();
  }
});

test("host export imports as fixture and invalid replacement clears the panel", async () => {
  const { execFileSync } = await import("node:child_process");
  const text = execFileSync("python3", ["-B", "-c", `
from test_protected_inspection import ProtectedInspectionHostChecksTest, RUN_ID
from protected_inspection import main
import contextlib, io
case = ProtectedInspectionHostChecksTest()
case.setUp()
try:
    output = case.root / "inspection-widget.json"
    with contextlib.redirect_stdout(io.StringIO()):
        status = main([str(case.root), "--run-id", RUN_ID,
            "--expected-manifest-sha256", case.manifest_sha(), "--widget-record", str(output)])
    if status:
        raise RuntimeError("export failed")
    print(output.read_text())
finally:
    case.tearDown()
`], { cwd: new URL("../../docs/openshell-proof/", import.meta.url), encoding: "utf8" });
  const { container, mounted } = mountWidgetWithContext(
    { props: { fixture: "fresh-hover" } }, createHost(() => {}));
  try {
    const panel = findByClass(container, "cc-telemetry__inspection")[0];
    const input = findAll(panel, node => node.getAttribute?.("type") === "file")[0];
    for (const [data, state] of [[text, "fixture"], ["invalid", "unavailable"]]) {
      input.files = [{ size: data.length, text: async () => data }];
      input.dispatch("change");
      await Promise.resolve();
      assert.equal(panel.getAttribute("data-inspection-state"), state);
      assert.equal(panel.getAttribute("data-inspection-passed"), "false");
    }
  } finally {
    mounted.dispose();
  }
});

test("missing inspection stays idle across ticks and host notifications until manual refresh", async () => {
  const host = createHost(async (method) => {
    if (method === "clawcopter.inspection") throw Object.assign(new Error("no report"), { code: "EVIDENCE_MISSING" });
    return FULL_RESPONSE;
  });
  const { container, mounted } = mountWidgetWithContext({}, host);
  try {
    await flush();
    host.notifyConnection({ connected: true });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(callsFor(host, "clawcopter.inspection").length, 1);
    assert.ok(callsFor(host, "clawcopter.telemetry").length > 1);
    const button = findByClass(container, "cc-inspection-refresh")[0];
    button.dispatch("click");
    button.dispatch("click");
    await flush();
    assert.equal(callsFor(host, "clawcopter.inspection").length, 2);
    mounted.dispose();
    button.dispatch("click");
    assert.equal(callsFor(host, "clawcopter.inspection").length, 2);
  } finally {
    mounted.dispose();
  }
});
