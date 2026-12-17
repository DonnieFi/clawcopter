'use strict';

const { validateCommandPayload } = require('./validation.cjs');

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

function samplesOf(command, payload) {
  if (!payload) return undefined;
  if (command === 'clawcopter.estimator') {
    return Number.isFinite(payload.samples) ? payload.samples : undefined;
  }
  if (command === 'clawcopter.diagnostics') {
    return payload.simulation && Number.isFinite(payload.simulation.samples)
      ? payload.simulation.samples
      : undefined;
  }
  return undefined;
}

function deviceIdOf(payload) {
  return payload && payload.device && typeof payload.device.deviceId === 'string'
    ? payload.device.deviceId
    : undefined;
}

/**
 * Retained v1 telemetry snapshots keyed by firmware command.
 * Stores only validated object payloads; failures never overwrite retained
 * data. Freshness is age since bridge receipt, not device sample age.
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
      if (Number.isFinite(snapshot.sampleAdvancedMonotonicMs)) {
        snapshot.simulationInvalidated = true;
      }
    }
  }

  function setLinkReady(ready) {
    const next = ready === true;
    if (!next && linkReady) invalidateAll();
    linkReady = next;
  }

  function record(command, payload) {
    const validation = validateCommandPayload(command, payload);
    if (!validation.ok) {
      lastErrors.set(command, validation.error.code);
      return false;
    }
    const validPayload = validation.payload;
    const receivedMonotonicMs = now();

    const existing = snapshots.get(command);
    const nextUptime = command === 'clawcopter.diagnostics' ? uptimeOf(validPayload) : undefined;
    const nextSamples = samplesOf(command, validPayload);
    const nextDeviceId = command === 'clawcopter.diagnostics' ? deviceIdOf(validPayload) : undefined;

    let previousDeviceUptimeMs;
    let rebootDetected = false;

    if (command === 'clawcopter.diagnostics' && existing) {
      const oldUptime = existing.deviceUptimeMs;
      const oldSamples = existing.samples;
      const oldDeviceId = existing.deviceId;

      if (
        nextDeviceId !== undefined &&
        oldDeviceId !== undefined &&
        nextDeviceId !== oldDeviceId
      ) {
        // A different deviceId is a different device record, not a reboot.
        snapshots.clear();
      } else if (Number.isFinite(nextUptime) && Number.isFinite(oldUptime) && nextUptime < oldUptime) {
        rebootDetected = true;
        previousDeviceUptimeMs = oldUptime;
        // A reboot discards prior snapshots and derived history.
        snapshots.clear();
      } else if (
        Number.isFinite(nextSamples) &&
        Number.isFinite(oldSamples) &&
        nextSamples < oldSamples
      ) {
        // Samples cannot regress without a reboot (uptime non-decreasing).
        lastErrors.set(command, 'MALFORMED_PAYLOAD');
        return false;
      }
    } else if (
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

    // Sample advancement is tracked separately from transport receipt. A
    // repeated equal sample refreshes board receipt freshness, but must not
    // refresh simulated-flight freshness; only a higher simulator counter or a
    // confirmed reboot (which clears prior snapshots above) advances it.
    const prior = snapshots.get(command);
    let sampleAdvancedMonotonicMs;
    let simulationInvalidated = false;
    if (Number.isFinite(nextSamples)) {
      const repeatedEqualSample =
        prior &&
        Number.isFinite(prior.samples) &&
        Number.isFinite(prior.sampleAdvancedMonotonicMs) &&
        nextSamples === prior.samples;
      if (repeatedEqualSample) {
        sampleAdvancedMonotonicMs = prior.sampleAdvancedMonotonicMs;
        simulationInvalidated = prior.simulationInvalidated === true;
      } else {
        sampleAdvancedMonotonicMs = receivedMonotonicMs;
        simulationInvalidated = false;
      }
    }

    snapshots.set(command, {
      payload: validPayload,
      receivedMonotonicMs,
      deviceUptimeMs: nextUptime,
      previousDeviceUptimeMs,
      deviceId: nextDeviceId,
      samples: nextSamples,
      sampleAdvancedMonotonicMs,
      simulationInvalidated,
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
    const fresh =
      linkIsReady === true &&
      snapshot.invalidated !== true &&
      ageMs <= freshnessTtlMs;
    return {
      state: fresh ? 'fresh' : 'stale',
      ageMs,
      receivedMonotonicMs: snapshot.receivedMonotonicMs,
      rebootDetected: snapshot.rebootDetected === true,
    };
  }

  /**
   * Simulated-flight freshness is age since the simulator sample counter last
   * advanced (or a confirmed reboot reset the device). It is independent of
   * command receipt freshness so board health can remain live while a frozen
   * simulator snapshot is stale.
   */
  function simulationFreshness(command, { linkIsReady = linkReady, nowMonotonicMs = now() } = {}) {
    const snapshot = snapshots.get(command);
    if (!snapshot || !Number.isFinite(snapshot.sampleAdvancedMonotonicMs)) {
      return { state: 'unknown', ageMs: null, rebootDetected: false };
    }
    const ageMs = Math.max(0, nowMonotonicMs - snapshot.sampleAdvancedMonotonicMs);
    const fresh =
      linkIsReady === true &&
      snapshot.simulationInvalidated !== true &&
      ageMs <= freshnessTtlMs;
    return {
      state: fresh ? 'fresh' : 'stale',
      ageMs,
      sampleAdvancedMonotonicMs: snapshot.sampleAdvancedMonotonicMs,
      samples: Number.isFinite(snapshot.samples) ? snapshot.samples : null,
      rebootDetected: snapshot.rebootDetected === true,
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
    simulationFreshness,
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
      commands.map(async (command) => ({
        command,
        result: await bridge.executeCommand(command, {}, { timeoutMs: requestTimeoutMs }),
      })),
    );
    // Apply diagnostics first so a detected reboot discards prior snapshots
    // before same-cycle completions for other commands are retained.
    const applyOrder = [...cycle].sort((a, b) => {
      const aDiag = a.command === 'clawcopter.diagnostics' ? 0 : 1;
      const bDiag = b.command === 'clawcopter.diagnostics' ? 0 : 1;
      return aDiag - bDiag;
    });
    for (const { command, result } of applyOrder) {
      if (result.ok) {
        if (!store.record(command, result.data)) {
          store.recordError(command, store.lastError(command) || 'MALFORMED_PAYLOAD');
        }
      } else {
        store.recordError(command, result.error && result.error.code);
      }
    }
    const results = cycle.map((entry) => entry.result);
    const online = results.some((result) => result.ok);
    store.setLinkReady(online);
    return { online, results };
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
