'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const pluginModule = require('../index.cjs');
const { createBridge } = require('../src/bridge.cjs');
const { FIRMWARE_COMMAND_ALLOWLIST, isAllowedCommand } = require('../src/allowlist.cjs');
const { createMockTransport } = require('./mock-transport.cjs');

function registerWith(transport, deviceId = 'drone-1') {
  const tools = [];
  const plugin = pluginModule.createPlugin({ transport, deviceId });
  plugin.register({
    registrationMode: 'discovery',
    pluginConfig: { deviceId },
    registerTool(tool) {
      tools.push(tool);
    },
  });
  assert.equal(tools.length, 1);
  return { tool: tools[0], plugin };
}

test('manifest and package metadata match the plugin entrypoint', () => {
  const manifest = require('../openclaw.plugin.json');
  const pkg = require('../package.json');
  assert.equal(manifest.id, 'clawcopter');
  assert.deepEqual(manifest.contracts.tools, ['clawcopter']);
  assert.deepEqual(pkg.openclaw.extensions, ['./index.cjs']);
  assert.equal(manifest.configSchema.additionalProperties, false);
});

test('registers one read-only tool and makes no transport calls on registration', () => {
  const transport = createMockTransport();
  const { tool } = registerWith(transport);
  assert.equal(tool.name, 'clawcopter');
  assert.deepEqual(tool.parameters.properties.action.enum, ['info', 'status', 'wifi', 'diagnostics', 'estimator']);
  assert.equal(tool.parameters.additionalProperties, false);
  assert.equal(transport.calls.length, 0);
});

test('allowlist contains only firmware read commands', () => {
  assert.deepEqual(Object.keys(FIRMWARE_COMMAND_ALLOWLIST), [
    'device.info',
    'device.status',
    'wifi.status',
    'clawcopter.diagnostics',
    'clawcopter.estimator',
  ]);
  for (const entry of Object.values(FIRMWARE_COMMAND_ALLOWLIST)) {
    assert.equal(entry.readOnly, true);
  }
  for (const forbidden of [
    'motion.takeoff',
    'motion.land',
    'motor.set',
    'arm',
    'clawcopter.takeoff',
    'clawcopter.land',
    'device.flash',
    '',
    null,
    undefined,
  ]) {
    assert.equal(isAllowedCommand(forbidden), false, `expected ${String(forbidden)} to be rejected`);
  }
});

test('actions map to allowlisted firmware commands and return read-only data', async () => {
  const responses = {
    'device.info': { deviceName: 'ClawCopter', modelIdentifier: 'esp32' },
    'device.status': { uptimeSeconds: 12.5 },
    'wifi.status': { connected: true, rssi: -55 },
    'clawcopter.diagnostics': { schema: 'clawcopter.diagnostics.v1', simulated: true, motorOutputs: false },
    'clawcopter.estimator': { schema: 'clawcopter.estimator.v1', simulated: true, altitudeM: 1.25 },
  };
  const transport = createMockTransport({ responses });
  const { tool } = registerWith(transport);

  const actionToCommand = {
    info: 'device.info',
    status: 'device.status',
    wifi: 'wifi.status',
    diagnostics: 'clawcopter.diagnostics',
    estimator: 'clawcopter.estimator',
  };

  let id = 0;
  for (const [action, command] of Object.entries(actionToCommand)) {
    const result = await tool.execute(String(++id), { action });
    assert.equal(result.isError, false, action);
    assert.equal(result.details.ok, true, action);
    assert.equal(result.details.command, command, action);
    assert.equal(result.details.deviceId, 'drone-1', action);
    assert.deepEqual(result.details.data, responses[command], action);
    assert.equal(typeof result.details.receivedAt, 'string', action);
  }

  assert.equal(transport.calls.length, 5);
  transport.calls.forEach((call, index) => {
    const command = Object.values(actionToCommand)[index];
    assert.deepEqual(call, { deviceId: 'drone-1', command, params: {} });
  });
});

test('unknown and motion-like actions are rejected without touching transport', async () => {
  const transport = createMockTransport();
  const { tool } = registerWith(transport);

  for (const action of ['takeoff', 'land', 'arm', 'motor', 'flash', 'unknown', undefined]) {
    const result = await tool.execute('1', { action });
    assert.equal(result.isError, true);
    assert.equal(result.details.error.code, 'UNSUPPORTED_ACTION');
  }
  assert.equal(transport.calls.length, 0);
});

test('non-empty params are rejected by the bridge before transport', async () => {
  const transport = createMockTransport();
  const bridge = createBridge({ transport, deviceId: 'drone-1' });

  for (const params of [{ throttle: 1 }, { force: true }, null, []]) {
    const result = await bridge.executeCommand('clawcopter.estimator', params);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'INVALID_PARAMS');
  }
  assert.equal(transport.calls.length, 0);
});

test('bridge refuses non-allowlisted commands directly', async () => {
  const transport = createMockTransport();
  const bridge = createBridge({ transport, deviceId: 'drone-1' });

  for (const command of ['motion.takeoff', 'clawcopter.land', 'device.reboot', 'clawcopter.diagnostics; reboot']) {
    const result = await bridge.executeCommand(command, {});
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'UNSUPPORTED_COMMAND');
  }
  assert.equal(transport.calls.length, 0);
});

test('offline transport fails once with no queue or retry', async () => {
  const transport = createMockTransport({ error: new Error('node offline') });
  const { tool } = registerWith(transport);

  const first = await tool.execute('1', { action: 'diagnostics' });
  assert.equal(first.isError, true);
  assert.equal(first.details.error.code, 'TRANSPORT_ERROR');
  assert.equal(transport.calls.length, 1);

  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(transport.calls.length, 1, 'failed command must not be retried or queued');

  const second = await tool.execute('2', { action: 'status' });
  assert.equal(second.isError, true);
  assert.equal(transport.calls.length, 2, 'only the new explicit request is attempted');
});

test('missing transport returns TRANSPORT_UNAVAILABLE and does not queue', async () => {
  const { tool } = registerWith(null);
  const result = await tool.execute('1', { action: 'status' });
  assert.equal(result.isError, true);
  assert.equal(result.details.error.code, 'TRANSPORT_UNAVAILABLE');
});

test('non-object firmware payload is rejected as INVALID_RESPONSE', async () => {
  const transport = {
    calls: [],
    async call(request) {
      this.calls.push(request);
      return 'not-an-object';
    },
  };
  const { tool } = registerWith(transport);
  const result = await tool.execute('1', { action: 'info' });
  assert.equal(result.isError, true);
  assert.equal(result.details.error.code, 'INVALID_RESPONSE');
  assert.equal(transport.calls.length, 1);
});
