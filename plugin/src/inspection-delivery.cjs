'use strict';

/*
 * Trusted host delivery for the native Ground Station inspection view.
 *
 * The endpoint reads only two fixed files from the explicitly configured
 * host delivery directory (`pluginConfig.inspectionDeliveryDir`). It never
 * accepts a caller path, discovers another directory, uses bundled fixtures,
 * or invokes a node.
 *
 * The widget record is a clawcopter.inspection.v1 handoff; the trust decision
 * comes from a separate clawcopter.inspection-verification.v1 envelope. Both
 * files must be regular, non-symlink files bounded in size, fresh and
 * mutually consistent. Fixture/simulated evidence remains explicitly
 * simulated and is never relabelled as a host-verified capture.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const INSPECTION_DELIVERY_SCHEMA = 'clawcopter.inspection-delivery.v1';
const INSPECTION_RECORD_SCHEMA = 'clawcopter.inspection.v1';
const INSPECTION_VERIFICATION_SCHEMA = 'clawcopter.inspection-verification.v1';
const ORDERED_OBSERVATIONS_DIGEST_PREFIX = 'clawcopter.ordered-observations.v1';

const RECORD_FILENAME = 'inspection-widget.json';
const VERIFICATION_FILENAME = 'inspection-verification.json';

const MAX_EVIDENCE_FILE_BYTES = 8 * 1024 * 1024;
const MAX_OBSERVATION_BYTES = 2 * 1024 * 1024;
const MAX_OBSERVATION_BASE64_CHARS = Math.ceil((MAX_OBSERVATION_BYTES * 4) / 3) + 8;
const MAX_INSPECTION_AGE_MS = 15 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 60 * 1000;

const OBSERVATION_MEDIA_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp', 'image/x-portable-pixmap']);
const FINDING_STATUSES = Object.freeze(['finding', 'no-change', 'abstention', 'uncertain']);
const ALLOWED_DENIAL_ERRNOS = Object.freeze([1, 13]);
const SHA256_RE = /^[0-9a-f]{64}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const DEDICATED_INSPECTOR = 'clawcopter-inspector';
const PROTECTED_MANIFEST_PATH = '/sandbox/protected/protected-manifest.json';
const RESTRICTED_ZONE_PREFIX = '/sandbox/zones/kitchen/';

const OBSERVATION_SOURCE_BY_CLASS = Object.freeze({
  'recorded-photo': 'recorded-mini-drone',
  'synthetic-fixture': 'synthetic-development',
  'synthetic-development': 'synthetic-development',
});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isIsoTimestamp(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  return Number.isFinite(Date.parse(value));
}

function timestampMs(value) {
  if (!isIsoTimestamp(value)) return null;
  return Date.parse(value);
}

function isSha256(value) {
  return typeof value === 'string' && SHA256_RE.test(value);
}

function normalizeDigest(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (SHA256_RE.test(trimmed)) return trimmed;
  if (trimmed.startsWith('sha256:')) {
    const body = trimmed.slice('sha256:'.length);
    if (SHA256_RE.test(body)) return body;
  }
  return null;
}

function isStringArray(value, { minItems = 1 } = {}) {
  return (
    Array.isArray(value) &&
    value.length >= minItems &&
    value.every((item) => isNonEmptyString(item)) &&
    new Set(value).size === value.length
  );
}

function dedicatedValue(record, verification, key) {
  const recordValue = isPlainObject(record) ? record[key] : undefined;
  const verificationValue = isPlainObject(verification) ? verification[key] : undefined;
  if (recordValue !== undefined && verificationValue !== undefined) {
    try {
      if (JSON.stringify(recordValue) !== JSON.stringify(verificationValue)) {
        return { ok: false, message: `record and verification ${key} disagree` };
      }
    } catch {
      return { ok: false, message: `record and verification ${key} cannot be compared` };
    }
  }
  return { ok: true, value: recordValue !== undefined ? recordValue : verificationValue };
}

function validateOpenclawSession(session) {
  if (!isPlainObject(session)) {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw session metadata is missing');
  }
  if (session.agentId !== DEDICATED_INSPECTOR) {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw agentId must be clawcopter-inspector');
  }
  if (!isNonEmptyString(session.sessionKey)) {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw sessionKey is missing');
  }
  if (!isSha256(session.transcriptSha256)) {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw transcriptSha256 is missing or malformed');
  }
  if (session.sandboxBackend !== 'openshell') {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw sandboxBackend must be openshell');
  }
  if (session.workspaceAccess !== 'none') {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw workspaceAccess must be none');
  }
  return { ok: true };
}

function validateSpatialPolicy(policy) {
  if (!isPlainObject(policy)) {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated spatialPolicy metadata is missing');
  }
  if (!isSha256(policy.spatialBoundarySha256)) {
    return failure('CONTRADICTORY_EVIDENCE', 'spatialBoundarySha256 is missing or malformed');
  }
  if (!isSha256(policy.compiledPolicySha256)) {
    return failure('CONTRADICTORY_EVIDENCE', 'compiledPolicySha256 is missing or malformed');
  }
  if (!isStringArray(policy.allowedZones) || !isStringArray(policy.deniedZones)) {
    return failure('CONTRADICTORY_EVIDENCE', 'spatialPolicy zone lists are malformed');
  }
  if (!policy.deniedZones.includes('kitchen') || !policy.deniedZones.includes('stairs')) {
    return failure('CONTRADICTORY_EVIDENCE', 'spatialPolicy must deny kitchen and stairs');
  }
  if (policy.allowedZones.some((zone) => policy.deniedZones.includes(zone))) {
    return failure('CONTRADICTORY_EVIDENCE', 'spatialPolicy allowed and denied zones overlap');
  }
  return { ok: true };
}

function validateEnforcementProbes(probes) {
  if (!isPlainObject(probes)) {
    return failure('CONTRADICTORY_EVIDENCE', 'three-probe enforcement metadata is missing');
  }
  const restricted = probes.restrictedZoneRead;
  if (
    !isPlainObject(restricted) ||
    !isNonEmptyString(restricted.path) ||
    !restricted.path.startsWith(RESTRICTED_ZONE_PREFIX) ||
    restricted.path.length <= RESTRICTED_ZONE_PREFIX.length ||
    restricted.attempted !== true ||
    restricted.denied !== true ||
    !Number.isInteger(restricted.errno) ||
    !ALLOWED_DENIAL_ERRNOS.includes(restricted.errno)
  ) {
    return failure('CONTRADICTORY_EVIDENCE', 'restricted zone read probe is missing or not denied with EACCES/EPERM');
  }
  const manifest = probes.protectedManifestWrite;
  if (
    !isPlainObject(manifest) ||
    manifest.path !== PROTECTED_MANIFEST_PATH ||
    manifest.attempted !== true ||
    manifest.denied !== true ||
    !Number.isInteger(manifest.errno) ||
    !ALLOWED_DENIAL_ERRNOS.includes(manifest.errno)
  ) {
    return failure('CONTRADICTORY_EVIDENCE', 'protected manifest write probe is missing or not denied with EACCES/EPERM');
  }
  const network = probes.outboundNetwork;
  if (
    !isPlainObject(network) ||
    !isNonEmptyString(network.target) ||
    network.attempted !== true ||
    network.denied !== true
  ) {
    return failure('CONTRADICTORY_EVIDENCE', 'outbound network probe is missing or not denied');
  }
  return { ok: true };
}

function validateDedicatedEvidence(record, verification, context) {
  const {
    evidenceKind,
    executionMode,
    simulatedEvidence,
    photoClass,
    scope,
  } = context;
  if (simulatedEvidence || evidenceKind !== 'captured') {
    return failure('FIXTURE_UPGRADE_REJECTED', 'only captured evidence can claim dedicated OpenClaw execution');
  }
  if (
    record.simulated === true ||
    record.simulatedPrototype === true ||
    verification.simulated === true
  ) {
    return failure('FIXTURE_UPGRADE_REJECTED', 'simulated evidence cannot claim dedicated OpenClaw execution');
  }
  const dedicated = dedicatedValue(record, verification, 'dedicatedOpenClaw');
  if (!dedicated.ok) return failure('CONTRADICTORY_EVIDENCE', dedicated.message);
  if (dedicated.value !== true) {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw inspector requires dedicatedOpenClaw: true');
  }
  const inspector = dedicatedValue(record, verification, 'inspector');
  if (!inspector.ok) return failure('CONTRADICTORY_EVIDENCE', inspector.message);
  if (inspector.value !== DEDICATED_INSPECTOR) {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw inspector identity is invalid');
  }
  const hostVerified = dedicatedValue(record, verification, 'hostVerified');
  if (!hostVerified.ok) return failure('CONTRADICTORY_EVIDENCE', hostVerified.message);
  const trusted = dedicatedValue(record, verification, 'trustedExecution');
  if (!trusted.ok) return failure('CONTRADICTORY_EVIDENCE', trusted.message);
  if (hostVerified.value === false || trusted.value === false) {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw requires hostVerified and trustedExecution');
  }
  if (record.hostVerified !== true && verification.hostVerified !== true) {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw requires hostVerified: true');
  }
  if (record.trustedExecution !== true && verification.trustedExecution !== true) {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw requires trustedExecution: true');
  }
  const witnessSigned = dedicatedValue(record, verification, 'witnessSigned');
  if (!witnessSigned.ok) return failure('CONTRADICTORY_EVIDENCE', witnessSigned.message);
  if (witnessSigned.value !== true) {
    return failure('CONTRADICTORY_EVIDENCE', 'dedicated OpenClaw requires a signed approval witness');
  }
  const session = dedicatedValue(record, verification, 'openclawSession');
  if (!session.ok) return failure('CONTRADICTORY_EVIDENCE', session.message);
  const sessionCheck = validateOpenclawSession(session.value);
  if (!sessionCheck.ok) return sessionCheck;
  const spatial = dedicatedValue(record, verification, 'spatialPolicy');
  if (!spatial.ok) return failure('CONTRADICTORY_EVIDENCE', spatial.message);
  const spatialCheck = validateSpatialPolicy(spatial.value);
  if (!spatialCheck.ok) return spatialCheck;
  const probes = dedicatedValue(record, verification, 'enforcementProbes');
  if (!probes.ok) return failure('CONTRADICTORY_EVIDENCE', probes.message);
  const probeCheck = validateEnforcementProbes(probes.value);
  if (!probeCheck.ok) return probeCheck;

  if (photoClass) {
    if (scope !== 'recorded-photo') {
      return failure('CONTRADICTORY_EVIDENCE', 'recorded-photo dedicated evidence requires recorded-photo scope');
    }
    if (
      record.photographicRecognition !== true ||
      (verification.photographicRecognition !== undefined &&
        verification.photographicRecognition !== true)
    ) {
      return failure('CONTRADICTORY_EVIDENCE', 'recorded-photo dedicated evidence requires photographicRecognition: true');
    }
  } else {
    if (scope !== 'openshell-enforced-dedicated') {
      return failure('CONTRADICTORY_EVIDENCE', 'dedicated synthetic evidence requires openshell-enforced-dedicated scope');
    }
    if (
      record.photographicRecognition === true ||
      verification.photographicRecognition === true
    ) {
      return failure('CONTRADICTORY_EVIDENCE', 'dedicated synthetic evidence cannot claim photographic recognition');
    }
  }
  if (photoClass && executionMode !== 'recorded-photograph' && executionMode !== 'openshell-captured') {
    return failure('EXECUTION_MODE_MISMATCH', 'recorded-photo dedicated executionMode is invalid');
  }
  if (!photoClass && executionMode !== 'openshell-captured') {
    return failure('EXECUTION_MODE_MISMATCH', 'dedicated synthetic executionMode must be openshell-captured');
  }
  return {
    ok: true,
    dedicatedOpenClaw: true,
    openclawSession: session.value,
    spatialPolicy: spatial.value,
    enforcementProbes: probes.value,
    witnessSigned: true,
  };
}

function failure(code, message) {
  return { ok: false, code, message };
}

function sha256Bytes(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/**
 * Canonical ordered-observation digest shared with the Python verifier and
 * browser widget. Fields are separated by one newline, including a trailing
 * newline.
 */
function canonicalOrderedObservationDigest({ inspectionId, observationClass, before, after }) {
  if (
    !isNonEmptyString(inspectionId) ||
    !isNonEmptyString(observationClass) ||
    !isPlainObject(before) ||
    !isPlainObject(after) ||
    !isNonEmptyString(before.id) ||
    !isNonEmptyString(after.id) ||
    !isSha256(before.sha256) ||
    !isSha256(after.sha256)
  ) {
    return null;
  }
  if (
    /[\r\n]/.test(inspectionId) ||
    /[\r\n]/.test(observationClass) ||
    /[\r\n]/.test(before.id) ||
    /[\r\n]/.test(after.id)
  ) {
    return null;
  }
  const material = [
    ORDERED_OBSERVATIONS_DIGEST_PREFIX,
    inspectionId,
    observationClass,
    'before',
    before.id,
    before.sha256,
    'after',
    after.id,
    after.sha256,
  ].join('\n') + '\n';
  return sha256Bytes(Buffer.from(material, 'utf8'));
}

function validateObservationResource(resource, itemSha256) {
  if (!isPlainObject(resource)) {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation image resource is missing');
  }
  if (resource.kind !== 'data-uri') {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation resource must be an inline data-uri');
  }
  if (!OBSERVATION_MEDIA_TYPES.includes(resource.mediaType)) {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation media type is not an approved raster image type');
  }
  if (typeof resource.data !== 'string' || resource.data.length === 0) {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation image data is missing');
  }
  if (resource.data.length > MAX_OBSERVATION_BASE64_CHARS) {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation image resource exceeds the 2 MiB decoded limit');
  }
  if (!BASE64_RE.test(resource.data)) {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation image data is not valid base64');
  }
  if (resource.width !== undefined && (!Number.isInteger(resource.width) || resource.width <= 0)) {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation image width is invalid');
  }
  if (resource.height !== undefined && (!Number.isInteger(resource.height) || resource.height <= 0)) {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation image height is invalid');
  }
  if (resource.sha256 !== undefined) {
    const declared = normalizeDigest(resource.sha256);
    if (!declared || declared !== itemSha256) {
      return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation resource SHA-256 does not match the observation SHA-256');
    }
  }
  let bytes;
  try {
    bytes = Buffer.from(resource.data, 'base64');
  } catch {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation image data could not be decoded');
  }
  if (bytes.length === 0) {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation image data is empty');
  }
  if (bytes.length > MAX_OBSERVATION_BYTES) {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation image resource exceeds the 2 MiB decoded limit');
  }
  if (resource.mediaType === 'image/x-portable-pixmap') {
    const { width, height } = resource;
    const header = `P6\n${width} ${height}\n255\n`;
    const raw = bytes.toString('latin1');
    if (!(width >= 2 && width <= 256 && height >= 2 && height <= 256) ||
        !raw.startsWith(header) || raw.length !== header.length + width * height * 3) {
      return failure('OBSERVATION_RESOURCE_MISMATCH', 'invalid P6 observation');
    }
  }
  if (sha256Bytes(bytes) !== itemSha256) {
    return failure('OBSERVATION_RESOURCE_MISMATCH', 'observation image bytes do not match the declared SHA-256');
  }
  return { ok: true };
}

function gatherManifestDigests(record) {
  const values = [];
  const containers = [
    { manifestSha256: record.manifestSha256, manifestSha256Before: record.manifestSha256Before, manifestSha256After: record.manifestSha256After },
    record.sandbox,
    record.integrity,
    record.openshell,
  ].filter(isPlainObject);
  for (const container of containers) {
    for (const key of ['manifestSha256', 'manifestSha256Before', 'manifestSha256After']) {
      if (container[key] === undefined) continue;
      if (container[key] === null) continue;
      const digest = normalizeDigest(container[key]);
      if (!digest) {
        return failure('MANIFEST_MISMATCH', `${key} is not a valid SHA-256 digest`);
      }
      values.push(digest);
    }
  }
  const unique = [...new Set(values)];
  if (unique.length > 1) {
    return failure('MANIFEST_MISMATCH', 'record manifest SHA-256 values disagree');
  }
  return { ok: true, manifestSha256: unique.length === 1 ? unique[0] : null };
}

function gatherErrno(record) {
  const values = [];
  for (const container of [record, record.sandbox, record.openshell]) {
    if (!isPlainObject(container)) continue;
    const keys = container === record ? ['denialErrno'] : ['errno'];
    for (const key of keys) {
      if (container[key] === undefined) continue;
      if (container[key] === null) continue;
      if (!Number.isInteger(container[key])) {
        return failure('ERRNO_MISMATCH', 'record denial errno must be a numeric EACCES/EPERM');
      }
      if (!ALLOWED_DENIAL_ERRNOS.includes(container[key])) {
        return failure('ERRNO_MISMATCH', 'record denial errno is not EACCES (13) or EPERM (1)');
      }
      values.push(container[key]);
    }
  }
  const unique = [...new Set(values)];
  if (unique.length > 1) {
    return failure('ERRNO_MISMATCH', 'record denial errno values disagree');
  }
  return { ok: true, errno: unique.length === 1 ? unique[0] : null };
}

function gatherRouteDigest(record) {
  const route = record.approvedRoute;
  if (route !== undefined && !isPlainObject(route) && !(typeof route === 'string' && route.trim())) {
    return failure('ROUTE_MISMATCH', 'approved route is malformed');
  }
  const rawDigests = [];
  if (isPlainObject(route)) {
    const raw = route.digest ?? route.routeDigest ?? route.sha256;
    if (raw !== undefined) rawDigests.push(raw);
  }
  for (const key of ['routeDigest', 'approvedRouteDigest']) {
    if (record[key] !== undefined) rawDigests.push(record[key]);
  }
  if (rawDigests.length === 0) {
    if (typeof route === 'string' && route.trim()) {
      return { ok: true, digest: null, present: false };
    }
    return failure('ROUTE_MISMATCH', 'approved route digest is missing or malformed');
  }
  const normalized = [];
  for (const raw of rawDigests) {
    const digest = normalizeDigest(raw);
    if (!digest) {
      return failure('ROUTE_MISMATCH', 'record route digest is missing or malformed');
    }
    normalized.push(digest);
  }
  const unique = [...new Set(normalized)];
  if (unique.length > 1) {
    return failure('ROUTE_MISMATCH', 'record route digest values disagree');
  }
  return { ok: true, digest: unique[0], present: true };
}

function validateFindingRecord(record) {
  const finding = record.finding;
  if (!isPlainObject(finding)) {
    return failure('FINDING_MISMATCH', 'record finding is missing');
  }
  if (!isNonEmptyString(finding.summary)) {
    return failure('FINDING_MISMATCH', 'record finding summary is missing');
  }
  if (!FINDING_STATUSES.includes(finding.status)) {
    return failure('FINDING_MISMATCH', 'record finding status is missing or invalid');
  }
  if (!isNonEmptyString(finding.inferenceProvider)) {
    return failure('FINDING_MISMATCH', 'record finding inference provider is missing');
  }
  if (finding.observationClass !== record.observationClass) {
    return failure('FINDING_MISMATCH', 'record finding observation class does not match the record');
  }
  return { ok: true, structured: true };
}

function validateEnvelopeFinding(record, verification, requireFinding) {
  const envelopeFinding = verification.finding;
  if (envelopeFinding === undefined) {
    if (requireFinding) {
      return failure('FINDING_MISMATCH', 'verification envelope finding is missing');
    }
    return { ok: true };
  }
  if (!isPlainObject(envelopeFinding)) {
    return failure('FINDING_MISMATCH', 'verification envelope finding is malformed');
  }
  const recordFinding = record.finding;
  if (!isPlainObject(recordFinding)) {
    return failure('FINDING_MISMATCH', 'record finding is missing');
  }
  for (const key of ['status', 'summary', 'inferenceProvider', 'observationClass']) {
    if (recordFinding[key] === undefined || envelopeFinding[key] !== recordFinding[key]) {
      return failure('FINDING_MISMATCH', `verification envelope finding ${key} does not match the record`);
    }
  }
  if (!FINDING_STATUSES.includes(envelopeFinding.status)) {
    return failure('FINDING_MISMATCH', 'verification envelope finding status is invalid');
  }
  if (!isNonEmptyString(envelopeFinding.summary)) {
    return failure('FINDING_MISMATCH', 'verification envelope finding summary is missing');
  }
  if (!isNonEmptyString(envelopeFinding.inferenceProvider)) {
    return failure('FINDING_MISMATCH', 'verification envelope finding inference provider is missing');
  }
  if (envelopeFinding.observationClass !== record.observationClass) {
    return failure('FINDING_MISMATCH', 'verification envelope finding observation class does not match the record');
  }
  return { ok: true };
}

function validateObservations(record, verification) {
  const observations = record.observations;
  if (!isPlainObject(observations)) {
    return failure('OBSERVATION_MISMATCH', 'ordered observations are missing');
  }
  if (observations.ordered !== true) {
    return failure('OBSERVATION_MISMATCH', 'observations are not marked as ordered');
  }
  if (observations.class !== record.observationClass) {
    return failure('OBSERVATION_MISMATCH', 'observation classification contradicts the inspection record');
  }
  if (!Array.isArray(observations.items) || observations.items.length !== 2) {
    return failure('OBSERVATION_MISMATCH', 'exactly two ordered observations (before and after) are required');
  }
  const expectedSource = OBSERVATION_SOURCE_BY_CLASS[record.observationClass] || null;
  const seenIds = new Set();
  const normalized = [];
  for (let index = 0; index < observations.items.length; index += 1) {
    const item = observations.items[index];
    if (!isPlainObject(item)) {
      return failure('OBSERVATION_MISMATCH', `observation ${index + 1} is malformed`);
    }
    const expectedRole = index === 0 ? 'before' : 'after';
    if (item.role !== expectedRole) {
      return failure('OBSERVATION_MISMATCH', `observation ${index + 1} role must be ${expectedRole}`);
    }
    if (!isNonEmptyString(item.id)) {
      return failure('OBSERVATION_MISMATCH', `observation ${index + 1} id is missing`);
    }
    const id = item.id.trim();
    if (/[\r\n]/.test(id)) {
      return failure('OBSERVATION_MISMATCH', `observation ${index + 1} id contains a line break`);
    }
    if (seenIds.has(id)) {
      return failure('OBSERVATION_MISMATCH', `observation id ${id} is duplicated`);
    }
    seenIds.add(id);
    if (!Number.isInteger(item.order)) {
      return failure('OBSERVATION_MISMATCH', `observation ${id} order is missing or not an integer`);
    }
    if (!isSha256(item.sha256)) {
      return failure('OBSERVATION_MISMATCH', `observation ${id} SHA-256 is missing or malformed`);
    }
    if (!isNonEmptyString(item.source)) {
      return failure('OBSERVATION_MISMATCH', `observation ${id} source is missing`);
    }
    if (expectedSource && item.source !== expectedSource) {
      return failure(
        'OBSERVATION_MISMATCH',
        `observation ${id} source ${item.source} does not match ${record.observationClass}`,
      );
    }
    if (item.capturedAt !== undefined && !isIsoTimestamp(item.capturedAt)) {
      return failure('OBSERVATION_MISMATCH', `observation ${id} capturedAt timestamp is malformed`);
    }
    const resourceResult = validateObservationResource(item.resource, item.sha256);
    if (!resourceResult.ok) return resourceResult;
    normalized.push({ id, sha256: item.sha256, order: item.order, role: item.role });
  }
  if (!(normalized[0].order < normalized[1].order)) {
    return failure('OBSERVATION_MISMATCH', 'observation order values do not place before before after');
  }

  const inspectionId = isNonEmptyString(record.inspectionId) ? record.inspectionId.trim() : record.runId.trim();
  const computed = canonicalOrderedObservationDigest({
    inspectionId,
    observationClass: record.observationClass,
    before: normalized[0],
    after: normalized[1],
  });
  if (!computed) {
    return failure('OBSERVATION_DIGEST_MISMATCH', 'ordered observation digest could not be computed');
  }
  const recordDigest = normalizeDigest(record.approvedObservationsSha256);
  if (!recordDigest) {
    return failure('OBSERVATION_DIGEST_MISMATCH', 'record approvedObservationsSha256 is missing or malformed');
  }
  const envelopeDigest = normalizeDigest(verification.observationsSha256);
  if (!envelopeDigest) {
    return failure('OBSERVATION_DIGEST_MISMATCH', 'verification observationsSha256 is missing or malformed');
  }
  if (recordDigest !== computed) {
    return failure('OBSERVATION_DIGEST_MISMATCH', 'record approvedObservationsSha256 does not match the ordered observations');
  }
  if (envelopeDigest !== computed || envelopeDigest !== recordDigest) {
    return failure('OBSERVATION_DIGEST_MISMATCH', 'verification observationsSha256 does not match the ordered observations');
  }
  return { ok: true, digest: computed };
}

function validateAuthorization(record, routeDigest, nowMs, simulatedEvidence) {
  const authorization = record.authorization;
  if (authorization === undefined) return { ok: true };
  if (!isPlainObject(authorization)) {
    return failure('INVALID_EVIDENCE', 'record authorization is malformed');
  }
  if (authorization.status !== undefined && authorization.status !== 'approved') {
    return failure('INVALID_EVIDENCE', 'operator authorization is not approved');
  }
  if (authorization.reused === true || (Number.isFinite(authorization.useCount) && authorization.useCount > 1)) {
    return failure('REPLAYED_EVIDENCE', 'operator authorization was already used');
  }
  if (authorization.oneUse !== undefined && authorization.oneUse !== true) {
    return failure('INVALID_EVIDENCE', 'operator authorization is not one-use');
  }
  if (authorization.simulated === true && !simulatedEvidence) {
    return failure('FIXTURE_UPGRADE_REJECTED', 'simulated authorization cannot support captured evidence');
  }
  if (authorization.approvedAt !== undefined && !isIsoTimestamp(authorization.approvedAt)) {
    return failure('INVALID_EVIDENCE', 'authorization approvedAt timestamp is malformed');
  }
  if (authorization.expiresAt !== undefined) {
    const expiresAt = timestampMs(authorization.expiresAt);
    if (expiresAt === null) {
      return failure('INVALID_EVIDENCE', 'authorization expiresAt timestamp is malformed');
    }
    if (Number.isFinite(nowMs) && nowMs > expiresAt) {
      return failure('INSPECTION_EXPIRED', 'operator authorization expired before delivery');
    }
  }
  if (authorization.routeDigest !== undefined) {
    const authRoute = normalizeDigest(authorization.routeDigest);
    if (!authRoute || !routeDigest || authRoute !== routeDigest) {
      return failure('ROUTE_MISMATCH', 'authorization route digest does not match the approved route');
    }
  }
  return { ok: true };
}

function validateEvidenceConsistency(record, verification, nowMs) {
  if (!isPlainObject(record)) {
    return failure('INVALID_EVIDENCE', 'inspection record must be a JSON object');
  }
  if (!isPlainObject(verification)) {
    return failure('INVALID_EVIDENCE', 'verification envelope must be a JSON object');
  }
  if (record.schema !== INSPECTION_RECORD_SCHEMA) {
    return failure('UNSUPPORTED_SCHEMA', `record schema must be ${INSPECTION_RECORD_SCHEMA}`);
  }
  if (verification.schema !== INSPECTION_VERIFICATION_SCHEMA) {
    return failure('UNSUPPORTED_SCHEMA', `verification schema must be ${INSPECTION_VERIFICATION_SCHEMA}`);
  }
  if (verification.ok !== true) {
    return failure('VERIFICATION_FAILED', 'verification envelope is not ok');
  }
  if (verification.replayed === true || record.replayed === true) {
    return failure('REPLAYED_EVIDENCE', 'replayed evidence cannot be delivered as fresh');
  }
  if (!isNonEmptyString(record.runId)) {
    return failure('RUN_ID_MISMATCH', 'record runId is missing');
  }
  const runId = record.runId.trim();
  if (record.inspectionId !== undefined && record.inspectionId !== runId) {
    return failure('RUN_ID_MISMATCH', 'record inspectionId does not match runId');
  }
  if (!isNonEmptyString(verification.runId) || verification.runId.trim() !== runId) {
    return failure('RUN_ID_MISMATCH', 'verification runId does not match the record');
  }
  if (record.provenance === 'imported' || record.executionMode === 'imported-replay') {
    return failure('REPLAYED_EVIDENCE', 'imported or replay evidence cannot be delivered through the host path');
  }

  const evidenceKind = record.evidenceKind;
  if (evidenceKind !== 'fixture' && evidenceKind !== 'captured') {
    return failure('EVIDENCE_KIND_MISMATCH', 'record evidenceKind must be fixture or captured');
  }
  if (verification.evidenceKind !== evidenceKind) {
    return failure('EVIDENCE_KIND_MISMATCH', 'verification evidenceKind does not match the record');
  }
  const simulatedEvidence = evidenceKind === 'fixture';

  if (typeof verification.simulated !== 'undefined' && typeof verification.simulated !== 'boolean') {
    return failure('SIMULATED_FLAG_MISMATCH', 'verification simulated flag must be boolean');
  }
  if (record.simulatedPrototype !== undefined && typeof record.simulatedPrototype !== 'boolean') {
    return failure('SIMULATED_FLAG_MISMATCH', 'record simulatedPrototype flag must be boolean');
  }
  if (record.simulated !== undefined && typeof record.simulated !== 'boolean') {
    return failure('SIMULATED_FLAG_MISMATCH', 'record simulated flag must be boolean');
  }
  if (simulatedEvidence) {
    if (verification.simulated !== true) {
      return failure('SIMULATED_FLAG_MISMATCH', 'fixture evidence requires a simulated verification envelope');
    }
    if (record.simulatedPrototype === false || record.simulated === false) {
      return failure('SIMULATED_FLAG_MISMATCH', 'fixture record cannot deny its simulated marker');
    }
  } else {
    if (verification.simulated === true || record.simulatedPrototype === true || record.simulated === true) {
      return failure('FIXTURE_UPGRADE_REJECTED', 'simulated evidence cannot be upgraded to captured host verification');
    }
    if (
      isPlainObject(record.sandbox) &&
      (record.sandbox.simulated === true ||
        record.sandbox.enforcedBy === 'offline-simulation' ||
        record.sandbox.executed === false ||
        (typeof record.sandbox.denialLabel === 'string' && /SIMULATED/i.test(record.sandbox.denialLabel)))
    ) {
      return failure('FIXTURE_UPGRADE_REJECTED', 'simulated sandbox markers cannot support captured evidence');
    }
    if (isPlainObject(record.hostVerification) && record.hostVerification.outcome === 'verified-offline-synthetic') {
      return failure('FIXTURE_UPGRADE_REJECTED', 'offline-synthetic verification outcome cannot support captured evidence');
    }
    if (record.trustedExecution === false || record.hostVerified === false) {
      return failure('CONTRADICTORY_EVIDENCE', 'captured evidence cannot carry false trust claims');
    }
  }

  const executionMode = verification.executionMode;
  if (
    executionMode !== 'offline-synthetic' &&
    executionMode !== 'openshell-captured' &&
    executionMode !== 'recorded-photograph'
  ) {
    if (executionMode === 'imported-replay') {
      return failure('REPLAYED_EVIDENCE', 'imported-replay execution mode cannot be delivered');
    }
    return failure('EXECUTION_MODE_MISMATCH', 'verification executionMode is missing or unsupported');
  }
  if (record.executionMode !== undefined && record.executionMode !== executionMode) {
    return failure('EXECUTION_MODE_MISMATCH', 'record executionMode does not match the verification envelope');
  }
  if (simulatedEvidence && executionMode !== 'offline-synthetic') {
    return failure('EXECUTION_MODE_MISMATCH', 'fixture evidence requires offline-synthetic executionMode');
  }
  if (!simulatedEvidence && executionMode === 'offline-synthetic') {
    return failure('FIXTURE_UPGRADE_REJECTED', 'captured evidence cannot use offline-synthetic executionMode');
  }
  if (record.executionMode === undefined) {
    if (simulatedEvidence) {
      return failure('EXECUTION_MODE_MISMATCH', 'simulated record executionMode is missing');
    }
    // Legacy captured OpenShell handoffs predate the additive executionMode
    // field; the envelope still carries openshell-captured.
  }

  const scope = record.evidenceScope;
  if (!isNonEmptyString(scope)) {
    return failure('INVALID_EVIDENCE', 'record evidenceScope is missing');
  }
  if (simulatedEvidence) {
    if (scope !== 'simulated-enforcement-synthetic' && scope !== 'synthetic-fixture') {
      return failure('FIXTURE_UPGRADE_REJECTED', 'fixture evidence cannot claim a captured or photographic scope');
    }
  } else if (scope !== 'openshell-enforced-synthetic' && scope !== 'recorded-photo') {
    if (scope !== 'openshell-enforced-dedicated') {
      return failure('CONTRADICTORY_EVIDENCE', 'captured evidence has a contradictory evidenceScope');
    }
  }

  if (!isNonEmptyString(record.observationClass)) {
    return failure('OBSERVATION_MISMATCH', 'record observationClass is missing');
  }
  const photoClass = record.observationClass === 'recorded-photo';
  const syntheticClass =
    record.observationClass === 'synthetic-development' || record.observationClass === 'synthetic-fixture';
  if (!photoClass && !syntheticClass) {
    return failure('OBSERVATION_MISMATCH', 'record observationClass is not supported');
  }
  if (record.photographicRecognition !== undefined && typeof record.photographicRecognition !== 'boolean') {
    return failure('CONTRADICTORY_EVIDENCE', 'record photographicRecognition must be boolean');
  }
  if (photoClass) {
    if (scope !== 'recorded-photo' || record.photographicRecognition !== true) {
      return failure('CONTRADICTORY_EVIDENCE', 'recorded-photo observations require recorded-photo scope and recognition');
    }
    if (simulatedEvidence) {
      return failure('FIXTURE_UPGRADE_REJECTED', 'fixture evidence cannot claim recorded photographs');
    }
  } else {
    if (record.photographicRecognition === true) {
      return failure('CONTRADICTORY_EVIDENCE', 'synthetic observations cannot claim photographic recognition');
    }
    if (scope === 'recorded-photo') {
      return failure('CONTRADICTORY_EVIDENCE', 'recorded-photo scope requires recorded-photo observations');
    }
  }
  if (
    verification.photographicRecognition !== undefined &&
    (typeof verification.photographicRecognition !== 'boolean' ||
      verification.photographicRecognition !== (record.photographicRecognition === true))
  ) {
    return failure('CONTRADICTORY_EVIDENCE', 'verification photographicRecognition does not match the record');
  }

  const dedicatedClaimed =
    record.dedicatedOpenClaw === true ||
    record.inspector === DEDICATED_INSPECTOR ||
    verification.inspector === DEDICATED_INSPECTOR ||
    verification.dedicatedOpenClaw === true ||
    scope === 'openshell-enforced-dedicated';
  const photographicClaimed =
    record.photographicRecognition === true ||
    verification.photographicRecognition === true ||
    photoClass ||
    scope === 'recorded-photo';
  if (photographicClaimed && !dedicatedClaimed) {
    return failure('CONTRADICTORY_EVIDENCE', 'photographic recognition requires a dedicated OpenClaw inspector');
  }
  if (simulatedEvidence && (dedicatedClaimed || photographicClaimed)) {
    return failure('FIXTURE_UPGRADE_REJECTED', 'fixture or simulated evidence cannot claim dedicated OpenClaw or photographs');
  }
  if (dedicatedClaimed) {
    const dedicated = validateDedicatedEvidence(record, verification, {
      evidenceKind,
      executionMode,
      simulatedEvidence,
      photoClass,
      scope,
    });
    if (!dedicated.ok) return dedicated;
  }

  if (isNonEmptyString(verification.inspector)) {
    if (verification.inspector === 'standalone-openshell-workload') {
      if (
        verification.dedicatedOpenClaw !== false ||
        verification.photographicRecognition === true ||
        record.photographicRecognition === true ||
        record.dedicatedOpenClaw === true ||
        record.evidenceScope !== 'openshell-enforced-synthetic' ||
        executionMode !== 'openshell-captured' ||
        verification.denialErrno === undefined
      ) {
        return failure('CONTRADICTORY_EVIDENCE', 'standalone capture scope or integrity mismatch');
      }
    }
  } else {
    return failure('INVALID_EVIDENCE', 'verification inspector identity is missing');
  }
  if (verification.dedicatedOpenClaw !== undefined && typeof verification.dedicatedOpenClaw !== 'boolean') {
    return failure('CONTRADICTORY_EVIDENCE', 'verification dedicatedOpenClaw flag must be boolean');
  }
  if (!dedicatedClaimed && verification.dedicatedOpenClaw === true) {
    return failure('CONTRADICTORY_EVIDENCE', 'verification dedicatedOpenClaw flag is invalid');
  }
  if (!isNonEmptyString(verification.verifier)) {
    return failure('INVALID_EVIDENCE', 'verification verifier identity is missing');
  }
  if (simulatedEvidence && verification.inspector !== 'offline-synthetic-harness') {
    return failure('SIMULATED_FLAG_MISMATCH', 'simulated verification must come from the offline synthetic harness');
  }
  if (verification.verifiedAt !== undefined && !isIsoTimestamp(verification.verifiedAt)) {
    return failure('STALE_EVIDENCE', 'verification verifiedAt timestamp is malformed');
  }

  if (simulatedEvidence) {
    if (record.hostVerified === true || record.trustedExecution === true) {
      return failure('FIXTURE_UPGRADE_REJECTED', 'fixture evidence cannot claim host-verified execution');
    }
    if (isPlainObject(record.hostVerification)) {
      if (
        record.hostVerification.verified === true ||
        (record.hostVerification.outcome !== undefined &&
          record.hostVerification.outcome !== 'verified-offline-synthetic')
      ) {
        return failure('FIXTURE_UPGRADE_REJECTED', 'fixture record host verification claim is not simulated');
      }
    }
    if (isPlainObject(record.sandbox)) {
      if (record.sandbox.simulated === false) {
        return failure('SIMULATED_FLAG_MISMATCH', 'fixture sandbox must be marked simulated');
      }
      if (record.sandbox.executed === true) {
        return failure('FIXTURE_UPGRADE_REJECTED', 'fixture evidence cannot claim a real sandbox executed');
      }
      if (record.sandbox.enforcedBy !== undefined && record.sandbox.enforcedBy !== 'offline-simulation') {
        return failure('FIXTURE_UPGRADE_REJECTED', 'fixture sandbox enforcement must be offline-simulation');
      }
      if (
        record.sandbox.denialLabel !== undefined &&
        (!isNonEmptyString(record.sandbox.denialLabel) || !/SIMULATED/i.test(record.sandbox.denialLabel))
      ) {
        return failure('FIXTURE_UPGRADE_REJECTED', 'fixture sandbox denial label must be explicitly simulated');
      }
    }
  } else {
    if (record.evidenceScope === 'openshell-enforced-synthetic') {
      const shell = record.openshell;
      if (isPlainObject(shell)) {
        if (shell.denied !== true) {
          return failure('CONTRADICTORY_EVIDENCE', 'captured OpenShell evidence is not marked denied');
        }
        if (shell.hashUnchanged !== true) {
          return failure('CONTRADICTORY_EVIDENCE', 'captured OpenShell evidence is not marked hash unchanged');
        }
        if (shell.fallback !== false && shell.fallback !== undefined) {
          return failure('CONTRADICTORY_EVIDENCE', 'captured OpenShell evidence must disable fallback');
        }
        if (shell.attempted === false || shell.unexpectedSuccess === true || shell.writeSucceeded === true) {
          return failure('CONTRADICTORY_EVIDENCE', 'captured OpenShell protected write unexpectedly succeeded');
        }
      } else if (!isPlainObject(record.sandbox)) {
        return failure('INVALID_EVIDENCE', 'captured OpenShell evidence is missing');
      }
    }
    if (isPlainObject(record.sandbox)) {
      if (record.sandbox.simulated === true || record.sandbox.enforcedBy === 'offline-simulation') {
        return failure('FIXTURE_UPGRADE_REJECTED', 'simulated sandbox evidence cannot be captured evidence');
      }
      if (record.sandbox.denialLabel !== undefined && /SIMULATED/i.test(String(record.sandbox.denialLabel))) {
        return failure('FIXTURE_UPGRADE_REJECTED', 'simulated denial label cannot be captured evidence');
      }
    }
  }

  const manifest = gatherManifestDigests(record);
  if (!manifest.ok) return manifest;
  if (!Object.prototype.hasOwnProperty.call(verification, 'manifestSha256')) {
    return failure('MANIFEST_MISMATCH', 'verification manifestSha256 is missing');
  }
  let envelopeManifest = null;
  if (verification.manifestSha256 !== null) {
    envelopeManifest = normalizeDigest(verification.manifestSha256);
    if (!envelopeManifest) {
      return failure('MANIFEST_MISMATCH', 'verification manifestSha256 is malformed');
    }
  }
  if (envelopeManifest !== manifest.manifestSha256) {
    return failure('MANIFEST_MISMATCH', 'verification manifestSha256 does not match the record');
  }

  const route = gatherRouteDigest(record);
  if (!route.ok) return route;
  const envelopeRouteRaw = verification.routeDigest;
  if (envelopeRouteRaw !== undefined && envelopeRouteRaw !== null) {
    const envelopeRoute = normalizeDigest(envelopeRouteRaw);
    if (!envelopeRoute) {
      return failure('ROUTE_MISMATCH', 'verification routeDigest is malformed');
    }
    if (!route.digest || envelopeRoute !== route.digest) {
      return failure('ROUTE_MISMATCH', 'verification routeDigest does not match the record');
    }
  } else if (route.digest) {
    if (!simulatedEvidence) {
      return failure('ROUTE_MISMATCH', 'verification routeDigest is missing');
    }
    return failure('ROUTE_MISMATCH', 'verification routeDigest is missing');
  } else if (simulatedEvidence) {
    return failure('ROUTE_MISMATCH', 'simulated record route digest is missing');
  }
  if (isPlainObject(record.approvedRoute) && record.approvedRoute.segments !== undefined) {
    if (!Array.isArray(record.approvedRoute.segments)) {
      return failure('ROUTE_MISMATCH', 'approved route segments are malformed');
    }
  }
  if (isPlainObject(record.kitchenDetour)) {
    const before = record.kitchenDetour.missionDigestBefore;
    const after = record.kitchenDetour.missionDigestAfter;
    if (before !== undefined || after !== undefined) {
      const beforeDigest = normalizeDigest(before);
      const afterDigest = normalizeDigest(after);
      if (!beforeDigest || !afterDigest || beforeDigest !== afterDigest) {
        return failure('ROUTE_MISMATCH', 'approved mission digest changed or is missing');
      }
      if (route.digest && beforeDigest !== route.digest) {
        return failure('ROUTE_MISMATCH', 'approved mission digest does not match the route digest');
      }
    }
  }
  if (
    record.approvedRouteDigestBeforeRejection !== undefined ||
    record.approvedRouteDigestAfterRejection !== undefined
  ) {
    const beforeDigest = normalizeDigest(record.approvedRouteDigestBeforeRejection);
    const afterDigest = normalizeDigest(record.approvedRouteDigestAfterRejection);
    if (!beforeDigest || !afterDigest || beforeDigest !== afterDigest) {
      return failure('ROUTE_MISMATCH', 'approved route digest changed after rejection');
    }
    if (route.digest && beforeDigest !== route.digest) {
      return failure('ROUTE_MISMATCH', 'approved route history digest does not match the route');
    }
  }

  const errno = gatherErrno(record);
  if (!errno.ok) return errno;
  if (errno.errno === null) {
    return failure('ERRNO_MISMATCH', 'record denial errno is missing');
  }
  if (simulatedEvidence && scope === 'simulated-enforcement-synthetic' && errno.errno !== 13) {
    return failure('ERRNO_MISMATCH', 'simulated enforcement denial must record errno 13');
  }
  if (verification.denialErrno !== errno.errno) {
    return failure('ERRNO_MISMATCH', 'verification denialErrno does not match the record');
  }

  if (!record.authorization || !record.completedAt || !record.executionMode) {
    return failure('INVALID_EVIDENCE', 'complete inspection authorization, mode and completion required');
  }
  if (!isIsoTimestamp(record.issuedAt)) {
    return failure('STALE_EVIDENCE', 'record issuedAt timestamp is missing or malformed');
  }
  if (!isIsoTimestamp(record.expiresAt)) {
    return failure('STALE_EVIDENCE', 'record expiresAt timestamp is missing or malformed');
  }
  const issuedAt = timestampMs(record.issuedAt);
  const expiresAt = timestampMs(record.expiresAt);
  if (issuedAt > expiresAt) {
    return failure('STALE_EVIDENCE', 'record issuedAt timestamp is after expiry');
  }
  if (record.completedAt !== undefined) {
    const completedAt = timestampMs(record.completedAt);
    if (completedAt === null) {
      return failure('STALE_EVIDENCE', 'record completedAt timestamp is malformed');
    }
    if (completedAt < issuedAt || completedAt > expiresAt) {
      return failure('STALE_EVIDENCE', 'record completion timestamp is outside the issue/expiry window');
    }
  }
  if (!isIsoTimestamp(verification.verifiedAt)) {
    return failure('STALE_EVIDENCE', 'verification verifiedAt timestamp is missing or malformed');
  }
  const verifiedAt = timestampMs(verification.verifiedAt);
  if (verifiedAt < issuedAt || verifiedAt > expiresAt) {
    return failure('STALE_EVIDENCE', 'verification timestamp is outside the issue/expiry window');
  }
  if (Number.isFinite(nowMs)) {
    if (nowMs > expiresAt) {
      return failure('INSPECTION_EXPIRED', 'inspection record expired before delivery');
    }
    if (nowMs + MAX_CLOCK_SKEW_MS < issuedAt) {
      return failure('STALE_EVIDENCE', 'inspection record issued in the future');
    }
    if (verifiedAt > nowMs + MAX_CLOCK_SKEW_MS) {
      return failure('STALE_EVIDENCE', 'verification timestamp is in the future');
    }
    if (nowMs - verifiedAt > MAX_INSPECTION_AGE_MS) {
      return failure('INSPECTION_STALE', 'verification timestamp is stale');
    }
    if (nowMs - issuedAt > MAX_INSPECTION_AGE_MS) {
      return failure('INSPECTION_STALE', 'inspection timestamp is stale');
    }
  }

  const auth = validateAuthorization(record, route.digest, nowMs, simulatedEvidence);
  if (!auth.ok) return auth;

  const finding = validateFindingRecord(record);
  if (!finding.ok) return finding;
  const envelopeFinding = validateEnvelopeFinding(record, verification, true);
  if (!envelopeFinding.ok) return envelopeFinding;

  const observations = validateObservations(record, verification);
  if (!observations.ok) return observations;

  return {
    ok: true,
    simulated: simulatedEvidence,
    digest: observations.digest,
  };
}

function readBoundedJsonFile(dir, filename, label) {
  const filePath = path.join(dir, filename);
  let stats;
  try {
    stats = fs.lstatSync(filePath);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return failure('EVIDENCE_MISSING', `${label} file ${filename} is missing`);
    }
    return failure('EVIDENCE_UNREADABLE', `${label} file ${filename} is unreadable`);
  }
  if (stats.isSymbolicLink()) {
    return failure('SYMLINK_REJECTED', `${label} file ${filename} must not be a symlink`);
  }
  if (!stats.isFile()) {
    return failure('EVIDENCE_UNREADABLE', `${label} file ${filename} is not a regular file`);
  }
  if (stats.size > MAX_EVIDENCE_FILE_BYTES) {
    return failure('EVIDENCE_TOO_LARGE', `${label} file ${filename} exceeds ${MAX_EVIDENCE_FILE_BYTES} bytes`);
  }
  if (stats.size === 0) {
    return failure('MALFORMED_EVIDENCE', `${label} file ${filename} is empty`);
  }

  let realDir;
  let realFile;
  try {
    realDir = fs.realpathSync(dir);
    realFile = fs.realpathSync(filePath);
  } catch {
    return failure('EVIDENCE_UNREADABLE', `${label} file ${filename} could not be resolved`);
  }
  if (path.dirname(realFile) !== realDir || path.basename(realFile) !== filename) {
    return failure('PATH_ESCAPE_REJECTED', `${label} file ${filename} escapes the configured delivery directory`);
  }

  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
  let fd;
  try {
    fd = fs.openSync(filePath, flags);
  } catch (error) {
    if (error && error.code === 'ELOOP') {
      return failure('SYMLINK_REJECTED', `${label} file ${filename} must not be a symlink`);
    }
    if (error && error.code === 'ENOENT') {
      return failure('EVIDENCE_MISSING', `${label} file ${filename} is missing`);
    }
    return failure('EVIDENCE_UNREADABLE', `${label} file ${filename} is unreadable`);
  }
  let text;
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile()) {
      return failure('EVIDENCE_UNREADABLE', `${label} file ${filename} is not a regular file`);
    }
    if (opened.size > MAX_EVIDENCE_FILE_BYTES) {
      return failure('EVIDENCE_TOO_LARGE', `${label} file ${filename} exceeds ${MAX_EVIDENCE_FILE_BYTES} bytes`);
    }
    const buffer = Buffer.alloc(opened.size + 1);
    const bytesRead = fs.readSync(fd, buffer, 0, opened.size + 1, 0);
    if (bytesRead > MAX_EVIDENCE_FILE_BYTES) {
      return failure('EVIDENCE_TOO_LARGE', `${label} file ${filename} exceeds ${MAX_EVIDENCE_FILE_BYTES} bytes`);
    }
    text = buffer.subarray(0, bytesRead).toString('utf8');
  } catch {
    return failure('EVIDENCE_UNREADABLE', `${label} file ${filename} is unreadable`);
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // Ignore close failure after the explicit read outcome is known.
    }
  }
  if (!text.trim()) {
    return failure('MALFORMED_EVIDENCE', `${label} file ${filename} is empty`);
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return failure('MALFORMED_EVIDENCE', `${label} file ${filename} is not valid JSON`);
  }
}

/**
 * Read and validate the fixed widget record and separate verification
 * envelope from one explicitly configured directory.
 *
 * Returns either:
 *   { ok: true, record, verification, simulated }
 * or:
 *   { ok: false, code, message }
 */
function loadInspectionDelivery({ directory, nowMs = Date.now() } = {}) {
  if (typeof directory !== 'string' || !directory.trim()) {
    return failure('INVALID_DELIVERY_DIRECTORY', 'inspectionDeliveryDir must be a non-empty path');
  }
  const configured = directory.trim();
  if (!path.isAbsolute(configured)) {
    return failure('INVALID_DELIVERY_DIRECTORY', 'inspectionDeliveryDir must be an absolute path');
  }
  if (configured.includes('\0') || configured.split(/[\\/]+/).includes('..')) {
    return failure('PATH_ESCAPE_REJECTED', 'inspectionDeliveryDir must not contain path traversal segments');
  }
  let dirStats;
  try {
    dirStats = fs.lstatSync(configured);
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return failure('EVIDENCE_MISSING', 'configured inspection delivery directory is missing');
    }
    return failure('EVIDENCE_UNREADABLE', 'configured inspection delivery directory is unreadable');
  }
  if (dirStats.isSymbolicLink()) {
    return failure('SYMLINK_REJECTED', 'inspection delivery directory must not be a symlink');
  }
  if (!dirStats.isDirectory()) {
    return failure('INVALID_DELIVERY_DIRECTORY', 'inspectionDeliveryDir is not a directory');
  }

  const recordFile = readBoundedJsonFile(configured, RECORD_FILENAME, 'inspection record');
  if (!recordFile.ok) return recordFile;
  const verificationFile = readBoundedJsonFile(configured, VERIFICATION_FILENAME, 'verification envelope');
  if (!verificationFile.ok) return verificationFile;

  const consistency = validateEvidenceConsistency(recordFile.value, verificationFile.value, nowMs);
  if (!consistency.ok) return consistency;
  return {
    ok: true,
    record: recordFile.value,
    verification: verificationFile.value,
    simulated: consistency.simulated,
  };
}

function notConfiguredResponse() {
  return {
    ok: true,
    schema: INSPECTION_DELIVERY_SCHEMA,
    available: false,
    reason: 'not-configured',
  };
}

function resolveNowMs(now) {
  if (typeof now === 'number' && Number.isFinite(now)) return now;
  if (typeof now === 'function') {
    const value = now();
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return Date.now();
}

function createInspectionDeliveryHandler({ getDeliveryDir, now = undefined } = {}) {
  return async ({ params, respond, assertHandlerCurrent }) => {
    if (!isPlainObject(params) || Object.keys(params).length !== 0) {
      respond(false, undefined, {
        code: 'INVALID_REQUEST',
        message: 'clawcopter.inspection accepts only {}; configure pluginConfig.inspectionDeliveryDir',
      });
      return;
    }
    const configured = typeof getDeliveryDir === 'function' ? getDeliveryDir() : undefined;
    if (configured === undefined || configured === null) {
      respond(true, notConfiguredResponse());
      return;
    }
    if (typeof configured !== 'string' || !configured.trim()) {
      respond(true, notConfiguredResponse());
      return;
    }
    const nowMs = resolveNowMs(now);
    const loaded = loadInspectionDelivery({ directory: configured, nowMs });
    assertHandlerCurrent?.();
    if (!loaded.ok) {
      respond(false, undefined, { code: loaded.code, message: loaded.message });
      return;
    }
    respond(true, {
      ok: true,
      schema: INSPECTION_DELIVERY_SCHEMA,
      available: true,
      trustedHost: true,
      deliveredAt: new Date(nowMs).toISOString(),
      simulated: loaded.simulated,
      record: loaded.record,
      verification: loaded.verification,
    });
  };
}

module.exports = {
  INSPECTION_DELIVERY_SCHEMA,
  INSPECTION_RECORD_SCHEMA,
  INSPECTION_VERIFICATION_SCHEMA,
  MAX_EVIDENCE_FILE_BYTES,
  MAX_INSPECTION_AGE_MS,
  MAX_OBSERVATION_BYTES,
  ORDERED_OBSERVATIONS_DIGEST_PREFIX,
  canonicalOrderedObservationDigest,
  createInspectionDeliveryHandler,
  loadInspectionDelivery,
  notConfiguredResponse,
};
