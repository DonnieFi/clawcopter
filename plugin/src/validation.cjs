'use strict';

/*
 * Validation for the read-only ClawCopter telemetry v1 contract.
 * See docs/contract/telemetry-v1.md and docs/contract/schemas/.
 *
 * Unknown members within a v1 schema are ignored. Constants, types, ranges,
 * counters, and schema discriminators are enforced; malformed payloads never
 * become retained snapshots.
 */

const SCHEMA_BY_COMMAND = Object.freeze({
  'device.info': null,
  'device.status': null,
  'wifi.status': null,
  'clawcopter.diagnostics': 'clawcopter.diagnostics.v1',
  'clawcopter.estimator': 'clawcopter.estimator.v1',
});

const PHASES = Object.freeze(['ground', 'takeoff', 'hover', 'land']);
const GATEWAY_AUTH = Object.freeze([
  'no-auth',
  'setup-code',
  'device-token',
  'shared-token',
  'gateway-password',
  'invalid',
]);
const ESTIMATOR_NAME = 'esp-drone-sensfusion6';
const UINT32_MAX = 4294967295;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isUint32(value) {
  return Number.isInteger(value) && value >= 0 && value <= UINT32_MAX;
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

function isString(value) {
  return typeof value === 'string';
}

function isIPv4(value) {
  if (typeof value !== 'string') return false;
  const parts = value.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return false;
    const number = Number(part);
    return number >= 0 && number <= 255;
  });
}

function fail(code, message) {
  return { ok: false, error: { code, message } };
}

function malformed(command, detail) {
  return fail('MALFORMED_PAYLOAD', `${command} payload is malformed: ${detail}`);
}

function validateSimulationFields(command, simulation, prefix = '') {
  if (!isObject(simulation)) return malformed(command, `${prefix}simulation must be an object`);
  if (simulation.estimator !== ESTIMATOR_NAME) {
    return malformed(command, `${prefix}simulation.estimator must be ${ESTIMATOR_NAME}`);
  }
  if (typeof simulation.estimatorReady !== 'boolean') {
    return malformed(command, `${prefix}simulation.estimatorReady must be boolean`);
  }
  if (typeof simulation.commanderReady !== 'boolean') {
    return malformed(command, `${prefix}simulation.commanderReady must be boolean`);
  }
  for (const key of ['yawDeg', 'rollDeg', 'pitchDeg']) {
    if (!isFiniteNumber(simulation[key])) {
      return malformed(command, `${prefix}simulation.${key} must be a finite number`);
    }
  }
  if (
    !isFiniteNumber(simulation.altitudeM) ||
    simulation.altitudeM < 0 ||
    simulation.altitudeM > 1.2
  ) {
    return malformed(command, `${prefix}simulation.altitudeM must be between 0 and 1.2`);
  }
  if (!PHASES.includes(simulation.phase)) {
    return malformed(command, `${prefix}simulation.phase is not a v1 phase`);
  }
  if (!isUint32(simulation.samples)) {
    return malformed(command, `${prefix}simulation.samples must be a uint32 counter`);
  }
  if (!isUint32(simulation.missedDeadlines)) {
    return malformed(command, `${prefix}simulation.missedDeadlines must be a uint32 counter`);
  }
  return null;
}

function validateDiagnostics(payload) {
  const command = 'clawcopter.diagnostics';
  if (payload.simulated !== true) return malformed(command, 'simulated must be true');
  if (payload.motorOutputs !== false) return malformed(command, 'motorOutputs must be false');

  const device = payload.device;
  if (!isObject(device)) return malformed(command, 'device must be an object');
  for (const key of ['deviceId', 'modelIdentifier', 'displayName']) {
    if (!isNonEmptyString(device[key])) {
      return malformed(command, `device.${key} must be a non-empty string`);
    }
  }

  const real = payload.real;
  if (!isObject(real)) return malformed(command, 'real must be an object');
  if (typeof real.wifi !== 'boolean') return malformed(command, 'real.wifi must be boolean');
  if (typeof real.gateway !== 'boolean') return malformed(command, 'real.gateway must be boolean');
  if (!isFiniteNumber(real.uptimeMs) || real.uptimeMs < 0) {
    return malformed(command, 'real.uptimeMs must be a finite non-negative number');
  }
  for (const key of ['freeHeapBytes', 'minFreeHeapBytes']) {
    if (!isUint32(real[key])) {
      return malformed(command, `real.${key} must be a uint32 integer`);
    }
  }
  if (real.rssiDbm !== null && !isFiniteNumber(real.rssiDbm)) {
    return malformed(command, 'real.rssiDbm must be a finite number or null');
  }
  if (real.rssiDbm !== null && !Number.isInteger(real.rssiDbm)) {
    return malformed(command, 'real.rssiDbm must be an integer or null');
  }
  if (!GATEWAY_AUTH.includes(real.gatewayAuth)) {
    return malformed(command, 'real.gatewayAuth is not a v1 auth method name');
  }

  const simError = validateSimulationFields(command, payload.simulation);
  if (simError) return simError;

  const synthetic = payload.simulation.syntheticInput;
  if (!isObject(synthetic)) {
    return malformed(command, 'simulation.syntheticInput must be an object');
  }
  if (
    !isFiniteNumber(synthetic.gyroZDps) ||
    synthetic.gyroZDps < -25 ||
    synthetic.gyroZDps > 25
  ) {
    return malformed(command, 'simulation.syntheticInput.gyroZDps must be between -25 and 25');
  }
  if (synthetic.accZG !== 1) {
    return malformed(command, 'simulation.syntheticInput.accZG must be 1 in v1');
  }
  return null;
}

function validateEstimator(payload) {
  const command = 'clawcopter.estimator';
  if (payload.simulated !== true) return malformed(command, 'simulated must be true');
  if (payload.motorOutputs !== false) return malformed(command, 'motorOutputs must be false');

  for (const forbidden of ['device', 'real', 'syntheticInput', 'uptimeMs']) {
    if (Object.prototype.hasOwnProperty.call(payload, forbidden)) {
      return malformed(command, `estimator payload must not carry ${forbidden}`);
    }
  }

  return validateSimulationFields(command, payload);
}

function validateDeviceInfo(payload) {
  const command = 'device.info';
  const required = [
    'deviceName',
    'modelIdentifier',
    'systemName',
    'systemVersion',
    'appVersion',
    'appBuild',
    'locale',
  ];
  for (const key of required) {
    if (!isString(payload[key])) {
      return malformed(command, `${key} must be a string`);
    }
  }
  if (!isNonEmptyString(payload.deviceName)) {
    return malformed(command, 'deviceName must be non-empty');
  }
  if (!isNonEmptyString(payload.modelIdentifier)) {
    return malformed(command, 'modelIdentifier must be non-empty');
  }
  if (!isNonEmptyString(payload.systemVersion)) {
    return malformed(command, 'systemVersion must be non-empty');
  }
  if (payload.systemName !== 'ESP-IDF') {
    return malformed(command, 'systemName must be ESP-IDF');
  }
  if (payload.locale !== 'en-US') {
    return malformed(command, 'locale must be en-US');
  }
  return null;
}

function validateDeviceStatus(payload) {
  const command = 'device.status';

  const battery = payload.battery;
  if (!isObject(battery)) return malformed(command, 'battery must be an object');
  if (battery.level !== null) return malformed(command, 'battery.level must be null in v1');
  if (battery.state !== 'unknown') return malformed(command, 'battery.state must be unknown in v1');
  if (battery.lowPowerModeEnabled !== false) {
    return malformed(command, 'battery.lowPowerModeEnabled must be false');
  }

  const thermal = payload.thermal;
  if (!isObject(thermal)) return malformed(command, 'thermal must be an object');
  if (thermal.state !== 'nominal') return malformed(command, 'thermal.state must be nominal');

  const storage = payload.storage;
  if (!isObject(storage)) return malformed(command, 'storage must be an object');
  for (const key of ['totalBytes', 'freeBytes', 'usedBytes']) {
    if (storage[key] !== 0) return malformed(command, `storage.${key} must be 0 in v1`);
  }

  const network = payload.network;
  if (!isObject(network)) return malformed(command, 'network must be an object');
  if (network.status !== 'satisfied' && network.status !== 'unsatisfied') {
    return malformed(command, 'network.status must be satisfied or unsatisfied');
  }
  if (network.isExpensive !== false) return malformed(command, 'network.isExpensive must be false');
  if (network.isConstrained !== false) {
    return malformed(command, 'network.isConstrained must be false');
  }
  if (!Array.isArray(network.interfaces)) {
    return malformed(command, 'network.interfaces must be an array');
  }
  if (
    network.interfaces.length > 1 ||
    network.interfaces.some((item) => item !== 'wifi') ||
    new Set(network.interfaces).size !== network.interfaces.length
  ) {
    return malformed(command, 'network.interfaces must be [] or ["wifi"]');
  }

  if (!isFiniteNumber(payload.uptimeSeconds) || payload.uptimeSeconds < 0) {
    return malformed(command, 'uptimeSeconds must be a finite non-negative number');
  }
  return null;
}

function validateWifiStatus(payload) {
  const command = 'wifi.status';
  if (typeof payload.connected !== 'boolean') {
    return malformed(command, 'connected must be boolean');
  }
  if (payload.rssi !== null && !Number.isInteger(payload.rssi)) {
    return malformed(command, 'rssi must be an integer or null');
  }
  for (const key of ['ip', 'netmask', 'gateway']) {
    if (Object.prototype.hasOwnProperty.call(payload, key)) {
      if (payload.connected !== true) {
        return malformed(command, `${key} is only present when connected`);
      }
      if (!isIPv4(payload[key])) {
        return malformed(command, `${key} must be a dotted IPv4 string`);
      }
    }
  }
  if (payload.authMode !== 'unknown') {
    return malformed(command, 'authMode must be unknown in v1');
  }
  return null;
}

const VALIDATORS = Object.freeze({
  'device.info': validateDeviceInfo,
  'device.status': validateDeviceStatus,
  'wifi.status': validateWifiStatus,
  'clawcopter.diagnostics': validateDiagnostics,
  'clawcopter.estimator': validateEstimator,
});

/**
 * Validate a decoded payload for a firmware command.
 * Returns { ok: true, payload } or { ok: false, error: { code, message } }.
 */
function validateCommandPayload(command, payload) {
  if (!Object.prototype.hasOwnProperty.call(SCHEMA_BY_COMMAND, command)) {
    return fail('UNSUPPORTED_COMMAND', `${String(command)} is not a v1 telemetry command`);
  }
  if (!isObject(payload)) {
    return malformed(command, 'payload must be a JSON object');
  }

  const expectedSchema = SCHEMA_BY_COMMAND[command];
  if (expectedSchema !== null) {
    if (!Object.prototype.hasOwnProperty.call(payload, 'schema')) {
      return malformed(command, 'schema is required');
    }
    if (typeof payload.schema !== 'string') {
      return malformed(command, 'schema must be a string');
    }
    if (payload.schema !== expectedSchema) {
      return fail(
        'UNSUPPORTED_SCHEMA',
        `${command} payload schema ${payload.schema} is not supported; require ${expectedSchema}`,
      );
    }
  }

  // ESP32 promotes 1.2f to double when encoding hover. Normalize only
  // that exact binary32 value, before the unchanged v1 range check.
  if (command === 'clawcopter.estimator' || command === 'clawcopter.diagnostics') {
    const nested = command === 'clawcopter.diagnostics';
    const sim = nested ? payload.simulation : payload;
    if (isObject(sim) && sim.phase === 'hover' && sim.altitudeM === Math.fround(1.2)) {
      const canonical = { ...sim, altitudeM: 1.2 };
      payload = nested ? { ...payload, simulation: canonical } : canonical;
    }
  }
  const error = VALIDATORS[command](payload);
  if (error) return error;
  return { ok: true, payload };
}

/**
 * Parse a firmware payloadJSON string and validate the decoded object.
 */
function parseCommandPayloadJSON(command, payloadJSON) {
  if (typeof payloadJSON !== 'string') {
    return malformed(command, 'payloadJSON must be a JSON-encoded string');
  }
  let decoded;
  try {
    decoded = JSON.parse(payloadJSON);
  } catch (error) {
    return malformed(command, `payloadJSON is not valid JSON (${error.message})`);
  }
  if (!isObject(decoded)) {
    return malformed(command, 'payloadJSON must decode to a JSON object');
  }
  return validateCommandPayload(command, decoded);
}

module.exports = {
  ESTIMATOR_NAME,
  GATEWAY_AUTH,
  PHASES,
  SCHEMA_BY_COMMAND,
  parseCommandPayloadJSON,
  validateCommandPayload,
};
