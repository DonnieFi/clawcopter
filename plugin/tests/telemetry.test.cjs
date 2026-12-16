'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const pluginModule = require('../index.cjs');
const { REDACTED, redactSensitive } = require('../src/telemetry.cjs');

function createGatewayRuntime({ responses = {}, missingCommands = [], errors = {} } = {}) {
  const calls = [];
  const listCalls = [];
  const nodes = {
    async list(params) {
      listCalls.push(params);
      return { nodes: [{ nodeId: 'fallback-node', connected: true }] };
    },
    async invoke({ nodeId, command, params, timeoutMs }) {
      calls.push({ nodeId, command, params, timeoutMs });
      if (errors[command]) throw errors[command];
      if (missingCommands.includes(command)) {
        const error = new Error(`node command not supported: ${command}`);
        error.code = 'INVALID_REQUEST';
        throw error;
      }
      const payload = Object.prototype.hasOwnProperty.call(responses, command)
        ? responses[command]
        : { schema: 'mock.v1' };
      return { ok: true, nodeId, command, payload, payloadJSON: JSON.stringify(payload) };
    },
  };
  return { calls, listCalls, runtime: { nodes } };
}

function registerPlugin(api) {
  const tools = [];
  const methods = [];
  pluginModule.createPlugin().register({
    ...api,
    registerTool(tool) {
      tools.push(tool);
    },
    registerGatewayMethod(name, handler, options) {
      methods.push({ name, handler, options });
    },
  });
  assert.equal(tools.length, 1);
  return { tool: tools[0], methods };
}

function invokeTelemetry(handler, params = {}) {
  return new Promise((resolve) => {
    handler({
      params,
      client: { connect: { role: 'operator' }, internal: { authenticatedOperator: true } },
      assertHandlerCurrent() {},
      respond(ok, payload, error) {
        resolve({ ok, payload, error });
      },
    });
  });
}

test('registers clawcopter.telemetry with operator.read and required identity verification', () => {
  const { runtime } = createGatewayRuntime();
  const { methods } = registerPlugin({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-01' },
    runtime,
  });
  assert.equal(methods.length, 1);
  assert.equal(methods[0].name, 'clawcopter.telemetry');
  assert.deepEqual(methods[0].options, { scope: 'operator.read', profileAccess: 'required' });
});

test('returns raw configured-node objects and redacts sensitive fields', async () => {
  const responses = {
    'device.info': { deviceName: 'ClawCopter', modelIdentifier: 'esp32', serialNumber: 'SN-123' },
    'device.status': { uptimeSeconds: 99, battery: { level: 0.8, state: 'ok' } },
    'wifi.status': { connected: true, rssi: -52, ip: '10.0.0.50', netmask: '255.255.255.0', gateway: '10.0.0.1', authMode: 'wpa2' },
    'clawcopter.estimator': { schema: 'clawcopter.estimator.v1', simulated: true, altitudeM: 2.5 },
    'clawcopter.diagnostics': {
      schema: 'clawcopter.diagnostics.v1',
      simulated: true,
      motorOutputs: false,
      real: { gatewayAuth: 'device-token', rssiDbm: -52, freeHeapBytes: 123456 },
      device: { deviceId: 'clawcopter-01', displayName: 'ClawCopter' },
    },
  };
  const { runtime, calls, listCalls } = createGatewayRuntime({ responses });
  const { methods } = registerPlugin({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: '  clawcopter-01  ' },
    runtime,
  });

  const result = await invokeTelemetry(methods[0].handler);
  assert.equal(result.ok, true);
  assert.equal(result.payload.online, true);

  assert.equal(result.payload.info.modelIdentifier, 'esp32');
  assert.equal(result.payload.info.serialNumber, REDACTED);
  assert.equal(result.payload.status.uptimeSeconds, 99);
  assert.equal(result.payload.wifi.connected, true);
  assert.equal(result.payload.wifi.rssi, -52);
  assert.equal(result.payload.wifi.ip, REDACTED);
  assert.equal(result.payload.wifi.netmask, REDACTED);
  assert.equal(result.payload.wifi.gateway, REDACTED);
  assert.equal(result.payload.estimator.altitudeM, 2.5);
  assert.equal(result.payload.diagnostics.real.gatewayAuth, REDACTED);
  assert.equal(result.payload.diagnostics.real.freeHeapBytes, 123456);
  assert.equal(result.payload.diagnostics.motorOutputs, false);

  assert.equal(calls.length, 5);
  assert.equal(listCalls.length, 0, 'must not list or select another node');
  for (const call of calls) {
    assert.equal(call.nodeId, 'clawcopter-01');
    assert.deepEqual(call.params, {});
    assert.equal(call.timeoutMs, 3000);
  }
  assert.deepEqual(
    calls.map((call) => call.command).sort(),
    ['clawcopter.diagnostics', 'clawcopter.estimator', 'device.info', 'device.status', 'wifi.status'],
  );
});

test('missing custom commands return null without losing standard diagnostics', async () => {
  const responses = {
    'device.info': { deviceName: 'ClawCopter' },
    'device.status': { uptimeSeconds: 5 },
    'wifi.status': { connected: true, rssi: -60 },
  };
  const { runtime, calls } = createGatewayRuntime({
    responses,
    missingCommands: ['clawcopter.estimator', 'clawcopter.diagnostics'],
  });
  const { methods } = registerPlugin({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-01' },
    runtime,
  });

  const result = await invokeTelemetry(methods[0].handler);
  assert.equal(result.ok, true);
  assert.equal(result.payload.online, true);
  assert.deepEqual(result.payload.info, responses['device.info']);
  assert.deepEqual(result.payload.status, responses['device.status']);
  assert.deepEqual(result.payload.wifi, responses['wifi.status']);
  assert.equal(result.payload.estimator, null);
  assert.equal(result.payload.diagnostics, null);
  assert.equal(calls.length, 5, 'one attempt per command, no retries');
});

test('offline node returns online false with null fields and one attempt per command', async () => {
  const errors = {};
  for (const command of ['device.info', 'device.status', 'wifi.status', 'clawcopter.estimator', 'clawcopter.diagnostics']) {
    errors[command] = new Error('node not connected');
  }
  const { runtime, calls } = createGatewayRuntime({ errors });
  const { methods } = registerPlugin({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-01' },
    runtime,
  });

  const result = await invokeTelemetry(methods[0].handler);
  assert.equal(result.ok, true);
  assert.equal(result.payload.online, false);
  for (const field of ['info', 'status', 'wifi', 'estimator', 'diagnostics']) {
    assert.equal(result.payload[field], null);
    assert.deepEqual(result.payload.freshness[field], {
      state: 'unknown',
      ageMs: null,
      rebootDetected: false,
    });
  }
  assert.equal(calls.length, 5);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(calls.length, 5, 'must not retry or queue');
});

test('rejects caller-selected target and other non-empty params', async () => {
  const { runtime, calls } = createGatewayRuntime();
  const { methods } = registerPlugin({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-01' },
    runtime,
  });

  for (const params of [{ nodeId: 'other-node' }, { deviceId: 'other-node' }, { action: 'takeoff' }, null, []]) {
    const result = await invokeTelemetry(methods[0].handler, params);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'INVALID_REQUEST');
  }
  assert.equal(calls.length, 0);
});

test('requires configured device id and never falls back to a listed node', async () => {
  const { runtime, calls, listCalls } = createGatewayRuntime();
  const { methods } = registerPlugin({
    registrationMode: 'discovery',
    pluginConfig: {},
    runtime,
  });

  const result = await invokeTelemetry(methods[0].handler);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'INVALID_REQUEST');
  assert.match(result.error.message, /deviceId must be configured/);
  assert.equal(calls.length, 0);
  assert.equal(listCalls.length, 0);
});

test('rejects invoke envelope from an unexpected node identity', async () => {
  const runtime = {
    nodes: {
      async invoke({ command }) {
        return {
          ok: true,
          nodeId: 'some-other-node',
          command,
          payload: { uptimeSeconds: 1 },
        };
      },
    },
  };
  const { methods } = registerPlugin({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-01' },
    runtime,
  });

  const result = await invokeTelemetry(methods[0].handler);
  assert.equal(result.ok, true);
  assert.equal(result.payload.online, false);
  assert.equal(result.payload.status, null);
  assert.equal(result.payload.info, null);
});

test('gateway retains last valid data as stale after link loss without treating it fresh', async () => {
  let fail = false;
  const runtime = {
    nodes: {
      async invoke({ nodeId, command }) {
        if (fail) throw new Error('node not connected');
        const payload = command === 'device.status' ? { uptimeSeconds: 7 } : {};
        return { ok: true, nodeId, command, payload };
      },
    },
  };
  const { methods } = registerPlugin({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-01' },
    runtime,
  });

  const first = await invokeTelemetry(methods[0].handler);
  assert.equal(first.payload.online, true);
  assert.deepEqual(first.payload.status, { uptimeSeconds: 7 });
  assert.equal(first.payload.freshness.status.state, 'fresh');

  fail = true;
  const second = await invokeTelemetry(methods[0].handler);
  assert.equal(second.payload.online, false);
  assert.deepEqual(second.payload.status, { uptimeSeconds: 7 }, 'retained value is frozen, not discarded');
  assert.equal(second.payload.freshness.status.state, 'stale');

  // Reconnect with no valid completion keeps the old snapshot stale.
  const offlineStore = second.payload.freshness.status;
  assert.equal(offlineStore.state, 'stale');
});

test('redactSensitive handles arrays and nested objects without mutating input', () => {
  const input = { wifi: { ssid: 'secret-net', bssid: 'aa:bb', rssi: -40 }, list: [{ token: 'abc', ok: 1 }] };
  const output = redactSensitive(input);
  assert.deepEqual(output, { wifi: { ssid: REDACTED, bssid: REDACTED, rssi: -40 }, list: [{ token: REDACTED, ok: 1 }] });
  assert.equal(input.wifi.ssid, 'secret-net', 'input must not be mutated');
});
