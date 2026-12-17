// Live telemetry model for `clawcopter.telemetry` responses.
// Pure state, validation, and view-model code. No network or DOM access.

export const LIVE_FRESHNESS_TTL_MS = 2_000;
export const LIVE_POLL_INTERVAL_MS = 1_000;

const ESTIMATOR_SCHEMA = "clawcopter.estimator.v1";
const DIAGNOSTICS_SCHEMA = "clawcopter.diagnostics.v1";
const ESTIMATOR_NAME = "esp-drone-sensfusion6";
const PHASES = new Set(["ground", "takeoff", "hover", "land"]);
const GATEWAY_AUTH = new Set([
  "no-auth",
  "setup-code",
  "device-token",
  "shared-token",
  "gateway-password",
  "invalid",
]);
const SOURCE_KEYS = ["info", "status", "wifi", "estimator", "diagnostics"];

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeInteger(value) {
  return Number.isInteger(value) && value >= 0;
}

function isValidSimulation(simulation) {
  if (!isRecord(simulation)) return false;
  if (simulation.estimator !== ESTIMATOR_NAME) return false;
  if (
    typeof simulation.estimatorReady !== "boolean" ||
    typeof simulation.commanderReady !== "boolean"
  ) {
    return false;
  }
  if (
    !isFiniteNumber(simulation.yawDeg) ||
    !isFiniteNumber(simulation.rollDeg) ||
    !isFiniteNumber(simulation.pitchDeg)
  ) {
    return false;
  }
  if (
    !isFiniteNumber(simulation.altitudeM) ||
    simulation.altitudeM < 0 ||
    simulation.altitudeM > 1.2
  ) {
    return false;
  }
  if (!PHASES.has(simulation.phase)) return false;
  if (
    !isNonNegativeInteger(simulation.samples) ||
    !isNonNegativeInteger(simulation.missedDeadlines)
  ) {
    return false;
  }
  return true;
}

export function isValidEstimatorPayload(payload) {
  if (!isRecord(payload)) return false;
  if (payload.schema !== ESTIMATOR_SCHEMA) return false;
  if (payload.simulated !== true || payload.motorOutputs !== false) return false;
  return isValidSimulation(payload);
}

export function isValidDiagnosticsPayload(payload) {
  if (!isRecord(payload)) return false;
  if (payload.schema !== DIAGNOSTICS_SCHEMA) return false;
  if (payload.simulated !== true || payload.motorOutputs !== false) return false;

  const device = payload.device;
  if (!isRecord(device)) return false;
  if (
    typeof device.deviceId !== "string" ||
    device.deviceId.length === 0 ||
    typeof device.modelIdentifier !== "string" ||
    device.modelIdentifier.length === 0 ||
    typeof device.displayName !== "string" ||
    device.displayName.length === 0
  ) {
    return false;
  }

  const real = payload.real;
  if (!isRecord(real)) return false;
  if (typeof real.wifi !== "boolean" || typeof real.gateway !== "boolean") return false;
  if (!isFiniteNumber(real.uptimeMs) || real.uptimeMs < 0) return false;
  if (
    !isNonNegativeInteger(real.freeHeapBytes) ||
    !isNonNegativeInteger(real.minFreeHeapBytes)
  ) {
    return false;
  }
  if (real.rssiDbm !== null && !isFiniteNumber(real.rssiDbm)) return false;
  // The read-only bridge redacts authentication metadata after wire validation.
  if (real.gatewayAuth !== "[redacted]" && !GATEWAY_AUTH.has(real.gatewayAuth)) return false;

  return isValidSimulation(payload.simulation);
}

export function isValidInfoPayload(payload) {
  if (!isRecord(payload)) return false;
  for (const key of [
    "deviceName",
    "modelIdentifier",
    "systemName",
    "systemVersion",
    "appVersion",
    "appBuild",
    "locale",
  ]) {
    if (typeof payload[key] !== "string") return false;
  }
  if (payload.deviceName.length === 0 || payload.modelIdentifier.length === 0) return false;
  if (payload.systemVersion.length === 0) return false;
  return payload.systemName === "ESP-IDF" && payload.locale === "en-US";
}

export function isValidStatusPayload(payload) {
  if (!isRecord(payload)) return false;
  if (!isFiniteNumber(payload.uptimeSeconds) || payload.uptimeSeconds < 0) return false;
  if (!isRecord(payload.network) || !["satisfied", "unsatisfied"].includes(payload.network.status)) {
    return false;
  }
  if (!isRecord(payload.thermal) || payload.thermal.state !== "nominal") return false;
  if (!isRecord(payload.battery)) return false;
  if (
    payload.battery.level !== null ||
    payload.battery.state !== "unknown" ||
    payload.battery.lowPowerModeEnabled !== false
  ) {
    return false;
  }
  if (!isRecord(payload.storage)) return false;
  for (const key of ["totalBytes", "freeBytes", "usedBytes"]) {
    if (!isFiniteNumber(payload.storage[key]) || payload.storage[key] < 0) return false;
  }
  return true;
}

export function isValidWifiPayload(payload) {
  if (!isRecord(payload)) return false;
  if (typeof payload.connected !== "boolean") return false;
  if (payload.rssi !== null && !isFiniteNumber(payload.rssi)) return false;
  for (const key of ["ip", "netmask", "gateway"]) {
    if (payload[key] !== undefined && typeof payload[key] !== "string") return false;
  }
  if (payload.authMode !== undefined && typeof payload.authMode !== "string") return false;
  return true;
}

const VALIDATORS = {
  info: isValidInfoPayload,
  status: isValidStatusPayload,
  wifi: isValidWifiPayload,
  estimator: isValidEstimatorPayload,
  diagnostics: isValidDiagnosticsPayload,
};

function simulationSamplesOf(key, payload) {
  if (key === "estimator") {
    return isNonNegativeInteger(payload.samples) ? payload.samples : undefined;
  }
  if (key === "diagnostics") {
    return isNonNegativeInteger(payload.simulation?.samples)
      ? payload.simulation.samples
      : undefined;
  }
  return undefined;
}

/**
 * Stateful per-widget model. It retains only valid payloads, computes freshness
 * from local receipt time and simulation freshness from counter advancement,
 * and never falls back to fixtures.
 */
export function createTelemetryModel({ freshnessTtlMs = LIVE_FRESHNESS_TTL_MS } = {}) {
  const sources = {
    info: null,
    status: null,
    wifi: null,
    estimator: null,
    diagnostics: null,
  };
  let linkState = "initial"; // initial | online | offline
  let lastFailureReason = null;
  let lastFailureAt = null;
  let lastRejectedKeys = [];

  function rejectMalformed() {
    return false;
  }

  function markFailure(reason, at) {
    linkState = "offline";
    // Link loss freezes every retained snapshot. It must stay stale after a
    // reconnect until a new valid completion replaces that exact source.
    for (const key of SOURCE_KEYS) {
      if (sources[key]) {
        sources[key].forcedStale = true;
        if (sources[key].sampleAdvancedAt !== undefined) {
          sources[key].simulationInvalidated = true;
        }
      }
    }
    lastFailureReason =
      typeof reason === "string" && reason.trim() ? reason.trim() : "Telemetry request failed";
    lastFailureAt = at;
  }

  function applyResponse(response, at) {
    if (!isRecord(response) || response.online !== true) {
      lastRejectedKeys = [];
      markFailure(
        isRecord(response) && response.online === false
          ? "Telemetry reports the board offline"
          : "Telemetry response is offline or malformed",
        at,
      );
      return false;
    }

    linkState = "online";
    let accepted = 0;
    let rejected = 0;
    let nulls = 0;
    const rejectedKeys = [];

    // Diagnostics uptime going backwards (or a different device identity)
    // discards prior snapshots, matching the bridge store. This is the only
    // way a simulator counter may legitimately reset without being malformed.
    let confirmedReset = false;
    const diagnosticsPayload =
      "diagnostics" in response && response.diagnostics !== null && response.diagnostics !== undefined
        ? response.diagnostics
        : null;
    if (diagnosticsPayload !== null && isValidDiagnosticsPayload(diagnosticsPayload) && sources.diagnostics) {
      const priorDiagnostics = sources.diagnostics.payload;
      const priorId = priorDiagnostics?.device?.deviceId;
      const nextId = diagnosticsPayload.device?.deviceId;
      const priorUptime = priorDiagnostics?.real?.uptimeMs;
      const nextUptime = diagnosticsPayload.real?.uptimeMs;
      if (typeof priorId === "string" && priorId !== nextId) {
        confirmedReset = true;
      } else if (
        isFiniteNumber(priorUptime) &&
        isFiniteNumber(nextUptime) &&
        nextUptime < priorUptime
      ) {
        confirmedReset = true;
      }
    }
    if (confirmedReset) {
      for (const key of SOURCE_KEYS) sources[key] = null;
    }

    for (const key of SOURCE_KEYS) {
      if (!(key in response)) {
        nulls += 1;
        continue;
      }
      const raw = response[key];
      // A null payload means that command is unavailable right now. Keep any
      // prior valid payload frozen; freshness will age it out.
      if (raw === null || raw === undefined) {
        nulls += 1;
        continue;
      }
      const validator = VALIDATORS[key];
      if (!validator(raw)) {
        rejected += 1;
        rejectedKeys.push(key);
        continue;
      }
      const nextSamples = simulationSamplesOf(key, raw);
      const prior = sources[key];
      let sampleAdvancedAt;
      let simulationInvalidated = false;
      if (nextSamples !== undefined) {
        const repeatedEqualSample =
          prior &&
          Number.isInteger(prior.samples) &&
          Number.isFinite(prior.sampleAdvancedAt) &&
          nextSamples === prior.samples;
        if (repeatedEqualSample) {
          // Repeated equal simulator counters refresh transport receipt for
          // board health, but simulated-flight freshness keeps aging from the
          // last real advancement (and stays invalidated across reconnect).
          sampleAdvancedAt = prior.sampleAdvancedAt;
          simulationInvalidated = prior.simulationInvalidated === true;
        } else if (
          prior &&
          Number.isInteger(prior.samples) &&
          nextSamples < prior.samples
        ) {
          // Counter regression without a confirmed reboot is inconsistent.
          rejected += 1;
          rejectedKeys.push(key);
          continue;
        } else {
          sampleAdvancedAt = at;
          simulationInvalidated = false;
        }
      }
      sources[key] = {
        payload: raw,
        receivedAt: at,
        samples: nextSamples,
        sampleAdvancedAt,
        simulationInvalidated,
      };
      accepted += 1;
    }

    lastRejectedKeys = rejectedKeys;
    if (accepted > 0) {
      lastFailureReason = null;
      lastFailureAt = null;
      return true;
    }
    if (rejected > 0) {
      lastFailureReason = "Malformed or unsupported telemetry payload rejected";
      return rejectMalformed();
    }
    if (nulls > 0) {
      lastFailureReason = "No telemetry payloads returned";
    }
    return false;
  }

  function sourceView(key, now) {
    const entry = sources[key];
    if (!entry) return null;
    const ageMs = Math.max(0, now - entry.receivedAt);
    const sampleAgeMs =
      Number.isFinite(entry.sampleAdvancedAt)
        ? Math.max(0, now - entry.sampleAdvancedAt)
        : ageMs;
    return {
      payload: entry.payload,
      receivedAt: entry.receivedAt,
      ageMs,
      fresh: !entry.forcedStale && ageMs <= freshnessTtlMs,
      sampleAgeMs,
      sampleFresh:
        Number.isFinite(entry.sampleAdvancedAt) &&
        !entry.simulationInvalidated &&
        sampleAgeMs <= freshnessTtlMs,
    };
  }

  function groupState(entries) {
    const present = entries.filter(Boolean);
    if (present.length === 0) {
      return linkState === "offline" ? "offline" : "unavailable";
    }
    if (linkState === "offline") return "offline";
    if (linkState !== "online") return "unavailable";
    return present.every((entry) => entry.fresh) ? "fresh" : "stale";
  }

  function snapshot(now) {
    const info = sourceView("info", now);
    const status = sourceView("status", now);
    const wifi = sourceView("wifi", now);
    const estimator = sourceView("estimator", now);
    const diagnostics = sourceView("diagnostics", now);

    const boardEntries = [info, status, wifi, diagnostics];
    const boardState = groupState(boardEntries);

    let simEntry = estimator;
    let simSource = estimator ? "estimator" : null;
    if (!simEntry && diagnostics) {
      simEntry = diagnostics;
      simSource = "diagnostics.simulation";
    }
    const simFreshEntry = simEntry
      ? { fresh: simEntry.sampleFresh, sampleAgeMs: simEntry.sampleAgeMs }
      : null;
    const simState = groupState([simFreshEntry]);

    const hasData = boardEntries.some(Boolean) || Boolean(simEntry);
    let state;
    if (linkState === "offline") state = "offline";
    else if (!hasData || linkState !== "online") state = "unavailable";
    else if (boardState === "fresh" && simState === "fresh") state = "fresh";
    else state = "stale";

    const lastValidAt = [info, status, wifi, estimator, diagnostics]
      .filter(Boolean)
      .reduce((latest, entry) => Math.max(latest, entry.receivedAt), null);

    return {
      linkState,
      state,
      freshnessTtlMs,
      board: {
        state: boardState,
        info: info?.payload ?? null,
        status: status?.payload ?? null,
        wifi: wifi?.payload ?? null,
        diagnostics: diagnostics?.payload ?? null,
        ageMs: boardEntries.filter(Boolean).length
          ? Math.max(...boardEntries.filter(Boolean).map((entry) => entry.ageMs))
          : null,
      },
      simulation: {
        state: simState,
        source: simSource,
        payload: simEntry?.payload ?? null,
        ageMs: simFreshEntry?.sampleAgeMs ?? null,
      },
      lastValidAt,
      lastFailureReason,
      lastFailureAt,
      rejectedKeys: lastRejectedKeys,
    };
  }

  return { applyResponse, markFailure, snapshot };
}

function formatAge(ageMs) {
  if (!Number.isFinite(ageMs)) return "unknown age";
  if (ageMs < 1_000) return `${(ageMs / 1_000).toFixed(1)} s`;
  return `${Math.round(ageMs / 1_000)} s`;
}

export function formatDuration(ms) {
  if (!isFiniteNumber(ms) || ms < 0) return "Unavailable";
  const totalSeconds = Math.floor(ms / 1_000);
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours} h ${String(minutes).padStart(2, "0")} min ${String(seconds).padStart(2, "0")} s`;
  }
  return `${minutes} min ${String(seconds).padStart(2, "0")} s`;
}

function formatSignedDegrees(value) {
  if (!isFiniteNumber(value)) return "Unavailable";
  const sign = value >= 0 ? "+" : "-";
  return `${sign}${Math.abs(value).toFixed(1)}°`;
}

function formatBytes(bytes) {
  if (!isFiniteNumber(bytes) || bytes < 0) return "Unavailable";
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function numberOrNull(value) {
  return isFiniteNumber(value) ? value : null;
}

function booleanText(value, yes = "Yes", no = "No") {
  if (value === true) return yes;
  if (value === false) return no;
  return "Unavailable";
}

function boardCaption(state) {
  if (state === "fresh") return "Current board reading";
  if (state === "stale") return "Frozen last board reading — not current";
  if (state === "offline") return "Last known board reading — offline";
  return "Unavailable — no board telemetry";
}

function simCaption(state) {
  if (state === "fresh") return "Current synthetic estimator reading";
  if (state === "stale") return "Frozen last simulated reading — not current";
  if (state === "offline") return "Last known simulated reading — offline";
  return "Unavailable — no estimator telemetry";
}

function stateLabel(state) {
  if (state === "fresh") return "LIVE · FRESH";
  if (state === "stale") return "STALE — FROZEN";
  if (state === "offline") return "OFFLINE — LAST KNOWN";
  return "UNAVAILABLE — NO TELEMETRY";
}

/** Build the live view model with no fixture fallback. */
export function buildLiveView(snapshot, now) {
  const { board, simulation } = snapshot;
  const info = board.info;
  const status = board.status;
  const wifi = board.wifi;
  const diagnostics = board.diagnostics;
  const real = diagnostics?.real ?? null;

  const deviceName =
    typeof info?.deviceName === "string" && info.deviceName
      ? info.deviceName
      : typeof diagnostics?.device?.displayName === "string"
        ? diagnostics.device.displayName
        : "Unavailable";
  const deviceId =
    typeof diagnostics?.device?.deviceId === "string"
      ? diagnostics.device.deviceId
      : "Unavailable";
  const model =
    typeof info?.modelIdentifier === "string"
      ? info.modelIdentifier
      : typeof diagnostics?.device?.modelIdentifier === "string"
        ? diagnostics.device.modelIdentifier
        : "Unavailable";
  const system =
    typeof info?.systemVersion === "string"
      ? `${info.systemName ?? "ESP-IDF"} ${info.systemVersion}`
      : "Unavailable";
  const uptimeMs = isFiniteNumber(real?.uptimeMs)
    ? real.uptimeMs
    : isFiniteNumber(status?.uptimeSeconds)
      ? status.uptimeSeconds * 1_000
      : null;
  const rssi =
    isFiniteNumber(wifi?.rssi)
      ? wifi.rssi
      : isFiniteNumber(real?.rssiDbm)
        ? real.rssiDbm
        : null;
  const wifiConnected =
    typeof wifi?.connected === "boolean"
      ? wifi.connected
      : typeof real?.wifi === "boolean"
        ? real.wifi
        : null;
  const networkStatus = status?.network?.status;
  const thermalState = status?.thermal?.state;

  const boardItems = [
    { label: "Device", value: deviceName },
    { label: "Identity", value: `${deviceId} · ${model}` },
    { label: "System", value: system },
    { label: "Uptime", value: formatDuration(uptimeMs) },
    { label: "Wi-Fi", value: wifiConnected === true ? "Connected" : wifiConnected === false ? "Disconnected" : "Unavailable" },
    { label: "RSSI", value: rssi === null ? "Unavailable" : `${Math.round(rssi)} dBm` },
    {
      label: "Free heap",
      value: formatBytes(numberOrNull(real?.freeHeapBytes)),
    },
    {
      label: "Gateway",
      value: real ? booleanText(real.gateway, "Connected", "Disconnected") : "Unavailable",
    },
  ];
  if (typeof networkStatus === "string") {
    boardItems.push({ label: "Network", value: networkStatus });
  }
  if (typeof thermalState === "string") {
    boardItems.push({ label: "Thermal", value: thermalState });
  }
  if (info?.appVersion) {
    boardItems.push({ label: "App", value: `${info.appVersion}${info.appBuild ? ` · ${info.appBuild}` : ""}` });
  }

  const simPayload = simulation.payload;
  const sim = isRecord(simPayload?.simulation)
    ? simPayload.simulation
    : isRecord(simPayload)
      ? simPayload
      : null;
  const simItems = [
    { label: "Phase", value: typeof sim?.phase === "string" ? sim.phase : "Unavailable" },
    {
      label: "Altitude",
      value: isFiniteNumber(sim?.altitudeM) ? `${sim.altitudeM.toFixed(2)} m` : "Unavailable",
    },
    {
      label: "Attitude",
      value: sim
        ? `roll ${formatSignedDegrees(sim.rollDeg)} · pitch ${formatSignedDegrees(sim.pitchDeg)} · yaw ${formatSignedDegrees(sim.yawDeg)}`
        : "Unavailable",
    },
    {
      label: "Estimator ready",
      value: booleanText(sim?.estimatorReady, "Ready", "Not ready"),
    },
    {
      label: "Commander ready",
      value: booleanText(sim?.commanderReady, "Ready", "Not ready"),
    },
    {
      label: "Samples",
      value: isNonNegativeInteger(sim?.samples) ? String(sim.samples) : "Unavailable",
    },
    {
      label: "Missed deadlines",
      value: isNonNegativeInteger(sim?.missedDeadlines)
        ? String(sim.missedDeadlines)
        : "Unavailable",
    },
    { label: "Battery", value: "Not reported by v1" },
  ];

  const graphicAvailable = Boolean(
    sim &&
      isFiniteNumber(sim.altitudeM) &&
      isFiniteNumber(sim.rollDeg) &&
      isFiniteNumber(sim.pitchDeg) &&
      isFiniteNumber(sim.yawDeg),
  );
  const graphic = {
    available: graphicAvailable,
    state: simulation.state,
    current: simulation.state === "fresh",
    source: simulation.source,
    phase: typeof sim?.phase === "string" ? sim.phase : null,
    altitudeM: numberOrNull(sim?.altitudeM),
    rollDeg: numberOrNull(sim?.rollDeg),
    pitchDeg: numberOrNull(sim?.pitchDeg),
    yawDeg: numberOrNull(sim?.yawDeg),
    estimatorReady: typeof sim?.estimatorReady === "boolean" ? sim.estimatorReady : null,
    animating:
      simulation.state === "fresh" &&
      sim?.estimatorReady !== false &&
      typeof sim?.phase === "string" &&
      sim.phase !== "ground",
  };

  const boardAge = board.ageMs;
  const simAge = simulation.ageMs;
  let banner;
  let stateDetail;
  if (snapshot.state === "fresh") {
    banner = "LIVE TELEMETRY — read-only poll of clawcopter.telemetry";
    stateDetail = "Board diagnostics and simulated estimator are fresh.";
  } else if (snapshot.state === "stale") {
    banner = "STALE TELEMETRY — readings frozen, not current";
    stateDetail = "At least one displayed source is stale or unavailable; values are not current.";
  } else if (snapshot.state === "offline") {
    banner = "OFFLINE — last known readings are frozen, not current";
    stateDetail =
      snapshot.lastFailureReason ??
      "The telemetry request failed or the board is offline; no data was substituted.";
  } else {
    banner = "UNAVAILABLE — waiting for valid live telemetry";
    stateDetail =
      snapshot.lastFailureReason ??
      "No valid telemetry payload has been received; no fixture data is substituted.";
  }

  const connectionState = snapshot.state;
  const linkStatus =
    snapshot.linkState === "online"
      ? "Online"
      : snapshot.linkState === "offline"
        ? "Offline"
        : "Waiting";
  const pollHealth =
    connectionState === "fresh"
      ? "Healthy — fresh telemetry"
      : connectionState === "stale"
        ? "Degraded — no recent completion"
        : connectionState === "offline"
          ? "Down — request failed or link lost"
          : "Waiting for first valid response";
  const connection = {
    title: "CONNECTION HEALTH — LIVE LINK",
    subtitle: "Gateway poll status, board link, and ESP32 network health",
    caption:
      connectionState === "fresh"
        ? "Current live connection health"
        : connectionState === "stale"
          ? "Frozen connection health — not current"
          : connectionState === "offline"
            ? "Last known connection health — offline"
            : "Unavailable — no live link telemetry",
    state: connectionState,
    current: connectionState === "fresh",
    items: [
      { label: "Gateway poll", value: pollHealth },
      { label: "Board link", value: linkStatus },
      {
        label: "Wi-Fi",
        value:
          wifiConnected === true
            ? "Connected"
            : wifiConnected === false
              ? "Disconnected"
              : "Unavailable",
      },
      {
        label: "Signal",
        value: rssi === null ? "Unavailable" : `${Math.round(rssi)} dBm`,
      },
      {
        label: "Gateway reachable",
        value: real ? booleanText(real.gateway, "Yes", "No") : "Unavailable",
      },
      {
        label: "Gateway auth",
        value: typeof real?.gatewayAuth === "string" ? real.gatewayAuth : "Unavailable",
      },
      {
        label: "Last failure",
        value: snapshot.lastFailureReason ?? "None",
      },
    ],
  };

  return {
    mode: "live",
    isFixture: false,
    state: snapshot.state,
    current: snapshot.state === "fresh",
    stateLabel: stateLabel(snapshot.state),
    stateDetail,
    banner,
    lastFailureReason: snapshot.lastFailureReason,
    rejectedKeys: snapshot.rejectedKeys ?? [],
    connection,
    board: {
      title: "BOARD DIAGNOSTICS — REAL",
      subtitle: "Reported by the board; distinct from synthetic flight data",
      caption: boardCaption(board.state),
      state: board.state,
      current: board.state === "fresh",
      ageLabel: formatAge(boardAge),
      items: boardItems,
    },
    simulation: {
      title: "SIMULATED FLIGHT — SYNTHETIC",
      subtitle: "Estimator driven by injected sensor data; no motor outputs",
      caption: simCaption(simulation.state),
      state: simulation.state,
      current: simulation.state === "fresh",
      ageLabel: formatAge(simAge),
      sourceLabel:
        simulation.source === "estimator"
          ? "Source: clawcopter.estimator"
          : simulation.source === "diagnostics.simulation"
            ? "Source: diagnostics.simulation"
            : "Source: unavailable",
      items: simItems,
    },
    graphic,
    sampleAgeLabel: formatAge(
      Math.max(boardAge ?? -1, simAge ?? -1) >= 0
        ? Math.max(boardAge ?? 0, simAge ?? 0)
        : null,
    ),
    footer:
      "Read-only poll every 1 s with a 2 s freshness window. Stale, offline, or malformed responses are never replaced with fixtures.",
  };
}
