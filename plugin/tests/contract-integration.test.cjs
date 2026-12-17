'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const pluginModule = require('../index.cjs');
const { createBridge } = require('../src/bridge.cjs');
const {
  DEFAULT_TIMEOUT_MS,
  NodeTransportError,
  createNodeRuntimeTransport,
} = require('../src/runtime-transport.cjs');
const { createInvokeCorrelator } = require('../src/invoke-correlator.cjs');
const { createTelemetryStore } = require('../src/live-telemetry.cjs');
const fixtures = require('./fixtures.cjs');

function defaultPayload(command) {
  switch (command) {
    case 'device.info': return fixtures.deviceInfo;
    case 'device.status': return fixtures.deviceStatus;
    case 'wifi.status': return fixtures.wifiStatus;
    case 'clawcopter.diagnostics': return fixtures.diagnostics;
    case 'clawcopter.estimator': return fixtures.estimator;
    default: return fixtures.deviceStatus;
  }
}

function envelopeWith(overrides = {}) {
  return {
    type: 'req',
    id: 'esp32-1000000000',
    method: 'node.invoke.result',
    params: {
      id: 'req-1',
      nodeId: 'clawcopter-sim-001',
      ok: true,
      ...overrides,
    },
  };
}

test('runtime transport accepts contract RPC success fixtures and validates payloadJSON', async () => {
  const manifest = fixtures.readJson('manifest.json');
  const commandByPath = {
    'rpc/diagnostics-takeoff-response.json': 'clawcopter.diagnostics',
    'rpc/estimator-hover-response.json': 'clawcopter.estimator',
    'rpc/device-info-response.json': 'device.info',
  };
  for (const entry of manifest.rpc.filter((item) => item.expectOk)) {
    const envelope = fixtures.readJson(entry.path);
    const command = commandByPath[entry.path];
    assert.ok(command, entry.path);
    const runtime = {
      nodes: {
        async invoke({ nodeId }) {
          return {
            ok: true,
            nodeId,
            command,
            payloadJSON: envelope.params.payloadJSON,
          };
        },
      },
    };
    const bridge = createBridge({
      deviceId: envelope.params.nodeId,
      transport: createNodeRuntimeTransport({ runtime }),
    });
    const result = await bridge.executeCommand(command, {});
    assert.equal(result.ok, true, entry.path);
    assert.deepEqual(result.data, JSON.parse(envelope.params.payloadJSON));
  }
});

test('runtime transport surfaces firmware error completion codes without retrying', async () => {
  const manifest = fixtures.readJson('manifest.json');
  for (const entry of manifest.rpc.filter((item) => !item.expectOk)) {
    const envelope = fixtures.readJson(entry.path);
    let calls = 0;
    const runtime = {
      nodes: {
        async invoke({ nodeId }) {
          calls += 1;
          return {
            ok: false,
            nodeId,
            command: 'clawcopter.estimator',
            error: envelope.params.error,
          };
        },
      },
    };
    const bridge = createBridge({
      deviceId: envelope.params.nodeId,
      transport: createNodeRuntimeTransport({ runtime }),
    });
    const result = await bridge.executeCommand('clawcopter.estimator', {});
    assert.equal(result.ok, false, entry.path);
    assert.equal(result.error.code, entry.expectedErrorCode, entry.path);
    assert.equal(calls, 1, entry.path);
  }
});

test('default runtime request deadline is 3000ms and late completions are ignored', async () => {
  assert.equal(DEFAULT_TIMEOUT_MS, 3000);

  const timeouts = [];
  const runtime = {
    nodes: {
      async invoke({ nodeId, command, timeoutMs }) {
        timeouts.push(timeoutMs);
        return {
          ok: true,
          nodeId,
          command,
          payloadJSON: JSON.stringify(fixtures.deviceInfo),
        };
      },
    },
  };
  const transport = createNodeRuntimeTransport({ runtime });
  const data = await transport.call({ deviceId: 'clawcopter-01', command: 'device.info', params: {} });
  assert.deepEqual(data, fixtures.deviceInfo);
  assert.deepEqual(timeouts, [3000]);

  let calls = 0;
  let resolveLate;
  const slowRuntime = {
    nodes: {
      invoke({ nodeId, command }) {
        calls += 1;
        return new Promise((resolve) => {
          resolveLate = () =>
            resolve({
              ok: true,
              nodeId,
              command,
              payloadJSON: JSON.stringify(fixtures.deviceStatus),
            });
        });
      },
    },
  };
  const slowTransport = createNodeRuntimeTransport({ runtime: slowRuntime, timeoutMs: 20 });
  const startedAt = Date.now();
  await assert.rejects(
    slowTransport.call({ deviceId: 'clawcopter-01', command: 'device.status', params: {} }),
    (error) => error instanceof NodeTransportError && error.bridgeCode === 'REQUEST_TIMEOUT',
  );
  assert.ok(Date.now() - startedAt < 1000);
  // A late completion arriving after the deadline is ignored and never replayed.
  resolveLate();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls, 1);
});

test('bridge refuses to retransmit a reused request id after success or timeout', async () => {
  const calls = [];
  const transport = {
    async call(request) {
      calls.push(request);
      return fixtures.deviceInfo;
    },
  };
  const bridge = createBridge({ transport, deviceId: 'drone-1' });
  const first = await bridge.executeCommand('device.info', {}, { requestId: 'req-1' });
  assert.equal(first.ok, true);
  assert.equal(calls.length, 1);
  const duplicate = await bridge.executeCommand('device.info', {}, { requestId: 'req-1' });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error.code, 'DUPLICATE_RESULT');
  assert.equal(calls.length, 1);

  let timedOutCalls = 0;
  const timeoutTransport = {
    async call() {
      timedOutCalls += 1;
      throw new NodeTransportError('REQUEST_TIMEOUT', 'timed out');
    },
  };
  const timeoutBridge = createBridge({ transport: timeoutTransport, deviceId: 'drone-1' });
  const timedOut = await timeoutBridge.executeCommand('device.info', {}, { requestId: 'req-timeout' });
  assert.equal(timedOut.error.code, 'REQUEST_TIMEOUT');
  const replay = await timeoutBridge.executeCommand('device.info', {}, { requestId: 'req-timeout' });
  assert.equal(replay.error.code, 'DUPLICATE_RESULT');
  assert.equal(timedOutCalls, 1);
});

test('raw result correlator uses params.id only and ignores duplicate or late results', async () => {
  const correlator = createInvokeCorrelator({ timeoutMs: 25 });
  const sent = [];
  const { promise } = correlator.register({
    requestId: 'req-1',
    command: 'device.info',
    nodeId: 'clawcopter-sim-001',
    send(request) {
      sent.push(request);
    },
  });
  assert.deepEqual(sent, [{ requestId: 'req-1', command: 'device.info', nodeId: 'clawcopter-sim-001' }]);

  // Top-level id matches the request id but params.id does not: not correlated.
  const wrongTopLevel = correlator.handleResult(
    envelopeWith({ id: 'req-other' }),
  );
  assert.equal(wrongTopLevel.accepted, false);
  assert.equal(correlator.pendingCount(), 1);

  const accepted = correlator.handleResult(envelopeWith({ id: 'req-1' }));
  assert.equal(accepted.accepted, true);
  const firstResult = await promise;
  assert.equal(firstResult.ok, true);
  assert.equal(firstResult.requestId, 'req-1');
  assert.equal(correlator.pendingCount(), 0);

  const duplicate = correlator.handleResult(envelopeWith({ id: 'req-1' }));
  assert.equal(duplicate.accepted, false);
  assert.equal(duplicate.code, 'DUPLICATE_RESULT');
  assert.equal(firstResult.requestId, 'req-1');

  const repeated = correlator.register({
    requestId: 'req-1',
    command: 'device.info',
    nodeId: 'clawcopter-sim-001',
    send(request) {
      sent.push(request);
    },
  });
  const repeatedResult = await repeated.promise;
  assert.equal(repeatedResult.error.code, 'DUPLICATE_RESULT');
  assert.equal(sent.length, 1);

  // Expired request: late result ignored and the id cannot be replayed.
  let lateSendCount = 0;
  const slow = correlator.register({
    requestId: 'req-2',
    command: 'device.status',
    nodeId: 'clawcopter-sim-001',
    send() {
      lateSendCount += 1;
    },
  });
  const timedOut = await slow.promise;
  assert.equal(timedOut.error.code, 'REQUEST_TIMEOUT');
  const late = correlator.handleResult(envelopeWith({ id: 'req-2' }));
  assert.equal(late.accepted, false);
  assert.equal(late.code, 'DUPLICATE_RESULT');
  const replayed = await correlator.register({
    requestId: 'req-2',
    command: 'device.status',
    nodeId: 'clawcopter-sim-001',
    send() {
      lateSendCount += 1;
    },
  }).promise;
  assert.equal(replayed.error.code, 'DUPLICATE_RESULT');
  assert.equal(lateSendCount, 1);
});

test('gateway integration freezes on disconnect, rejects malformed payloads and refreshes only on new valid completion', async () => {
  let mode = 'valid';
  const calls = [];
  const runtime = {
    nodes: {
      async invoke({ nodeId, command }) {
        calls.push(command);
        if (mode === 'offline') throw new Error('node not connected');
        const payload = defaultPayload(command);
        if (mode === 'malformed' && command === 'clawcopter.diagnostics') {
          return {
            ok: true,
            nodeId,
            command,
            payloadJSON: JSON.stringify({ ...fixtures.diagnostics, motorOutputs: true }),
          };
        }
        if (mode === 'recovered' && command === 'clawcopter.diagnostics') {
          return {
            ok: true,
            nodeId,
            command,
            payloadJSON: JSON.stringify(
              fixtures.diagnosticsWith({
                uptimeMs: fixtures.diagnostics.real.uptimeMs + 1000,
                samples: fixtures.diagnostics.simulation.samples + 1000,
              }),
            ),
          };
        }
        return { ok: true, nodeId, command, payloadJSON: JSON.stringify(payload) };
      },
    },
  };

  const methods = [];
  pluginModule.createPlugin().register({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-sim-001' },
    runtime,
    registerTool() {},
    registerGatewayMethod(name, handler, options) {
      methods.push({ name, handler, options });
    },
  });
  assert.equal(methods.length, 2);
  assert.equal(methods[1].name, 'clawcopter.inspection');

  function invoke() {
    return new Promise((resolve) => {
      methods[0].handler({
        params: {},
        assertHandlerCurrent() {},
        respond(ok, payload, error) {
          resolve({ ok, payload, error });
        },
      });
    });
  }

  const fresh = await invoke();
  assert.equal(fresh.payload.online, true);
  assert.equal(fresh.payload.freshness.diagnostics.state, 'fresh');
  assert.equal(fresh.payload.diagnostics.motorOutputs, false);

  mode = 'offline';
  calls.length = 0;
  const offline = await invoke();
  assert.equal(offline.payload.online, false);
  assert.deepEqual(offline.payload.diagnostics, fresh.payload.diagnostics, 'retained snapshot kept');
  assert.equal(offline.payload.freshness.diagnostics.state, 'stale');
  assert.equal(calls.length, 5);

  // Link returns but diagnostics payload is malformed: retained old snapshot
  // stays frozen and is never replaced or marked fresh by reconnect alone.
  mode = 'malformed';
  const malformed = await invoke();
  assert.equal(malformed.payload.online, true);
  assert.deepEqual(malformed.payload.diagnostics, fresh.payload.diagnostics);
  assert.equal(malformed.payload.freshness.diagnostics.state, 'stale');
  assert.equal(malformed.payload.freshness.estimator.state, 'fresh');

  mode = 'recovered';
  const recovered = await invoke();
  assert.equal(recovered.payload.freshness.diagnostics.state, 'fresh');
  assert.equal(
    recovered.payload.diagnostics.real.uptimeMs,
    fixtures.diagnostics.real.uptimeMs + 1000,
  );
});

test('store rejects malformed payload without replacing last valid snapshot', () => {
  const store = createTelemetryStore({ now: () => 1000 });
  store.setLinkReady(true);
  assert.equal(store.record('clawcopter.diagnostics', fixtures.diagnostics), true);
  const before = store.getPayload('clawcopter.diagnostics');

  assert.equal(
    store.record('clawcopter.diagnostics', { ...fixtures.diagnostics, motorOutputs: true }),
    false,
  );
  assert.equal(store.lastError('clawcopter.diagnostics'), 'MALFORMED_PAYLOAD');
  assert.equal(store.getPayload('clawcopter.diagnostics'), before);
  assert.equal(store.freshness('clawcopter.diagnostics', { nowMonotonicMs: 1000 }).state, 'fresh');
});
