'use strict';

const DEFAULT_TIMEOUT_MS = 5000;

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
  return new NodeTransportError('NODE_TIMEOUT', `node command timed out after ${timeoutMs}ms`);
}

function decodeInvokeResult(result, expectedCommand, nodeId) {
  if (!isPlainObject(result)) {
    throw new NodeTransportError('INVALID_RESPONSE', `${expectedCommand} returned no response envelope`);
  }
  if (result.ok === false) {
    const detail = result.error && result.error.message ? result.error.message : 'node command failed';
    throw new NodeTransportError('NODE_ERROR', `${expectedCommand} failed: ${detail}`);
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

  let payload = result.payload;
  if ((payload === undefined || payload === null) && typeof result.payloadJSON === 'string') {
    try {
      payload = JSON.parse(result.payloadJSON);
    } catch {
      throw new NodeTransportError('INVALID_RESPONSE', `${expectedCommand} returned invalid payloadJSON`);
    }
  }
  if (!isPlainObject(payload)) {
    throw new NodeTransportError('INVALID_RESPONSE', `${expectedCommand} returned a non-object payload`);
  }
  // Prefer the decoded payload field when both fields are present.
  return payload;
}

/**
 * Real read-only transport backed by the OpenClaw plugin runtime nodes API.
 * Requires an explicit node id; it never lists nodes or selects a fallback.
 */
function createNodeRuntimeTransport({ runtime = null, timeoutMs = DEFAULT_TIMEOUT_MS, signal = undefined } = {}) {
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
          'TRANSPORT_UNAVAILABLE',
          'OpenClaw plugin runtime nodes.invoke is unavailable; command was not queued',
        );
      }

      const controller = new AbortController();
      const parentSignal = callSignal || signal;
      if (parentSignal) {
        if (parentSignal.aborted) {
          controller.abort(parentSignal.reason);
        } else {
          parentSignal.addEventListener('abort', () => controller.abort(parentSignal.reason), { once: true });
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
};
