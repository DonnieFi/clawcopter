import test from "node:test";
import assert from "node:assert/strict";

import { createTelemetryModel } from "../src/live.js";

function profileAt(seconds) {
  const cycle = ((seconds % 24) + 24) % 24;
  if (cycle < 2) return { phase: "ground", altitudeM: 0 };
  if (cycle < 6) return { phase: "takeoff", altitudeM: 1.2 * ((cycle - 2) / 4) };
  if (cycle < 16) return { phase: "hover", altitudeM: 1.2 };
  if (cycle < 20) return { phase: "land", altitudeM: 1.2 * (1 - (cycle - 16) / 4) };
  return { phase: "ground", altitudeM: 0 };
}

function estimatorPayload(seconds, samples) {
  const profile = profileAt(seconds);
  return {
    schema: "clawcopter.estimator.v1",
    simulated: true,
    motorOutputs: false,
    estimator: "esp-drone-sensfusion6",
    estimatorReady: true,
    commanderReady: true,
    yawDeg: 25 * Math.sin((2 * Math.PI * seconds) / 16),
    rollDeg: 0,
    pitchDeg: 0,
    altitudeM: Number(profile.altitudeM.toFixed(4)),
    phase: profile.phase,
    samples,
    missedDeadlines: 0,
  };
}

test("two complete 24-second synthetic cycles advance samples and follow the expected profile", () => {
  const model = createTelemetryModel({ freshnessTtlMs: 2_000 });
  const start = 1_000_000;
  const observed = [];
  let previousSamples = -1;
  for (let second = 0; second <= 48; second += 1) {
    const samples = 1_000 + second * 500;
    assert.ok(samples > previousSamples);
    previousSamples = samples;
    const at = start + second * 1_000;
    const ok = model.applyResponse(
      { online: true, estimator: estimatorPayload(second, samples) },
      at,
    );
    assert.equal(ok, true);
    const snapshot = model.snapshot(at);
    assert.equal(snapshot.simulation.state, "fresh", `second ${second}`);
    assert.equal(snapshot.simulation.payload.samples, samples);
    assert.equal(snapshot.simulation.payload.phase, profileAt(second).phase, `second ${second}`);
    assert.ok(
      Math.abs(snapshot.simulation.payload.altitudeM - profileAt(second).altitudeM) < 1e-3,
      `second ${second} altitude`,
    );
    observed.push(snapshot.simulation.payload.phase);
  }
  assert.equal(observed[0], "ground");
  assert.equal(observed[2], "takeoff");
  assert.equal(observed[6], "hover");
  assert.equal(observed[16], "land");
  assert.equal(observed[20], "ground");
  assert.equal(observed[24], "ground");
  assert.equal(observed[26], "takeoff");
  assert.equal(observed[30], "hover");
  assert.equal(observed[40], "land");
  assert.equal(observed[44], "ground");
  assert.equal(observed[48], "ground");
});

test("repeated identical estimator samples freeze simulated flight while receipt stays fresh", () => {
  const model = createTelemetryModel({ freshnessTtlMs: 2_000 });
  const start = 2_000_000;
  const frozen = estimatorPayload(6, 9_000);
  assert.equal(model.applyResponse({ online: true, estimator: frozen }, start), true);
  assert.equal(model.snapshot(start).simulation.state, "fresh");

  // Same counter received later: receipt is newer, but simulated flight is not.
  assert.equal(model.applyResponse({ online: true, estimator: frozen }, start + 2_001), true);
  const stale = model.snapshot(start + 2_001);
  assert.equal(stale.simulation.state, "stale");
  assert.equal(stale.simulation.payload.samples, 9_000);

  // Advancing the counter restores fresh simulated flight.
  assert.equal(
    model.applyResponse(
      { online: true, estimator: estimatorPayload(7, 9_500) },
      start + 3_000,
    ),
    true,
  );
  const recovered = model.snapshot(start + 3_000);
  assert.equal(recovered.simulation.state, "fresh");
  assert.equal(recovered.simulation.payload.samples, 9_500);
});
