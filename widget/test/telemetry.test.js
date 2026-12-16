import test from "node:test";
import assert from "node:assert/strict";

import {
  FIXTURE_SCENARIOS,
  FIXTURE_SOURCE_LABEL,
  buildWidgetView,
  deriveFreshness,
  formatDuration,
  getFixtureScenario,
  getFixtureTelemetry,
} from "../src/telemetry.js";

const NOW = Date.UTC(2026, 11, 16, 18, 0, 0);

test("fixtures are synthetic, labeled, and cover fresh, stale, offline, recovered", () => {
  const ids = FIXTURE_SCENARIOS.map((scenario) => scenario.id);
  assert.ok(ids.includes("fresh-hover"));
  assert.ok(ids.includes("stale-hover"));
  assert.ok(ids.includes("offline-disconnected"));
  assert.ok(ids.includes("offline-lost"));
  assert.ok(ids.includes("recovered-hover"));

  for (const scenario of FIXTURE_SCENARIOS) {
    const telemetry = getFixtureTelemetry(scenario.id, NOW);
    assert.equal(telemetry.source, "fixture");
    assert.equal(telemetry.fixtureLabel, FIXTURE_SOURCE_LABEL);
    assert.match(telemetry.fixtureLabel, /FIXTURE DATA/);
    assert.equal(telemetry.sample.sampledAt, NOW - scenario.ageMs);
    assert.ok(Object.isFrozen(telemetry));
    assert.ok(Object.isFrozen(telemetry.sample));
  }
});

test("unknown fixture and invalid clock fail closed", () => {
  assert.throws(() => getFixtureTelemetry("does-not-exist", NOW), /Unknown ClawCopter fixture/);
  assert.throws(() => getFixtureTelemetry("fresh-hover", Number.NaN), /finite timestamp/);
});

test("freshness transitions at stale and offline thresholds", () => {
  const sample = { link: "connected", sampledAt: NOW, now: NOW };

  const fresh = deriveFreshness({ ...sample, now: NOW + 4_999 });
  assert.equal(fresh.state, "fresh");
  assert.match(fresh.reason, /Fixture sample received/);

  const stale = deriveFreshness({ ...sample, now: NOW + 5_000 });
  assert.equal(stale.state, "stale");
  assert.match(stale.reason, /frozen and not current/);

  const stillStale = deriveFreshness({ ...sample, now: NOW + 14_999 });
  assert.equal(stillStale.state, "stale");

  const offline = deriveFreshness({ ...sample, now: NOW + 15_000 });
  assert.equal(offline.state, "offline");
  assert.match(offline.reason, /last known, not current/);
});

test("explicit offline link is offline even with a young sample", () => {
  const freshness = deriveFreshness({ link: "offline", sampledAt: NOW, now: NOW + 10 });
  assert.equal(freshness.state, "offline");
  assert.match(freshness.reason, /Link reports offline/);
});

test("missing or invalid sample renders unavailable offline state", () => {
  const freshness = deriveFreshness({ link: "connected", sampledAt: undefined, now: NOW });
  assert.equal(freshness.state, "offline");
  assert.match(freshness.reason, /No usable telemetry sample/);
});

test("fresh fixture view separates diagnostics and simulated flight", () => {
  const telemetry = getFixtureTelemetry("fresh-hover", NOW);
  const view = buildWidgetView(telemetry, NOW);

  assert.equal(view.isFixture, true);
  assert.equal(view.state, "fresh");
  assert.equal(view.current, true);
  assert.equal(view.stateLabel, "FRESH FIXTURE");
  assert.match(view.sourceBanner, /FIXTURE DATA/);
  assert.equal(view.diagnostics.title, "Device diagnostics (fixture)");
  assert.equal(view.simulation.title, "Simulated flight (fixture)");
  assert.deepEqual(
    view.diagnostics.items.map((item) => item.label),
    ["Uptime", "Wi-Fi RSSI", "Free heap"],
  );
  assert.deepEqual(
    view.simulation.items.map((item) => item.label),
    ["Altitude", "Attitude", "Battery"],
  );
  assert.equal(view.diagnostics.items[0].value, "3 min 04 s");
  assert.equal(view.diagnostics.items[1].value, "-57 dBm");
  assert.equal(view.diagnostics.items[2].value, "148 KiB");
  assert.equal(view.simulation.items[0].value, "1.24 m");
  assert.equal(view.simulation.items[1].value, "roll -1.2° · pitch +0.8° · yaw +42.0°");
  assert.equal(view.simulation.items[2].value, "87 %");
  assert.equal(view.diagnostics.caption, "Current fixture reading");
});

test("stale fixture freezes values and labels them not current", () => {
  const telemetry = getFixtureTelemetry("stale-hover", NOW);
  const view = buildWidgetView(telemetry, NOW);

  assert.equal(view.state, "stale");
  assert.equal(view.current, false);
  assert.equal(view.stateLabel, "STALE FIXTURE — FROZEN");
  assert.equal(view.diagnostics.caption, "Frozen last reading — not current");
  assert.equal(view.simulation.caption, "Frozen last reading — not current");
  assert.equal(view.simulation.items[0].value, "1.24 m");
  assert.match(view.stateDetail, /not current/);
});

test("offline fixtures suppress freshness and label last-known readings", () => {
  for (const id of ["offline-disconnected", "offline-lost"]) {
    const view = buildWidgetView(getFixtureTelemetry(id, NOW), NOW);
    assert.equal(view.state, "offline");
    assert.equal(view.current, false);
    assert.equal(view.stateLabel, "OFFLINE — LAST KNOWN");
    assert.equal(view.diagnostics.caption, "Last known reading — not current");
    assert.equal(view.simulation.caption, "Last known reading — not current");
  }
});

test("unknown payloads never render as current fixture data", () => {
  const view = buildWidgetView({ source: "live", sample: { altitudeM: 9 } }, NOW);
  assert.equal(view.isFixture, false);
  assert.equal(view.state, "offline");
  assert.equal(view.current, false);
  assert.match(view.sourceBanner, /NO FIXTURE DATA/);
  assert.equal(view.simulation.items[0].value, "Unavailable");
});

test("recovered fixture keeps uptime continuous and fresh", () => {
  const before = getFixtureTelemetry("offline-disconnected", NOW);
  const recovered = getFixtureTelemetry("recovered-hover", NOW);
  const view = buildWidgetView(recovered, NOW);
  assert.equal(view.state, "fresh");
  assert.ok(recovered.sample.uptimeMs > before.sample.uptimeMs);
  assert.match(view.note, /uptime continues/);
});

test("duration formatting handles minutes, hours, and invalid values", () => {
  assert.equal(formatDuration(0), "0 min 00 s");
  assert.equal(formatDuration(184_000), "3 min 04 s");
  assert.equal(formatDuration(3_723_000), "1 h 02 min 03 s");
  assert.equal(formatDuration(Number.NaN), "Unavailable");
});

test("fixture lookup returns the manifest scenario", () => {
  assert.equal(getFixtureScenario("fresh-hover")?.id, "fresh-hover");
  assert.equal(getFixtureScenario("nope"), undefined);
  assert.equal(getFixtureScenario("stale-hover")?.label.includes("Stale"), true);
});
