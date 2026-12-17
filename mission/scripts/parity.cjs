#!/usr/bin/env node
'use strict';

/*
 * Freeze and verify the ClawCopter v1 telemetry parity corpus.
 *
 * The corpus is generated from the JavaScript bridge baseline
 * (plugin/src/live-telemetry.cjs and plugin/src/validation.cjs). All payloads,
 * counters, ids and times are synthetic test values, not board captures.
 *
 *   node mission/scripts/parity.cjs --write   regenerate parity/v1/cases.json
 *   node mission/scripts/parity.cjs --check   verify frozen corpus matches JS
 */

const fs = require('node:fs');
const path = require('node:path');

const { createTelemetryStore } = require('../../plugin/src/live-telemetry.cjs');
const {
  parseCommandPayloadJSON,
  validateCommandPayload,
} = require('../../plugin/src/validation.cjs');

const CORPUS_PATH = path.resolve(__dirname, '..', 'parity', 'v1', 'cases.json');
const CORPUS_SCHEMA = 'clawcopter.telemetry-parity.v1';
const CORPUS_VERSION = 1;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

const fixtures = {
  deviceInfo: {
    deviceName: 'ClawCopter Sim',
    modelIdentifier: 'esp32',
    systemName: 'ESP-IDF',
    systemVersion: 'v5.5.7',
    appVersion: '0.1.0-synthetic',
    appBuild: 'Dec 16 2026 12:00:00',
    locale: 'en-US',
  },
  deviceStatus: {
    battery: { level: null, state: 'unknown', lowPowerModeEnabled: false },
    thermal: { state: 'nominal' },
    storage: { totalBytes: 0, freeBytes: 0, usedBytes: 0 },
    network: {
      status: 'satisfied',
      isExpensive: false,
      isConstrained: false,
      interfaces: ['wifi'],
    },
    uptimeSeconds: 100,
  },
  wifiStatus: {
    connected: true,
    rssi: -58,
    ip: '192.0.2.2',
    netmask: '255.255.255.0',
    gateway: '192.0.2.1',
    authMode: 'unknown',
  },
  estimator: {
    schema: 'clawcopter.estimator.v1',
    simulated: true,
    motorOutputs: false,
    estimator: 'esp-drone-sensfusion6',
    estimatorReady: true,
    commanderReady: true,
    yawDeg: 18.37,
    rollDeg: 0.02,
    pitchDeg: -0.01,
    altitudeM: 0.6,
    phase: 'takeoff',
    samples: 100,
    missedDeadlines: 2,
  },
  diagnostics: {
    schema: 'clawcopter.diagnostics.v1',
    simulated: true,
    motorOutputs: false,
    device: {
      deviceId: 'clawcopter-sim-001',
      modelIdentifier: 'esp32',
      displayName: 'ClawCopter Sim',
    },
    real: {
      wifi: true,
      gateway: true,
      uptimeMs: 50000,
      freeHeapBytes: 198432,
      minFreeHeapBytes: 191520,
      rssiDbm: -58,
      gatewayAuth: 'shared-token',
    },
    simulation: {
      estimator: 'esp-drone-sensfusion6',
      estimatorReady: true,
      commanderReady: true,
      yawDeg: 18.37,
      rollDeg: 0.02,
      pitchDeg: -0.01,
      altitudeM: 0.6,
      phase: 'takeoff',
      samples: 100,
      missedDeadlines: 2,
      syntheticInput: { gyroZDps: 24.52, accZG: 1 },
    },
  },
};

function estimatorWith({ samples } = {}) {
  const payload = clone(fixtures.estimator);
  if (samples !== undefined) payload.samples = samples;
  return payload;
}

function diagnosticsWith({ uptimeMs, samples, deviceId } = {}) {
  const payload = clone(fixtures.diagnostics);
  if (uptimeMs !== undefined) payload.real.uptimeMs = uptimeMs;
  if (samples !== undefined) payload.simulation.samples = samples;
  if (deviceId !== undefined) payload.device.deviceId = deviceId;
  return payload;
}

function statusWith(overrides = {}) {
  return { ...clone(fixtures.deviceStatus), ...overrides };
}

function validationResult(result) {
  return { ok: result.ok, code: result.ok ? null : result.error.code };
}

const validate = (command, payload) => validationResult(validateCommandPayload(command, payload));
const parseJson = (command, payloadJSON) =>
  validationResult(parseCommandPayloadJSON(command, payloadJSON));

function withPrefix(payload, mutate) {
  const copy = clone(payload);
  mutate(copy);
  return copy;
}

function caseDefinitions() {
  const estimatorV2 = withPrefix(fixtures.estimator, (payload) => {
    payload.schema = 'clawcopter.estimator.v2';
  });
  const estimatorMotor = withPrefix(fixtures.estimator, (payload) => {
    payload.motorOutputs = true;
  });
  const estimatorNegativeSamples = estimatorWith({ samples: -1 });
  const estimatorFractional = estimatorWith({ samples: 1.5 });
  const estimatorBadAltitude = withPrefix(fixtures.estimator, (payload) => {
    payload.altitudeM = 1.3;
  });
  const estimatorBadPhase = withPrefix(fixtures.estimator, (payload) => {
    payload.phase = 'cruise';
  });
  const estimatorCarriesDevice = withPrefix(fixtures.estimator, (payload) => {
    payload.device = { deviceId: 'synthetic' };
  });
  const diagnosticsMissingReal = withPrefix(fixtures.diagnostics, (payload) => {
    delete payload.real;
  });
  const diagnosticsBadAccel = withPrefix(fixtures.diagnostics, (payload) => {
    payload.simulation.syntheticInput.accZG = 2;
  });
  const diagnosticsBadAuth = withPrefix(fixtures.diagnostics, (payload) => {
    payload.real.gatewayAuth = 'secret';
  });
  const diagnosticsFractionalRssi = withPrefix(fixtures.diagnostics, (payload) => {
    payload.real.rssiDbm = 1.5;
  });
  const deviceInfoBadSystem = withPrefix(fixtures.deviceInfo, (payload) => {
    payload.systemName = 'Linux';
  });
  const deviceStatusBattery = withPrefix(fixtures.deviceStatus, (payload) => {
    payload.battery.level = 0.5;
  });
  const deviceStatusInterfaces = withPrefix(fixtures.deviceStatus, (payload) => {
    payload.network.interfaces = ['wifi', 'wifi'];
  });
  const wifiBadIp = withPrefix(fixtures.wifiStatus, (payload) => {
    payload.ip = '999.1.1.1';
  });
  const wifiOfflineWithIp = withPrefix(fixtures.wifiStatus, (payload) => {
    payload.connected = false;
  });
  const wifiBadAuth = withPrefix(fixtures.wifiStatus, (payload) => {
    payload.authMode = 'wpa';
  });

  return [
    {
      name: 'malformed-inputs-and-validation',
      initialNowMs: 0,
      steps: [
        { op: 'validatePayload', command: 'clawcopter.estimator', payload: 'not-object' },
        {
          op: 'validatePayload',
          command: 'clawcopter.estimator',
          payload: withPrefix(fixtures.estimator, (payload) => delete payload.schema),
        },
        { op: 'validatePayload', command: 'clawcopter.estimator', payload: estimatorV2 },
        { op: 'validatePayload', command: 'clawcopter.estimator', payload: estimatorMotor },
        {
          op: 'validatePayload',
          command: 'clawcopter.estimator',
          payload: estimatorNegativeSamples,
        },
        { op: 'validatePayload', command: 'clawcopter.estimator', payload: estimatorFractional },
        { op: 'validatePayload', command: 'clawcopter.estimator', payload: estimatorBadAltitude },
        { op: 'validatePayload', command: 'clawcopter.estimator', payload: estimatorBadPhase },
        {
          op: 'validatePayload',
          command: 'clawcopter.estimator',
          payload: estimatorCarriesDevice,
        },
        {
          op: 'validatePayload',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsMissingReal,
        },
        {
          op: 'validatePayload',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsBadAccel,
        },
        {
          op: 'validatePayload',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsBadAuth,
        },
        {
          op: 'validatePayload',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsFractionalRssi,
        },
        { op: 'validatePayload', command: 'device.info', payload: deviceInfoBadSystem },
        { op: 'validatePayload', command: 'device.status', payload: deviceStatusBattery },
        { op: 'validatePayload', command: 'device.status', payload: deviceStatusInterfaces },
        { op: 'validatePayload', command: 'wifi.status', payload: wifiBadIp },
        { op: 'validatePayload', command: 'wifi.status', payload: wifiOfflineWithIp },
        { op: 'validatePayload', command: 'wifi.status', payload: wifiBadAuth },
        { op: 'validatePayload', command: 'clawcopter.arm', payload: fixtures.estimator },
        {
          op: 'validatePayload',
          command: 'clawcopter.estimator',
          payload: fixtures.estimator,
        },
        {
          op: 'parsePayloadJSON',
          command: 'clawcopter.estimator',
          payloadJSON: JSON.stringify(fixtures.estimator),
        },
        { op: 'parsePayloadJSON', command: 'clawcopter.estimator', payloadJSON: '{' },
        { op: 'parsePayloadJSON', command: 'clawcopter.estimator', payloadJSON: '42' },
      ],
    },
    {
      name: 'malformed-record-does-not-replace-retained-snapshot',
      initialNowMs: 0,
      steps: [
        { op: 'setLinkReady', ready: true },
        { op: 'record', command: 'clawcopter.estimator', payload: estimatorWith({ samples: 10 }) },
        { op: 'record', command: 'clawcopter.estimator', payload: 'not-object' },
        { op: 'lastError', command: 'clawcopter.estimator' },
        { op: 'getPayload', command: 'clawcopter.estimator' },
        {
          op: 'record',
          command: 'clawcopter.estimator',
          payload: estimatorWith({ samples: 9 }),
        },
        { op: 'lastError', command: 'clawcopter.estimator' },
        { op: 'getPayload', command: 'clawcopter.estimator' },
        { op: 'advanceTime', ms: 500 },
        { op: 'freshness', command: 'clawcopter.estimator' },
        { op: 'advanceTime', ms: 1501 },
        { op: 'freshness', command: 'clawcopter.estimator' },
      ],
    },
    {
      name: 'freshness-ttl-boundary',
      initialNowMs: 100000,
      steps: [
        { op: 'setLinkReady', ready: true },
        {
          op: 'record',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsWith({ uptimeMs: 50000, samples: 100 }),
        },
        { op: 'freshness', command: 'clawcopter.diagnostics' },
        { op: 'advanceTime', ms: 2000 },
        { op: 'freshness', command: 'clawcopter.diagnostics' },
        { op: 'advanceTime', ms: 1 },
        { op: 'freshness', command: 'clawcopter.diagnostics' },
      ],
    },
    {
      name: 'link-loss-freezes-counters-and-reconnect-does-not-refresh',
      initialNowMs: 100000,
      steps: [
        { op: 'setLinkReady', ready: true },
        {
          op: 'record',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsWith({ uptimeMs: 50000, samples: 100 }),
        },
        { op: 'advanceTime', ms: 100 },
        { op: 'setLinkReady', ready: false },
        { op: 'freshness', command: 'clawcopter.diagnostics' },
        { op: 'getPayload', command: 'clawcopter.diagnostics' },
        { op: 'advanceTime', ms: 100 },
        { op: 'setLinkReady', ready: true },
        { op: 'freshness', command: 'clawcopter.diagnostics' },
        { op: 'getPayload', command: 'clawcopter.diagnostics' },
        {
          op: 'record',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsWith({ uptimeMs: 50100, samples: 100 }),
        },
        { op: 'freshness', command: 'clawcopter.diagnostics' },
        { op: 'getPayload', command: 'clawcopter.diagnostics' },
      ],
    },
    {
      name: 'reconnect-requires-new-valid-completion',
      initialNowMs: 100000,
      steps: [
        { op: 'setLinkReady', ready: true },
        { op: 'record', command: 'clawcopter.estimator', payload: estimatorWith({ samples: 100 }) },
        { op: 'advanceTime', ms: 100 },
        { op: 'setLinkReady', ready: false },
        { op: 'freshness', command: 'clawcopter.estimator' },
        { op: 'advanceTime', ms: 50 },
        { op: 'setLinkReady', ready: true },
        { op: 'freshness', command: 'clawcopter.estimator' },
        { op: 'record', command: 'clawcopter.estimator', payload: estimatorWith({ samples: 101 }) },
        { op: 'freshness', command: 'clawcopter.estimator' },
        { op: 'getPayload', command: 'clawcopter.estimator' },
      ],
    },
    {
      name: 'reboot-resets-history',
      initialNowMs: 100000,
      steps: [
        { op: 'setLinkReady', ready: true },
        {
          op: 'record',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsWith({ uptimeMs: 50000, samples: 100 }),
        },
        { op: 'record', command: 'clawcopter.estimator', payload: estimatorWith({ samples: 900 }) },
        { op: 'advanceTime', ms: 100 },
        {
          op: 'record',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsWith({ uptimeMs: 3200, samples: 2 }),
        },
        { op: 'getPayload', command: 'clawcopter.estimator' },
        { op: 'freshness', command: 'clawcopter.diagnostics' },
        { op: 'getPayload', command: 'clawcopter.diagnostics' },
        { op: 'freshness', command: 'clawcopter.estimator' },
      ],
    },
    {
      name: 'samples-regression-without-reboot-is-rejected',
      initialNowMs: 100000,
      steps: [
        { op: 'setLinkReady', ready: true },
        {
          op: 'record',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsWith({ uptimeMs: 50000, samples: 100 }),
        },
        { op: 'advanceTime', ms: 10 },
        {
          op: 'record',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsWith({ uptimeMs: 50100, samples: 99 }),
        },
        { op: 'lastError', command: 'clawcopter.diagnostics' },
        { op: 'getPayload', command: 'clawcopter.diagnostics' },
        { op: 'freshness', command: 'clawcopter.diagnostics' },
      ],
    },
    {
      name: 'different-device-id-is-a-different-record-not-reboot',
      initialNowMs: 100000,
      steps: [
        { op: 'setLinkReady', ready: true },
        {
          op: 'record',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsWith({ uptimeMs: 50000, samples: 100, deviceId: 'drone-a' }),
        },
        { op: 'advanceTime', ms: 10 },
        {
          op: 'record',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsWith({ uptimeMs: 1000, samples: 1, deviceId: 'drone-b' }),
        },
        { op: 'freshness', command: 'clawcopter.diagnostics' },
        { op: 'getPayload', command: 'clawcopter.diagnostics' },
      ],
    },
    {
      name: 'failed-completion-keeps-retained-snapshot-and-freezes-on-link-loss',
      initialNowMs: 100000,
      steps: [
        { op: 'setLinkReady', ready: true },
        { op: 'record', command: 'device.status', payload: statusWith({ uptimeSeconds: 100 }) },
        { op: 'advanceTime', ms: 10 },
        { op: 'recordError', command: 'device.status', code: 'REQUEST_TIMEOUT' },
        { op: 'lastError', command: 'device.status' },
        { op: 'getPayload', command: 'device.status' },
        { op: 'freshness', command: 'device.status' },
        { op: 'setLinkReady', ready: false },
        { op: 'freshness', command: 'device.status' },
        { op: 'setLinkReady', ready: true },
        { op: 'freshness', command: 'device.status' },
      ],
    },
    {
      name: 'frozen-samples-counter-is-accepted-but-freshness-is-receipt-age',
      initialNowMs: 100000,
      steps: [
        { op: 'setLinkReady', ready: true },
        {
          op: 'record',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsWith({ uptimeMs: 50000, samples: 100 }),
        },
        { op: 'advanceTime', ms: 1000 },
        {
          op: 'record',
          command: 'clawcopter.diagnostics',
          payload: diagnosticsWith({ uptimeMs: 51000, samples: 100 }),
        },
        { op: 'freshness', command: 'clawcopter.diagnostics' },
        { op: 'getPayload', command: 'clawcopter.diagnostics' },
      ],
    },
    {
      name: 'unknown-command-and-unsupported-schema-do-not-create-snapshots',
      initialNowMs: 100000,
      steps: [
        { op: 'setLinkReady', ready: true },
        { op: 'record', command: 'clawcopter.arm', payload: fixtures.estimator },
        { op: 'lastError', command: 'clawcopter.arm' },
        { op: 'freshness', command: 'clawcopter.arm' },
        { op: 'record', command: 'clawcopter.estimator', payload: estimatorV2 },
        { op: 'lastError', command: 'clawcopter.estimator' },
        { op: 'getPayload', command: 'clawcopter.estimator' },
        { op: 'freshness', command: 'clawcopter.estimator' },
      ],
    },
  ];
}

function executeCase(definition) {
  let now = definition.initialNowMs === undefined ? 0 : definition.initialNowMs;
  const store = createTelemetryStore({ now: () => now });
  const steps = [];
  for (const original of definition.steps) {
    const step = clone(original);
    delete step.expected;
    switch (step.op) {
      case 'setLinkReady':
        store.setLinkReady(step.ready);
        break;
      case 'advanceTime':
        now += step.ms;
        break;
      case 'record':
        step.expected = { ok: store.record(step.command, step.payload) };
        break;
      case 'recordError':
        store.recordError(step.command, step.code);
        break;
      case 'freshness':
        step.expected = store.freshness(step.command);
        break;
      case 'getPayload':
        step.expected = store.getPayload(step.command);
        break;
      case 'lastError':
        step.expected = store.lastError(step.command);
        break;
      case 'validatePayload':
        step.expected = validate(step.command, step.payload);
        break;
      case 'parsePayloadJSON':
        step.expected = parseJson(step.command, step.payloadJSON);
        break;
      default:
        throw new Error(`unknown parity op ${step.op}`);
    }
    steps.push(step);
  }
  return {
    name: definition.name,
    initialNowMs: definition.initialNowMs === undefined ? 0 : definition.initialNowMs,
    steps,
  };
}

function buildCorpus() {
  return {
    schema: CORPUS_SCHEMA,
    version: CORPUS_VERSION,
    reference: 'plugin/src/live-telemetry.cjs + plugin/src/validation.cjs',
    clock: 'caller-supplied monotonic milliseconds; synthetic values only',
    note: 'Frozen golden telemetry outputs for malformed input, frozen counters, reconnect and reboot. All values are synthetic test data.',
    cases: caseDefinitions().map(executeCase),
  };
}

function stableStringify(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function checkCorpus() {
  if (!fs.existsSync(CORPUS_PATH)) {
    throw new Error(`missing corpus ${CORPUS_PATH}; run --write`);
  }
  const frozen = JSON.parse(fs.readFileSync(CORPUS_PATH, 'utf8'));
  if (frozen.schema !== CORPUS_SCHEMA || frozen.version !== CORPUS_VERSION) {
    throw new Error('unexpected corpus schema or version');
  }
  const actual = {
    ...frozen,
    cases: frozen.cases.map(executeCase),
  };
  if (stableStringify(actual) !== stableStringify(frozen)) {
    throw new Error(
      'JS baseline no longer matches frozen parity corpus; inspect changes before regenerating',
    );
  }
  return frozen.cases.length;
}

function main() {
  const mode = process.argv[2];
  if (mode === '--write') {
    const corpus = buildCorpus();
    fs.mkdirSync(path.dirname(CORPUS_PATH), { recursive: true });
    fs.writeFileSync(CORPUS_PATH, stableStringify(corpus));
    console.log(`wrote ${path.relative(process.cwd(), CORPUS_PATH)} (${corpus.cases.length} cases)`);
    return;
  }
  if (mode === '--check') {
    const count = checkCorpus();
    console.log(`OK: ${count} frozen v1 parity cases match JS baseline`);
    return;
  }
  console.error('usage: node mission/scripts/parity.cjs --write|--check');
  process.exit(2);
}

main();
