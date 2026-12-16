'use strict';

const { isAllowedCommand } = require('./allowlist.cjs');

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function failure(code, message) {
  return { ok: false, error: { code, message } };
}

/**
 * Create a read-only bridge bound to an injected transport.
 *
 * transport must expose:
 *   async call({ deviceId, command, params }) -> parsed firmware payload
 *
 * The bridge makes exactly one attempt per request. It never queues, retries,
 * or replays commands when the node is offline or a call fails.
 */
function createBridge({ transport = null, deviceId = '' } = {}) {
  const nodeId = typeof deviceId === 'string' ? deviceId.trim() : '';

  async function executeCommand(command, params = {}, options = {}) {
    if (!isAllowedCommand(command)) {
      return failure('UNSUPPORTED_COMMAND', `command is not in the read-only firmware allowlist: ${String(command)}`);
    }
    if (!isPlainObject(params) || Object.keys(params).length !== 0) {
      return failure('INVALID_PARAMS', `${command} accepts only {}`);
    }
    if (!nodeId) {
      return failure('CONFIGURATION_REQUIRED', 'clawcopter.deviceId must be configured; no fallback node is selected');
    }
    if (!transport || typeof transport.call !== 'function') {
      return failure('TRANSPORT_UNAVAILABLE', 'no paired node transport is available; command was not queued');
    }

    try {
      const request = { deviceId: nodeId, command, params: {} };
      if (options && options.signal) request.signal = options.signal;
      if (options && options.timeoutMs !== undefined) request.timeoutMs = options.timeoutMs;
      const data = await transport.call(request);
      if (!isPlainObject(data)) {
        return failure('INVALID_RESPONSE', `${command} returned a non-object payload`);
      }
      return {
        ok: true,
        command,
        deviceId: nodeId,
        receivedAt: new Date().toISOString(),
        data,
      };
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      const code = error && typeof error.bridgeCode === 'string' ? error.bridgeCode : 'TRANSPORT_ERROR';
      return failure(code, `${command} failed: ${message}`);
    }
  }

  return { executeCommand };
}

module.exports = { createBridge };
