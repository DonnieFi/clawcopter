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

  assert.equal(store.record('clawcopter.diagnostics', { real: { uptimeMs: 50000 } }), true);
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
  store.record('clawcopter.diagnostics', { real: { uptimeMs: 50000 } });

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
  store.record('clawcopter.diagnostics', { real: { uptimeMs: 50100 } });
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
  store.record('clawcopter.diagnostics', { real: { uptimeMs: 50000 }, samples: 1 });
  store.record('clawcopter.estimator', { samples: 900 });

  now = 100;
  store.record('clawcopter.diagnostics', { real: { uptimeMs: 3200 }, samples: 2 });
  assert.equal(store.getPayload('clawcopter.estimator'), null, 'prior snapshots discarded on reboot');
  const state = store.freshness('clawcopter.diagnostics');
  assert.equal(state.state, 'fresh');
  assert.equal(state.ageMs, 0);
  assert.equal(state.rebootDetected, true);
});

test('malformed payload and samples regression do not replace retained snapshot', () => {
  let now = 0;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);
  store.record('clawcopter.estimator', { samples: 10, altitudeM: 1.2 });
  assert.equal(store.record('clawcopter.estimator', 'not-object'), false);
  assert.equal(store.record('clawcopter.estimator', { samples: 9, altitudeM: 0.4 }), false);
  assert.equal(store.getPayload('clawcopter.estimator').samples, 10);
  assert.equal(store.lastError('clawcopter.estimator'), 'MALFORMED_PAYLOAD');

  now = 500;
  assert.equal(store.freshness('clawcopter.estimator').state, 'fresh');
  now = 2501;
  assert.equal(store.freshness('clawcopter.estimator').state, 'stale');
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
      return { ok: true, data: { samples: calls.length } };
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
  resolveCall({ ok: true, data: { uptimeSeconds: 1 } });
  await first;
  assert.equal(store.isLinkReady(), true);
  assert.equal(store.getPayload('device.status').uptimeSeconds, 1);
});
