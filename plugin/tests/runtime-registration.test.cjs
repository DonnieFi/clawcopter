'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const pluginModule = require('../index.cjs');
const { DEFAULT_TIMEOUT_MS } = require('../src/runtime-transport.cjs');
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

function createRealisticRuntime({ responses = {}, error = null, delayMs = 0, hangs = false } = {}) {
  const calls = [];
  const listCalls = [];
  let invokeCount = 0;
  return {
    calls,
    listCalls,
    nodes: {
      async list(params) {
        listCalls.push(params);
        return { nodes: [{ nodeId: 'fallback-node', connected: true, commands: ['device.status'] }] };
      },
      async invoke({ nodeId, command, params, timeoutMs, signal }) {
        invokeCount += 1;
        calls.push({ nodeId, command, params, timeoutMs, hasSignal: Boolean(signal) });
        if (hangs) {
          await new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason || new Error('aborted')), { once: true });
          });
        }
        if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
        if (error) throw error;
        const payload = responses[command] === undefined ? defaultPayload(command) : responses[command];
        return {
          ok: true,
          nodeId,
          command,
          payload,
          payloadJSON: JSON.stringify(payload),
        };
      },
    },
  };
}

function registerDefault(api) {
  const tools = [];
  const apiWithCapture = {
    ...api,
    registerTool(tool) {
      tools.push(tool);
    },
  };
  pluginModule.register(apiWithCapture);
  assert.equal(tools.length, 1);
  return tools[0];
}

test('default export uses api.runtime.nodes.invoke with configured node id only', async () => {
  const responses = {
    'device.status': fixtures.statusWith({ uptimeSeconds: 42 }),
    'clawcopter.estimator': fixtures.estimator,
  };
  const runtime = createRealisticRuntime({ responses });
  const tool = registerDefault({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: '  clawcopter-01  ' },
    runtime,
  });

  const status = await tool.execute('call-1', { action: 'status' });
  assert.equal(status.isError, false);
  assert.equal(status.details.ok, true);
  assert.equal(status.details.command, 'device.status');
  assert.equal(status.details.deviceId, 'clawcopter-01');
  assert.deepEqual(status.details.data, responses['device.status']);

  const estimator = await tool.execute('call-2', { action: 'estimator' });
  assert.equal(estimator.isError, false);
  assert.deepEqual(estimator.details.data, responses['clawcopter.estimator']);

  assert.equal(runtime.listCalls.length, 0, 'must not discover or fall back to another node');
  assert.deepEqual(runtime.calls, [
    {
      nodeId: 'clawcopter-01',
      command: 'device.status',
      params: {},
      timeoutMs: DEFAULT_TIMEOUT_MS,
      hasSignal: true,
    },
    {
      nodeId: 'clawcopter-01',
      command: 'clawcopter.estimator',
      params: {},
      timeoutMs: DEFAULT_TIMEOUT_MS,
      hasSignal: true,
    },
  ]);
});

test('default registration requires explicit deviceId and never selects a fallback node', async () => {
  for (const pluginConfig of [undefined, {}, { deviceId: '' }, { deviceId: '   ' }, { deviceId: 42 }]) {
    const runtime = createRealisticRuntime();
    const tool = registerDefault({ registrationMode: 'discovery', pluginConfig, runtime });

    const result = await tool.execute('1', { action: 'status' });
    assert.equal(result.isError, true);
    assert.equal(result.details.error.code, 'CONFIGURATION_REQUIRED');
    assert.equal(runtime.calls.length, 0, 'must not invoke any node without explicit config');
    assert.equal(runtime.listCalls.length, 0, 'must not list nodes to pick a fallback');
  }
});

test('default registration rejects unknown and motion actions before runtime', async () => {
  const runtime = createRealisticRuntime();
  const tool = registerDefault({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-01' },
    runtime,
  });

  for (const action of ['takeoff', 'land', 'arm', 'motor', 'flash', 'unknown']) {
    const result = await tool.execute('1', { action });
    assert.equal(result.isError, true);
    assert.equal(result.details.error.code, 'UNSUPPORTED_ACTION');
  }
  assert.equal(runtime.calls.length, 0);
});

test('runtime invoke rejection surfaces OFFLINE once with no retry or queue', async () => {
  const error = new Error('node not connected');
  error.code = 'UNAVAILABLE';
  const runtime = createRealisticRuntime({ error });
  const tool = registerDefault({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-01' },
    runtime,
  });

  const result = await tool.execute('1', { action: 'diagnostics' });
  assert.equal(result.isError, true);
  assert.equal(result.details.error.code, 'OFFLINE');
  assert.match(result.details.error.message, /node not connected/);
  assert.equal(runtime.calls.length, 1);

  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(runtime.calls.length, 1, 'failed call must not be retried or queued');
});

test('bounded timeout aborts a hanging invoke and returns REQUEST_TIMEOUT without retry', async () => {
  const runtime = createRealisticRuntime({ hangs: true });
  const tools = [];
  const plugin = pluginModule.createPlugin({ timeoutMs: 20 });
  const api = {
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-01' },
    runtime,
    registerTool(tool) {
      tools.push(tool);
    },
  };
  plugin.register(api);
  assert.equal(tools.length, 1);

  const startedAt = Date.now();
  const result = await tools[0].execute('1', { action: 'status' });
  const elapsedMs = Date.now() - startedAt;

  assert.equal(result.isError, true);
  assert.equal(result.details.error.code, 'REQUEST_TIMEOUT');
  assert.match(result.details.error.message, /timed out after 20ms/);
  assert.ok(elapsedMs >= 15 && elapsedMs < 1000, `expected bounded wait, got ${elapsedMs}ms`);
  assert.equal(runtime.calls.length, 1);
  assert.equal(runtime.calls[0].timeoutMs, 20);
  assert.equal(runtime.calls[0].hasSignal, true);
});

test('malformed runtime responses are rejected as INVALID_RESPONSE', async () => {
  const cases = [
    [{ ok: true, nodeId: 'clawcopter-01', command: 'device.status', payload: null, payloadJSON: null }, 'INVALID_RESPONSE'],
    [{ ok: true, nodeId: 'clawcopter-01', command: 'device.status', payload: 'text' }, 'MALFORMED_PAYLOAD'],
    [{ ok: true, nodeId: 'clawcopter-01', command: 'device.status', payloadJSON: '{not-json' }, 'MALFORMED_PAYLOAD'],
    [{ ok: true, nodeId: 'clawcopter-01', command: 'device.info', payload: { ok: 1 } }, 'INVALID_RESPONSE'],
    [{ ok: false, nodeId: 'clawcopter-01', command: 'device.status', error: { message: 'denied' } }, 'NODE_ERROR'],
    [{ ok: false, nodeId: 'clawcopter-01', command: 'device.status', error: { code: 'INVALID_PARAMS', message: 'device.status accepts only {}' } }, 'INVALID_PARAMS'],
  ];

  for (const [raw, expectedCode] of cases) {
    const runtime = {
      nodes: {
        async invoke() {
          return raw;
        },
      },
    };
    const tool = registerDefault({
      registrationMode: 'discovery',
      pluginConfig: { deviceId: 'clawcopter-01' },
      runtime,
    });
    const result = await tool.execute('1', { action: 'status' });
    assert.equal(result.isError, true);
    assert.equal(result.details.error.code, expectedCode);
  }
});

test('missing runtime nodes API returns OFFLINE', async () => {
  const tool = registerDefault({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-01' },
    runtime: {},
  });
  const result = await tool.execute('1', { action: 'status' });
  assert.equal(result.isError, true);
  assert.equal(result.details.error.code, 'OFFLINE');
});
