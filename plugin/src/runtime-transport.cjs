'use strict';

const { parseCommandPayloadJSON, validateCommandPayload } = require('./validation.cjs');

const DEFAULT_TIMEOUT_MS = 3000;

class NodeTransportError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'NodeTransportError';
    this.bridgeCode = code;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function timeoutError(timeoutMs) {
  return new NodeTransportError('REQUEST_TIMEOUT', `node command timed out after ${timeoutMs}ms`);
}

function firmwareErrorCode(error) {
  if (isPlainObject(error) && typeof error.code === 'string') {
    if (['INVALID_PARAMS', 'UNSUPPORTED_COMMAND', 'INTERNAL', 'INVALID_REQUEST'].includes(error.code)) {
      return error.code;
    }
  }
  return 'NODE_ERROR';
}

function decodeInvokeResult(result, expectedCommand, nodeId) {
  if (!isPlainObject(result)) {
    throw new NodeTransportError('INVALID_RESPONSE', `${expectedCommand} returned no response envelope`);
  }
  if (result.ok === false) {
    const detail = result.error && result.error.message ? result.error.message : 'node command failed';
    const code = firmwareErrorCode(result.error);
    throw new NodeTransportError(code === 'NODE_ERROR' ? 'NODE_ERROR' : code, `${expectedCommand} failed: ${detail}`);
  }
  if (result.nodeId !== nodeId) {
    throw new NodeTransportError(
      'INVALID_RESPONSE',
      `${expectedCommand} response was not from configured node ${nodeId}`,
    );
  }
  if (result.command !== expectedCommand) {
    throw new NodeTransportError(
      'INVALID_RESPONSE',
      `${expectedCommand} response was for unexpected command ${String(result.command)}`,
    );
  }

  let payload;
  if (typeof result.payloadJSON === 'string') {
    // Firmware sends payloadJSON as a JSON-encoded string; parse and verify it
    // before using any decoded runtime convenience field.
    const parsed = parseCommandPayloadJSON(expectedCommand, result.payloadJSON);
    if (!parsed.ok) {
      throw new NodeTransportError(parsed.error.code, `${expectedCommand} rejected: ${parsed.error.message}`);
    }
    payload = parsed.payload;
  } else if (result.payloadJSON !== undefined && result.payloadJSON !== null) {
    throw new NodeTransportError(
      'MALFORMED_PAYLOAD',
      `${expectedCommand} returned a non-string payloadJSON`,
    );
  } else {
    if (result.payload === undefined || result.payload === null) {
      throw new NodeTransportError('INVALID_RESPONSE', `${expectedCommand} returned no payload`);
    }
    const validation = validateCommandPayload(expectedCommand, result.payload);
    if (!validation.ok) {
      throw new NodeTransportError(
        validation.error.code,
        `${expectedCommand} rejected: ${validation.error.message}`,
      );
    }
    payload = validation.payload;
  }
  return payload;
}

function isOfflineError(error) {
  if (!error) return false;
  const code = typeof error.code === 'string' ? error.code : '';
  if (['UNAVAILABLE', 'OFFLINE', 'NOT_CONNECTED', 'DISCONNECTED'].includes(code)) return true;
  const message = typeof error.message === 'string' ? error.message : '';
  return /offline|not connected|unavailable|disconnected/i.test(message);
}

/**
 * Real read-only transport backed by the OpenClaw plugin runtime nodes API.
 * Requires an explicit node id; it never lists nodes or selects a fallback.
 * Every request is attempted once with a finite local deadline; a late
 * completion after the deadline is ignored and never replayed.
 */
function createNodeRuntimeTransport({ runtime = null, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const boundedTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;

  return {
    async call({ deviceId, command, params, signal: callSignal, timeoutMs: callTimeoutMs }) {
      const nodeId = typeof deviceId === 'string' ? deviceId.trim() : '';
      const effectiveTimeoutMs =
        Number.isFinite(callTimeoutMs) && callTimeoutMs > 0 ? callTimeoutMs : boundedTimeoutMs;
      if (!nodeId) {
        throw new NodeTransportError(
          'CONFIGURATION_REQUIRED',
          'clawcopter.deviceId must be configured; no fallback node is selected',
        );
      }
      if (!runtime || !runtime.nodes || typeof runtime.nodes.invoke !== 'function') {
        throw new NodeTransportError(
          'OFFLINE',
          'OpenClaw plugin runtime nodes.invoke is unavailable; command was not queued',
        );
      }

      const controller = new AbortController();
      if (callSignal) {
        if (callSignal.aborted) {
          controller.abort(callSignal.reason);
        } else {
          callSignal.addEventListener('abort', () => controller.abort(callSignal.reason), { once: true });
        }
      }

      let timer;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          const error = timeoutError(effectiveTimeoutMs);
          controller.abort(error);
          reject(error);
        }, effectiveTimeoutMs);
      });

      try {
        const result = await Promise.race([
          runtime.nodes.invoke({
            nodeId,
            command,
            params,
            timeoutMs: effectiveTimeoutMs,
            signal: controller.signal,
          }),
          timeout,
        ]);
        return decodeInvokeResult(result, command, nodeId);
      } catch (error) {
        if (error instanceof NodeTransportError) throw error;
        if (error && error.bridgeCode) throw error;
        if (controller.signal.aborted && controller.signal.reason instanceof NodeTransportError) {
          throw controller.signal.reason;
        }
        const message = error && error.message ? error.message : String(error);
        if (isOfflineError(error)) {
          throw new NodeTransportError('OFFLINE', `${command} failed: ${message}`);
        }
        throw new NodeTransportError('NODE_ERROR', `${command} failed: ${message}`);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

module.exports = {
  DEFAULT_TIMEOUT_MS,
  NodeTransportError,
  createNodeRuntimeTransport,
  decodeInvokeResult,
};
