'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const pluginModule = require('../index.cjs');
const fixtures = require('./fixtures.cjs');

function defaultPayload(command) {
  switch (command) {
    case 'device.info': return fixtures.deviceInfo;
    case 'device.status': return fixtures.deviceStatus;
    case 'wifi.status': return fixtures.wifiStatus;
    case 'clawcopter.diagnostics': return fixtures.diagnostics;
    case 'clawcopter.estimator': return fixtures.estimator;
    default: return fixtures.deviceStatus;
  }
}

function createRuntime({ responses = {} } = {}) {
  const calls = [];
  const listCalls = [];
  return {
    calls,
    listCalls,
    nodes: {
      async list(params) {
        listCalls.push(params);
        return { nodes: [{ nodeId: 'fallback-node', connected: true, commands: ['device.status'] }] };
      },
      async invoke({ nodeId, command, params, timeoutMs, signal }) {
        calls.push({ nodeId, command, params, timeoutMs, hasSignal: Boolean(signal) });
        const payload = responses[command] === undefined ? defaultPayload(command) : responses[command];
        return {
          ok: true,
          nodeId,
          command,
          payload,
          payloadJSON: JSON.stringify(payload),
        };
      },
    },
  };
}

function registerAdapter(pluginConfig, runtime) {
  const captured = { tools: [], methods: [], descriptors: [], services: [] };
  const plugin = pluginModule.createPlugin({ timeoutMs: pluginConfig.timeoutMs || undefined });
  plugin.register({
    registrationMode: 'discovery',
    pluginConfig,
    runtime,
    registerTool(tool) {
      captured.tools.push(tool);
    },
    registerGatewayMethod(name, handler, options) {
      captured.methods.push({ name, handler, options });
    },
    session: {
      controls: {
        registerControlUiDescriptor(descriptor) {
          captured.descriptors.push(descriptor);
        },
      },
    },
    registerService(service) {
      captured.services.push(service);
    },
  });
  return captured;
}

function stopServices(captured) {
  for (const service of captured.services) service.stop();
}

const tempDirs = [];

function writeWorker(script) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clawcopter-worker-'));
  tempDirs.push(dir);
  const file = path.join(dir, 'worker.cjs');
  fs.writeFileSync(file, `#!${process.execPath}\n${script}\n`, 'utf8');
  fs.chmodSync(file, 0o755);
  return file;
}

test.after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

const STATEFUL_WORKER = `
'use strict';
const readline = require('node:readline');
const state = { linkReady: false, snapshots: new Map(), lastErrors: new Map() };
function samplesOf(command, payload) {
  if (command === 'clawcopter.estimator') return payload.samples;
  if (command === 'clawcopter.diagnostics' && payload.simulation) return payload.simulation.samples;
  return undefined;
}
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  let req;
  try { req = JSON.parse(line); } catch { process.stdout.write(JSON.stringify({ v: 1, id: null, ok: false, error: { code: 'MALFORMED_REQUEST', message: 'bad json' } }) + '\\n'); return; }
  const send = (result) => process.stdout.write(JSON.stringify({ v: 1, id: req.id, ok: true, result }) + '\\n');
  const p = req.params || {};
  if (req.op === 'setLinkReady') {
    if (!p.ready && state.linkReady) {
      for (const snapshot of state.snapshots.values()) {
        snapshot.invalidated = true;
        if (snapshot.sampleAdvanced !== undefined) snapshot.simulationInvalidated = true;
      }
    }
    state.linkReady = p.ready === true;
    send({ linkReady: state.linkReady });
  } else if (req.op === 'record') {
    const samples = samplesOf(p.command, p.payload);
    const prior = state.snapshots.get(p.command);
    let sampleAdvanced;
    let simulationInvalidated = false;
    if (samples !== undefined) {
      if (prior && prior.samples === samples && prior.sampleAdvanced !== undefined) {
        sampleAdvanced = prior.sampleAdvanced;
        simulationInvalidated = prior.simulationInvalidated === true;
      } else {
        sampleAdvanced = req.nowMs;
      }
    }
    state.snapshots.set(p.command, {
      payload: p.payload,
      received: req.nowMs,
      samples,
      sampleAdvanced,
      simulationInvalidated,
      invalidated: false,
    });
    state.lastErrors.delete(p.command);
    send({ accepted: true, lastError: null });
  } else if (req.op === 'recordError') {
    state.lastErrors.set(p.command, p.code || 'ERROR');
    send({ lastError: state.lastErrors.get(p.command) });
  } else if (req.op === 'getPayload') {
    const snapshot = state.snapshots.get(p.command);
    send({ payload: snapshot ? snapshot.payload : null });
  } else if (req.op === 'lastError') {
    send({ lastError: state.lastErrors.get(p.command) || null });
  } else if (req.op === 'validatePayload') {
    send({ valid: true, error: null });
  } else if (req.op === 'freshness' || req.op === 'simulationFreshness') {
    const snapshot = state.snapshots.get(p.command);
    if (!snapshot) { send({ state: 'unknown', ageMs: null, rebootDetected: false }); return; }
    const linkReady = p.linkIsReady === undefined ? state.linkReady : p.linkIsReady;
    if (req.op === 'simulationFreshness') {
      if (snapshot.sampleAdvanced === undefined) { send({ state: 'unknown', ageMs: null, rebootDetected: false }); return; }
      const ageMs = Math.max(0, req.nowMs - snapshot.sampleAdvanced);
      const fresh = linkReady && snapshot.simulationInvalidated !== true && ageMs <= 2000;
      send({ state: fresh ? 'fresh' : 'stale', ageMs, sampleAdvancedMonotonicMs: snapshot.sampleAdvanced, samples: snapshot.samples, rebootDetected: false });
      return;
    }
    const ageMs = Math.max(0, req.nowMs - snapshot.received);
    const fresh = linkReady && snapshot.invalidated !== true && ageMs <= 2000;
    send({ state: fresh ? 'fresh' : 'stale', ageMs, receivedMonotonicMs: snapshot.received, rebootDetected: false });
  } else if (req.op === 'shutdown') {
    send({ shuttingDown: true });
    process.exit(0);
  } else {
    process.stdout.write(JSON.stringify({ v: 1, id: req.id, ok: false, error: { code: 'INVALID_REQUEST', message: 'unsupported op' } }) + '\\n');
  }
});
`;

test('opt-in TypeScript adapter preserves explicit node binding, read-only allowlist and gateway permissions', async () => {
  const workerPath = writeWorker(STATEFUL_WORKER);
  const runtime = createRuntime();
  const captured = registerAdapter(
    { deviceId: '  clawcopter-01  ', adapter: 'typescript', workerPath, workerTimeoutMs: 1000 },
    runtime,
  );
  try {
    assert.equal(captured.tools.length, 1);
    assert.equal(captured.tools[0].name, 'clawcopter');
    assert.deepEqual(captured.tools[0].parameters.properties.action.enum, [
      'info', 'status', 'wifi', 'diagnostics', 'estimator',
    ]);
    assert.equal(captured.tools[0].parameters.additionalProperties, false);
    assert.equal(captured.methods.length, 2);
    assert.equal(captured.methods[0].name, 'clawcopter.telemetry');
    assert.deepEqual(captured.methods[0].options, { scope: 'operator.read', profileAccess: 'required' });
    assert.equal(captured.methods[1].name, 'clawcopter.inspection');
    assert.deepEqual(captured.methods[1].options, { scope: 'operator.read', profileAccess: 'required' });
    assert.deepEqual(captured.descriptors[0], {
      surface: 'widget',
      id: 'clawcopter-telemetry',
      label: 'ClawCopter telemetry',
      requiredScopes: ['operator.read'],
    });
    assert.equal(captured.services[0].id, 'clawcopter-telemetry-poller');

    const rejected = await captured.tools[0].execute('1', { action: 'takeoff' });
    assert.equal(rejected.isError, true);
    assert.equal(rejected.details.error.code, 'UNSUPPORTED_ACTION');
    assert.equal(runtime.calls.length, 0);

    const result = await captured.tools[0].execute('2', { action: 'status' });
    assert.equal(result.isError, false);
    assert.equal(result.details.ok, true);
    assert.deepEqual(result.details.data, fixtures.deviceStatus);
    assert.deepEqual(runtime.calls, [{
      nodeId: 'clawcopter-01',
      command: 'device.status',
      params: {},
      timeoutMs: 3000,
      hasSignal: true,
    }]);
    assert.equal(runtime.listCalls.length, 0, 'must not discover or fall back to another node');

    let responded;
    await captured.methods[0].handler({
      params: {},
      respond(ok, payload, error) {
        responded = { ok, payload, error };
      },
    });
    assert.equal(responded.ok, true);
    assert.equal(responded.error, undefined);
    assert.equal(responded.payload.online, true);
    assert.equal(responded.payload.wifi.ip, '[redacted]');
    assert.equal(responded.payload.freshness.status.state, 'fresh');
    assert.equal(responded.payload.simulationFreshness.estimator.state, 'fresh');
    assert.equal(runtime.calls.length, 6, 'one tool invoke plus one invoke per polled command');
    assert.equal(runtime.listCalls.length, 0);
    assert.equal(runtime.calls.filter((call) => call.command === 'device.status').length, 2);
    for (const command of ['device.info', 'wifi.status', 'clawcopter.estimator', 'clawcopter.diagnostics']) {
      assert.equal(runtime.calls.filter((call) => call.command === command).length, 1, command);
    }
  } finally {
    stopServices(captured);
  }
});

test('worker absence fails visibly before any node invoke', async () => {
  const missing = path.join(os.tmpdir(), `clawcopter-missing-worker-${process.pid}-${Date.now()}`);
  const runtime = createRuntime();
  const captured = registerAdapter(
    { deviceId: 'clawcopter-01', adapter: 'typescript', workerPath: missing },
    runtime,
  );
  try {
    const result = await captured.tools[0].execute('1', { action: 'status' });
    assert.equal(result.isError, true);
    assert.equal(result.details.error.code, 'WORKER_UNAVAILABLE');
    assert.equal(runtime.calls.length, 0, 'worker absence must not invoke the node');
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(runtime.calls.length, 0);
  } finally {
    stopServices(captured);
  }
});

test('opt-in TypeScript adapter delivers the read-only inspection method without node or worker calls', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clawcopter-delivery-'));
  tempDirs.push(dir);
  const manifestSha = 'a'.repeat(64);
  const runId = 'insp-ts-captured-standalone-0001';
  const { canonicalOrderedObservationDigest } = require('../src/inspection-delivery.cjs');
  const observationClass = 'synthetic-development';
  const routeDigest = 'b'.repeat(64);
  const items = ['before', 'after'].map((role, index) => {
    const bytes = Buffer.from(role);
    const sha256 = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
    return {
      id: 'obs-' + role, order: index + 1, role, sha256, source: observationClass,
      resource: { kind: 'data-uri', mediaType: 'image/png', data: bytes.toString('base64'), sha256 },
    };
  });
  const observationsSha256 = canonicalOrderedObservationDigest({
    inspectionId: runId, observationClass, before: items[0], after: items[1],
  });
  const finding = { status: 'finding', summary: 'Synthetic pixels changed.', inferenceProvider: 'synthetic', observationClass };
  const now = Date.now();
  const issuedAt = new Date(now - 1000).toISOString();
  const completedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + 60000).toISOString();
  const record = {
    schema: 'clawcopter.inspection.v1',
    runId,
    evidenceScope: 'openshell-enforced-synthetic',
    evidenceKind: 'captured',
    photographicRecognition: false,
    kitchenDecision: 'rejected',
    openshell: {
      denied: true,
      errno: 13,
      hashUnchanged: true,
      fallback: false,
      manifestSha256Before: manifestSha,
      manifestSha256After: manifestSha,
    },
    finding, observationClass, issuedAt, expiresAt, completedAt,
    executionMode: 'openshell-captured',
    authorization: { status: 'approved', oneUse: true, approvedAt: issuedAt, expiresAt, routeDigest },
    approvedRoute: { label: 'Christmas tree', digest: routeDigest },
    observations: { ordered: true, class: observationClass, items },
    approvedObservationsSha256: observationsSha256,
  };
  const envelope = {
    schema: 'clawcopter.inspection-verification.v1',
    ok: true, routeDigest, observationsSha256, finding, verifiedAt: completedAt,
    runId,
    evidenceKind: 'captured',
    executionMode: 'openshell-captured',
    manifestSha256: manifestSha,
    denialErrno: 13,
    inspector: 'standalone-openshell-workload',
    dedicatedOpenClaw: false,
    photographicRecognition: false,
    verifier: 'docs/openshell-proof/flyby_verify.py',
  };
  fs.writeFileSync(path.join(dir, 'inspection-widget.json'), JSON.stringify(record), 'utf8');
  fs.writeFileSync(path.join(dir, 'inspection-verification.json'), JSON.stringify(envelope), 'utf8');
  const missingWorker = path.join(os.tmpdir(), `clawcopter-missing-worker-${process.pid}-inspection`);
  const runtime = createRuntime();
  const captured = registerAdapter(
    { deviceId: 'clawcopter-01', adapter: 'typescript', workerPath: missingWorker, inspectionDeliveryDir: dir },
    runtime,
  );
  try {
    const inspection = captured.methods.find((method) => method.name === 'clawcopter.inspection');
    assert.ok(inspection, 'clawcopter.inspection must be registered');
    assert.deepEqual(inspection.options, { scope: 'operator.read', profileAccess: 'required' });
    let responded;
    await inspection.handler({
      params: {},
      respond(ok, payload, error) {
        responded = { ok, payload, error };
      },
    });
    assert.equal(responded.ok, true, JSON.stringify(responded.error));
    assert.equal(responded.payload.available, true);
    assert.equal(responded.payload.simulated, false);
    assert.equal(responded.payload.record.runId, runId);
    assert.equal(runtime.calls.length, 0);
    assert.equal(runtime.listCalls.length, 0);

    let rejected;
    await inspection.handler({
      params: { path: dir },
      respond(ok, payload, error) {
        rejected = { ok, payload, error };
      },
    });
    assert.equal(rejected.ok, false);
    assert.equal(rejected.error.code, 'INVALID_REQUEST');
    assert.equal(runtime.calls.length, 0);
  } finally {
    stopServices(captured);
  }
});

test('worker crash fails visibly after one node invoke and never retries', async () => {
  const workerPath = writeWorker('process.stdin.once("data", () => process.exit(7));');
  const runtime = createRuntime();
  const captured = registerAdapter(
    { deviceId: 'clawcopter-01', adapter: 'typescript', workerPath, workerTimeoutMs: 1000 },
    runtime,
  );
  try {
    const result = await captured.tools[0].execute('1', { action: 'status' });
    assert.equal(result.isError, true);
    assert.equal(result.details.error.code, 'WORKER_CRASHED');
    assert.match(result.details.error.message, /exited|closed|failed/);
    assert.equal(runtime.calls.length, 1);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(runtime.calls.length, 1, 'worker crash must not retry or duplicate the node invoke');
  } finally {
    stopServices(captured);
  }
});

test('worker timeout abandons the worker with a bounded deadline and no duplicate invoke', async () => {
  const workerPath = writeWorker('process.stdin.resume(); setInterval(() => {}, 1000);');
  const runtime = createRuntime();
  const captured = registerAdapter(
    { deviceId: 'clawcopter-01', adapter: 'typescript', workerPath, workerTimeoutMs: 40 },
    runtime,
  );
  try {
    const startedAt = Date.now();
    const result = await captured.tools[0].execute('1', { action: 'status' });
    const elapsedMs = Date.now() - startedAt;
    assert.equal(result.isError, true);
    assert.equal(result.details.error.code, 'WORKER_TIMEOUT');
    assert.ok(elapsedMs >= 30 && elapsedMs < 1000, `expected bounded wait, got ${elapsedMs}ms`);
    assert.equal(runtime.calls.length, 1);
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(runtime.calls.length, 1, 'worker timeout must not retry or duplicate the node invoke');
  } finally {
    stopServices(captured);
  }
});

test('worker version mismatch and rejected protocol fail visibly without a duplicate invoke', async () => {
  const cases = [
    {
      name: 'response envelope v2',
      script: `
        process.stdin.once('data', (chunk) => {
          const req = JSON.parse(chunk.toString().split('\\n')[0]);
          process.stdout.write(JSON.stringify({ v: 2, id: req.id, ok: true, result: {} }) + '\\n');
        });
      `,
    },
    {
      name: 'worker rejects protocol version',
      script: `
        process.stdin.once('data', (chunk) => {
          const req = JSON.parse(chunk.toString().split('\\n')[0]);
          process.stdout.write(JSON.stringify({ v: 1, id: req.id, ok: false, error: { code: 'UNSUPPORTED_PROTOCOL', message: 'only v1 is supported' } }) + '\\n');
        });
      `,
    },
  ];
  for (const entry of cases) {
    const workerPath = writeWorker(entry.script);
    const runtime = createRuntime();
    const captured = registerAdapter(
      { deviceId: 'clawcopter-01', adapter: 'typescript', workerPath, workerTimeoutMs: 500 },
      runtime,
    );
    try {
      const result = await captured.tools[0].execute('1', { action: 'status' });
      assert.equal(result.isError, true, entry.name);
      assert.equal(result.details.error.code, 'WORKER_VERSION_MISMATCH', entry.name);
      assert.equal(runtime.calls.length, 1, entry.name);
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.equal(runtime.calls.length, 1, `${entry.name}: must not retry or duplicate invoke`);
    } finally {
      stopServices(captured);
    }
  }
});

test('rollback keeps the JavaScript bridge default and does not load or require the worker', async () => {
  const missing = path.join(os.tmpdir(), `clawcopter-missing-worker-${process.pid}-rollback`);
  for (const pluginConfig of [
    { deviceId: 'clawcopter-01', workerPath: missing },
    { deviceId: 'clawcopter-01', adapter: 'javascript', workerPath: missing },
  ]) {
    const runtime = createRuntime();
    const captured = registerAdapter(pluginConfig, runtime);
    try {
      const result = await captured.tools[0].execute('1', { action: 'status' });
      assert.equal(result.isError, false);
      assert.equal(result.details.ok, true);
      assert.equal(result.details.data.schema, undefined);
      assert.equal(runtime.calls.length, 1);
      assert.equal(runtime.calls[0].nodeId, 'clawcopter-01');
    } finally {
      stopServices(captured);
    }
  }

  assert.throws(
    () => registerAdapter({ deviceId: 'clawcopter-01', adapter: 'rust' }, createRuntime()),
    /unsupported clawcopter\.adapter/,
  );
});

test('opt-in adapter fails visibly for missing deviceId without invoking nodes or worker', async () => {
  const runtime = createRuntime();
  const captured = registerAdapter({ adapter: 'typescript' }, runtime);
  try {
    const result = await captured.tools[0].execute('1', { action: 'status' });
    assert.equal(result.isError, true);
    assert.equal(result.details.error.code, 'CONFIGURATION_REQUIRED');
    assert.equal(runtime.calls.length, 0);
  } finally {
    stopServices(captured);
  }
});

const realWorkerCandidates = [
  process.env.CLAWCOPTER_TELEMETRY_WORKER,
  path.resolve(__dirname, '..', '..', 'mission', 'target', 'debug', 'telemetry-worker'),
  path.resolve(__dirname, '..', '..', 'mission', 'target', 'release', 'telemetry-worker'),
].filter(Boolean);
const realWorker = realWorkerCandidates.find((candidate) => fs.existsSync(candidate));

test(
  'opt-in adapter works with the real Rust telemetry-worker when built',
  { skip: realWorker ? false : 'telemetry-worker binary not built in this tree' },
  async () => {
    const runtime = createRuntime();
    const captured = registerAdapter(
      { deviceId: 'clawcopter-01', adapter: 'typescript', workerPath: realWorker, workerTimeoutMs: 1000 },
      runtime,
    );
    try {
      const toolResult = await captured.tools[0].execute('1', { action: 'estimator' });
      assert.equal(toolResult.isError, false);
      assert.deepEqual(toolResult.details.data, fixtures.estimator);
      let responded;
      await captured.methods[0].handler({
        params: {},
        respond(ok, payload, error) {
          responded = { ok, payload, error };
        },
      });
      assert.equal(responded.ok, true, JSON.stringify(responded.error));
      assert.equal(responded.payload.online, true);
      assert.equal(responded.payload.freshness.status.state, 'fresh');
      assert.equal(responded.payload.freshness.estimator.state, 'fresh');
      assert.equal(responded.payload.simulationFreshness.estimator.state, 'fresh');
      assert.equal(runtime.calls.length, 6);
      assert.equal(runtime.listCalls.length, 0);
    } finally {
      stopServices(captured);
    }
  },
);
