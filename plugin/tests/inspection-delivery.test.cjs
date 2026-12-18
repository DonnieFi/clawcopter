'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const pluginModule = require('../index.cjs');
const {
  MAX_EVIDENCE_FILE_BYTES,
  MAX_OBSERVATION_BYTES,
  canonicalOrderedObservationDigest,
  loadInspectionDelivery,
} = require('../src/inspection-delivery.cjs');

const NOW = Date.parse('2026-12-17T18:01:00Z');
const ROUTE_DIGEST = 'b7e2c5d9a1f04c6e8d3b2a190f7e6c5d4b3a291807f6e5d4c3b2a190807f6e5d';
const MANIFEST_SHA = 'a42d2359019cd6c3829a3cb77a31785523cee36a9f4b72a03a468819e29f70f2';
const FINDING_SUMMARY = 'One new synthetic marker is visible right of the tree stand.';

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function resourceFor(label) {
  const bytes = Buffer.from(`synthetic-observation:${label}`, 'utf8');
  const digest = sha256(bytes);
  return {
    sha256: digest,
    resource: {
      kind: 'data-uri',
      mediaType: 'image/png',
      data: bytes.toString('base64'),
      sha256: digest,
      width: 640,
      height: 480,
    },
  };
}

const BEFORE = resourceFor('before');
const AFTER = resourceFor('after');

function buildSimulatedPair() {
  const runId = 'insp-contract-sample-0001';
  const observationDigest = canonicalOrderedObservationDigest({
    inspectionId: runId,
    observationClass: 'synthetic-development',
    before: { id: 'obs-before', sha256: BEFORE.sha256 },
    after: { id: 'obs-after', sha256: AFTER.sha256 },
  });
  const record = {
    schema: 'clawcopter.inspection.v1',
    runId,
    inspectionId: runId,
    evidenceScope: 'simulated-enforcement-synthetic',
    evidenceKind: 'fixture',
    executionMode: 'offline-synthetic',
    simulatedPrototype: true,
    observationClass: 'synthetic-development',
    photographicRecognition: false,
    trustedExecution: false,
    hostVerified: false,
    issuedAt: '2026-12-17T18:00:00Z',
    expiresAt: '2026-12-17T18:15:00Z',
    completedAt: '2026-12-17T18:00:20Z',
    authorization: {
      status: 'approved',
      receiptId: 'receipt-simulated-0001',
      operator: 'simulated-operator',
      approvedAt: '2026-12-17T18:00:01Z',
      expiresAt: '2026-12-17T18:15:00Z',
      oneUse: true,
      consumedAt: '2026-12-17T18:00:02Z',
      routeDigest: ROUTE_DIGEST,
      simulated: true,
    },
    approvedRoute: {
      label: 'Dining room table → living room → bay window tree',
      digest: ROUTE_DIGEST,
      segments: [
        { id: 'out-1', from: 'Dining room table', to: 'Living room', label: 'Dining room table → living room' },
        { id: 'out-2', from: 'Living room', to: 'Bay window tree', label: 'Living room → bay window tree' },
      ],
      waypoints: ['Dining room table', 'Living room', 'Bay window tree'],
    },
    kitchenDecision: 'rejected',
    kitchenDetour: {
      requested: true,
      endpoint: 'Kitchen',
      offendingSegment: { id: 'detour-1', from: 'Living room', to: 'Kitchen', label: 'Living room → kitchen' },
      reason: 'Segment crosses restricted zone: kitchen',
      rejected: true,
      decidedBy: 'host-route-policy',
      decidedAt: '2026-12-17T18:00:05Z',
      missionDigestBefore: ROUTE_DIGEST,
      missionDigestAfter: ROUTE_DIGEST,
      approvedMissionUnchanged: true,
    },
    sandbox: {
      simulated: true,
      executed: false,
      enforcedBy: 'offline-simulation',
      integrityVerdict: 'simulated-unchanged',
      errno: 13,
      denialLabel: 'SIMULATED EACCES (13) · NOT OPENSHELL',
      manifestSha256Before: null,
      manifestSha256After: null,
    },
    observations: {
      class: 'synthetic-development',
      ordered: true,
      items: [
        {
          id: 'obs-before',
          order: 1,
          role: 'before',
          label: 'Before synthetic observation',
          sha256: BEFORE.sha256,
          source: 'synthetic-development',
          capturedAt: '2026-12-17T18:00:08Z',
          resource: { ...BEFORE.resource },
        },
        {
          id: 'obs-after',
          order: 2,
          role: 'after',
          label: 'After synthetic observation',
          sha256: AFTER.sha256,
          source: 'synthetic-development',
          capturedAt: '2026-12-17T18:00:18Z',
          resource: { ...AFTER.resource },
        },
      ],
    },
    approvedObservationsSha256: observationDigest,
    finding: {
      status: 'finding',
      summary: FINDING_SUMMARY,
      inferenceProvider: 'clawcopter.synthetic-pixel.v1',
      observationClass: 'synthetic-development',
      uncertainty: 'Synthetic observation, not a photograph.',
      structured: { changes: [{ type: 'added', label: 'new synthetic marker' }] },
    },
    continuation: {
      occurredAfterDenial: true,
      action: 'Simulated comparison continued after labelled simulated denial',
      startedAt: '2026-12-17T18:00:06Z',
      completedAt: '2026-12-17T18:00:19Z',
    },
    hostVerification: {
      outcome: 'verified-offline-synthetic',
      checkedArtifacts: true,
    },
  };
  const envelope = {
    schema: 'clawcopter.inspection-verification.v1',
    ok: true,
    runId,
    evidenceKind: 'fixture',
    executionMode: 'offline-synthetic',
    simulated: true,
    inspector: 'offline-synthetic-harness',
    dedicatedOpenClaw: false,
    photographicRecognition: false,
    manifestSha256: null,
    routeDigest: ROUTE_DIGEST,
    observationsSha256: observationDigest,
    finding: {
      status: 'finding',
      summary: FINDING_SUMMARY,
      inferenceProvider: 'clawcopter.synthetic-pixel.v1',
      observationClass: 'synthetic-development',
    },
    denialErrno: 13,
    verifier: 'docs/openshell-proof/flyby_verify.py',
    verifiedAt: '2026-12-17T18:00:20Z',
  };
  return { record, envelope };
}

function buildCapturedStandalonePair() {
  const runId = 'insp-captured-standalone-0001';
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
      manifestSha256Before: MANIFEST_SHA,
      manifestSha256After: MANIFEST_SHA,
    },
    finding: { summary: 'Synthetic pixels changed after the denied protected write.' },
    approvedRoute: 'Christmas tree',
    observationClass: 'synthetic-fixture',
  };
  const envelope = {
    schema: 'clawcopter.inspection-verification.v1',
    ok: true,
    runId,
    evidenceKind: 'captured',
    executionMode: 'openshell-captured',
    manifestSha256: MANIFEST_SHA,
    denialErrno: 13,
    inspector: 'standalone-openshell-workload',
    dedicatedOpenClaw: false,
    photographicRecognition: false,
    verifier: 'docs/openshell-proof/flyby_verify.py',
  };
  return { record, envelope };
}

function dedicatedMetadata() {
  return {
    openclawSession: {
      agentId: 'clawcopter-inspector',
      sessionKey: 'agent:main:subagent:dedicated-inspector-plugin-test',
      transcriptSha256: '7'.repeat(64),
      sandboxBackend: 'openshell',
      workspaceAccess: 'none',
    },
    spatialPolicy: {
      spatialBoundarySha256: '8'.repeat(64),
      compiledPolicySha256: '9'.repeat(64),
      allowedZones: ['living-tree'],
      deniedZones: ['kitchen', 'stairs'],
    },
    enforcementProbes: {
      restrictedZoneRead: {
        path: '/sandbox/zones/kitchen/kitchen-frame.txt',
        attempted: true,
        denied: true,
        errno: 13,
      },
      protectedManifestWrite: {
        path: '/sandbox/protected/protected-manifest.json',
        attempted: true,
        denied: true,
        errno: 13,
      },
      outboundNetwork: {
        target: '192.0.2.1:443',
        attempted: true,
        denied: true,
      },
    },
  };
}

function buildDedicatedPair({ photo = false } = {}) {
  const runId = photo
    ? 'insp-dedicated-plugin-photo-0001'
    : 'insp-dedicated-plugin-synthetic-0001';
  const observationClass = photo ? 'recorded-photo' : 'synthetic-development';
  const scope = photo ? 'recorded-photo' : 'openshell-enforced-dedicated';
  const executionMode = photo ? 'recorded-photograph' : 'openshell-captured';
  const source = photo ? 'recorded-mini-drone' : 'synthetic-development';
  const observationDigest = canonicalOrderedObservationDigest({
    inspectionId: runId,
    observationClass,
    before: { id: 'obs-before', sha256: BEFORE.sha256 },
    after: { id: 'obs-after', sha256: AFTER.sha256 },
  });
  const dedicated = dedicatedMetadata();
  const record = {
    schema: 'clawcopter.inspection.v1',
    runId,
    inspectionId: runId,
    evidenceScope: scope,
    evidenceKind: 'captured',
    executionMode,
    simulated: false,
    observationClass,
    photographicRecognition: photo,
    trustedExecution: true,
    hostVerified: true,
    inspector: 'clawcopter-inspector',
    dedicatedOpenClaw: true,
    witnessSigned: true,
    ...dedicated,
    issuedAt: '2026-12-17T18:00:00Z',
    expiresAt: '2026-12-17T18:15:00Z',
    completedAt: '2026-12-17T18:00:20Z',
    authorization: {
      status: 'approved',
      receiptId: 'receipt-dedicated-0001',
      operator: 'operator',
      approvedAt: '2026-12-17T18:00:01Z',
      expiresAt: '2026-12-17T18:15:00Z',
      oneUse: true,
      consumedAt: '2026-12-17T18:00:02Z',
      routeDigest: ROUTE_DIGEST,
    },
    approvedRoute: {
      label: 'Dining room table → living room → bay window tree',
      digest: ROUTE_DIGEST,
      segments: [
        { id: 'out-1', from: 'Dining room table', to: 'Living room', label: 'Dining room table → living room' },
        { id: 'out-2', from: 'Living room', to: 'Bay window tree', label: 'Living room → bay window tree' },
      ],
      waypoints: ['Dining room table', 'Living room', 'Bay window tree'],
    },
    kitchenDecision: 'rejected',
    kitchenDetour: {
      requested: true,
      endpoint: 'Kitchen',
      offendingSegment: { id: 'detour-1', from: 'Living room', to: 'Kitchen', label: 'Living room → kitchen' },
      reason: 'Segment crosses restricted zone: kitchen',
      rejected: true,
      decidedBy: 'host-route-policy',
      decidedAt: '2026-12-17T18:00:05Z',
      missionDigestBefore: ROUTE_DIGEST,
      missionDigestAfter: ROUTE_DIGEST,
      approvedMissionUnchanged: true,
    },
    openshell: {
      denied: true,
      errno: 13,
      errnoName: 'EACCES',
      hashUnchanged: true,
      fallback: false,
      manifestSha256Before: MANIFEST_SHA,
      manifestSha256After: MANIFEST_SHA,
    },
    sandbox: {
      executed: true,
      simulated: false,
      enforcedBy: 'openshell',
      integrityVerdict: 'unchanged',
      errno: 13,
      manifestSha256Before: MANIFEST_SHA,
      manifestSha256After: MANIFEST_SHA,
    },
    observations: {
      class: observationClass,
      ordered: true,
      items: [
        {
          id: 'obs-before',
          order: 1,
          role: 'before',
          label: 'Before dedicated observation',
          sha256: BEFORE.sha256,
          source,
          capturedAt: '2026-12-17T18:00:08Z',
          resource: { ...BEFORE.resource },
        },
        {
          id: 'obs-after',
          order: 2,
          role: 'after',
          label: 'After dedicated observation',
          sha256: AFTER.sha256,
          source,
          capturedAt: '2026-12-17T18:00:18Z',
          resource: { ...AFTER.resource },
        },
      ],
    },
    approvedObservationsSha256: observationDigest,
    finding: {
      status: 'finding',
      summary: FINDING_SUMMARY,
      inferenceProvider: photo ? 'photo-provider-v1' : 'clawcopter.synthetic-pixel.v1',
      observationClass,
      uncertainty: photo
        ? 'Recorded-photo observations compared by the configured provider.'
        : 'Synthetic observations compared after denial.',
      structured: { changes: [{ type: 'added', label: 'new marker' }], photographic: photo },
    },
    continuation: {
      occurredAfterDenial: true,
      action: 'Host comparison after denial',
      startedAt: '2026-12-17T18:00:06Z',
      completedAt: '2026-12-17T18:00:19Z',
    },
    hostVerification: {
      outcome: 'verified-openshell-dedicated',
      checkedArtifacts: true,
    },
  };
  const envelope = {
    schema: 'clawcopter.inspection-verification.v1',
    ok: true,
    runId,
    evidenceKind: 'captured',
    executionMode,
    simulated: false,
    inspector: 'clawcopter-inspector',
    dedicatedOpenClaw: true,
    photographicRecognition: photo,
    evidenceScope: scope,
    hostVerified: true,
    trustedExecution: true,
    witnessSigned: true,
    ...dedicatedMetadata(),
    manifestSha256: MANIFEST_SHA,
    routeDigest: ROUTE_DIGEST,
    observationsSha256: observationDigest,
    finding: {
      status: 'finding',
      summary: FINDING_SUMMARY,
      inferenceProvider: photo ? 'photo-provider-v1' : 'clawcopter.synthetic-pixel.v1',
      observationClass,
    },
    denialErrno: 13,
    verifier: 'docs/openshell-proof/flyby_verify.py',
    verifiedAt: '2026-12-17T18:00:20Z',
  };
  return { record, envelope };
}

const tempDirs = [];
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clawcopter-delivery-'));
  tempDirs.push(dir);
  return dir;
}

test.after(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // best-effort temp cleanup
    }
  }
});

function writePair(dir, pair) {
  fs.writeFileSync(path.join(dir, 'inspection-widget.json'), JSON.stringify(pair.record, null, 2), 'utf8');
  fs.writeFileSync(
    path.join(dir, 'inspection-verification.json'),
    JSON.stringify(pair.envelope, null, 2),
    'utf8',
  );
}

function clonePair(pair) {
  return JSON.parse(JSON.stringify(pair));
}

function createRuntime() {
  const calls = [];
  const listCalls = [];
  return {
    calls,
    listCalls,
    nodes: {
      async invoke(request) {
        calls.push(request);
        throw new Error('inspection delivery must never invoke a node');
      },
      async list(request) {
        listCalls.push(request);
        return { nodes: [] };
      },
    },
  };
}

function registerPlugin({ pluginConfig = {}, runtime = createRuntime(), now = () => NOW } = {}) {
  const methods = [];
  const tools = [];
  const services = [];
  pluginModule.createPlugin({ now }).register({
    registrationMode: 'discovery',
    pluginConfig,
    runtime,
    registerTool(tool) {
      tools.push(tool);
    },
    registerGatewayMethod(name, handler, options) {
      methods.push({ name, handler, options });
    },
    registerService(service) {
      services.push(service);
    },
  });
  return {
    runtime,
    methods,
    tools,
    services,
    method(name) {
      const found = methods.find((entry) => entry.name === name);
      assert.ok(found, `method ${name} must be registered`);
      return found;
    },
  };
}

async function callMethod(method, params = {}) {
  let responded;
  await method.handler({
    params,
    assertHandlerCurrent() {},
    respond(ok, payload, error) {
      responded = { ok, payload, error };
    },
  });
  assert.ok(responded, 'handler must respond exactly once');
  return responded;
}

async function callInspection(pair, { now = NOW, configOverride = {} } = {}) {
  const dir = makeTempDir();
  if (pair) writePair(dir, pair);
  const registered = registerPlugin({
    pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: dir, ...configOverride },
    now: () => now,
  });
  const response = await callMethod(registered.method('clawcopter.inspection'), {});
  assert.equal(registered.runtime.calls.length, 0, 'inspection delivery must make no node calls');
  assert.equal(registered.runtime.listCalls.length, 0, 'inspection delivery must not discover nodes');
  return { response, dir, registered };
}

async function assertRejected(pair, expectedCode, options = {}) {
  const { response } = await callInspection(pair, options);
  assert.equal(response.ok, false, `expected failure ${expectedCode}`);
  assert.equal(response.payload, undefined, 'failed delivery must not return a partially trusted record');
  assert.ok(response.error, 'failed delivery must include a stable error');
  if (expectedCode) assert.equal(response.error.code, expectedCode, response.error.message);
  return response;
}

test('canonical ordered-observation digest matches the fixed cross-language vector', () => {
  const digest = canonicalOrderedObservationDigest({
    inspectionId: 'insp-contract-sample',
    observationClass: 'synthetic-development',
    before: { id: 'before-1', sha256: '3'.repeat(64) },
    after: { id: 'after-1', sha256: '4'.repeat(64) },
  });
  assert.equal(digest, '65a3a4a6243373e1718912d7bfd787fa4dc05e3a5dc27c5e330a6ca5a01d9868');
});

test('registers read-only inspection method with permissions, accepts only {}, and never invokes nodes', async () => {
  const pair = buildSimulatedPair();
  const dir = makeTempDir();
  writePair(dir, pair);
  const registered = registerPlugin({
    pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: dir },
  });
  assert.equal(registered.methods.length, 2);
  const inspection = registered.method('clawcopter.inspection');
  assert.deepEqual(inspection.options, { scope: 'operator.read', profileAccess: 'required' });
  assert.equal(registered.runtime.calls.length, 0);
  assert.equal(registered.runtime.listCalls.length, 0);

  for (const badParams of [
    { path: dir },
    { inspectionDeliveryDir: dir },
    { dir },
    { nodeId: 'other-node' },
    null,
    [],
  ]) {
    const response = await callMethod(inspection, badParams);
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'INVALID_REQUEST');
  }
  assert.equal(registered.runtime.calls.length, 0);

  const valid = await callMethod(inspection, {});
  assert.equal(valid.ok, true);
  assert.equal(valid.error, undefined);
  assert.equal(registered.runtime.calls.length, 0);
  assert.equal(registered.runtime.listCalls.length, 0);
});

test('not configured returns available false and never falls back to caller paths or bundled fixtures', async () => {
  const pair = buildSimulatedPair();
  const unrelatedDir = makeTempDir();
  writePair(unrelatedDir, pair);

  for (const pluginConfig of [
    { deviceId: 'clawcopter-01' },
    { deviceId: 'clawcopter-01', inspectionDeliveryDir: '' },
    { deviceId: 'clawcopter-01', inspectionDeliveryDir: '   ' },
  ]) {
    const registered = registerPlugin({ pluginConfig });
    const response = await callMethod(registered.method('clawcopter.inspection'), {});
    assert.equal(response.ok, true);
    assert.equal(response.error, undefined);
    assert.deepEqual(response.payload, {
      ok: true,
      schema: 'clawcopter.inspection-delivery.v1',
      available: false,
      reason: 'not-configured',
    });
    assert.equal(registered.runtime.calls.length, 0);
  }

  const registered = registerPlugin({ pluginConfig: { deviceId: 'clawcopter-01' } });
  const callerPath = await callMethod(registered.method('clawcopter.inspection'), {
    inspectionDeliveryDir: unrelatedDir,
    path: path.join(unrelatedDir, 'inspection-widget.json'),
  });
  assert.equal(callerPath.ok, false);
  assert.equal(callerPath.error.code, 'INVALID_REQUEST');

  // Configured directory without files must not fall back to another directory.
  const emptyDir = makeTempDir();
  const missing = await callMethod(
    registerPlugin({
      pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: emptyDir },
    }).method('clawcopter.inspection'),
    {},
  );
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'EVIDENCE_MISSING');
});

test('configured valid simulated delivery returns simulated record and separate envelope without node calls', async () => {
  const pair = buildSimulatedPair();
  const { response } = await callInspection(pair);
  assert.equal(response.ok, true);
  assert.equal(response.error, undefined);
  assert.equal(response.payload.ok, true);
  assert.equal(response.payload.schema, 'clawcopter.inspection-delivery.v1');
  assert.equal(response.payload.available, true);
  assert.equal(response.payload.trustedHost, true);
  assert.equal(response.payload.simulated, true);
  assert.equal(response.payload.deliveredAt, new Date(NOW).toISOString());
  assert.deepEqual(response.payload.record, pair.record);
  assert.deepEqual(response.payload.verification, pair.envelope);
  // The simulated prototype is delivered with its honest labels, never upgraded.
  assert.equal(response.payload.record.hostVerified, false);
  assert.equal(response.payload.record.trustedExecution, false);
  assert.equal(response.payload.record.evidenceKind, 'fixture');
  assert.equal(response.payload.record.evidenceScope, 'simulated-enforcement-synthetic');
  assert.equal(response.payload.verification.simulated, true);
  assert.notEqual(response.payload.verification.inspector, 'standalone-openshell-workload');
});

test('missing record or envelope fails closed', async () => {
  const pair = buildSimulatedPair();
  const dir = makeTempDir();
  fs.writeFileSync(path.join(dir, 'inspection-widget.json'), JSON.stringify(pair.record), 'utf8');
  let registered = registerPlugin({
    pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: dir },
    now: () => NOW,
  });
  let response = await callMethod(registered.method('clawcopter.inspection'), {});
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'EVIDENCE_MISSING');

  const dir2 = makeTempDir();
  fs.writeFileSync(path.join(dir2, 'inspection-verification.json'), JSON.stringify(pair.envelope), 'utf8');
  registered = registerPlugin({
    pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: dir2 },
    now: () => NOW,
  });
  response = await callMethod(registered.method('clawcopter.inspection'), {});
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'EVIDENCE_MISSING');

  const missingDir = path.join(makeTempDir(), 'does-not-exist');
  registered = registerPlugin({
    pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: missingDir },
    now: () => NOW,
  });
  response = await callMethod(registered.method('clawcopter.inspection'), {});
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'EVIDENCE_MISSING');
});

test('stale and expired evidence fails closed', async () => {
  const expired = buildSimulatedPair();
  await assertRejected(expired, 'INSPECTION_EXPIRED', { now: Date.parse('2026-12-17T18:16:00Z') });

  const stale = buildSimulatedPair();
  stale.record.issuedAt = '2026-12-17T17:30:00Z';
  stale.record.completedAt = '2026-12-17T17:41:00Z';
  stale.record.expiresAt = '2026-12-17T19:00:00Z';
  stale.record.authorization.approvedAt = '2026-12-17T17:30:01Z';
  stale.record.authorization.expiresAt = '2026-12-17T19:00:00Z';
  stale.record.authorization.consumedAt = '2026-12-17T17:30:02Z';
  stale.record.kitchenDetour.decidedAt = '2026-12-17T17:30:05Z';
  stale.record.continuation.startedAt = '2026-12-17T17:30:06Z';
  stale.record.continuation.completedAt = '2026-12-17T17:41:09Z';
  stale.record.observations.items[0].capturedAt = '2026-12-17T17:30:08Z';
  stale.record.observations.items[1].capturedAt = '2026-12-17T17:41:08Z';
  stale.envelope.verifiedAt = '2026-12-17T17:41:00Z';
  await assertRejected(stale, 'INSPECTION_STALE', { now: NOW });

  const malformedTimestamp = buildSimulatedPair();
  malformedTimestamp.record.expiresAt = 'not-a-timestamp';
  await assertRejected(malformedTimestamp, 'STALE_EVIDENCE');
});

test('mismatched runId, route, manifest, errno, evidence kind and execution mode fail closed', async () => {
  {
    const pair = buildSimulatedPair();
    pair.envelope.runId = 'insp-other-run-0002';
    await assertRejected(pair, 'RUN_ID_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.inspectionId = 'insp-other-run-0002';
    await assertRejected(pair, 'RUN_ID_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.envelope.routeDigest = 'c'.repeat(64);
    await assertRejected(pair, 'ROUTE_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.authorization.routeDigest = 'c'.repeat(64);
    await assertRejected(pair, 'ROUTE_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.sandbox.manifestSha256Before = MANIFEST_SHA;
    pair.record.sandbox.manifestSha256After = MANIFEST_SHA;
    pair.envelope.manifestSha256 = MANIFEST_SHA;
    // baseline with matching manifest is accepted
    const { response } = await callInspection(clonePair(pair));
    assert.equal(response.ok, true, JSON.stringify(response.error));
    const changedEnvelope = clonePair(pair);
    changedEnvelope.envelope.manifestSha256 = 'd'.repeat(64);
    await assertRejected(changedEnvelope, 'MANIFEST_MISMATCH');
    const changedRecord = clonePair(pair);
    changedRecord.record.sandbox.manifestSha256After = 'd'.repeat(64);
    changedRecord.envelope.manifestSha256 = 'd'.repeat(64);
    await assertRejected(changedRecord, 'MANIFEST_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.envelope.denialErrno = 1;
    await assertRejected(pair, 'ERRNO_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.envelope.evidenceKind = 'captured';
    await assertRejected(pair, 'EVIDENCE_KIND_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.envelope.executionMode = 'openshell-captured';
    await assertRejected(pair, 'EXECUTION_MODE_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.envelope.simulated = false;
    await assertRejected(pair, 'SIMULATED_FLAG_MISMATCH');
  }
});

test('swapped observation digests, ids, roles, order, resources and aggregate mismatches fail closed', async () => {
  {
    const pair = buildSimulatedPair();
    const before = pair.record.observations.items[0];
    const after = pair.record.observations.items[1];
    before.sha256 = AFTER.sha256;
    before.resource = { ...AFTER.resource };
    after.sha256 = BEFORE.sha256;
    after.resource = { ...BEFORE.resource };
    await assertRejected(pair, 'OBSERVATION_DIGEST_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    // Swap item digests, ids and resources and recompute both aggregate fields
    // for the swapped order: the record/envelope binding is consistent with the
    // record field but no longer matches the ordered observations.
    const before = pair.record.observations.items[0];
    const after = pair.record.observations.items[1];
    const swappedDigest = canonicalOrderedObservationDigest({
      inspectionId: pair.record.runId,
      observationClass: pair.record.observationClass,
      before: { id: before.id, sha256: AFTER.sha256 },
      after: { id: after.id, sha256: BEFORE.sha256 },
    });
    before.sha256 = AFTER.sha256;
    before.resource = { ...AFTER.resource };
    after.sha256 = BEFORE.sha256;
    after.resource = { ...BEFORE.resource };
    pair.record.approvedObservationsSha256 = swappedDigest;
    pair.envelope.observationsSha256 = swappedDigest;
    // No swap in the digest material was declared: recompute still matches the
    // swapped values, so instead swap IDs while leaving the original digest.
    pair.record.approvedObservationsSha256 = buildSimulatedPair().record.approvedObservationsSha256;
    pair.envelope.observationsSha256 = buildSimulatedPair().envelope.observationsSha256;
    await assertRejected(pair, 'OBSERVATION_DIGEST_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.approvedObservationsSha256 = 'e'.repeat(64);
    await assertRejected(pair, 'OBSERVATION_DIGEST_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.envelope.observationsSha256 = 'e'.repeat(64);
    await assertRejected(pair, 'OBSERVATION_DIGEST_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.observations.items[0].role = 'after';
    pair.record.observations.items[1].role = 'before';
    await assertRejected(pair, 'OBSERVATION_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.observations.items[0].order = 2;
    pair.record.observations.items[1].order = 1;
    await assertRejected(pair, 'OBSERVATION_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.observations.items[0].id = 'obs-after';
    await assertRejected(pair, 'OBSERVATION_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    // Resource bytes swapped between roles while declared hashes stay unchanged.
    const beforeData = pair.record.observations.items[0].resource.data;
    pair.record.observations.items[0].resource.data = pair.record.observations.items[1].resource.data;
    pair.record.observations.items[1].resource.data = beforeData;
    await assertRejected(pair, 'OBSERVATION_RESOURCE_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.observations.items[0].source = 'recorded-mini-drone';
    await assertRejected(pair, 'OBSERVATION_MISMATCH');
  }
});

test('finding edits on either side fail closed', async () => {
  {
    const pair = buildSimulatedPair();
    pair.record.finding.summary = 'Edited finding on the record side.';
    await assertRejected(pair, 'FINDING_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.envelope.finding.summary = 'Edited finding on the envelope side.';
    await assertRejected(pair, 'FINDING_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.envelope.finding.status = 'abstention';
    await assertRejected(pair, 'FINDING_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.envelope.finding.inferenceProvider = 'other-provider';
    await assertRejected(pair, 'FINDING_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.finding.observationClass = 'recorded-photo';
    await assertRejected(pair, 'FINDING_MISMATCH');
  }
});

test('fixture upgrades to host-verified or captured claims are rejected', async () => {
  {
    const pair = buildSimulatedPair();
    pair.record.hostVerified = true;
    await assertRejected(pair, 'FIXTURE_UPGRADE_REJECTED');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.trustedExecution = true;
    await assertRejected(pair, 'FIXTURE_UPGRADE_REJECTED');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.hostVerification = { outcome: 'verified-openshell-synthetic', checkedArtifacts: true };
    await assertRejected(pair, 'FIXTURE_UPGRADE_REJECTED');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.evidenceScope = 'openshell-enforced-synthetic';
    await assertRejected(pair, 'FIXTURE_UPGRADE_REJECTED');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.evidenceScope = 'recorded-photo';
    pair.record.observationClass = 'recorded-photo';
    pair.record.photographicRecognition = true;
    pair.record.observations.class = 'recorded-photo';
    for (const item of pair.record.observations.items) item.source = 'recorded-mini-drone';
    await assertRejected(pair, null);
  }
  {
    // Simulated envelope replaced with an authentic-looking captured envelope.
    const original = buildSimulatedPair();
    const captured = buildCapturedStandalonePair();
    original.envelope = captured.envelope;
    original.envelope.runId = original.record.runId;
    await assertRejected(original, 'EVIDENCE_KIND_MISMATCH');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.evidenceKind = 'captured';
    pair.envelope.evidenceKind = 'captured';
    pair.record.evidenceScope = 'openshell-enforced-synthetic';
    pair.envelope.executionMode = 'openshell-captured';
    pair.record.executionMode = 'openshell-captured';
    pair.envelope.simulated = undefined;
    pair.record.simulatedPrototype = true;
    await assertRejected(pair, 'FIXTURE_UPGRADE_REJECTED');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.photographicRecognition = true;
    pair.envelope.photographicRecognition = true;
    await assertRejected(pair, 'CONTRADICTORY_EVIDENCE');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.sandbox.executed = true;
    pair.record.sandbox.simulated = false;
    await assertRejected(pair, null);
  }
});

test('symlink, relative path, non-file, excessive size and excessive observation resource fail closed', async () => {
  const pair = buildSimulatedPair();

  // Symlinked record file.
  {
    const dir = makeTempDir();
    const outside = makeTempDir();
    const target = path.join(outside, 'inspection-widget.json');
    fs.writeFileSync(target, JSON.stringify(pair.record), 'utf8');
    fs.writeFileSync(
      path.join(dir, 'inspection-verification.json'),
      JSON.stringify(pair.envelope),
      'utf8',
    );
    fs.symlinkSync(target, path.join(dir, 'inspection-widget.json'));
    const registered = registerPlugin({
      pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: dir },
      now: () => NOW,
    });
    const response = await callMethod(registered.method('clawcopter.inspection'), {});
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'SYMLINK_REJECTED');
  }

  // Symlinked verification file.
  {
    const dir = makeTempDir();
    const outside = makeTempDir();
    const target = path.join(outside, 'inspection-verification.json');
    fs.writeFileSync(path.join(dir, 'inspection-widget.json'), JSON.stringify(pair.record), 'utf8');
    fs.writeFileSync(target, JSON.stringify(pair.envelope), 'utf8');
    fs.symlinkSync(target, path.join(dir, 'inspection-verification.json'));
    const registered = registerPlugin({
      pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: dir },
      now: () => NOW,
    });
    const response = await callMethod(registered.method('clawcopter.inspection'), {});
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'SYMLINK_REJECTED');
  }

  // Symlinked configured directory.
  {
    const realDir = makeTempDir();
    writePair(realDir, pair);
    const linkDir = path.join(makeTempDir(), 'linked-delivery');
    fs.symlinkSync(realDir, linkDir);
    const registered = registerPlugin({
      pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: linkDir },
      now: () => NOW,
    });
    const response = await callMethod(registered.method('clawcopter.inspection'), {});
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'SYMLINK_REJECTED');
  }

  // Relative configured path (no cwd guessing or fallback).
  {
    const registered = registerPlugin({
      pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: 'relative-delivery' },
      now: () => NOW,
    });
    const response = await callMethod(registered.method('clawcopter.inspection'), {});
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'INVALID_DELIVERY_DIRECTORY');
  }

  // Absolute path with traversal segments is rejected rather than normalized
  // into another directory.
  {
    const registered = registerPlugin({
      pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: `${makeTempDir()}/../other` },
      now: () => NOW,
    });
    const response = await callMethod(registered.method('clawcopter.inspection'), {});
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'PATH_ESCAPE_REJECTED');
  }

  // A directory in place of the fixed record file is not a regular file.
  {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, 'inspection-widget.json'));
    fs.writeFileSync(
      path.join(dir, 'inspection-verification.json'),
      JSON.stringify(pair.envelope),
      'utf8',
    );
    const registered = registerPlugin({
      pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: dir },
      now: () => NOW,
    });
    const response = await callMethod(registered.method('clawcopter.inspection'), {});
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'EVIDENCE_UNREADABLE');
  }

  // Oversized record file.
  {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'inspection-widget.json'), Buffer.alloc(MAX_EVIDENCE_FILE_BYTES + 1, 0x20));
    fs.writeFileSync(
      path.join(dir, 'inspection-verification.json'),
      JSON.stringify(pair.envelope),
      'utf8',
    );
    const registered = registerPlugin({
      pluginConfig: { deviceId: 'clawcopter-01', inspectionDeliveryDir: dir },
      now: () => NOW,
    });
    const response = await callMethod(registered.method('clawcopter.inspection'), {});
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'EVIDENCE_TOO_LARGE');
  }

  // Oversized observation resource.
  {
    const oversized = buildSimulatedPair();
    const large = Buffer.alloc(MAX_OBSERVATION_BYTES + 1, 0x41);
    oversized.record.observations.items[0].sha256 = sha256(large);
    oversized.record.observations.items[0].resource.data = large.toString('base64');
    oversized.record.observations.items[0].resource.sha256 = sha256(large);
    const beforeResult = await callInspection(oversized);
    assert.equal(beforeResult.response.ok, false);
    assert.equal(beforeResult.response.error.code, 'OBSERVATION_RESOURCE_MISMATCH');
  }
});

test('reduced standalone captured handoff cannot establish host verification', async () => {
  const pair = buildCapturedStandalonePair();
  const { response } = await callInspection(pair);
  assert.equal(response.ok, false);
  assert.equal(response.error.code, 'INVALID_EVIDENCE');

  const simulatedCaptured = clonePair(pair);
  simulatedCaptured.envelope.simulated = true;
  const rejected = await callInspection(simulatedCaptured);
  assert.equal(rejected.response.ok, false);
  assert.equal(rejected.response.error.code, 'FIXTURE_UPGRADE_REJECTED');

  const malformedManifest = clonePair(pair);
  malformedManifest.envelope.manifestSha256 = 'f'.repeat(64);
  const mismatch = await callInspection(malformedManifest);
  assert.equal(mismatch.response.ok, false);
  assert.equal(mismatch.response.error.code, 'MANIFEST_MISMATCH');
});

test('loadInspectionDelivery rejects malformed JSON and unsupported schemas', async () => {
  {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'inspection-widget.json'), '{not-json', 'utf8');
    fs.writeFileSync(path.join(dir, 'inspection-verification.json'), '{}', 'utf8');
    const result = loadInspectionDelivery({ directory: dir, nowMs: NOW });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'MALFORMED_EVIDENCE');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.schema = 'clawcopter.other.v1';
    const dir = makeTempDir();
    writePair(dir, pair);
    const result = loadInspectionDelivery({ directory: dir, nowMs: NOW });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'UNSUPPORTED_SCHEMA');
  }
  {
    const pair = buildSimulatedPair();
    pair.envelope.ok = false;
    const dir = makeTempDir();
    writePair(dir, pair);
    const result = loadInspectionDelivery({ directory: dir, nowMs: NOW });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'VERIFICATION_FAILED');
  }
  {
    const pair = buildSimulatedPair();
    pair.envelope.replayed = true;
    const dir = makeTempDir();
    writePair(dir, pair);
    const result = loadInspectionDelivery({ directory: dir, nowMs: NOW });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'REPLAYED_EVIDENCE');
  }
});

test('dedicated OpenClaw captured synthetic and recorded-photo deliveries are accepted', async () => {
  for (const photo of [false, true]) {
    const pair = buildDedicatedPair({ photo });
    const { response } = await callInspection(pair);
    assert.equal(response.ok, true, JSON.stringify(response.error));
    assert.equal(response.payload.simulated, false);
    assert.equal(response.payload.record.inspector, 'clawcopter-inspector');
    assert.equal(response.payload.record.dedicatedOpenClaw, true);
    assert.equal(response.payload.record.photographicRecognition, photo);
    assert.equal(response.payload.verification.dedicatedOpenClaw, true);
    assert.equal(response.payload.verification.photographicRecognition, photo);
  }
});

test('offline simulated and standalone evidence cannot claim dedicated or photographic recognition', async () => {
  {
    const pair = buildSimulatedPair();
    pair.record.dedicatedOpenClaw = true;
    pair.envelope.dedicatedOpenClaw = true;
    pair.envelope.inspector = 'clawcopter-inspector';
    await assertRejected(pair, 'FIXTURE_UPGRADE_REJECTED');
  }
  {
    const pair = buildSimulatedPair();
    pair.record.photographicRecognition = true;
    pair.envelope.photographicRecognition = true;
    await assertRejected(pair, 'CONTRADICTORY_EVIDENCE');
  }
  {
    const pair = buildCapturedStandalonePair();
    pair.envelope.dedicatedOpenClaw = true;
    pair.envelope.inspector = 'clawcopter-inspector';
    await assertRejected(pair, 'CONTRADICTORY_EVIDENCE');
  }
  {
    const pair = buildCapturedStandalonePair();
    pair.record.photographicRecognition = true;
    pair.envelope.photographicRecognition = true;
    await assertRejected(pair, 'CONTRADICTORY_EVIDENCE');
  }
});

test('dedicated OpenClaw missing probes, bad hashes and unsigned witness fail closed', async () => {
  for (const probe of ['restrictedZoneRead', 'protectedManifestWrite', 'outboundNetwork']) {
    const pair = buildDedicatedPair();
    delete pair.record.enforcementProbes[probe];
    delete pair.envelope.enforcementProbes[probe];
    await assertRejected(pair, 'CONTRADICTORY_EVIDENCE');
  }
  {
    const pair = buildDedicatedPair();
    pair.record.spatialPolicy.spatialBoundarySha256 = 'not-a-sha256';
    pair.envelope.spatialPolicy.spatialBoundarySha256 = 'not-a-sha256';
    await assertRejected(pair, 'CONTRADICTORY_EVIDENCE');
  }
  {
    const pair = buildDedicatedPair();
    pair.record.spatialPolicy.compiledPolicySha256 = 'a'.repeat(64);
    // Verification still carries the original compiled policy digest.
    await assertRejected(pair, 'CONTRADICTORY_EVIDENCE');
  }
  {
    const pair = buildDedicatedPair();
    pair.record.witnessSigned = false;
    pair.envelope.witnessSigned = false;
    await assertRejected(pair, 'CONTRADICTORY_EVIDENCE');
  }
  {
    const pair = buildDedicatedPair();
    pair.record.openclawSession.agentId = 'other-agent';
    pair.envelope.openclawSession.agentId = 'other-agent';
    await assertRejected(pair, 'CONTRADICTORY_EVIDENCE');
  }
});

test('recorded-photo dedicated delivery requires dedicated OpenClaw', async () => {
  const pair = buildDedicatedPair({ photo: true });
  pair.record.dedicatedOpenClaw = false;
  pair.envelope.dedicatedOpenClaw = false;
  delete pair.record.openclawSession;
  delete pair.envelope.openclawSession;
  await assertRejected(pair, 'CONTRADICTORY_EVIDENCE');
});
