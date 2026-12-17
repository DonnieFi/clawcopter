'use strict';

/*
 * Correlation and duplicate suppression for raw node.invoke.result envelopes.
 *
 * The correlation key is params.id (the Gateway request id), never the
 * firmware-generated top-level envelope id. Exactly one completion settles a
 * request; later completions for an already completed or expired id are
 * ignored with DUPLICATE_RESULT and never applied. Requests time out after a
 * finite local deadline and are never retransmitted.
 */
const REQUEST_TIMEOUT_MS = 3000;

function failure(code, message) {
  return { ok: false, error: { code, message } };
}

function decodeEnvelopeParams(envelope) {
  if (envelope === null || typeof envelope !== 'object' || Array.isArray(envelope)) return null;
  if (envelope.params && typeof envelope.params === 'object' && !Array.isArray(envelope.params)) {
    return envelope.params;
  }
  return envelope;
}

function createInvokeCorrelator({
  timeoutMs = REQUEST_TIMEOUT_MS,
  now = () => Date.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  maxSettledIds = 1024,
} = {}) {
  const pending = new Map();
  const settledIds = new Set();
  const settledOrder = [];

  function rememberSettled(id) {
    if (settledIds.has(id)) return;
    settledIds.add(id);
    settledOrder.push(id);
    while (settledOrder.length > maxSettledIds) {
      const oldest = settledOrder.shift();
      settledIds.delete(oldest);
    }
  }

  function settle(id, entry) {
    if (!pending.has(id)) return false;
    pending.delete(id);
    clearTimer(entry.timer);
    rememberSettled(id);
    return true;
  }

  /**
   * Register one request id and send exactly once. The returned promise settles
   * from handleResult() or the local timeout. `send` is called once with the
   * request; its return value is ignored.
   */
  function register({ requestId, command, nodeId, send }) {
    if (typeof requestId !== 'string' || requestId.length === 0) {
      return {
        promise: Promise.resolve(failure('INVALID_REQUEST', 'request id must be a non-empty string')),
        cancel() {},
      };
    }
    if (pending.has(requestId) || settledIds.has(requestId)) {
      return {
        promise: Promise.resolve(
          failure('DUPLICATE_RESULT', `request ${requestId} was already submitted or completed`),
        ),
        cancel() {},
      };
    }

    let resolvePromise;
    let settled = false;
    const promise = new Promise((resolve) => {
      resolvePromise = resolve;
    });

    const entry = {
      requestId,
      command,
      nodeId,
      sentAtMs: now(),
      timer: null,
      finish(result) {
        if (settled) return;
        settled = true;
        settle(requestId, entry);
        resolvePromise(result);
      },
    };
    pending.set(requestId, entry);

    entry.timer = setTimer(() => {
      entry.finish(
        failure('REQUEST_TIMEOUT', `${command || 'command'} timed out after ${timeoutMs}ms`),
      );
    }, timeoutMs);
    if (entry.timer && typeof entry.timer.unref === 'function') entry.timer.unref();

    if (typeof send === 'function') {
      try {
        const sendResult = send({ requestId, command, nodeId });
        if (sendResult && typeof sendResult.catch === 'function') {
          sendResult.catch((error) => {
            const message = error && error.message ? error.message : String(error);
            entry.finish(failure('OFFLINE', `${command || 'command'} failed: ${message}`));
          });
        }
      } catch (error) {
        const message = error && error.message ? error.message : String(error);
        entry.finish(failure('OFFLINE', `${command || 'command'} failed: ${message}`));
      }
    }

    return {
      promise,
      cancel() {
        entry.finish(failure('OFFLINE', `${command || 'command'} cancelled`));
      },
    };
  }

  /**
   * Handle one completion envelope. Returns { accepted, requestId, code? }.
   * Accepted completions resolve the matching pending request promise.
   */
  function handleResult(envelope) {
    const params = decodeEnvelopeParams(envelope);
    if (!params) return { accepted: false, requestId: null, code: 'INVALID_RESPONSE' };
    const id = params.id;
    if (typeof id !== 'string' || id.length === 0) {
      return { accepted: false, requestId: null, code: 'INVALID_RESPONSE' };
    }
    const entry = pending.get(id);
    if (!entry) {
      rememberSettled(id);
      return { accepted: false, requestId: id, code: 'DUPLICATE_RESULT' };
    }
    entry.finish({ ok: true, requestId: id, envelope });
    return { accepted: true, requestId: id };
  }

  function pendingCount() {
    return pending.size;
  }

  function isSettled(requestId) {
    return settledIds.has(requestId) || pending.has(requestId);
  }

  return { register, handleResult, pendingCount, isSettled };
}

module.exports = { REQUEST_TIMEOUT_MS, createInvokeCorrelator };
