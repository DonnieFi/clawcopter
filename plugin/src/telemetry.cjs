'use strict';

const {
  createTelemetryPoller,
  createTelemetryStore,
} = require('./live-telemetry.cjs');

const TELEMETRY_FIELDS = Object.freeze([
  ['info', 'device.info'],
  ['status', 'device.status'],
  ['wifi', 'wifi.status'],
  ['estimator', 'clawcopter.estimator'],
  ['diagnostics', 'clawcopter.diagnostics'],
]);

const REDACTED = '[redacted]';

const SENSITIVE_KEY = /^(?:password|passwd|passphrase|secret|token|access[_-]?token|refresh[_-]?token|api[_-]?key|private[_-]?key|credential|credentials|authorization|cookie|ssid|bssid|mac|mac[_-]?address|macaddress|ip|ipv4|ipv6|ip[_-]?address|netmask|gateway|gateway[_-]?auth|gatewayauth|serial|serial[_-]?number|serialnumber|device[_-]?token|devicetoken|setup[_-]?code|setupcode|qr[_-]?data[_-]?url|qrdataurl)$/i;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function redactSensitive(value, seen = new WeakSet()) {
  if (Array.isArray(value)) {
    if (seen.has(value)) return null;
    seen.add(value);
    return value.map((item) => redactSensitive(item, seen));
  }
  if (isPlainObject(value)) {
    if (seen.has(value)) return null;
    seen.add(value);
    const output = {};
    for (const [key, item] of Object.entries(value)) {
      // Diagnostics reports a connection flag; Wi-Fi reports a private address under the same key.
      const connectionFlag = key === 'gateway' && typeof item === 'boolean';
      output[key] = !connectionFlag && SENSITIVE_KEY.test(key) ? REDACTED : redactSensitive(item, seen);
    }
    return output;
  }
  return value;
}

function createTelemetryHandler({
  bridge,
  getDeviceId,
  store = createTelemetryStore(),
  poller = createTelemetryPoller({ bridge, store }),
}) {
  return async ({ params, respond, assertHandlerCurrent }) => {
    if (!isPlainObject(params) || Object.keys(params).length !== 0) {
      respond(false, undefined, {
        code: 'INVALID_REQUEST',
        message: 'clawcopter.telemetry accepts only {}; select the node with pluginConfig.deviceId',
      });
      return;
    }
    const deviceId = getDeviceId();
    if (typeof deviceId !== 'string' || !deviceId.trim()) {
      respond(false, undefined, {
        code: 'INVALID_REQUEST',
        message: 'clawcopter.deviceId must be configured; no fallback node is selected',
      });
      return;
    }

    // Join an active cycle, but don't start five extra node calls per viewer.
    if (!poller.isRunning() || poller.isPolling()) await poller.pollOnce();
    assertHandlerCurrent?.();

    const linkReady = store.isLinkReady();
    const payload = { online: linkReady };
    const freshness = {};
    const simulationFreshness = {};
    for (const [field, command] of TELEMETRY_FIELDS) {
      const snapshot = store.getPayload(command);
      payload[field] = snapshot === null ? null : redactSensitive(snapshot);
      freshness[field] = store.freshness(command, { linkIsReady: linkReady });
      if (command === 'clawcopter.estimator' || command === 'clawcopter.diagnostics') {
        simulationFreshness[field] = store.simulationFreshness(command, { linkIsReady: linkReady });
      }
    }
    payload.freshness = freshness;
    payload.simulationFreshness = simulationFreshness;
    respond(true, payload);
  };
}

module.exports = {
  REDACTED,
  SENSITIVE_KEY,
  TELEMETRY_FIELDS,
  createTelemetryHandler,
  redactSensitive,
};
