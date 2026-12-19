'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decodeInvokeResult } = require('../src/runtime-transport.cjs');
const { readJson } = require('./fixtures.cjs');

for (const [command, file] of [
  ['clawcopter.estimator', 'estimator-hover.json'],
  ['clawcopter.diagnostics', 'diagnostics-hover-rssi-null.json'],
]) {
  const simulation = (payload) => payload.simulation ?? payload;
  const decode = (fields) => decodeInvokeResult({ nodeId: 'bench', command, ...fields }, command, 'bench');

  test(command + ' canonicalizes the ESP32 hover ceiling without changing the source', () => {
    const expected = readJson('payloads/' + file);
    const raw = structuredClone(expected);
    simulation(raw).altitudeM = 1.2000000476837158;
    assert.deepEqual(decode({ payloadJSON: JSON.stringify(raw) }), expected);
    assert.deepEqual(decode({ payload: raw }), expected);
    assert.equal(simulation(raw).altitudeM, 1.2000000476837158);
  });

  test(command + ' rejects other over-limit values and malformed hover messages', () => {
    for (const delta of [
      { altitudeM: 1.20000001 }, { altitudeM: 1.20000005 },
      { altitudeM: Math.fround(1.2), phase: 'takeoff' },
      { altitudeM: Math.fround(1.2), samples: -1 },
    ]) {
      const payload = readJson('payloads/' + file);
      Object.assign(simulation(payload), delta);
      assert.throws(() => decode({ payload }), { bridgeCode: 'MALFORMED_PAYLOAD' });
    }
  });
}
