'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  parseCommandPayloadJSON,
  validateCommandPayload,
} = require('../src/validation.cjs');
const { readJson } = require('./fixtures.cjs');

const SCHEMA_TO_COMMAND = {
  'diagnostics.schema.json': 'clawcopter.diagnostics',
  'estimator.schema.json': 'clawcopter.estimator',
  'device-info.schema.json': 'device.info',
  'device-status.schema.json': 'device.status',
  'wifi-status.schema.json': 'wifi.status',
};

test('all valid contract fixture payloads pass v1 validation', () => {
  const manifest = readJson('manifest.json');
  assert.ok(manifest.payloads.length > 0);
  for (const entry of manifest.payloads) {
    const command = SCHEMA_TO_COMMAND[entry.schema];
    assert.ok(command, `unmapped fixture schema ${entry.schema}`);
    const payload = readJson(entry.path);
    const result = validateCommandPayload(command, payload);
    assert.equal(result.ok, true, `${entry.path}: ${JSON.stringify(result.error)}`);
  }
});

test('all invalid contract fixture payloads are rejected', () => {
  const manifest = readJson('manifest.json');
  assert.ok(manifest.invalidPayloads.length > 0);
  for (const entry of manifest.invalidPayloads) {
    const command = SCHEMA_TO_COMMAND[entry.schema];
    assert.ok(command, `unmapped invalid fixture schema ${entry.schema}`);
    const payload = readJson(entry.path);
    const result = validateCommandPayload(command, payload);
    assert.equal(result.ok, false, `${entry.path} should be rejected`);
    if (entry.path.includes('unsupported-schema')) {
      assert.equal(result.error.code, 'UNSUPPORTED_SCHEMA', entry.path);
    } else {
      assert.equal(result.error.code, 'MALFORMED_PAYLOAD', entry.path);
    }
  }
});

test('schema discriminator is required and exact for custom payloads', () => {
  const estimator = readJson('payloads/estimator-hover.json');
  assert.equal(validateCommandPayload('clawcopter.estimator', estimator).ok, true);

  const missing = { ...estimator };
  delete missing.schema;
  assert.equal(validateCommandPayload('clawcopter.estimator', missing).error.code, 'MALFORMED_PAYLOAD');
  const nonString = { ...estimator, schema: 2 };
  assert.equal(validateCommandPayload('clawcopter.estimator', nonString).error.code, 'MALFORMED_PAYLOAD');
  const wrong = { ...estimator, schema: 'clawcopter.diagnostics.v1' };
  assert.equal(validateCommandPayload('clawcopter.estimator', wrong).error.code, 'UNSUPPORTED_SCHEMA');
});

test('payloadJSON parsing rejects malformed JSON, non-objects and invalid schemas', () => {
  const estimator = readJson('payloads/estimator-hover.json');
  assert.deepEqual(parseCommandPayloadJSON('clawcopter.estimator', JSON.stringify(estimator)), {
    ok: true,
    payload: estimator,
  });
  assert.equal(parseCommandPayloadJSON('clawcopter.estimator', '{not-json').error.code, 'MALFORMED_PAYLOAD');
  assert.equal(parseCommandPayloadJSON('clawcopter.estimator', '[]').error.code, 'MALFORMED_PAYLOAD');
  assert.equal(parseCommandPayloadJSON('clawcopter.estimator', 'null').error.code, 'MALFORMED_PAYLOAD');
  assert.equal(parseCommandPayloadJSON('clawcopter.estimator', 42).error.code, 'MALFORMED_PAYLOAD');
  assert.equal(
    parseCommandPayloadJSON('clawcopter.estimator', JSON.stringify({ ...estimator, schema: 'v2' })).error.code,
    'UNSUPPORTED_SCHEMA',
  );
});

test('v1 constants, finiteness, ranges, counters and required fields are enforced', () => {
  const diagnostics = readJson('payloads/diagnostics-hover-rssi-null.json');
  const estimator = readJson('payloads/estimator-hover.json');
  const status = readJson('payloads/device-status.json');
  const info = readJson('payloads/device-info.json');
  const wifi = readJson('payloads/wifi-status.json');

  const rejected = [
    ['clawcopter.diagnostics', { ...diagnostics, simulated: false }],
    ['clawcopter.diagnostics', { ...diagnostics, motorOutputs: true }],
    ['clawcopter.estimator', { ...estimator, motorOutputs: true }],
    ['clawcopter.estimator', { ...estimator, simulated: false }],
    ['clawcopter.estimator', { ...estimator, altitudeM: 1.21 }],
    ['clawcopter.estimator', { ...estimator, phase: 'unknown' }],
    ['clawcopter.estimator', { ...estimator, samples: -1 }],
    ['clawcopter.estimator', { ...estimator, samples: 1.5 }],
    ['clawcopter.estimator', { ...estimator, yawDeg: Number.NaN }],
    ['clawcopter.estimator', { ...estimator, real: { uptimeMs: 1 } }],
    ['clawcopter.diagnostics', { ...diagnostics, real: { ...diagnostics.real, uptimeMs: -1 } }],
    ['clawcopter.diagnostics', { ...diagnostics, real: { ...diagnostics.real, freeHeapBytes: -1 } }],
    ['clawcopter.diagnostics', { ...diagnostics, real: { ...diagnostics.real, gatewayAuth: 'secret' } }],
    ['clawcopter.diagnostics', { ...diagnostics, simulation: { ...diagnostics.simulation, syntheticInput: { gyroZDps: 26, accZG: 1 } } }],
    ['clawcopter.diagnostics', { ...diagnostics, simulation: { ...diagnostics.simulation, syntheticInput: { gyroZDps: 0, accZG: 2 } } }],
    ['device.info', { ...info, systemName: 'other' }],
    ['device.info', { ...info, locale: 'fr-FR' }],
    ['device.status', { ...status, battery: { ...status.battery, level: 0.5 } }],
    ['device.status', { ...status, storage: { ...status.storage, totalBytes: 1 } }],
    ['device.status', { ...status, network: { ...status.network, interfaces: ['wifi', 'wifi'] } }],
    ['device.status', { ...status, network: { ...status.network, status: 'other' } }],
    ['device.status', { ...status, uptimeSeconds: -1 }],
    ['wifi.status', { ...wifi, authMode: 'wpa2' }],
    ['wifi.status', { ...wifi, ip: 'not-an-ip' }],
    ['wifi.status', { ...wifi, connected: false }],
  ];

  for (const [command, payload] of rejected) {
    const result = validateCommandPayload(command, payload);
    assert.equal(result.ok, false, `${command} should reject ${JSON.stringify(payload).slice(0, 120)}`);
    assert.ok(['MALFORMED_PAYLOAD', 'UNSUPPORTED_SCHEMA'].includes(result.error.code));
  }
});

test('unknown members within a v1 schema are ignored', () => {
  const estimator = { ...readJson('payloads/estimator-hover.json'), futureField: { anything: true } };
  assert.equal(validateCommandPayload('clawcopter.estimator', estimator).ok, true);
  const diagnostics = { ...readJson('payloads/diagnostics-takeoff.json'), extra: 1 };
  assert.equal(validateCommandPayload('clawcopter.diagnostics', diagnostics).ok, true);
  const info = { ...readJson('payloads/device-info.json'), serialNumber: 'SN-123' };
  assert.equal(validateCommandPayload('device.info', info).ok, true);
});
