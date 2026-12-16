'use strict';

const REQUEST_TIMEOUT_MS = 3000;
const FRESHNESS_TTL_MS = 2000;
const POLL_INTERVAL_MS = 1000;

const LIVE_COMMANDS = Object.freeze([
  'device.info',
  'device.status',
  'wifi.status',
  'clawcopter.estimator',
  'clawcopter.diagnostics',
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function defaultMonotonicNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function uptimeOf(payload) {
  return payload && payload.real && Number.isFinite(payload.real.uptimeMs)
    ? payload.real.uptimeMs
    : undefined;
}

function samplesOf(payload) {
  return payload && Number.isFinite(payload.samples) ? payload.samples : undefined;
}

/**
 * Retained v1 telemetry snapshots keyed by firmware command.
 * Stores only valid object payloads; failures never overwrite retained data.
 */
function createTelemetryStore({
  now = defaultMonotonicNow,
  freshnessTtlMs = FRESHNESS_TTL_MS,
} = {}) {
  const snapshots = new Map();
  const lastErrors = new Map();
  let linkReady = false;

  function invalidateAll() {
    for (const snapshot of snapshots.values()) {
      snapshot.invalidated = true;
    }
  }

  function setLinkReady(ready) {
    const next = ready === true;
    if (!next && linkReady) invalidateAll();
    linkReady = next;
  }

  function record(command, payload) {
    if (!isPlainObject(payload)) {
      lastErrors.set(command, 'MALFORMED_PAYLOAD');
      return false;
    }

    const existing = snapshots.get(command);
    const nextUptime = command === 'clawcopter.diagnostics' ? uptimeOf(payload) : undefined;
    const nextSamples = command === 'clawcopter.estimator' ? samplesOf(payload) : undefined;

    if (
      command === 'clawcopter.estimator' &&
      existing &&
      Number.isFinite(existing.samples) &&
      Number.isFinite(nextSamples) &&
      nextSamples < existing.samples
    ) {
      // A reboot clears prior snapshots in diagnostics handling; a samples
      // regression without that is inconsistent and must not replace data.
      lastErrors.set(command, 'MALFORMED_PAYLOAD');
      return false;
    }

    let previousDeviceUptimeMs;
    let rebootDetected = false;
    if (command === 'clawcopter.diagnostics' && Number.isFinite(nextUptime) && existing) {
      const oldUptime = existing.deviceUptimeMs;
      if (Number.isFinite(oldUptime)) {
        previousDeviceUptimeMs = oldUptime;
        if (nextUptime < oldUptime) {
          rebootDetected = true;
          // A reboot discards prior snapshots and derived history.
          snapshots.clear();
        }
      }
    }

    snapshots.set(command, {
      payload,
      receivedMonotonicMs: now(),
      deviceUptimeMs: nextUptime,
      previousDeviceUptimeMs,
      samples: nextSamples,
      rebootDetected,
      invalidated: false,
    });
    lastErrors.delete(command);
    return true;
  }

  function recordError(command, code) {
    lastErrors.set(command, code || 'ERROR');
  }

  function getSnapshot(command) {
    return snapshots.get(command) || null;
  }

  function getPayload(command) {
    const snapshot = snapshots.get(command);
    return snapshot ? snapshot.payload : null;
  }

  function freshness(command, { linkIsReady = linkReady, nowMonotonicMs = now() } = {}) {
    const snapshot = snapshots.get(command);
    if (!snapshot) {
      return { state: 'unknown', ageMs: null, rebootDetected: false };
    }
    const ageMs = Math.max(0, nowMonotonicMs - snapshot.receivedMonotonicMs);
    const rebootDetected =
      Number.isFinite(snapshot.deviceUptimeMs) &&
      Number.isFinite(snapshot.previousDeviceUptimeMs) &&
      snapshot.deviceUptimeMs < snapshot.previousDeviceUptimeMs;
    const fresh =
      linkIsReady === true &&
      snapshot.invalidated !== true &&
      ageMs <= freshnessTtlMs;
    return {
      state: fresh ? 'fresh' : 'stale',
      ageMs,
      receivedMonotonicMs: snapshot.receivedMonotonicMs,
      rebootDetected,
    };
  }

  function lastError(command) {
    return lastErrors.get(command) || null;
  }

  return {
    freshnessTtlMs,
    record,
    recordError,
    getSnapshot,
    getPayload,
    freshness,
    lastError,
    setLinkReady,
    isLinkReady: () => linkReady,
    _invalidateAll: invalidateAll,
  };
}

/**
 * Non-overlapping telemetry poller. A new cycle is scheduled only after the
 * previous cycle settles, and concurrent pollOnce calls share one in-flight
 * attempt. Each command is invoked at most once per cycle with a 3000ms
 * request deadline and is never queued or retried.
 */
function createTelemetryPoller({
  bridge,
  store,
  commands = LIVE_COMMANDS,
  intervalMs = POLL_INTERVAL_MS,
  requestTimeoutMs = REQUEST_TIMEOUT_MS,
  now = defaultMonotonicNow,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  let running = false;
  let timer = null;
  let inFlight = null;

  async function runCycle() {
    const cycle = await Promise.all(
      commands.map(async (command) => {
        const result = await bridge.executeCommand(command, {}, { timeoutMs: requestTimeoutMs });
        if (result.ok) {
          store.record(command, result.data);
        } else {
          store.recordError(command, result.error && result.error.code);
        }
        return result;
      }),
    );
    const online = cycle.some((result) => result.ok);
    store.setLinkReady(online);
    return { online, results: cycle };
  }

  function pollOnce() {
    if (inFlight) return inFlight;
    inFlight = runCycle().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  function scheduleNext(delayMs) {
    if (!running) return;
    timer = setTimer(() => {
      void tick();
    }, Math.max(0, delayMs));
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  async function tick() {
    if (!running) return;
    const startedAt = now();
    try {
      await pollOnce();
    } catch {
      // pollOnce converts bridge failures into field errors; guard unexpected
      // exceptions so the scheduler continues without overlapping.
    }
    if (!running) return;
    const elapsed = Math.max(0, now() - startedAt);
    scheduleNext(intervalMs - elapsed);
  }

  function start() {
    if (running) return;
    running = true;
    void tick();
  }

  function stop() {
    running = false;
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  return {
    pollOnce,
    start,
    stop,
    isRunning: () => running,
    isPolling: () => inFlight !== null,
  };
}

module.exports = {
  FRESHNESS_TTL_MS,
  LIVE_COMMANDS,
  POLL_INTERVAL_MS,
  REQUEST_TIMEOUT_MS,
  createTelemetryPoller,
  createTelemetryStore,
};
