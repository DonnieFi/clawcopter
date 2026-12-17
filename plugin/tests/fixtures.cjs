'use strict';

const fs = require('node:fs');
const path = require('node:path');

const contractRoot = path.resolve(__dirname, '..', '..', 'docs', 'contract', 'fixtures');

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(contractRoot, relativePath), 'utf8'));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

const deviceInfo = readJson('payloads/device-info.json');
const deviceStatus = readJson('payloads/device-status.json');
const wifiStatus = readJson('payloads/wifi-status.json');
const estimator = readJson('payloads/estimator-hover.json');
const diagnostics = readJson('payloads/diagnostics-takeoff.json');

function statusWith(overrides = {}) {
  return { ...clone(deviceStatus), ...overrides };
}

function diagnosticsWith({ uptimeMs, samples, deviceId } = {}) {
  const payload = clone(diagnostics);
  if (uptimeMs !== undefined) payload.real.uptimeMs = uptimeMs;
  if (samples !== undefined) payload.simulation.samples = samples;
  if (deviceId !== undefined) payload.device.deviceId = deviceId;
  return payload;
}

function estimatorWith({ samples } = {}) {
  const payload = clone(estimator);
  if (samples !== undefined) payload.samples = samples;
  return payload;
}

module.exports = {
  clone,
  contractRoot,
  deviceInfo: clone(deviceInfo),
  deviceStatus: clone(deviceStatus),
  diagnostics: clone(diagnostics),
  diagnosticsWith,
  estimator: clone(estimator),
  estimatorWith,
  readJson,
  statusWith,
  wifiStatus: clone(wifiStatus),
};
