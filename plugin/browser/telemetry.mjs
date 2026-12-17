// Pure telemetry fixtures and view-model derivation for the ClawCopter widget.
// No network, hardware, command, or scheduling access lives in this module.

export const STALE_AFTER_MS = 5_000;
export const OFFLINE_AFTER_MS = 15_000;

export const FIXTURE_SOURCE_LABEL =
  "FIXTURE DATA — simulated board, no hardware connected";

/**
 * Offline fixture scenarios. Every value is synthetic and is anchored to the
 * caller's clock so reviewers can inspect fresh, stale, and offline rendering
 * without a board.
 */
export const FIXTURE_SCENARIOS = Object.freeze([
  Object.freeze({
    id: "fresh-hover",
    label: "Fresh fixture — simulated hover",
    ageMs: 400,
    link: "connected",
    uptimeMs: 184_000,
    rssiDbm: -57,
    freeHeapBytes: 148 * 1024,
    altitudeM: 1.24,
    rollDeg: -1.2,
    pitchDeg: 0.8,
    yawDeg: 42,
    batteryPct: 87,
    note: "Synthetic hover sample, less than one second old.",
  }),
  Object.freeze({
    id: "stale-hover",
    label: "Stale fixture — link still reported, sample aged out",
    ageMs: 7_000,
    link: "connected",
    uptimeMs: 190_600,
    rssiDbm: -57,
    freeHeapBytes: 148 * 1024,
    altitudeM: 1.24,
    rollDeg: -1.2,
    pitchDeg: 0.8,
    yawDeg: 42,
    batteryPct: 87,
    note: "Same synthetic hover, frozen behind a stale sample age.",
  }),
  Object.freeze({
    id: "offline-disconnected",
    label: "Offline fixture — board link reported down",
    ageMs: 22_000,
    link: "offline",
    uptimeMs: 205_600,
    rssiDbm: -73,
    freeHeapBytes: 146 * 1024,
    altitudeM: 1.24,
    rollDeg: -1.2,
    pitchDeg: 0.8,
    yawDeg: 42,
    batteryPct: 86,
    note: "Synthetic last known telemetry after the link went down.",
  }),
  Object.freeze({
    id: "offline-lost",
    label: "Offline fixture — no sample received",
    ageMs: 16_000,
    link: "connected",
    uptimeMs: 199_600,
    rssiDbm: -61,
    freeHeapBytes: 147 * 1024,
    altitudeM: 1.24,
    rollDeg: -1.2,
    pitchDeg: 0.8,
    yawDeg: 42,
    batteryPct: 86,
    note: "Synthetic last sample, old enough to count as offline.",
  }),
  Object.freeze({
    id: "recovered-hover",
    label: "Fresh fixture — reconnected, uptime continued",
    ageMs: 300,
    link: "connected",
    uptimeMs: 362_000,
    rssiDbm: -55,
    freeHeapBytes: 149 * 1024,
    altitudeM: 1.24,
    rollDeg: -1.1,
    pitchDeg: 0.7,
    yawDeg: 42,
    batteryPct: 84,
    note: "Synthetic reconnect; uptime continues, so the fixture shows no reboot.",
  }),
]);

export function getFixtureScenario(id) {
  return FIXTURE_SCENARIOS.find((scenario) => scenario.id === id);
}

export function defaultFixtureId() {
  return FIXTURE_SCENARIOS[0].id;
}

/** Build one synthetic telemetry envelope anchored at `now` (milliseconds). */
export function getFixtureTelemetry(id, now) {
  const scenario = getFixtureScenario(id);
  if (!scenario) {
    throw new Error(`Unknown ClawCopter fixture scenario: ${String(id)}`);
  }
  if (!Number.isFinite(now)) {
    throw new Error("Fixture clock must be a finite timestamp");
  }
  return Object.freeze({
    source: "fixture",
    scenarioId: scenario.id,
    scenarioLabel: scenario.label,
    note: scenario.note,
    link: scenario.link,
    fixtureLabel: FIXTURE_SOURCE_LABEL,
    sample: Object.freeze({
      sampledAt: now - scenario.ageMs,
      uptimeMs: scenario.uptimeMs,
      rssiDbm: scenario.rssiDbm,
      freeHeapBytes: scenario.freeHeapBytes,
      altitudeM: scenario.altitudeM,
      rollDeg: scenario.rollDeg,
      pitchDeg: scenario.pitchDeg,
      yawDeg: scenario.yawDeg,
      batteryPct: scenario.batteryPct,
    }),
  });
}

function formatAge(ageMs) {
  if (!Number.isFinite(ageMs)) return "unknown age";
  if (ageMs < 1_000) {
    return `${(ageMs / 1_000).toFixed(1)} s`;
  }
  if (ageMs < 60_000) {
    return `${Math.round(ageMs / 1_000)} s`;
  }
  const minutes = Math.floor(ageMs / 60_000);
  const seconds = Math.round((ageMs % 60_000) / 1_000);
  return `${minutes} min ${seconds} s`;
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "Unavailable";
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
  if (!Number.isFinite(value)) return "Unavailable";
  const sign = value >= 0 ? "+" : "-";
  return `${sign}${Math.abs(value).toFixed(1)}°`;
}

function formatAttitude(sample) {
  if (!sample) return "Unavailable";
  return [
    `roll ${formatSignedDegrees(sample.rollDeg)}`,
    `pitch ${formatSignedDegrees(sample.pitchDeg)}`,
    `yaw ${formatSignedDegrees(sample.yawDeg)}`,
  ].join(" · ");
}

/**
 * Decide freshness without ever treating fixture data as live.
 * `staleAfterMs` and `offlineAfterMs` are sample-age thresholds.
 */
export function deriveFreshness({
  link,
  sampledAt,
  now,
  staleAfterMs = STALE_AFTER_MS,
  offlineAfterMs = OFFLINE_AFTER_MS,
}) {
  if (!Number.isFinite(sampledAt) || !Number.isFinite(now)) {
    return {
      state: "offline",
      ageMs: null,
      ageLabel: "unknown age",
      reason: "No usable telemetry sample; showing no readings.",
    };
  }

  const ageMs = Math.max(0, now - sampledAt);
  const ageLabel = formatAge(ageMs);

  if (link !== "connected") {
    return {
      state: "offline",
      ageMs,
      ageLabel,
      reason: "Link reports offline; readings below are last known, not current.",
    };
  }
  if (ageMs >= offlineAfterMs) {
    return {
      state: "offline",
      ageMs,
      ageLabel,
      reason: `No telemetry for ${ageLabel}; readings below are last known, not current.`,
    };
  }
  if (ageMs >= staleAfterMs) {
    return {
      state: "stale",
      ageMs,
      ageLabel,
      reason: `Last sample is ${ageLabel} old; readings are frozen and not current.`,
    };
  }
  return {
    state: "fresh",
    ageMs,
    ageLabel,
    reason: `Fixture sample received ${ageLabel} ago.`,
  };
}

function groupCaption(state) {
  if (state === "fresh") return "Current fixture reading";
  if (state === "stale") return "Frozen last reading — not current";
  return "Last known reading — not current";
}

/** Build the complete, render-ready widget view model. */
export function buildWidgetView(
  telemetry,
  now,
  { staleAfterMs = STALE_AFTER_MS, offlineAfterMs = OFFLINE_AFTER_MS } = {},
) {
  const source = telemetry?.source === "fixture" ? "fixture" : "unknown";
  const sample = telemetry?.sample ?? null;
  const freshness = deriveFreshness({
    link: telemetry?.link,
    sampledAt: sample?.sampledAt,
    now,
    staleAfterMs,
    offlineAfterMs,
  });

  const isFixture = source === "fixture";
  const state = freshness.state;
  const stateLabels = {
    fresh: "FRESH FIXTURE",
    stale: "STALE FIXTURE — FROZEN",
    offline: "OFFLINE — LAST KNOWN",
  };

  // Only fixture data is authorized in this source-only milestone. Unknown or
  // live-looking payloads are never rendered as current telemetry.
  const readableSample = isFixture ? sample : null;
  const sourceBanner = isFixture
    ? telemetry.fixtureLabel ?? FIXTURE_SOURCE_LABEL
    : "NO FIXTURE DATA — live telemetry is not implemented in this widget build";
  const effectiveState = isFixture ? state : "offline";
  const effectiveFreshness = isFixture
    ? freshness
    : {
        ...freshness,
        state: "offline",
        reason: "No fixture payload was provided; live telemetry is out of scope.",
      };

  const diagnostics = readableSample
    ? [
        { label: "Uptime", value: formatDuration(readableSample.uptimeMs) },
        {
          label: "Wi-Fi RSSI",
          value: Number.isFinite(readableSample.rssiDbm)
            ? `${Math.round(readableSample.rssiDbm)} dBm`
            : "Unavailable",
        },
        {
          label: "Free heap",
          value: Number.isFinite(readableSample.freeHeapBytes)
            ? `${Math.round(readableSample.freeHeapBytes / 1024)} KiB`
            : "Unavailable",
        },
      ]
    : [
        { label: "Uptime", value: "Unavailable" },
        { label: "Wi-Fi RSSI", value: "Unavailable" },
        { label: "Free heap", value: "Unavailable" },
      ];

  const simulation = readableSample
    ? [
        {
          label: "Altitude",
          value: Number.isFinite(readableSample.altitudeM)
            ? `${readableSample.altitudeM.toFixed(2)} m`
            : "Unavailable",
        },
        { label: "Attitude", value: formatAttitude(readableSample) },
        {
          label: "Battery",
          value: Number.isFinite(readableSample.batteryPct)
            ? `${Math.round(readableSample.batteryPct)} %`
            : "Unavailable",
        },
      ]
    : [
        { label: "Altitude", value: "Unavailable" },
        { label: "Attitude", value: "Unavailable" },
        { label: "Battery", value: "Unavailable" },
      ];

  const caption = groupCaption(effectiveState);
  const connectionItems = [
    {
      label: "Telemetry link",
      value:
        telemetry?.link === "connected"
          ? "Connected (fixture)"
          : "Offline (fixture)",
    },
    {
      label: "Sample age",
      value: effectiveFreshness.ageLabel,
    },
    {
      label: "Wi-Fi signal",
      value:
        readableSample && Number.isFinite(readableSample.rssiDbm)
          ? `${Math.round(readableSample.rssiDbm)} dBm (fixture)`
          : "Unavailable",
    },
    {
      label: "Board uptime",
      value: readableSample
        ? `${formatDuration(readableSample.uptimeMs)} (fixture)`
        : "Unavailable",
    },
  ];

  return {
    isFixture,
    sourceBanner,
    scenarioLabel: isFixture ? telemetry.scenarioLabel ?? telemetry.scenarioId ?? "Fixture" : "No fixture",
    note: isFixture ? telemetry.note ?? "" : "",
    state: effectiveState,
    current: effectiveState === "fresh",
    stateLabel: stateLabels[effectiveState],
    stateDetail: effectiveFreshness.reason,
    ageLabel: effectiveFreshness.ageLabel,
    connection: {
      title: "CONNECTION HEALTH — SYNTHETIC FIXTURE",
      subtitle: "Fixture link status only; not a measured gateway or board link",
      caption,
      state: effectiveState,
      current: effectiveState === "fresh",
      items: connectionItems,
    },
    sampleTimestampLabel:
      readableSample && Number.isFinite(readableSample.sampledAt)
        ? new Date(readableSample.sampledAt).toISOString()
        : "Unavailable",
    diagnostics: {
      title: "Device diagnostics (fixture)",
      subtitle: "Uptime, Wi-Fi signal, and free memory — synthetic values, not a board",
      caption,
      items: diagnostics,
    },
    simulation: {
      title: "Simulated flight (fixture)",
      subtitle: "Altitude, attitude, and battery — synthetic flight data, no motors",
      caption,
      items: simulation,
    },
    footer:
      "Fixture clock runs in this browser only. No commands are sent, no network requests are made, and no hardware is controlled.",
  };
}
