'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  FRESHNESS_TTL_MS,
  POLL_INTERVAL_MS,
  REQUEST_TIMEOUT_MS,
  createTelemetryPoller,
  createTelemetryStore,
} = require('../src/live-telemetry.cjs');
const fixtures = require('./fixtures.cjs');

test('contract constants are 3000ms request deadline, 2000ms TTL, 1000ms poll', () => {
  assert.equal(REQUEST_TIMEOUT_MS, 3000);
  assert.equal(FRESHNESS_TTL_MS, 2000);
  assert.equal(POLL_INTERVAL_MS, 1000);
});

test('freshness is unknown without snapshot and inclusive at 2000ms', () => {
  let now = 100000;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);

  assert.deepEqual(store.freshness('clawcopter.diagnostics'), {
    state: 'unknown',
    ageMs: null,
    rebootDetected: false,
  });

  assert.equal(store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50000 })), true);
  assert.equal(store.freshness('clawcopter.diagnostics').state, 'fresh');
  assert.equal(store.freshness('clawcopter.diagnostics').ageMs, 0);

  now = 102000;
  assert.deepEqual(store.freshness('clawcopter.diagnostics'), {
    state: 'fresh',
    ageMs: 2000,
    receivedMonotonicMs: 100000,
    rebootDetected: false,
  });

  now = 102001;
  const stale = store.freshness('clawcopter.diagnostics');
  assert.equal(stale.state, 'stale');
  assert.equal(stale.ageMs, 2001);
});

test('link loss freezes stale and reconnect alone does not refresh', () => {
  let now = 100000;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);
  store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50000 }));

  now = 100100;
  store.setLinkReady(false);
  assert.equal(store.freshness('clawcopter.diagnostics').state, 'stale');
  assert.equal(store.freshness('clawcopter.diagnostics').ageMs, 100);

  // Reconnect within the TTL still requires a new valid completion.
  now = 100200;
  store.setLinkReady(true);
  assert.equal(store.freshness('clawcopter.diagnostics').state, 'stale');
  assert.equal(store.freshness('clawcopter.diagnostics').ageMs, 200);

  // Only a new valid response starts a new freshness window.
  store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50100 }));
  assert.equal(store.freshness('clawcopter.diagnostics').state, 'fresh');
  assert.equal(store.freshness('clawcopter.diagnostics').ageMs, 0);

  now = 102200;
  assert.equal(store.freshness('clawcopter.diagnostics').state, 'fresh');
  now = 102201;
  assert.equal(store.freshness('clawcopter.diagnostics').state, 'stale');
});

test('reboot resets history and is fresh with rebootDetected true', () => {
  let now = 0;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);
  store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50000, samples: 100 }));
  store.record('clawcopter.estimator', fixtures.estimatorWith({ samples: 900 }));

  now = 100;
  store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 3200, samples: 2 }));
  assert.equal(store.getPayload('clawcopter.estimator'), null, 'prior snapshots discarded on reboot');
  const state = store.freshness('clawcopter.diagnostics');
  assert.equal(state.state, 'fresh');
  assert.equal(state.ageMs, 0);
  assert.equal(state.rebootDetected, true);
  const simState = store.simulationFreshness('clawcopter.diagnostics');
  assert.equal(simState.state, 'fresh');
  assert.equal(simState.ageMs, 0);
  assert.equal(simState.rebootDetected, true);
});

test('repeated equal simulator samples refresh board receipt but age simulation stale', () => {
  let now = 0;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);
  store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50000, samples: 100 }));
  store.record('clawcopter.estimator', fixtures.estimatorWith({ samples: 900 }));

  now = 1500;
  assert.equal(
    store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 51500, samples: 100 })),
    true,
  );
  assert.equal(
    store.record('clawcopter.estimator', fixtures.estimatorWith({ samples: 900 })),
    true,
  );
  assert.equal(store.freshness('clawcopter.diagnostics').state, 'fresh');
  assert.equal(store.freshness('clawcopter.estimator').state, 'fresh');
  assert.equal(store.simulationFreshness('clawcopter.diagnostics').state, 'fresh');
  assert.equal(store.simulationFreshness('clawcopter.estimator').state, 'fresh');

  now = 2100;
  assert.equal(
    store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 52100, samples: 100 })),
    true,
  );
  assert.equal(
    store.record('clawcopter.estimator', fixtures.estimatorWith({ samples: 900 })),
    true,
  );
  // Board health keeps a fresh receipt window even though the simulator has
  // not advanced for longer than the TTL.
  assert.equal(store.freshness('clawcopter.diagnostics').state, 'fresh');
  assert.equal(store.freshness('clawcopter.estimator').state, 'fresh');
  const staleDiag = store.simulationFreshness('clawcopter.diagnostics');
  const staleEst = store.simulationFreshness('clawcopter.estimator');
  assert.equal(staleDiag.state, 'stale');
  assert.equal(staleDiag.ageMs, 2100);
  assert.equal(staleEst.state, 'stale');
  assert.equal(staleEst.ageMs, 2100);

  // Counter progress advances simulation freshness without needing a reboot.
  now = 2200;
  assert.equal(
    store.record('clawcopter.estimator', fixtures.estimatorWith({ samples: 901 })),
    true,
  );
  const advanced = store.simulationFreshness('clawcopter.estimator');
  assert.equal(advanced.state, 'fresh');
  assert.equal(advanced.ageMs, 0);
  assert.equal(advanced.samples, 901);
});

test('reconnect with repeated equal samples keeps board live but simulation stale until progress', () => {
  let now = 0;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);
  store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50000, samples: 100 }));

  now = 500;
  store.setLinkReady(false);
  assert.equal(store.simulationFreshness('clawcopter.diagnostics').state, 'stale');
  store.setLinkReady(true);
  now = 600;
  assert.equal(
    store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50100, samples: 100 })),
    true,
  );
  // A new valid completion refreshes board health, but the same simulator
  // counter arrives after link loss and stays stale (well under the TTL).
  assert.equal(store.freshness('clawcopter.diagnostics').state, 'fresh');
  assert.equal(store.freshness('clawcopter.diagnostics').ageMs, 0);
  const simAfterReconnect = store.simulationFreshness('clawcopter.diagnostics');
  assert.equal(simAfterReconnect.state, 'stale');
  assert.equal(simAfterReconnect.ageMs, 600);

  now = 700;
  assert.equal(
    store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50200, samples: 101 })),
    true,
  );
  const advanced = store.simulationFreshness('clawcopter.diagnostics');
  assert.equal(advanced.state, 'fresh');
  assert.equal(advanced.ageMs, 0);
});

test('confirmed reboot advances simulation freshness even after link loss', () => {
  let now = 0;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);
  store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50000, samples: 100 }));

  now = 500;
  store.setLinkReady(false);
  store.setLinkReady(true);
  now = 600;
  // Uptime and simulator counters both regress: confirmed reboot resets baseline.
  assert.equal(
    store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 2000, samples: 2 })),
    true,
  );
  const receipt = store.freshness('clawcopter.diagnostics');
  assert.equal(receipt.state, 'fresh');
  assert.equal(receipt.rebootDetected, true);
  const sim = store.simulationFreshness('clawcopter.diagnostics');
  assert.equal(sim.state, 'fresh');
  assert.equal(sim.ageMs, 0);
  assert.equal(sim.rebootDetected, true);
  assert.equal(sim.samples, 2);
});

test('samples regression with non-decreasing uptime is rejected as malformed', () => {
  let now = 0;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);
  store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50000, samples: 100 }));

  now = 10;
  assert.equal(
    store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50100, samples: 99 })),
    false,
  );
  assert.equal(store.lastError('clawcopter.diagnostics'), 'MALFORMED_PAYLOAD');
  assert.equal(store.getPayload('clawcopter.diagnostics').simulation.samples, 100);
  assert.equal(store.freshness('clawcopter.diagnostics').rebootDetected, false);
});

test('a different deviceId is a different record, not a reboot', () => {
  let now = 0;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);
  store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 50000, deviceId: 'drone-a' }));

  now = 10;
  assert.equal(
    store.record('clawcopter.diagnostics', fixtures.diagnosticsWith({ uptimeMs: 1000, deviceId: 'drone-b' })),
    true,
  );
  const state = store.freshness('clawcopter.diagnostics');
  assert.equal(state.state, 'fresh');
  assert.equal(state.rebootDetected, false);
});

test('malformed payload and samples regression do not replace retained snapshot', () => {
  let now = 0;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);
  store.record('clawcopter.estimator', fixtures.estimatorWith({ samples: 10 }));
  assert.equal(store.record('clawcopter.estimator', 'not-object'), false);
  assert.equal(store.record('clawcopter.estimator', fixtures.estimatorWith({ samples: 9 })), false);
  assert.equal(store.getPayload('clawcopter.estimator').samples, 10);
  assert.equal(store.lastError('clawcopter.estimator'), 'MALFORMED_PAYLOAD');

  now = 500;
  assert.equal(store.freshness('clawcopter.estimator').state, 'fresh');
  now = 2501;
  assert.equal(store.freshness('clawcopter.estimator').state, 'stale');
});

test('unsupported schema and invalid payloads are rejected without replacing data', () => {
  let now = 0;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);
  store.record('clawcopter.estimator', fixtures.estimator);

  const v2 = { ...fixtures.estimator, schema: 'clawcopter.estimator.v2' };
  now = 10;
  assert.equal(store.record('clawcopter.estimator', v2), false);
  assert.equal(store.lastError('clawcopter.estimator'), 'UNSUPPORTED_SCHEMA');
  assert.equal(store.getPayload('clawcopter.estimator').schema, 'clawcopter.estimator.v1');
  assert.equal(store.freshness('clawcopter.estimator').state, 'fresh');
});

test('poller invokes once per cycle with 3000ms deadline and never overlaps', async () => {
  const calls = [];
  let active = 0;
  let maxActive = 0;
  const bridge = {
    async executeCommand(command, params, options) {
      active += 1;
      maxActive = Math.max(maxActive, active);
      calls.push({ command, params, options });
      await new Promise((resolve) => setTimeout(resolve, 20));
      active -= 1;
      return { ok: true, data: fixtures.deviceStatus };
    },
  };
  const store = createTelemetryStore();
  const poller = createTelemetryPoller({
    bridge,
    store,
    commands: ['device.status'],
    intervalMs: 5,
    requestTimeoutMs: 3000,
  });

  poller.start();
  await new Promise((resolve) => setTimeout(resolve, 75));
  poller.stop();
  await new Promise((resolve) => setTimeout(resolve, 30));

  assert.ok(calls.length >= 2, `expected multiple poll cycles, got ${calls.length}`);
  assert.equal(maxActive, 1, 'poll cycles must not overlap');
  assert.equal(poller.isRunning(), false);
  for (const call of calls) {
    assert.deepEqual(call.params, {});
    assert.equal(call.options.timeoutMs, 3000);
  }
});

test('concurrent pollOnce calls share one in-flight attempt', async () => {
  let resolveCall;
  let invocations = 0;
  const bridge = {
    executeCommand() {
      invocations += 1;
      return new Promise((resolve) => {
        resolveCall = resolve;
      });
    },
  };
  const store = createTelemetryStore();
  const poller = createTelemetryPoller({ bridge, store, commands: ['device.status'] });

  const first = poller.pollOnce();
  const second = poller.pollOnce();
  assert.equal(first, second);
  assert.equal(invocations, 1);
  resolveCall({ ok: true, data: fixtures.statusWith({ uptimeSeconds: 1 }) });
  await first;
  assert.equal(store.isLinkReady(), true);
  assert.equal(store.getPayload('device.status').uptimeSeconds, 1);
});

test('late or failed poll results never replace a retained snapshot', async () => {
  let release;
  let calls = 0;
  const bridge = {
    executeCommand(command) {
      calls += 1;
      if (calls === 1) return Promise.resolve({ ok: true, data: fixtures.deviceStatus });
      return new Promise((resolve) => {
        release = () =>
          resolve({
            ok: false,
            error: { code: 'REQUEST_TIMEOUT', message: `${command} timed out after 3000ms` },
          });
      });
    },
  };
  const store = createTelemetryStore();
  const poller = createTelemetryPoller({ bridge, store, commands: ['device.status'] });

  await poller.pollOnce();
  assert.equal(store.freshness('device.status').state, 'fresh');

  const second = poller.pollOnce();
  // Simulate a late completion callback that resolves after the deadline.
  release();
  await second;
  assert.equal(store.getPayload('device.status').uptimeSeconds, 100);
  assert.equal(store.lastError('device.status'), 'REQUEST_TIMEOUT');
  assert.equal(store.freshness('device.status').state, 'stale');
});
