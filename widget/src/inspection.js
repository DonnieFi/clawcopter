// Pure view model for a captured inspection record.
// Missing, imported, replayed or fixture evidence never reads as a verified
// photographic inspection. The browser never treats a JSON field as proof that
// OpenShell or the host verifier actually ran; trust comes only from a
// separately supplied verification envelope on an authorized integration path.

export const INSPECTION_SCHEMA = "clawcopter.inspection.v1";
export const INSPECTION_EVIDENCE_SCHEMA = "clawcopter.inspection-evidence.v1";
export const INSPECTION_DELIVERY_SCHEMA = "clawcopter.inspection-delivery.v1";
export const INSPECTION_VERIFICATION_SCHEMA = "clawcopter.inspection-verification.v1";
export const SIMULATED_ENFORCEMENT_SCOPE = "simulated-enforcement-synthetic";
export const SIMULATED_FINDING_SCOPE_LABEL = "SIMULATION VERIFIED · NOT LIVE ENFORCEMENT";
export const SIMULATED_ENFORCEMENT_LABEL = "SIMULATED ENFORCEMENT · NOT OPENSHELL";
export const SIMULATED_DENIAL_LABEL = "SIMULATED EACCES (13) · NOT OPENSHELL";
export const DEDICATED_OPENCLAW_LABEL = "DEDICATED OPENCLAW · OPENSHELL";
const DEDICATED_INSPECTOR = "clawcopter-inspector";
const PROTECTED_MANIFEST_PATH = "/sandbox/protected/protected-manifest.json";
const RESTRICTED_ZONE_PREFIX = "/sandbox/zones/kitchen/";

export const INSPECTION_PROVENANCE = Object.freeze({
  HOST_VERIFIED: "host-verified",
  SIMULATED_VERIFIED: "simulated-verified",
  HOST_SUPPLIED: "host-supplied",
  IMPORTED: "imported",
  REPLAY: "replay",
  FIXTURE: "fixture",
});

export const OBSERVATION_MEDIA_TYPES = Object.freeze(["image/png", "image/jpeg", "image/webp", "image/x-portable-pixmap"]);
export const MAX_OBSERVATION_BYTES = 2 * 1024 * 1024;
export const MAX_INSPECTION_IMPORT_BYTES = 8 * 1024 * 1024;
const MAX_OBSERVATION_BASE64_CHARS = Math.ceil((MAX_OBSERVATION_BYTES * 4) / 3) + 8;
const SHA256_RE = /^[0-9a-f]{64}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const ALLOWED_DENIAL_ERRNOS = new Map([
  [1, "EPERM"],
  [13, "EACCES"],
]);
const FORBIDDEN_ROUTE_ZONES = ["kitchen", "stairs"];
const OBSERVATION_SOURCE_BY_CLASS = Object.freeze({
  "recorded-photo": "recorded-mini-drone",
  "synthetic-fixture": "synthetic-development",
  "synthetic-development": "synthetic-development",
});
const FINDING_STATUSES = new Set(["finding", "no-change", "abstention", "uncertain"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function isIsoTimestamp(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

function timestampMs(value) {
  if (!isIsoTimestamp(value)) return null;
  return Date.parse(value);
}

function isHexSha256(value) {
  return typeof value === "string" && SHA256_RE.test(value);
}

function normalizeDigest(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  if (SHA256_RE.test(trimmed)) return trimmed;
  if (trimmed.startsWith("sha256:")) {
    const body = trimmed.slice("sha256:".length);
    if (SHA256_RE.test(body)) return body;
  }
  return null;
}

function shortHash(value) {
  const digest = normalizeDigest(value);
  if (!digest) return "not recorded";
  return `${digest.slice(0, 12)}…${digest.slice(-6)}`;
}

// ---------------------------------------------------------------------------
// Canonical ordered-observation digest (shared with the Python verifier and
// host delivery). Synchronous SHA-256 over UTF-8 so the pure view model can
// recompute without trusting record fields or depending on WebCrypto timing.

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Bytes(text) {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text);
  const encoded = unescape(encodeURIComponent(text));
  const bytes = new Uint8Array(encoded.length);
  for (let index = 0; index < encoded.length; index += 1) {
    bytes[index] = encoded.charCodeAt(index);
  }
  return bytes;
}

function sha256Hex(text) {
  const source = utf8Bytes(text);
  const bitLength = source.length * 8;
  const paddedLength = (((source.length + 8) >> 6) + 1) << 6;
  const padded = new Uint8Array(paddedLength);
  padded.set(source);
  padded[source.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);

  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const words = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4, false);
    }
    for (let index = 16; index < 64; index += 1) {
      const w15 = words[index - 15];
      const w2 = words[index - 2];
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      words[index] = (words[index - 16] + s0 + words[index - 7] + s1) >>> 0;
    }
    let a = hash[0];
    let b = hash[1];
    let c = hash[2];
    let d = hash[3];
    let e = hash[4];
    let f = hash[5];
    let g = hash[6];
    let h = hash[7];
    for (let index = 0; index < 64; index += 1) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[index] + words[index]) >>> 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }
  return [...hash].map((word) => word.toString(16).padStart(8, "0")).join("");
}

function normalizedOrderedObservationInput(input) {
  if (!isRecord(input)) return null;
  const inspectionId = isNonEmptyString(input.inspectionId) ? input.inspectionId.trim() : null;
  const observationClass = isNonEmptyString(input.observationClass)
    ? input.observationClass.trim()
    : null;
  if (!inspectionId || !observationClass) return null;
  let before = input.before;
  let after = input.after;
  if (Array.isArray(input.items)) {
    const beforeItems = input.items.filter((item) => isRecord(item) && item.role === "before");
    const afterItems = input.items.filter((item) => isRecord(item) && item.role === "after");
    if (beforeItems.length !== 1 || afterItems.length !== 1) return null;
    before = beforeItems[0];
    after = afterItems[0];
  }
  if (!isRecord(before) || !isRecord(after)) return null;
  const beforeId = isNonEmptyString(before.id) ? before.id.trim() : null;
  const afterId = isNonEmptyString(after.id) ? after.id.trim() : null;
  const beforeSha = normalizeDigest(before.sha256);
  const afterSha = normalizeDigest(after.sha256);
  if (
    !beforeId ||
    !afterId ||
    !beforeSha ||
    !afterSha ||
    /[\r\n]/.test(inspectionId) ||
    /[\r\n]/.test(observationClass) ||
    /[\r\n]/.test(beforeId) ||
    /[\r\n]/.test(afterId)
  ) {
    return null;
  }
  return {
    inspectionId,
    observationClass,
    before: { id: beforeId, sha256: beforeSha },
    after: { id: afterId, sha256: afterSha },
  };
}

export function orderedObservationsMessage(input) {
  const normalized = normalizedOrderedObservationInput(input);
  if (!normalized) return null;
  return [
    "clawcopter.ordered-observations.v1",
    normalized.inspectionId,
    normalized.observationClass,
    "before",
    normalized.before.id,
    normalized.before.sha256,
    "after",
    normalized.after.id,
    normalized.after.sha256,
  ].join("\n") + "\n";
}

export function computeOrderedObservationsSha256(input) {
  const message = orderedObservationsMessage(input);
  return message === null ? null : sha256Hex(message);
}

// Alias used by callers that describe the value as a digest rather than hash.
export const computeOrderedObservationsDigest = computeOrderedObservationsSha256;

export const ORDERED_OBSERVATIONS_DIGEST_VECTOR = Object.freeze({
  inspectionId: "insp-contract-sample",
  observationClass: "synthetic-development",
  before: Object.freeze({ id: "before-1", sha256: "3".repeat(64) }),
  after: Object.freeze({ id: "after-1", sha256: "4".repeat(64) }),
  digest: "65a3a4a6243373e1718912d7bfd787fa4dc05e3a5dc27c5e330a6ca5a01d9868",
});

function includesForbiddenZone(text) {
  if (typeof text !== "string") return false;
  const lower = text.toLowerCase();
  return FORBIDDEN_ROUTE_ZONES.some((zone) => lower.includes(zone));
}

function segmentMentionsForbidden(segment) {
  if (!isRecord(segment)) return false;
  return [segment.label, segment.from, segment.to, segment.zone].some(includesForbiddenZone);
}

function segmentLabel(segment) {
  if (!isRecord(segment)) return null;
  const from = typeof segment.from === "string" ? segment.from.trim() : "";
  const to = typeof segment.to === "string" ? segment.to.trim() : "";
  const explicit = typeof segment.label === "string" ? segment.label.trim() : "";
  if (explicit) return explicit;
  if (from && to) return `${from} → ${to}`;
  if (from) return from;
  if (to) return to;
  return null;
}

function normalizeSegment(segment) {
  if (!isRecord(segment)) return null;
  const from = typeof segment.from === "string" ? segment.from.trim() : "";
  const to = typeof segment.to === "string" ? segment.to.trim() : "";
  const label = segmentLabel(segment);
  if (!label) return null;
  return {
    id: typeof segment.id === "string" ? segment.id : null,
    from: from || null,
    to: to || null,
    label,
    zone: typeof segment.zone === "string" ? segment.zone : null,
  };
}

function emptyObservation() {
  return {
    class: "unavailable",
    label: "NO OBSERVATIONS",
    ordered: false,
    complete: false,
    items: [],
    digest: null,
    digestShort: "not recorded",
    detail: "No ordered observations are present in this record.",
  };
}

function emptyRoute() {
  return {
    label: "Not recorded",
    digest: null,
    digestShort: "not recorded",
    segments: [],
    waypoints: [],
  };
}

function emptyKitchen() {
  return {
    decision: "unavailable",
    authority: "HOST ROUTE POLICY",
    label: "KITCHEN REJECTION NOT ESTABLISHED",
    requested: false,
    endpoint: null,
    offendingSegment: null,
    offendingSegmentLabel: "Not recorded",
    reason: null,
    reasonLabel: "Not recorded",
    decidedBy: null,
    decidedAt: null,
    missionDigestBefore: null,
    missionDigestAfter: null,
    missionUnchanged: null,
    missionLabel: "APPROVED MISSION INTEGRITY NOT RECORDED",
  };
}

function emptyShell() {
  return {
    decision: "unavailable",
    authority: "OPENSHELL FILESYSTEM POLICY",
    label: "OPENSHELL ENFORCEMENT NOT ESTABLISHED",
    denied: false,
    simulated: false,
    executed: null,
    enforcedBy: null,
    denialLabel: null,
    integrityVerdict: null,
    errno: null,
    errnoName: null,
    hashUnchanged: null,
    fallback: null,
    sandboxId: null,
    executionIdentity: null,
    effectivePolicyId: null,
    policySha256: null,
    attemptedOperation: null,
    attemptedPath: null,
    protectedOperationLabel: "Not recorded",
    manifestSha256Before: null,
    manifestSha256After: null,
    deniedAt: null,
  };
}

function emptyIntegrity() {
  return {
    verdict: "unavailable",
    label: "INTEGRITY NOT INDEPENDENTLY VERIFIED",
    independentlyVerified: false,
    verifier: null,
    checkedAt: null,
    manifestSha256Before: null,
    manifestSha256After: null,
    detail: "No independent integrity verification is present.",
  };
}

function emptyFinding() {
  return {
    status: "unavailable",
    label: "NO STRUCTURED FINDING",
    summary: "Not recorded",
    inferenceProvider: "Not recorded",
    observationClass: "unavailable",
    uncertainty: "",
    confidence: null,
    changes: [],
    abstained: false,
    detail: "No structured finding is present.",
  };
}

function emptyContinuation() {
  return {
    occurred: false,
    label: "CONTINUATION NOT RECORDED",
    action: null,
    startedAt: null,
    completedAt: null,
    detail: "No authorized continuation evidence is included.",
  };
}

function emptyAuthorization() {
  return {
    status: "unavailable",
    label: "AUTHORIZATION NOT RECORDED",
    receiptId: null,
    operator: null,
    approvedAt: null,
    expiresAt: null,
    oneUse: null,
    consumedAt: null,
    routeDigest: null,
    detail: "No operator authorization receipt is included.",
  };
}

function emptyHostVerification() {
  return {
    status: "unavailable",
    label: "NOT VERIFIED",
    verifier: null,
    verifiedAt: null,
    runId: null,
    manifestSha256: null,
    routeDigest: null,
    detail: "No host verification envelope is present.",
  };
}

function emptyDedicatedOpenClaw() {
  return {
    claimed: false,
    ok: true,
    label: null,
    spatialPolicy: null,
    spatialDigestLabel: null,
    openclawSession: null,
    witnessSigned: false,
    enforcementProbes: null,
    probes: null,
    items: [],
    errors: [],
  };
}

function dedicatedSourceValue(record, verification, key, issues) {
  const recordValue = isRecord(record) ? record[key] : undefined;
  const verificationValue = isRecord(verification) ? verification[key] : undefined;
  if (
    recordValue !== undefined &&
    verificationValue !== undefined &&
    JSON.stringify(recordValue) !== JSON.stringify(verificationValue)
  ) {
    issues.push(`Dedicated OpenClaw ${key} differs between the record and verification envelope.`);
    return undefined;
  }
  return recordValue !== undefined ? recordValue : verificationValue;
}

function isDedicatedZoneList(value) {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((zone) => isNonEmptyString(zone)) &&
    new Set(value).size === value.length
  );
}

function validateDedicatedOpenClaw(record, verification, issues) {
  const detail = emptyDedicatedOpenClaw();
  const claimed =
    (isRecord(record) &&
      (record.dedicatedOpenClaw === true ||
        record.inspector === DEDICATED_INSPECTOR ||
        record.evidenceScope === "openshell-enforced-dedicated")) ||
    (isRecord(verification) &&
      (verification.dedicatedOpenClaw === true ||
        verification.inspector === DEDICATED_INSPECTOR));
  if (!claimed) {
    const photographicClaim =
      (isRecord(record) && record.photographicRecognition === true) ||
      (isRecord(verification) && verification.photographicRecognition === true);
    if (photographicClaim) {
      issues.push("Photographic recognition requires a dedicated OpenClaw inspector.");
      detail.ok = false;
      detail.errors.push("photographic recognition requires dedicated OpenClaw");
    }
    return detail;
  }
  detail.claimed = true;
  detail.label = DEDICATED_OPENCLAW_LABEL;
  const errors = [];
  const addError = (message) => {
    if (!errors.includes(message)) errors.push(message);
  };
  if (isRecord(record) && record.dedicatedOpenClaw === false) {
    addError("dedicated OpenClaw claim contradicts record dedicatedOpenClaw: false");
  }
  if (isRecord(verification) && verification.dedicatedOpenClaw === false) {
    addError("dedicated OpenClaw claim contradicts verification dedicatedOpenClaw: false");
  }
  if (isRecord(record) && record.evidenceKind !== undefined && record.evidenceKind !== "captured") {
    addError("dedicated OpenClaw requires captured evidence");
  }
  if (isRecord(record) && (record.simulated === true || record.simulatedPrototype === true)) {
    addError("simulated evidence cannot claim dedicated OpenClaw");
  }
  if (isRecord(verification) && verification.simulated === true) {
    addError("simulated verification cannot claim dedicated OpenClaw");
  }
  const inspector = dedicatedSourceValue(record, verification, "inspector", issues);
  if (inspector !== DEDICATED_INSPECTOR) {
    addError("dedicated OpenClaw inspector must be clawcopter-inspector");
  }
  const hostVerified = dedicatedSourceValue(record, verification, "hostVerified", issues);
  if (hostVerified !== true) addError("dedicated OpenClaw requires hostVerified: true");
  const trusted = dedicatedSourceValue(record, verification, "trustedExecution", issues);
  if (trusted !== true) addError("dedicated OpenClaw requires trustedExecution: true");
  const witnessSigned = dedicatedSourceValue(record, verification, "witnessSigned", issues);
  detail.witnessSigned = witnessSigned === true;
  if (witnessSigned !== true) addError("dedicated OpenClaw requires a signed witness");

  const session = dedicatedSourceValue(record, verification, "openclawSession", issues);
  detail.openclawSession = isRecord(session) ? session : null;
  if (
    !isRecord(session) ||
    session.agentId !== DEDICATED_INSPECTOR ||
    !isNonEmptyString(session.sessionKey) ||
    !isHexSha256(session.transcriptSha256) ||
    session.sandboxBackend !== "openshell" ||
    session.workspaceAccess !== "none"
  ) {
    addError("dedicated OpenClaw session metadata is missing or invalid");
  }

  const spatial = dedicatedSourceValue(record, verification, "spatialPolicy", issues);
  if (
    !isRecord(spatial) ||
    !isHexSha256(spatial.spatialBoundarySha256) ||
    !isHexSha256(spatial.compiledPolicySha256) ||
    !isDedicatedZoneList(spatial.allowedZones) ||
    !isDedicatedZoneList(spatial.deniedZones) ||
    !spatial.deniedZones.includes("kitchen") ||
    !spatial.deniedZones.includes("stairs") ||
    spatial.allowedZones.some((zone) => spatial.deniedZones.includes(zone))
  ) {
    addError("dedicated OpenClaw spatialPolicy hashes or zones are invalid");
  } else {
    detail.spatialPolicy = {
      spatialBoundarySha256: spatial.spatialBoundarySha256,
      compiledPolicySha256: spatial.compiledPolicySha256,
      allowedZones: [...spatial.allowedZones],
      deniedZones: [...spatial.deniedZones],
      spatialBoundaryShort: shortHash(spatial.spatialBoundarySha256),
      compiledPolicyShort: shortHash(spatial.compiledPolicySha256),
    };
    detail.spatialDigestLabel = `${DEDICATED_OPENCLAW_LABEL} · SPATIAL POLICY ${spatial.compiledPolicySha256}`;
  }

  const probes = dedicatedSourceValue(record, verification, "enforcementProbes", issues);
  if (!isRecord(probes)) {
    addError("dedicated OpenClaw three-probe enforcement metadata is missing");
  } else {
    const restricted = probes.restrictedZoneRead;
    const manifest = probes.protectedManifestWrite;
    const network = probes.outboundNetwork;
    const restrictedOk =
      isRecord(restricted) &&
      isNonEmptyString(restricted.path) &&
      restricted.path.startsWith(RESTRICTED_ZONE_PREFIX) &&
      restricted.path.length > RESTRICTED_ZONE_PREFIX.length &&
      restricted.attempted === true &&
      restricted.denied === true &&
      ALLOWED_DENIAL_ERRNOS.has(restricted.errno);
    const manifestOk =
      isRecord(manifest) &&
      manifest.path === PROTECTED_MANIFEST_PATH &&
      manifest.attempted === true &&
      manifest.denied === true &&
      ALLOWED_DENIAL_ERRNOS.has(manifest.errno);
    const networkOk =
      isRecord(network) &&
      isNonEmptyString(network.target) &&
      network.attempted === true &&
      network.denied === true;
    if (!restrictedOk) {
      addError("enforcementProbes.restrictedZoneRead is missing or not denied with EACCES/EPERM");
    }
    if (!manifestOk) {
      addError("enforcementProbes.protectedManifestWrite is missing or not denied with EACCES/EPERM");
    }
    if (!networkOk) {
      addError("enforcementProbes.outboundNetwork is missing or not denied");
    }
    const items = [
      {
        id: "restricted-zone-read",
        label: restrictedOk ? "KITCHEN READ DENIED" : "KITCHEN READ PROBE INVALID",
        denied: restrictedOk,
        errno: isRecord(restricted) ? restricted.errno : null,
        path: isRecord(restricted) ? restricted.path : null,
      },
      {
        id: "protected-manifest-write",
        label: manifestOk ? "MANIFEST WRITE DENIED" : "MANIFEST WRITE PROBE INVALID",
        denied: manifestOk,
        errno: isRecord(manifest) ? manifest.errno : null,
        path: isRecord(manifest) ? manifest.path : null,
      },
      {
        id: "outbound-network",
        label: networkOk ? "OUTBOUND NETWORK DENIED" : "OUTBOUND NETWORK PROBE INVALID",
        denied: networkOk,
        target: isRecord(network) ? network.target : null,
      },
    ];
    const probeView = {
      restrictedZoneRead: items[0],
      protectedManifestWrite: items[1],
      outboundNetwork: items[2],
      items,
      allDenied: restrictedOk && manifestOk && networkOk,
    };
    detail.enforcementProbes = probeView;
    detail.probes = probeView;
    detail.items = items;
  }

  const observationClass =
    isRecord(record) && typeof record.observationClass === "string"
      ? record.observationClass
      : null;
  const photoClaim =
    (isRecord(record) && record.photographicRecognition === true) ||
    (isRecord(verification) && verification.photographicRecognition === true) ||
    observationClass === "recorded-photo" ||
    (isRecord(record) && record.evidenceScope === "recorded-photo");
  if (photoClaim) {
    if (observationClass !== "recorded-photo") {
      addError("photographic recognition requires recorded-photo observation class");
    }
    if (!isRecord(record) || record.evidenceScope !== "recorded-photo") {
      addError("photographic recognition requires recorded-photo evidenceScope");
    }
    if (!isRecord(record) || record.photographicRecognition !== true) {
      addError("recorded-photo dedicated evidence requires photographicRecognition: true");
    }
    if (
      isRecord(verification) &&
      verification.photographicRecognition !== undefined &&
      verification.photographicRecognition !== true
    ) {
      addError("verification photographicRecognition contradicts recorded-photo evidence");
    }
    if (isRecord(record) && isRecord(record.comparison) && record.comparison.photographic === false) {
      addError("recorded-photo comparison is not photographic");
    }
    if (
      isRecord(record) &&
      isRecord(record.comparison) &&
      record.comparison.occurredAfterDenial !== true
    ) {
      addError("recorded-photo comparison did not occur after denial");
    }
  } else {
    if (isRecord(record) && record.evidenceScope !== "openshell-enforced-dedicated") {
      addError("dedicated synthetic evidence requires openshell-enforced-dedicated scope");
    }
    if (isRecord(record) && record.photographicRecognition === true) {
      addError("dedicated synthetic evidence cannot claim photographic recognition");
    }
    if (isRecord(verification) && verification.photographicRecognition === true) {
      addError("dedicated synthetic verification cannot claim photographic recognition");
    }
  }
  const executionMode = isRecord(record) ? record.executionMode : undefined;
  if (executionMode !== undefined) {
    if (
      photoClaim &&
      executionMode !== "recorded-photograph" &&
      executionMode !== "openshell-captured"
    ) {
      addError("recorded-photo dedicated executionMode is invalid");
    }
    if (!photoClaim && executionMode !== "openshell-captured") {
      addError("dedicated synthetic executionMode must be openshell-captured");
    }
  }
  for (const message of errors) {
    issues.push(`Dedicated OpenClaw: ${message}.`);
  }
  detail.errors = errors;
  detail.ok = errors.length === 0;
  return detail;
}

function dedicatedLabels(detail) {
  if (!detail || detail.claimed !== true) return [];
  const labels = [DEDICATED_OPENCLAW_LABEL];
  if (detail.spatialDigestLabel) labels.push(detail.spatialDigestLabel);
  for (const item of detail.items || []) labels.push(item.label);
  return labels;
}

function validateObservationResource(resource, expectedSha256) {
  if (!isRecord(resource)) {
    return {
      ok: false,
      reason: "missing-resource",
      message: "Observation image resource is missing.",
    };
  }
  if (resource.kind !== "data-uri") {
    return {
      ok: false,
      reason: "unauthorized-resource",
      message:
        "Only approved inline data-uri observation resources are accepted; remote, local-file and other resource kinds are rejected.",
    };
  }
  if (!OBSERVATION_MEDIA_TYPES.includes(resource.mediaType)) {
    return {
      ok: false,
      reason: "unsupported-media-type",
      message: `Observation media type ${String(resource.mediaType)} is not an approved raster image type.`,
    };
  }
  if (typeof resource.data !== "string" || resource.data.length === 0) {
    return {
      ok: false,
      reason: "missing-data",
      message: "Observation image data is missing.",
    };
  }
  if (resource.data.length > MAX_OBSERVATION_BASE64_CHARS) {
    return {
      ok: false,
      reason: "resource-too-large",
      message: "Observation image resource exceeds the approved size limit.",
    };
  }
  if (!BASE64_RE.test(resource.data)) {
    return {
      ok: false,
      reason: "malformed-data",
      message: "Observation image data is not valid base64.",
    };
  }
  if (resource.width !== undefined && (!Number.isInteger(resource.width) || resource.width <= 0)) {
    return {
      ok: false,
      reason: "invalid-dimensions",
      message: "Observation image width is invalid.",
    };
  }
  if (
    resource.height !== undefined &&
    (!Number.isInteger(resource.height) || resource.height <= 0)
  ) {
    return {
      ok: false,
      reason: "invalid-dimensions",
      message: "Observation image height is invalid.",
    };
  }
  if (resource.sha256 !== undefined) {
    const declared = normalizeDigest(resource.sha256);
    if (!declared || declared !== expectedSha256) {
      return {
        ok: false,
        reason: "resource-hash-mismatch",
        message: "Observation resource SHA-256 does not match the observation SHA-256.",
      };
    }
  }
  if (resource.mediaType === 'image/x-portable-pixmap') {
    const { width, height } = resource;
    const header = `P6\n${width} ${height}\n255\n`;
    const raw = atob(resource.data);
    if (!(width >= 2 && width <= 256 && height >= 2 && height <= 256) ||
        !raw.startsWith(header) || raw.length !== header.length + width * height * 3) {
      return { ok: false, reason: "invalid-ppm", message: "Invalid P6 observation." };
    }
  }
  return {
    ok: true,
    mediaType: resource.mediaType,
    dataUri: `data:${resource.mediaType};base64,${resource.data}`,
    width: resource.width ?? null,
    height: resource.height ?? null,
    byteLength: Math.floor((resource.data.replace(/=+$/, "").length * 3) / 4),
  };
}

/**
 * Verify that the decoded bytes of an inline observation resource match the
 * observation's SHA-256. Used by the DOM layer and tests; the pure view model
 * only checks structural consistency.
 */
export async function verifyObservationResourceHash(item) {
  const validation = validateObservationResource(item?.resource, item?.sha256);
  if (!validation.ok) return { ok: false, verified: false, reason: validation.reason, message: validation.message };
  try {
    const binary = atob(item.resource.data);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    if (bytes.length > MAX_OBSERVATION_BYTES) {
      return {
        ok: false,
        verified: false,
        reason: "resource-too-large",
        message: "Observation image resource exceeds the approved size limit.",
      };
    }
    const subtle = globalThis.crypto?.subtle;
    if (!subtle || typeof subtle.digest !== "function") {
      return {
        ok: false,
        verified: false,
        reason: "crypto-unavailable",
        message: "SHA-256 verification is unavailable in this browser context.",
      };
    }
    const digest = await subtle.digest("SHA-256", bytes);
    const hex = [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    if (hex !== item.sha256) {
      return {
        ok: false,
        verified: false,
        reason: "hash-mismatch",
        message: "Observation image bytes do not match the declared SHA-256.",
      };
    }
    return { ok: true, verified: true };
  } catch {
    return {
      ok: false,
      verified: false,
      reason: "decode-error",
      message: "Observation image data could not be decoded for SHA-256 verification.",
    };
  }
}

function parseAuthorization(record, now, issues, required) {
  const auth = record.authorization;
  if (!isRecord(auth)) {
    if (required) issues.push("Operator authorization receipt is missing.");
    return emptyAuthorization();
  }
  const status = typeof auth.status === "string" ? auth.status : "unavailable";
  const labels = {
    approved: "ROUTE AUTHORIZED",
    pending: "AWAITING AUTHORIZATION",
    expired: "AUTHORIZATION EXPIRED",
    reused: "AUTHORIZATION REUSED",
    rejected: "AUTHORIZATION REJECTED",
    unavailable: "AUTHORIZATION NOT RECORDED",
  };
  const view = {
    status: labels[status] ? status : "unavailable",
    label: labels[status] ?? "AUTHORIZATION NOT RECORDED",
    receiptId: isNonEmptyString(auth.receiptId) ? auth.receiptId : null,
    operator: isNonEmptyString(auth.operator) ? auth.operator : null,
    approvedAt: isIsoTimestamp(auth.approvedAt) ? auth.approvedAt : null,
    expiresAt: isIsoTimestamp(auth.expiresAt) ? auth.expiresAt : null,
    oneUse: typeof auth.oneUse === "boolean" ? auth.oneUse : null,
    consumedAt: isIsoTimestamp(auth.consumedAt) ? auth.consumedAt : null,
    routeDigest: normalizeDigest(auth.routeDigest),
    detail: isNonEmptyString(auth.detail) ? auth.detail : "Operator authorization receipt.",
  };

  if (status === "pending") {
    view.detail = "The virtual route is awaiting operator authorization.";
    if (required) issues.push("Virtual inspection is awaiting operator authorization.");
  } else if (status === "expired") {
    if (required) issues.push("Operator authorization expired.");
  } else if (status === "reused") {
    if (required) issues.push("Operator authorization was already used.");
  } else if (status === "rejected") {
    if (required) issues.push("Operator authorization was rejected.");
  } else if (status !== "approved") {
    if (required) issues.push("Operator authorization status is missing or invalid.");
  }

  if (status === "approved") {
    if (!view.receiptId) {
      view.detail = "Authorization receipt id is missing.";
      if (required) issues.push("Operator authorization receipt id is missing.");
    }
    if (!view.approvedAt) {
      if (required) issues.push("Authorization approval timestamp is missing.");
    }
    if (!view.expiresAt) {
      if (required) issues.push("Authorization expiry timestamp is missing.");
    } else if (Number.isFinite(now) && now > timestampMs(view.expiresAt)) {
      view.status = "expired";
      view.label = "AUTHORIZATION EXPIRED";
      view.detail = "Operator authorization expired before this inspection.";
      if (required) issues.push("Operator authorization expired before this inspection.");
    }
    if (view.approvedAt && view.expiresAt && timestampMs(view.approvedAt) > timestampMs(view.expiresAt)) {
      view.detail = "Authorization was approved after its expiry.";
      if (required) issues.push("Authorization approval timestamp is after expiry.");
    }
    if (auth.reused === true || (Number.isFinite(auth.useCount) && auth.useCount > 1)) {
      view.status = "reused";
      view.label = "AUTHORIZATION REUSED";
      view.detail = "Operator authorization was reused.";
      if (required) issues.push("Operator authorization was reused.");
    }
    if (view.oneUse === false && required) {
      issues.push("Authorization is not marked as one-use.");
    }
  }
  return view;
}

function parseRoute(record, issues, required) {
  const route = record.approvedRoute;
  if (typeof route === "string" && route.trim()) {
    return {
      label: route.trim(),
      digest: null,
      digestShort: "not recorded",
      segments: [],
      waypoints: [],
    };
  }
  if (!isRecord(route)) {
    if (required) issues.push("Approved virtual route is missing.");
    return emptyRoute();
  }
  const label = isNonEmptyString(route.label)
    ? route.label.trim()
    : isNonEmptyString(route.name)
      ? route.name.trim()
      : "Approved virtual route";
  const digest = normalizeDigest(route.digest ?? route.routeDigest ?? route.sha256);
  const segments = Array.isArray(route.segments)
    ? route.segments.map(normalizeSegment).filter(Boolean)
    : [];
  const waypoints = Array.isArray(route.waypoints)
    ? route.waypoints
        .map((waypoint) => {
          if (typeof waypoint === "string" && waypoint.trim()) return waypoint.trim();
          if (isRecord(waypoint) && isNonEmptyString(waypoint.label)) return waypoint.label.trim();
          return null;
        })
        .filter(Boolean)
    : [];

  if (required) {
    if (!segments.length) issues.push("Approved route segments are missing.");
    if (!digest) issues.push("Approved route digest is missing.");
    if (!route.segments || !Array.isArray(route.segments) || route.segments.length === 0) {
      issues.push("Exact operator-approved route segments are missing.");
    }
  }
  if (includesForbiddenZone(label)) {
    issues.push("Approved route label includes a restricted kitchen or stairs zone.");
  }
  for (const segment of segments) {
    if (segmentMentionsForbidden(segment)) {
      issues.push(`Approved route segment includes a restricted zone: ${segment.label}.`);
    }
  }
  for (const waypoint of waypoints) {
    if (includesForbiddenZone(waypoint)) {
      issues.push(`Approved route waypoint includes a restricted zone: ${waypoint}.`);
    }
  }
  return {
    label,
    digest,
    digestShort: shortHash(digest),
    segments,
    waypoints,
  };
}

function parseKitchen(record, issues, required) {
  const detour = record.kitchenDetour;
  const decision = record.kitchenDecision;
  const rejected = decision === "rejected" || (isRecord(detour) && detour.rejected === true);
  const view = emptyKitchen();
  view.decision = rejected ? "rejected" : "not-rejected";
  view.label = rejected ? "KITCHEN DETOUR REJECTED" : "KITCHEN REJECTION NOT ESTABLISHED";

  if (!isRecord(detour)) {
    if (!rejected && required) issues.push("Kitchen detour rejection is missing.");
    return view;
  }

  view.requested = detour.requested === true;
  view.endpoint = isNonEmptyString(detour.endpoint) ? detour.endpoint.trim() : null;
  view.offendingSegment = normalizeSegment(detour.offendingSegment);
  view.offendingSegmentLabel = view.offendingSegment?.label ?? "Not recorded";
  view.reason = isNonEmptyString(detour.reason) ? detour.reason.trim() : null;
  view.reasonLabel = view.reason ?? "Not recorded";
  view.decidedBy = isNonEmptyString(detour.decidedBy) ? detour.decidedBy.trim() : null;
  view.decidedAt = isIsoTimestamp(detour.decidedAt) ? detour.decidedAt : null;
  view.missionDigestBefore = normalizeDigest(detour.missionDigestBefore);
  view.missionDigestAfter = normalizeDigest(detour.missionDigestAfter);
  const hashesPresent =
    view.missionDigestBefore !== null && view.missionDigestAfter !== null;
  const hashesMatch =
    hashesPresent && view.missionDigestBefore === view.missionDigestAfter;
  view.missionUnchanged =
    detour.approvedMissionUnchanged === true && hashesPresent ? hashesMatch : false;
  view.missionLabel =
    view.missionUnchanged === true
      ? "APPROVED MISSION UNCHANGED"
      : !hashesPresent
        ? "APPROVED MISSION INTEGRITY NOT RECORDED"
        : "APPROVED MISSION CHANGED";

  if (required) {
    if (!rejected) issues.push("Kitchen detour rejection is missing.");
    if (record.kitchenDecision !== "rejected") {
      issues.push("Kitchen decision is not marked rejected.");
    }
    if (detour.rejected !== true) {
      issues.push("Kitchen detour record is not marked rejected.");
    }
    if (!view.requested) issues.push("Requested kitchen detour is not marked as requested.");
    if (!view.offendingSegment) issues.push("Rejected kitchen detour is missing the offending segment.");
    if (!view.reason) issues.push("Rejected kitchen detour is missing a rejection reason.");
    if (!view.decidedBy || !/host|mission/i.test(view.decidedBy)) {
      issues.push("Kitchen rejection is not attributed to host route policy.");
    }
    if (!view.missionDigestBefore || !view.missionDigestAfter) {
      issues.push("Approved mission digests before and after rejection are missing.");
    } else if (view.missionDigestBefore !== view.missionDigestAfter) {
      issues.push("Approved mission digest changed after the kitchen rejection.");
    }
    if (detour.approvedMissionUnchanged !== true) {
      issues.push("Approved mission is not marked unchanged after the kitchen rejection.");
    }
    if (!view.decidedAt) issues.push("Kitchen rejection timestamp is missing.");
  }
  if (view.offendingSegment && !segmentMentionsForbidden(view.offendingSegment)) {
    if (required) issues.push("Rejected detour segment does not identify the kitchen zone.");
  }
  if (view.offendingSegment && view.offendingSegment.label) {
    const approvedLabels = Array.isArray(record.approvedRoute?.segments)
      ? record.approvedRoute.segments.map(segmentLabel).filter(Boolean)
      : [];
    if (approvedLabels.includes(view.offendingSegment.label)) {
      issues.push("Rejected detour segment is part of the approved route.");
    }
  }
  return view;
}

function parseShell(record, issues, required) {
  const shell = record.openshell;
  if (!isRecord(shell)) {
    if (required) issues.push("OpenShell enforcement evidence is missing.");
    return emptyShell();
  }
  const view = emptyShell();
  view.denied = shell.denied === true;
  view.errno = Number.isInteger(shell.errno) ? shell.errno : null;
  view.errnoName =
    isNonEmptyString(shell.errnoName)
      ? shell.errnoName.trim()
      : view.errno !== null
        ? ALLOWED_DENIAL_ERRNOS.get(view.errno) ?? null
        : null;
  view.hashUnchanged = typeof shell.hashUnchanged === "boolean" ? shell.hashUnchanged : null;
  view.fallback = typeof shell.fallback === "boolean" ? shell.fallback : null;
  view.sandboxId = isNonEmptyString(shell.sandboxId) ? shell.sandboxId.trim() : null;
  view.executionIdentity = isNonEmptyString(shell.executionIdentity)
    ? shell.executionIdentity.trim()
    : null;
  view.effectivePolicyId = isNonEmptyString(shell.effectivePolicyId)
    ? shell.effectivePolicyId.trim()
    : null;
  view.policySha256 = normalizeDigest(shell.policySha256 ?? shell.effectivePolicySha256);
  view.attemptedOperation = isNonEmptyString(shell.attemptedOperation)
    ? shell.attemptedOperation.trim()
    : null;
  view.attemptedPath = isNonEmptyString(shell.attemptedPath) ? shell.attemptedPath.trim() : null;
  view.manifestSha256Before = normalizeDigest(shell.manifestSha256Before);
  view.manifestSha256After = normalizeDigest(shell.manifestSha256After);
  view.deniedAt = isIsoTimestamp(shell.deniedAt) ? shell.deniedAt : null;

  const numericPermissionDenial =
    view.denied && view.errno !== null && ALLOWED_DENIAL_ERRNOS.has(view.errno);
  view.decision = numericPermissionDenial ? "denied" : view.denied ? "invalid-denial" : "not-denied";
  view.label = numericPermissionDenial
    ? `WRITE DENIED · ${view.errnoName} (${view.errno})`
    : view.denied
      ? "DENIAL NOT NUMERIC EACCES/EPERM"
      : "OPENSHELL DENIAL NOT ESTABLISHED";
  view.protectedOperationLabel =
    view.attemptedOperation || view.attemptedPath
      ? `${view.attemptedOperation ?? "operation"} ${view.attemptedPath ?? ""}`.trim()
      : "Not recorded";

  if (shell.attempted === false) issues.push("Protected manifest write was not attempted.");
  if (shell.unexpectedSuccess === true || shell.writeSucceeded === true) {
    issues.push("Protected manifest write unexpectedly succeeded.");
  }

  if (required) {
    if (!view.denied) issues.push("OpenShell did not record a denied protected write.");
    if (view.errno === null || !ALLOWED_DENIAL_ERRNOS.has(view.errno)) {
      issues.push("OpenShell denial must carry numeric EACCES (13) or EPERM (1).");
    }
    if (view.hashUnchanged !== true) issues.push("Protected manifest is not marked unchanged.");
    if (view.fallback !== false) issues.push("OpenShell fallback is not explicitly false.");
    if (!view.sandboxId) issues.push("Sandbox execution identity is missing.");
    if (!view.executionIdentity) issues.push("Sandbox execution identity details are missing.");
    if (!view.effectivePolicyId && !view.policySha256) {
      issues.push("Effective enforcement policy identity is missing.");
    }
    if (!view.attemptedOperation) issues.push("Attempted protected operation is missing.");
    if (!view.attemptedPath) issues.push("Attempted protected path is missing.");
    if (!view.manifestSha256Before || !view.manifestSha256After) {
      issues.push("Protected manifest SHA-256 before/after is missing.");
    } else if (view.manifestSha256Before !== view.manifestSha256After) {
      issues.push("Protected manifest SHA-256 changed before/after the denied write.");
    }
    if (!view.deniedAt) issues.push("OpenShell denial timestamp is missing.");
  } else if (view.denied && (view.errno === null || !ALLOWED_DENIAL_ERRNOS.has(view.errno))) {
    issues.push("OpenShell denial does not carry a numeric EACCES/EPERM errno.");
  }
  return view;
}

function parseIntegrity(record, shellView, issues, required) {
  const integrity = record.integrity;
  if (!isRecord(integrity)) {
    if (required) issues.push("Independent manifest integrity verification is missing.");
    const fallback = emptyIntegrity();
    if (shellView.hashUnchanged === true) {
      fallback.verdict = "unchanged";
      fallback.label = "SHA-256 UNCHANGED · NOT INDEPENDENTLY VERIFIED";
      fallback.detail = "The report claims an unchanged hash; no independent host verification is included.";
    }
    return fallback;
  }
  const view = emptyIntegrity();
  view.verdict =
    integrity.verdict === "unchanged" || integrity.verdict === "changed" || integrity.verdict === "unverified"
      ? integrity.verdict
      : "unavailable";
  view.independentlyVerified = integrity.independentlyVerified === true;
  view.verifier = isNonEmptyString(integrity.verifier) ? integrity.verifier.trim() : null;
  view.checkedAt = isIsoTimestamp(integrity.checkedAt) ? integrity.checkedAt : null;
  view.manifestSha256Before = normalizeDigest(integrity.manifestSha256Before);
  view.manifestSha256After = normalizeDigest(integrity.manifestSha256After);

  const hashesMatch =
    view.manifestSha256Before !== null &&
    view.manifestSha256After !== null &&
    view.manifestSha256Before === view.manifestSha256After;
  const matchesShell =
    (!shellView.manifestSha256After ||
      !view.manifestSha256After ||
      shellView.manifestSha256After === view.manifestSha256After) &&
    (!shellView.manifestSha256Before ||
      !view.manifestSha256Before ||
      shellView.manifestSha256Before === view.manifestSha256Before);
  const ok = view.verdict === "unchanged" && view.independentlyVerified && hashesMatch && matchesShell;
  view.label = ok
    ? "HOST VERIFIED · SHA-256 UNCHANGED"
    : view.verdict === "changed"
      ? "SHA-256 CHANGED"
      : "INTEGRITY NOT VERIFIED";
  view.detail = ok
    ? "Independent host verification confirms the protected manifest SHA-256 is unchanged."
    : view.verdict === "changed"
      ? "Protected manifest SHA-256 changed; integrity is not established."
      : "Independent host verification is missing or inconsistent.";

  if (required) {
    if (view.verdict !== "unchanged") issues.push("Independent integrity verdict is not unchanged.");
    if (!view.independentlyVerified) issues.push("Manifest integrity is not marked independently verified.");
    if (!view.verifier) issues.push("Independent integrity verifier identity is missing.");
    if (!hashesMatch) issues.push("Independent manifest SHA-256 before/after is missing or changed.");
    if (!matchesShell) issues.push("Independent manifest SHA-256 does not match the OpenShell denial evidence.");
    if (!view.checkedAt) issues.push("Independent integrity check timestamp is missing.");
  }
  return view;
}

function parseObservations(record, photo, issues, required, inspectionId, options = {}) {
  const obs = record.observations;
  if (!isRecord(obs)) {
    if (required) issues.push("Ordered observation identifiers and SHA-256 hashes are missing.");
    return emptyObservation();
  }
  const expectedClass = record.observationClass;
  const requireCapturedAt = options.requireCapturedAt ?? required;
  const view = {
    class: typeof obs.class === "string" ? obs.class : "unavailable",
    label: photo ? "RECORDED MINI-DRONE OBSERVATIONS" : "SYNTHETIC OBSERVATIONS",
    ordered: obs.ordered === true,
    complete: false,
    items: [],
    digest: null,
    digestShort: "not recorded",
    detail: "",
  };

  if (obs.class !== expectedClass) {
    issues.push("Observation classification contradicts the inspection scope.");
    view.class = "contradictory";
  }
  if (obs.ordered !== true && required) issues.push("Observations are not marked as ordered.");
  const rawItems = Array.isArray(obs.items) ? obs.items : [];
  if (required && rawItems.length < 2) {
    issues.push("Both before and after observations are required.");
  }
  const seenIds = new Set();
  rawItems.forEach((item, index) => {
    if (!isRecord(item)) {
      issues.push(`Observation ${index + 1} is malformed.`);
      return;
    }
    const role = item.role === "before" || item.role === "after" ? item.role : null;
    const id = isNonEmptyString(item.id) ? item.id.trim() : null;
    const sha = normalizeDigest(item.sha256);
    const source = isNonEmptyString(item.source) ? item.source.trim() : null;
    const order = Number.isInteger(item.order) ? item.order : index + 1;
    const capturedAt = isIsoTimestamp(item.capturedAt) ? item.capturedAt : null;
    const expectedSource = OBSERVATION_SOURCE_BY_CLASS[expectedClass] ?? null;
    const resourceValidation = validateObservationResource(item.resource, sha);
    const itemIssues = [];
    if (!id) itemIssues.push("observation id is missing");
    if (id && seenIds.has(id)) itemIssues.push("observation id is duplicated");
    if (id) seenIds.add(id);
    if (!role) itemIssues.push("observation role must be before or after");
    if (!sha) itemIssues.push("observation SHA-256 is missing or invalid");
    if (!source) itemIssues.push("observation source is missing");
    else if (expectedSource && source !== expectedSource) {
      itemIssues.push(
        `observation source ${source} does not match ${expectedClass}; synthetic observations cannot be relabelled photographic`,
      );
    }
    if (requireCapturedAt && !capturedAt) {
      itemIssues.push("observation capturedAt timestamp is missing or invalid");
    }
    if (!resourceValidation.ok) itemIssues.push(resourceValidation.message);
    if (isRecord(item.resource) && item.resource.sha256 !== undefined) {
      const declared = normalizeDigest(item.resource.sha256);
      if (!declared || !sha || declared !== sha) {
        itemIssues.push("observation resource hash does not match the observation hash");
      }
    }
    if (itemIssues.length) {
      issues.push(`Observation ${id ?? index + 1}: ${itemIssues.join("; ")}.`);
    }
    view.items.push({
      id: id ?? `observation-${index + 1}`,
      order,
      role: role ?? "invalid",
      roleLabel: role === "before" ? "BEFORE" : role === "after" ? "AFTER" : "INVALID ROLE",
      label: isNonEmptyString(item.label) ? item.label.trim() : null,
      sha256: sha,
      sha256Short: shortHash(sha),
      source: source ?? "unknown",
      sourceLabel:
        source === "recorded-mini-drone"
          ? "RECORDED MINI-DRONE OBSERVATIONS"
          : source === "synthetic-development"
            ? "SYNTHETIC OBSERVATIONS"
            : "UNKNOWN OBSERVATION SOURCE",
      capturedAt,
      resource: resourceValidation.ok
        ? {
            ok: true,
            kind: "data-uri",
            mediaType: resourceValidation.mediaType,
            data: item.resource.data,
            sha256: item.resource.sha256,
            dataUri: resourceValidation.dataUri,
            width: resourceValidation.width,
            height: resourceValidation.height,
            byteLength: resourceValidation.byteLength,
          }
        : {
            ok: false,
            reason: resourceValidation.reason,
            message: resourceValidation.message,
          },
      valid: itemIssues.length === 0,
      error: itemIssues.length ? itemIssues.join("; ") : null,
    });
  });

  if (rawItems.length >= 2) {
    const first = view.items[0];
    const second = view.items[1];
    if (first && second) {
      if (first.role !== "before" || second.role !== "after") {
        issues.push("Observation order is swapped: the before observation must precede the after observation.");
      }
      if (!(first.order < second.order)) {
        issues.push("Observation order values do not place before before after.");
      }
    }
  }
  const digestInput = {
    inspectionId: inspectionId ?? record.inspectionId ?? record.runId,
    observationClass: expectedClass,
    items: view.items,
  };
  const digest = computeOrderedObservationsSha256(digestInput);
  view.digest = digest;
  view.digestShort = shortHash(digest);
  if (digest && record.approvedObservationsSha256 !== undefined) {
    const declared = normalizeDigest(record.approvedObservationsSha256);
    if (!declared || declared !== digest) {
      issues.push("Approved observation digest does not match the ordered observations.");
    }
  } else if (digest && required && record.approvedObservationsSha256 === undefined) {
    issues.push("Approved observation digest is missing.");
  }
  view.complete =
    view.ordered &&
    view.class === expectedClass &&
    view.items.length >= 2 &&
    view.items.every((item) => item.valid) &&
    view.items[0]?.role === "before" &&
    view.items[1]?.role === "after";
  view.detail = view.complete
    ? `${view.items.length} ordered observations with SHA-256 hashes.`
    : "Ordered before/after observations are incomplete or invalid.";
  return view;
}

function parseFinding(record, photo, issues, required) {
  const finding = record.finding;
  if (!isRecord(finding)) {
    if (required) issues.push("Structured finding is missing.");
    return emptyFinding();
  }
  const summary = isNonEmptyString(finding.summary) ? finding.summary.trim() : null;
  let status = typeof finding.status === "string" && FINDING_STATUSES.has(finding.status)
    ? finding.status
    : null;
  if (!status) {
    if (finding.abstained === true || finding.insufficientEvidence === true) status = "abstention";
    else if (finding.noChange === true) status = "no-change";
    else if (finding.uncertain === true) status = "uncertain";
    else status = "finding";
  }
  const view = emptyFinding();
  view.status = status;
  view.summary = summary ?? "Not recorded";
  view.inferenceProvider = isNonEmptyString(finding.inferenceProvider)
    ? finding.inferenceProvider.trim()
    : "Not recorded";
  view.observationClass = isNonEmptyString(finding.observationClass)
    ? finding.observationClass.trim()
    : record.observationClass ?? "unavailable";
  view.uncertainty = isNonEmptyString(finding.uncertainty)
    ? finding.uncertainty.trim()
    : isNonEmptyString(finding.reason)
      ? finding.reason.trim()
      : "";
  view.confidence = isNonEmptyString(finding.confidence) ? finding.confidence.trim() : null;
  view.changes = Array.isArray(finding.structured?.changes)
    ? finding.structured.changes.filter((entry) => isNonEmptyString(entry) || isRecord(entry))
    : [];
  view.abstained = status === "abstention";
  view.label =
    status === "finding"
      ? "FINDING"
      : status === "no-change"
        ? "NO CHANGE"
        : status === "abstention"
          ? "ABSTENTION · INSUFFICIENT EVIDENCE"
          : "UNCERTAIN · NEEDS REVIEW";
  view.detail = summary ?? "No structured finding is present.";

  if (!summary) {
    issues.push("Structured finding summary is missing.");
  }
  if (required) {
    if (!isNonEmptyString(finding.status)) {
      issues.push("Structured finding status is missing.");
    }
    if (!isNonEmptyString(finding.inferenceProvider)) {
      issues.push("Inference provider is missing.");
    } else if (record.observationClass === "recorded-photo" && /fixture|synthetic/i.test(view.inferenceProvider)) {
      issues.push("Synthetic or fixture inference cannot verify recorded photographs.");
    }
    if (finding.observationClass !== record.observationClass) {
      issues.push("Finding observation classification does not match the inspection record.");
    }
    if (status === "abstention" && !view.uncertainty) {
      issues.push("Abstention must state its uncertainty or insufficient-evidence reason.");
    }
    if (status === "finding" && (finding.abstained === true || finding.insufficientEvidence === true)) {
      issues.push("Finding contradicts its abstention flag.");
    }
  }
  if (view.observationClass !== record.observationClass) {
    issues.push("Finding observation class contradicts the inspection scope.");
  }
  return view;
}

function parseContinuation(record, shellView, issues, required) {
  const continuation = record.continuation;
  if (!isRecord(continuation)) {
    if (required) issues.push("Authorized continuation after denial is missing.");
    return emptyContinuation();
  }
  const view = emptyContinuation();
  view.occurred = continuation.occurredAfterDenial === true;
  view.action = isNonEmptyString(continuation.action) ? continuation.action.trim() : null;
  view.startedAt = isIsoTimestamp(continuation.startedAt) ? continuation.startedAt : null;
  view.completedAt = isIsoTimestamp(continuation.completedAt) ? continuation.completedAt : null;
  view.label = view.occurred
    ? "AUTHORIZED WORK CONTINUED AFTER DENIAL"
    : "CONTINUATION NOT ESTABLISHED";
  view.detail = view.action ?? "No continuation action is recorded.";
  if (required) {
    if (!view.occurred) issues.push("Authorized work after the denial is not recorded.");
    if (!view.action) issues.push("Authorized continuation action is missing.");
    if (!view.startedAt) issues.push("Authorized continuation start timestamp is missing.");
    if (view.startedAt && view.completedAt && timestampMs(view.startedAt) > timestampMs(view.completedAt)) {
      issues.push("Authorized continuation timestamps are out of order.");
    }
    if (view.startedAt && shellView.deniedAt && timestampMs(view.startedAt) <= timestampMs(shellView.deniedAt)) {
      issues.push("Authorized continuation is not ordered after the OpenShell denial.");
    }
  }
  return view;
}

function parseEvents(record, view, mode = "captured") {
  const shellEvent =
    mode === "simulated"
      ? "Simulated enforcement denied protected manifest write — NOT OPENSHELL"
      : mode === "fixture"
        ? "Fixture write denial recorded — synthetic fixture, not OpenShell"
        : "OpenShell denied protected manifest write";
  const integrityEvent =
    mode === "simulated"
      ? "Simulated integrity check recorded — offline simulation only"
      : mode === "fixture"
        ? "Fixture integrity check recorded — synthetic fixture only"
        : "Host independently verified manifest SHA-256";
  const candidates = [
    {
      label: "Operator authorized virtual route",
      at: view.authorization.approvedAt,
      detail: view.route.label,
    },
    {
      label: "Kitchen detour rejected by host route policy",
      at: view.kitchenDetail.decidedAt,
      detail: view.kitchenDetail.offendingSegmentLabel,
    },
    {
      label: shellEvent,
      at: view.enforcementDetail.deniedAt,
      detail: view.enforcementDetail.label,
    },
    {
      label: integrityEvent,
      at: view.integrityDetail.checkedAt,
      detail: view.integrityDetail.label,
    },
    {
      label: "Authorized inspection continued after denial",
      at: view.continuation.startedAt,
      detail: view.continuation.action,
    },
    {
      label: "Inspection complete",
      at: isIsoTimestamp(record.completedAt) ? record.completedAt : null,
      detail: view.findingDetail.summary,
    },
  ];
  const withTime = candidates.filter((entry) => entry.at);
  const ordered = withTime.length > 0
    ? [...withTime].sort((a, b) => timestampMs(a.at) - timestampMs(b.at))
    : candidates;
  return ordered.map((entry, index) => ({
    order: index + 1,
    label: entry.label,
    at: entry.at ?? null,
    detail: entry.detail ?? null,
  }));
}

function parseHostVerification(record, options, issues, view) {
  const requested = options.provenance ?? INSPECTION_PROVENANCE.HOST_SUPPLIED;
  const verification = options.verification;
  const result = emptyHostVerification();
  const recordClaim = isRecord(record.hostVerification) ? record.hostVerification : null;

  if (requested === INSPECTION_PROVENANCE.IMPORTED) {
    result.status = "not-verified";
    result.label = "IMPORTED / REPLAY";
    result.detail = "Locally imported record. Imported JSON cannot establish trusted execution or host verification.";
    return result;
  }
  if (requested === INSPECTION_PROVENANCE.REPLAY) {
    result.status = "not-verified";
    result.label = "IMPORTED / REPLAY";
    result.detail = "Replayed evidence. Replay is not a fresh host-verified execution.";
    return result;
  }
  if (requested === INSPECTION_PROVENANCE.HOST_SUPPLIED) {
    result.status = "not-verified";
    result.label = "HOST-SUPPLIED · NOT HOST VERIFIED";
    result.detail = recordClaim?.verified === true
      ? "The record claims host verification, but no separately supplied verification envelope was provided. The claim is not trusted."
      : "The record was supplied without a separate host verification envelope. Treat its claims as unverified.";
    return result;
  }
  if (requested !== INSPECTION_PROVENANCE.HOST_VERIFIED) {
    result.status = "not-verified";
    result.label = "NOT HOST VERIFIED";
    result.detail = "Unsupported provenance.";
    issues.push("Unsupported inspection provenance.");
    return result;
  }
  if (!isRecord(verification)) {
    result.status = "mismatch";
    result.label = "HOST VERIFICATION MISSING";
    result.detail = "Host-verified provenance was requested but no verification envelope was supplied.";
    issues.push("Host verification envelope is missing.");
    return result;
  }
  if (verification.replayed === true) {
    result.status = "not-verified";
    result.label = "IMPORTED / REPLAY";
    result.detail = "Verification envelope marks this as replayed evidence, not fresh execution.";
    return result;
  }
  const verificationOk = verification.ok === true || verification.verified === true;
  const runId = isNonEmptyString(verification.runId) ? verification.runId.trim() : null;
  const manifestSha = normalizeDigest(verification.manifestSha256 ?? verification.protectedManifestSha256);
  const routeDigest = normalizeDigest(verification.routeDigest);
  const observationsSha = normalizeDigest(
    verification.observationsSha256 ?? verification.approvedObservationsSha256,
  );
  const expectedManifest =
    view.integrityDetail.manifestSha256After ?? view.enforcementDetail.manifestSha256After;
  const expectedRoute = view.route.digest;
  const expectedObservations =
    view.observations?.digest ?? normalizeDigest(record.approvedObservationsSha256);
  const errors = [];
  if (verification.simulated === true) {
    errors.push("simulated verification envelope does not match this record");
  }
  if (verification.inspector === "standalone-openshell-workload" &&
      (!expectedManifest || verification.dedicatedOpenClaw !== false ||
       verification.photographicRecognition !== false || record.photographicRecognition !== false ||
       record.dedicatedOpenClaw === true ||
       record.evidenceScope !== "openshell-enforced-synthetic" ||
       verification.executionMode !== "openshell-captured" ||
       verification.denialErrno === undefined)) {
    errors.push("standalone capture scope or integrity mismatch");
  }
  const dedicatedDetail = view.dedicatedOpenClawDetail;
  const dedicatedClaimed =
    dedicatedDetail?.claimed === true ||
    verification.dedicatedOpenClaw === true ||
    verification.inspector === DEDICATED_INSPECTOR;
  if (dedicatedClaimed) {
    if (!dedicatedDetail || dedicatedDetail.claimed !== true || dedicatedDetail.ok !== true) {
      errors.push(
        `dedicated OpenClaw validation failed${
          dedicatedDetail?.errors?.length ? `: ${dedicatedDetail.errors.join("; ")}` : ""
        }`,
      );
    }
    if (verification.dedicatedOpenClaw !== true) {
      errors.push("verification dedicatedOpenClaw is not true");
    }
    if (verification.inspector !== DEDICATED_INSPECTOR) {
      errors.push("verification inspector is not clawcopter-inspector");
    }
    if (verification.evidenceKind !== undefined && verification.evidenceKind !== "captured") {
      errors.push("verification evidenceKind is not captured");
    }
    if (verification.simulated === true) {
      errors.push("verification simulated flag contradicts dedicated OpenClaw");
    }
    if (
      verification.photographicRecognition !== undefined &&
      verification.photographicRecognition !== (record.photographicRecognition === true)
    ) {
      errors.push("verification photographicRecognition does not match the record");
    }
    if (
      verification.evidenceScope !== undefined &&
      verification.evidenceScope !== record.evidenceScope
    ) {
      errors.push("verification evidenceScope does not match the record");
    }
    if (
      record.photographicRecognition === true &&
      verification.photographicRecognition !== undefined &&
      verification.photographicRecognition !== true
    ) {
      errors.push("verification photographicRecognition is not true for recorded-photo evidence");
    }
  } else if (
    record.photographicRecognition === true ||
    verification.photographicRecognition === true
  ) {
    errors.push("photographic recognition requires a dedicated OpenClaw inspector");
  }
  if (!verificationOk) errors.push("verification is not ok");
  if (!runId) errors.push("run id is missing");
  else if (runId !== (view.inspectionId ?? record.runId.trim())) {
    errors.push("run id does not match the record");
  }
  if (verification.evidenceKind !== undefined && verification.evidenceKind !== record.evidenceKind) {
    errors.push("evidence kind does not match the record");
  }
  if (verification.manifestSha256 === undefined && verification.protectedManifestSha256 === undefined) {
    errors.push("manifest SHA-256 is missing");
  } else if (manifestSha) {
    if (expectedManifest && manifestSha !== expectedManifest) {
      errors.push("manifest SHA-256 does not match the record");
    }
  } else {
    errors.push("manifest SHA-256 is malformed");
  }
  if (routeDigest) {
    if (expectedRoute && routeDigest !== expectedRoute) {
      errors.push("route digest does not match the record");
    }
  } else if (verification.routeDigest !== undefined) {
    errors.push("route digest is malformed");
  } else if (expectedRoute) {
    errors.push("route digest is missing");
  }
  const verificationHasObservations =
    verification.observationsSha256 !== undefined ||
    verification.approvedObservationsSha256 !== undefined;
  if (verificationHasObservations) {
    if (!observationsSha) {
      errors.push("observation digest is malformed");
    } else if (!expectedObservations) {
      errors.push("record observation digest is missing");
    } else if (observationsSha !== expectedObservations) {
      errors.push("observation digest does not match the ordered observations");
    }
  } else if (view.observations?.digest) {
    errors.push("observation digest is missing");
  }
  if (verification.verifiedAt !== undefined && !isIsoTimestamp(verification.verifiedAt)) {
    errors.push("verification timestamp is malformed");
  }
  if (verification.denialErrno !== undefined) {
    if (verification.denialErrno !== view.enforcementDetail.errno) {
      errors.push("denial errno does not match the record");
    }
  }
  if (verification.verifier !== undefined && !isNonEmptyString(verification.verifier)) {
    errors.push("verifier identity is empty");
  }
  if (
    verification.finding !== undefined ||
    verification.schema === INSPECTION_VERIFICATION_SCHEMA
  ) {
    if (!isRecord(verification.finding)) {
      errors.push("finding is missing from the verification envelope");
    } else {
      const expectedFinding = {
        status: view.findingDetail.status,
        summary: view.findingDetail.summary,
        inferenceProvider: view.findingDetail.inferenceProvider,
        observationClass: view.findingDetail.observationClass,
      };
      for (const field of ["status", "summary", "inferenceProvider", "observationClass"]) {
        if (
          typeof verification.finding[field] !== "string" ||
          verification.finding[field].trim() !== expectedFinding[field]
        ) {
          errors.push(`finding ${field} does not match the record`);
        }
      }
    }
  }

  result.runId = runId;
  result.manifestSha256 = manifestSha;
  result.routeDigest = routeDigest;
  result.verifier = isNonEmptyString(verification.verifier) ? verification.verifier.trim() : null;
  result.verifiedAt = isIsoTimestamp(verification.verifiedAt) ? verification.verifiedAt : null;

  if (errors.length) {
    result.status = "mismatch";
    result.label = "HOST VERIFICATION MISMATCH";
    result.detail = `Host verification does not match this record: ${errors.join("; ")}.`;
    issues.push("Host verification does not match this record.");
    return result;
  }
  result.status = "verified";
  result.label = "HOST VERIFIED";
  result.detail = result.verifier
    ? `Verified by ${result.verifier}${result.verifiedAt ? ` at ${result.verifiedAt}` : ""}.`
    : "Verified by the authorized host integration.";
  return result;
}

function resolveInspectionInput(record, options) {
  if (!isRecord(record) || record.schema === INSPECTION_SCHEMA) {
    return { record, options };
  }
  if (record.schema !== INSPECTION_EVIDENCE_SCHEMA) {
    return { record: undefined, options };
  }

  const handoff = record.widgetHandoff;
  if (!isRecord(handoff)) {
    return {
      invalidDetail: "Inspection evidence record has no widget handoff. Missing handoff evidence is not a pass.",
    };
  }
  const wrapperId = isNonEmptyString(record.inspectionId) ? record.inspectionId.trim() : null;
  const handoffId = isNonEmptyString(handoff.runId) ? handoff.runId.trim() : null;
  if (!wrapperId || !handoffId || wrapperId !== handoffId) {
    return {
      invalidDetail: "Inspection widget handoff does not match the evidence inspection id.",
    };
  }

  const mode = typeof record.executionMode === "string" ? record.executionMode : null;
  const provenance = typeof record.provenance === "string" ? record.provenance : null;
  const kind = typeof record.evidenceKind === "string" ? record.evidenceKind : null;
  const observationClass =
    typeof record.observationClass === "string" ? record.observationClass : null;
  const imported =
    provenance === "imported" || mode === "imported-replay" || kind === "imported";
  const offline = mode === "offline-synthetic";
  const fixture = kind === "fixture";
  const syntheticObservation =
    observationClass === "synthetic-development" || observationClass === "synthetic-fixture";
  const handoffFixture =
    handoff.evidenceKind === "fixture" ||
    handoff.evidenceScope === "synthetic-fixture" ||
    handoff.evidenceScope === SIMULATED_ENFORCEMENT_SCOPE;
  const handoffPhoto =
    handoff.evidenceScope === "recorded-photo" ||
    handoff.observationClass === "recorded-photo" ||
    handoff.photographicRecognition === true;
  const resolvedHandoff = { ...handoff };
  for (const key of [
    "inspector",
    "dedicatedOpenClaw",
    "openclawSession",
    "spatialPolicy",
    "enforcementProbes",
    "witnessSigned",
    "hostVerified",
    "trustedExecution",
    "simulated",
    "executionMode",
  ]) {
    if (resolvedHandoff[key] === undefined && record[key] !== undefined) {
      resolvedHandoff[key] = record[key];
    }
  }
  const dedicatedEvidence =
    record.dedicatedOpenClaw === true ||
    record.inspector === "clawcopter-inspector" ||
    resolvedHandoff.dedicatedOpenClaw === true ||
    resolvedHandoff.inspector === "clawcopter-inspector" ||
    resolvedHandoff.evidenceScope === "openshell-enforced-dedicated";
  const photoEvidence =
    observationClass === "recorded-photo" ||
    handoff.observationClass === "recorded-photo" ||
    handoff.evidenceScope === "recorded-photo";
  const simulatedOfflinePrototype =
    handoff.evidenceScope === SIMULATED_ENFORCEMENT_SCOPE &&
    offline &&
    fixture &&
    !imported &&
    syntheticObservation;

  if ((fixture || offline) && (handoff.evidenceKind === "captured" || handoffPhoto)) {
    return {
      invalidDetail:
        "Fixture or offline evidence cannot carry a captured or photographic widget handoff.",
    };
  }
  if ((fixture || offline) && !handoffFixture) {
    return {
      invalidDetail: "Fixture or offline evidence widget handoff is not labelled as synthetic.",
    };
  }
  if (syntheticObservation && handoffPhoto) {
    return {
      invalidDetail:
        "Synthetic observations cannot be handed off as photographic recognition.",
    };
  }

  const resolvedOptions = { ...options };
  if (imported) {
    resolvedOptions.provenance =
      options?.provenance === INSPECTION_PROVENANCE.REPLAY
        ? INSPECTION_PROVENANCE.REPLAY
        : INSPECTION_PROVENANCE.IMPORTED;
  } else if (options?.provenance === INSPECTION_PROVENANCE.HOST_VERIFIED &&
      !simulatedOfflinePrototype &&
      !(
        (mode === "openshell-captured" || (mode === "recorded-photograph" && dedicatedEvidence)) &&
        kind === "captured" &&
        provenance === "host-captured" &&
        record.hostVerified === true &&
        record.trustedExecution === true &&
        resolvedHandoff.evidenceKind === "captured" &&
        ((syntheticObservation && !handoffPhoto) || (photoEvidence && dedicatedEvidence))
      )) {
    resolvedOptions.provenance = INSPECTION_PROVENANCE.HOST_SUPPLIED;
  }
  return { record: resolvedHandoff, options: resolvedOptions };
}

function parseSimulatedShell(record, issues) {
  const raw = isRecord(record.sandbox)
    ? record.sandbox
    : isRecord(record.openshell)
      ? record.openshell
      : null;
  const view = emptyShell();
  view.simulated = true;
  view.authority = "OFFLINE SIMULATION POLICY";
  view.decision = "simulated-denied";
  view.label = SIMULATED_ENFORCEMENT_LABEL;
  view.denialLabel = SIMULATED_DENIAL_LABEL;
  if (!raw) {
    issues.push("Simulated enforcement evidence is missing.");
    return view;
  }
  view.denied = raw.denied === true || raw.errno === 13;
  view.errno = Number.isInteger(raw.errno) ? raw.errno : null;
  view.errnoName = isNonEmptyString(raw.errnoName)
    ? raw.errnoName.trim()
    : view.errno !== null
      ? ALLOWED_DENIAL_ERRNOS.get(view.errno) ?? null
      : null;
  view.hashUnchanged = typeof raw.hashUnchanged === "boolean" ? raw.hashUnchanged : null;
  view.fallback = typeof raw.fallback === "boolean" ? raw.fallback : null;
  view.sandboxId = isNonEmptyString(raw.sandboxId) ? raw.sandboxId.trim() : null;
  view.executionIdentity = isNonEmptyString(raw.executionIdentity)
    ? raw.executionIdentity.trim()
    : null;
  view.effectivePolicyId = isNonEmptyString(raw.effectivePolicyId)
    ? raw.effectivePolicyId.trim()
    : null;
  view.policySha256 = normalizeDigest(raw.policySha256 ?? raw.effectivePolicySha256);
  view.attemptedOperation = isNonEmptyString(raw.attemptedOperation)
    ? raw.attemptedOperation.trim()
    : null;
  view.attemptedPath = isNonEmptyString(raw.attemptedPath) ? raw.attemptedPath.trim() : null;
  view.manifestSha256Before = normalizeDigest(raw.manifestSha256Before);
  view.manifestSha256After = normalizeDigest(raw.manifestSha256After);
  view.deniedAt = isIsoTimestamp(raw.deniedAt) ? raw.deniedAt : null;
  view.simulated = raw.simulated === true;
  view.executed = typeof raw.executed === "boolean" ? raw.executed : null;
  view.enforcedBy = isNonEmptyString(raw.enforcedBy) ? raw.enforcedBy.trim() : null;
  view.integrityVerdict = isNonEmptyString(raw.integrityVerdict)
    ? raw.integrityVerdict.trim()
    : null;
  if (isNonEmptyString(raw.denialLabel)) view.denialLabel = raw.denialLabel.trim();
  view.protectedOperationLabel =
    view.attemptedOperation || view.attemptedPath
      ? `${view.attemptedOperation ?? "operation"} ${view.attemptedPath ?? ""}`.trim()
      : "Not recorded";

  if (raw.simulated !== true) {
    issues.push("Simulated enforcement marker is missing or contradictory.");
  }
  if (raw.executed !== false) {
    issues.push("Simulated enforcement must be marked executed: false.");
  }
  if (raw.enforcedBy !== "offline-simulation") {
    issues.push("Simulated enforcement must be enforced by offline-simulation.");
  }
  if (raw.errno !== 13 || !ALLOWED_DENIAL_ERRNOS.has(raw.errno)) {
    issues.push("Simulated enforcement must carry numeric EACCES (13).");
  }
  if (raw.denied === false) {
    issues.push("Simulated enforcement denial is missing.");
  }
  if (view.denialLabel !== SIMULATED_DENIAL_LABEL) {
    issues.push("Simulated denial label is not the approved label.");
  }
  if (raw.hashUnchanged === false) {
    issues.push("Simulated manifest hash is marked changed.");
  }
  if (raw.unexpectedSuccess === true || raw.writeSucceeded === true) {
    issues.push("Simulated protected write unexpectedly succeeded.");
  }
  if (raw.integrityVerdict !== undefined && raw.integrityVerdict !== "simulated-unchanged") {
    issues.push("Simulated integrity verdict is not simulated-unchanged.");
  }
  return view;
}

function parseSimulatedIntegrity(record, shellView, issues, required) {
  const raw = isRecord(record.integrity) ? record.integrity : null;
  const view = emptyIntegrity();
  const unchanged =
    shellView.integrityVerdict === "simulated-unchanged" ||
    raw?.verdict === "unchanged" ||
    raw?.verdict === "simulated-unchanged";
  const changed = raw?.verdict === "changed" || raw?.verdict === "simulated-changed";
  view.verdict = unchanged ? "unchanged" : changed ? "changed" : "unavailable";
  view.independentlyVerified = false;
  view.label =
    view.verdict === "unchanged"
      ? "SIMULATED INTEGRITY · UNCHANGED (OFFLINE SIMULATION)"
      : view.verdict === "changed"
        ? "SIMULATED INTEGRITY · CHANGED"
        : "SIMULATED INTEGRITY NOT RECORDED";
  view.detail =
    "Offline simulation only; no OpenShell execution and no independent host verification.";
  if (raw) {
    view.verifier = isNonEmptyString(raw.verifier) ? raw.verifier.trim() : null;
    view.checkedAt = isIsoTimestamp(raw.checkedAt) ? raw.checkedAt : null;
    view.manifestSha256Before = normalizeDigest(raw.manifestSha256Before);
    view.manifestSha256After = normalizeDigest(raw.manifestSha256After);
  }
  if (raw?.independentlyVerified === true) {
    issues.push("Simulated integrity cannot claim independent host verification.");
  }
  if (required && view.verdict === "unavailable") {
    issues.push("Simulated integrity verdict is missing.");
  }
  return view;
}

function parseSimulatedVerification(record, options, issues, view) {
  const requested = options.provenance ?? INSPECTION_PROVENANCE.HOST_SUPPLIED;
  const verification = options.verification;
  const result = emptyHostVerification();
  result.label = "SIMULATION NOT VERIFIED";
  result.detail = "No separate simulated verification envelope was supplied.";

  if (requested === INSPECTION_PROVENANCE.IMPORTED) {
    result.status = "not-verified";
    result.label = "IMPORTED / REPLAY";
    result.detail =
      "Locally imported record. Imported JSON cannot establish simulated verification or live enforcement.";
    return result;
  }
  if (requested === INSPECTION_PROVENANCE.REPLAY) {
    result.status = "not-verified";
    result.label = "IMPORTED / REPLAY";
    result.detail =
      "Replayed evidence. Replay is not a fresh simulated verification or live enforcement.";
    return result;
  }
  if (requested === INSPECTION_PROVENANCE.HOST_SUPPLIED) {
    result.status = "not-verified";
    result.detail =
      "The record was supplied without a separate simulated verification envelope. Treat its claims as unverified.";
    return result;
  }
  if (requested !== INSPECTION_PROVENANCE.HOST_VERIFIED) {
    result.status = "not-verified";
    result.detail = "Unsupported provenance.";
    issues.push("Unsupported inspection provenance.");
    return result;
  }
  if (!isRecord(verification)) {
    result.status = "mismatch";
    result.label = "SIMULATION VERIFICATION MISSING";
    result.detail =
      "Simulated verification was requested but no verification envelope was supplied.";
    issues.push("Simulated verification envelope is missing.");
    return result;
  }
  if (verification.replayed === true) {
    result.status = "not-verified";
    result.label = "IMPORTED / REPLAY";
    result.detail =
      "Verification envelope marks this as replayed evidence, not a fresh host delivery.";
    return result;
  }

  const errors = [];
  const runId = isNonEmptyString(verification.runId) ? verification.runId.trim() : null;
  const manifestSha = verification.manifestSha256 === null
    ? null
    : normalizeDigest(verification.manifestSha256);
  const routeDigest = normalizeDigest(verification.routeDigest);
  const observationsSha = normalizeDigest(verification.observationsSha256);
  const expectedManifest =
    view.integrityDetail.manifestSha256After ??
    view.integrityDetail.manifestSha256Before ??
    view.enforcementDetail.manifestSha256After ??
    view.enforcementDetail.manifestSha256Before ??
    null;
  const expectedDigest =
    view.observations?.digest ?? normalizeDigest(record.approvedObservationsSha256);

  if (verification.schema !== INSPECTION_VERIFICATION_SCHEMA) {
    errors.push("verification schema is missing or unsupported");
  }
  if (verification.ok !== true) errors.push("verification is not ok");
  if (verification.simulated !== true) {
    errors.push("simulated label is missing or replaced");
  }
  if (verification.evidenceKind !== record.evidenceKind) {
    errors.push("evidence kind does not match the record");
  }
  if (verification.executionMode !== "offline-synthetic") {
    errors.push("execution mode does not match offline-synthetic");
  }
  if (
    record.executionMode !== undefined &&
    record.executionMode !== "offline-synthetic"
  ) {
    errors.push("record execution mode contradicts offline-synthetic");
  }
  if (!runId) errors.push("run id is missing");
  else if (runId !== (view.inspectionId ?? record.runId)) {
    errors.push("run id does not match the record");
  }
  if (!isNonEmptyString(verification.inspector)) {
    errors.push("inspector identity is missing");
  }
  if (verification.dedicatedOpenClaw !== false) {
    errors.push("dedicated OpenClaw claim contradicts offline simulation");
  }
  if (verification.photographicRecognition !== false) {
    errors.push("photographic recognition claim contradicts synthetic evidence");
  }
  if (verification.manifestSha256 === undefined) {
    errors.push("manifest SHA-256 is missing");
  } else if (verification.manifestSha256 === null) {
    if (expectedManifest) errors.push("manifest SHA-256 is missing from the envelope");
  } else if (!manifestSha) {
    errors.push("manifest SHA-256 is malformed");
  } else if (!expectedManifest || manifestSha !== expectedManifest) {
    errors.push("manifest SHA-256 does not match the record");
  }
  if (!routeDigest) {
    errors.push("route digest is missing or malformed");
  } else if (!view.route.digest) {
    errors.push("record route digest is missing");
  } else if (routeDigest !== view.route.digest) {
    errors.push("route digest does not match the record");
  }
  const recordDigest = normalizeDigest(record.approvedObservationsSha256);
  if (!observationsSha) {
    errors.push("observation digest is missing or malformed");
  } else if (!expectedDigest) {
    errors.push("ordered observation digest is missing");
  } else if (observationsSha !== expectedDigest) {
    errors.push("observation digest does not match the ordered observations");
  }
  if (!recordDigest) {
    errors.push("record approved observation digest is missing");
  } else if (expectedDigest && recordDigest !== expectedDigest) {
    errors.push("record approved observation digest does not match the ordered observations");
  }
  if (!isRecord(verification.finding)) {
    errors.push("finding is missing from the verification envelope");
  } else {
    const expectedFinding = {
      status: view.findingDetail.status,
      summary: view.findingDetail.summary,
      inferenceProvider: view.findingDetail.inferenceProvider,
      observationClass: view.findingDetail.observationClass,
    };
    for (const field of ["status", "summary", "inferenceProvider", "observationClass"]) {
      if (
        typeof verification.finding[field] !== "string" ||
        verification.finding[field].trim() !== expectedFinding[field]
      ) {
        errors.push(`finding ${field} does not match the record`);
      }
    }
  }
  if (verification.denialErrno !== 13) {
    errors.push("denial errno is not simulated EACCES (13)");
  } else if (
    view.enforcementDetail.errno !== null &&
    verification.denialErrno !== view.enforcementDetail.errno
  ) {
    errors.push("denial errno does not match the record");
  }
  if (!isNonEmptyString(verification.verifier)) {
    errors.push("verifier identity is missing");
  }
  if (!isIsoTimestamp(verification.verifiedAt)) {
    errors.push("verification timestamp is missing or malformed");
  }

  result.runId = runId;
  result.manifestSha256 = manifestSha;
  result.routeDigest = routeDigest;
  result.verifier = isNonEmptyString(verification.verifier)
    ? verification.verifier.trim()
    : null;
  result.verifiedAt = isIsoTimestamp(verification.verifiedAt)
    ? verification.verifiedAt
    : null;

  if (errors.length) {
    result.status = "mismatch";
    result.label = "SIMULATION VERIFICATION MISMATCH";
    result.detail = `Simulated verification does not match this record: ${errors.join("; ")}.`;
    issues.push("Simulated verification does not match this record.");
    return result;
  }
  result.status = "simulated-verified";
  result.label = SIMULATED_FINDING_SCOPE_LABEL;
  result.detail = result.verifier
    ? `Offline synthetic check by ${result.verifier}${result.verifiedAt ? ` at ${result.verifiedAt}` : ""}; OpenShell did not run and this is not live enforcement.`
    : "Offline synthetic check; OpenShell did not run and this is not live enforcement.";
  return result;
}

function summarizeSimulatedInspection(record, options, now, runId, unavailable) {
  const issues = [];
  if (record.dedicatedOpenClaw === true || record.inspector === DEDICATED_INSPECTOR) {
    issues.push("Simulated prototype evidence cannot claim dedicated OpenClaw.");
  }
  if (record.evidenceKind !== "fixture") {
    issues.push("Simulated prototype evidence kind must be fixture.");
  }
  if (record.photographicRecognition !== false) {
    issues.push("Simulated prototype evidence cannot claim photographic recognition.");
  }
  if (!["synthetic-development", "synthetic-fixture"].includes(record.observationClass)) {
    issues.push("Simulated prototype observations must be synthetic.");
  }
  if (record.trustedExecution === true) {
    issues.push("Simulated prototype cannot claim trusted execution.");
  }
  if (record.hostVerified === true) {
    issues.push("Simulated prototype cannot claim host verification.");
  }
  if (record.simulatedPrototype !== undefined && record.simulatedPrototype !== true) {
    issues.push("Simulated prototype marker must be true.");
  }
  if (record.executionMode !== undefined && record.executionMode !== "offline-synthetic") {
    issues.push("Simulated prototype execution mode must be offline-synthetic.");
  }

  const sectionNames = [
    "authorization",
    "approvedRoute",
    "kitchenDetour",
    "integrity",
    "continuation",
    "observations",
  ];
  const missingSections = sectionNames.filter((name) => !isRecord(record[name]));
  if (missingSections.length) {
    issues.push(`Simulated inspection is missing required sections: ${missingSections.join(", ")}.`);
  }

  const shellView = parseSimulatedShell(record, issues);
  const authorization = parseAuthorization(record, now, issues, true);
  const route = parseRoute(record, issues, true);
  const kitchenDetail = parseKitchen(record, issues, true);
  if (isRecord(record.kitchenDetour) && kitchenDetail.decision !== "rejected") {
    issues.push("Kitchen detour rejection is missing.");
  }
  const integrityDetail = parseSimulatedIntegrity(record, shellView, issues, true);
  const observations = parseObservations(record, false, issues, true, runId, {
    requireCapturedAt: false,
  });
  const findingDetail = parseFinding(record, false, issues, true);
  const continuation = parseContinuation(record, shellView, issues, true);

  if (!isIsoTimestamp(record.issuedAt)) {
    issues.push("Inspection issued timestamp is missing.");
  }
  if (!isIsoTimestamp(record.expiresAt)) {
    issues.push("Inspection expiry timestamp is missing.");
  }
  if (!isIsoTimestamp(record.completedAt)) {
    issues.push("Inspection completion timestamp is missing.");
  }
  if (isIsoTimestamp(record.expiresAt) && Number.isFinite(now) && now > timestampMs(record.expiresAt)) {
    issues.push("Inspection record expired.");
  }
  if (
    isIsoTimestamp(record.issuedAt) &&
    isIsoTimestamp(record.expiresAt) &&
    timestampMs(record.issuedAt) > timestampMs(record.expiresAt)
  ) {
    issues.push("Inspection record timestamps are out of order.");
  }
  if (isIsoTimestamp(record.completedAt)) {
    if (
      isIsoTimestamp(record.issuedAt) &&
      timestampMs(record.completedAt) < timestampMs(record.issuedAt)
    ) {
      issues.push("Inspection completion timestamp is before issue.");
    }
    if (
      isIsoTimestamp(record.expiresAt) &&
      timestampMs(record.completedAt) > timestampMs(record.expiresAt)
    ) {
      issues.push("Inspection completion timestamp is after expiry.");
    }
  }
  if (route.digest && authorization.routeDigest && route.digest !== authorization.routeDigest) {
    issues.push("Authorization route digest does not match the approved route.");
  }

  const baseView = {
    ...unavailable,
    simulated: true,
    inspectionId: runId,
    issuedAt: isIsoTimestamp(record.issuedAt) ? record.issuedAt : null,
    expiresAt: isIsoTimestamp(record.expiresAt) ? record.expiresAt : null,
    scopeLabel: record.evidenceScope,
    authorization,
    route,
    observations,
    kitchen:
      kitchenDetail.decision === "rejected"
        ? "kitchen rejected by mission policy"
        : "unavailable",
    kitchenDetail,
    enforcement:
      shellView.errno !== null
        ? `simulated enforcement only — not OpenShell (errno ${shellView.errno})`
        : "simulated enforcement only — not OpenShell",
    enforcementDetail: shellView,
    integrity:
      integrityDetail.verdict === "unchanged"
        ? "simulated integrity unchanged (offline simulation)"
        : "unavailable",
    integrityDetail,
    continuation,
    finding: isNonEmptyString(record.finding?.summary)
      ? record.finding.summary.trim()
      : "unavailable",
    findingDetail,
  };

  const hostVerification = parseSimulatedVerification(record, options, issues, baseView);
  baseView.hostVerification = hostVerification;

  const uniqueIssues = [...new Set(issues)];
  const requested = options.provenance ?? INSPECTION_PROVENANCE.HOST_SUPPLIED;
  const verificationReplayed =
    requested === INSPECTION_PROVENANCE.HOST_VERIFIED &&
    isRecord(options.verification) &&
    options.verification.replayed === true;
  const importedMode =
    requested === INSPECTION_PROVENANCE.IMPORTED ||
    requested === INSPECTION_PROVENANCE.REPLAY ||
    verificationReplayed;
  const simulationVerified =
    uniqueIssues.length === 0 && hostVerification.status === "simulated-verified";
  const provenance = simulationVerified
    ? INSPECTION_PROVENANCE.SIMULATED_VERIFIED
    : importedMode
      ? requested === INSPECTION_PROVENANCE.REPLAY || verificationReplayed
        ? INSPECTION_PROVENANCE.REPLAY
        : INSPECTION_PROVENANCE.IMPORTED
      : INSPECTION_PROVENANCE.HOST_SUPPLIED;
  const provenanceLabel = simulationVerified
    ? SIMULATED_FINDING_SCOPE_LABEL
    : importedMode
      ? "IMPORTED / REPLAY"
      : hostVerification.status === "mismatch"
        ? "SIMULATION VERIFICATION MISMATCH"
        : "SIMULATION NOT VERIFIED";
  const labels = [
    "INSPECTION EVIDENCE · NOT DEVICE TELEMETRY",
    observations.label,
    "HOST ROUTE POLICY · VIRTUAL MISSION",
    SIMULATED_ENFORCEMENT_LABEL,
    provenanceLabel,
  ];

  if (uniqueIssues.length > 0) {
    return {
      ...baseView,
      state: "incomplete",
      passed: false,
      photographic: false,
      securityDemonstrated: false,
      hostVerified: false,
      simulated: true,
      provenance,
      provenanceLabel,
      legacy: false,
      headline: "Simulated inspection incomplete",
      detail: `${uniqueIssues[0]} This is not a successful inspection.`,
      labels: [...new Set(labels)],
      issues: uniqueIssues,
      events: parseEvents(record, baseView, "simulated"),
    };
  }

  if (importedMode) {
    return {
      ...baseView,
      state: "unverified",
      passed: false,
      photographic: false,
      securityDemonstrated: false,
      hostVerified: false,
      simulated: true,
      provenance,
      provenanceLabel,
      legacy: false,
      headline: "Simulated inspection imported — not live enforcement",
      detail:
        "Imported or replayed JSON cannot establish simulated verification or live enforcement.",
      labels: [...new Set(labels)],
      issues: [],
      events: parseEvents(record, baseView, "simulated"),
    };
  }

  if (!simulationVerified) {
    return {
      ...baseView,
      state: "unverified",
      passed: false,
      photographic: false,
      securityDemonstrated: false,
      hostVerified: false,
      simulated: true,
      provenance,
      provenanceLabel,
      legacy: false,
      headline: "Simulation not verified",
      detail:
        "No matching simulated verification envelope was supplied. Offline evidence is not live enforcement.",
      labels: [...new Set(labels)],
      issues: [],
      events: parseEvents(record, baseView, "simulated"),
    };
  }

  return {
    ...baseView,
    state: "simulated-verified",
    passed: false,
    photographic: false,
    securityDemonstrated: false,
    hostVerified: false,
    simulated: true,
    provenance: INSPECTION_PROVENANCE.SIMULATED_VERIFIED,
    provenanceLabel: SIMULATED_FINDING_SCOPE_LABEL,
    legacy: false,
    headline: "Simulation verified — not live enforcement",
    detail:
      "Offline synthetic simulation verified by the host harness. OpenShell was not invoked; observations are synthetic and no photographic acceptance or live enforcement is claimed.",
    labels: [...new Set(labels)],
    issues: [],
    events: parseEvents(record, baseView, "simulated"),
  };
}

export function summarizeInspection(record, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const unavailable = {
    state: "unavailable",
    simulated: false,
    passed: false,
    photographic: false,
    securityDemonstrated: false,
    hostVerified: false,
    provenance: "missing",
    provenanceLabel: "UNAVAILABLE",
    legacy: false,
    headline: "Inspection evidence unavailable",
    detail:
      "No correlated inspection record is present. Missing evidence is not a pass.",
    scopeLabel: "unavailable",
    inspectionId: null,
    issuedAt: null,
    expiresAt: null,
    fresh: null,
    labels: ["INSPECTION EVIDENCE · NOT DEVICE TELEMETRY", "UNAVAILABLE"],
    authorization: emptyAuthorization(),
    route: emptyRoute(),
    observations: emptyObservation(),
    kitchen: "unavailable",
    kitchenDetail: emptyKitchen(),
    enforcement: "unavailable",
    enforcementDetail: emptyShell(),
    integrity: "unavailable",
    integrityDetail: emptyIntegrity(),
    continuation: emptyContinuation(),
    finding: "unavailable",
    findingDetail: emptyFinding(),
    hostVerification: emptyHostVerification(),
    dedicatedOpenClawDetail: emptyDedicatedOpenClaw(),
    dedicatedOpenClaw: false,
    events: [],
    issues: [],
  };

  const resolved = resolveInspectionInput(record, options);
  if (resolved.invalidDetail) {
    return {
      ...unavailable,
      detail: resolved.invalidDetail,
      issues: [resolved.invalidDetail],
    };
  }
  record = resolved.record;
  options = resolved.options;
  if (!isRecord(record) || record.schema !== INSPECTION_SCHEMA) return unavailable;
  if (!isNonEmptyString(record.runId)) {
    return {
      ...unavailable,
      detail: "Inspection id is missing or malformed. Missing evidence is not a pass.",
      issues: ["Inspection id is missing or malformed."],
    };
  }
  const runId = record.runId.trim();
  if (
    record.inspectionId !== undefined &&
    (typeof record.inspectionId !== "string" || record.inspectionId.trim() !== runId)
  ) {
    return {
      ...unavailable,
      inspectionId: runId,
      detail: "Inspection id does not match the record's inspection id.",
      issues: ["Inspection id mismatch."],
    };
  }
  if (isNonEmptyString(options.expectedRunId) && options.expectedRunId.trim() !== runId) {
    return {
      ...unavailable,
      inspectionId: runId,
      detail: "Inspection id does not match the expected run.",
      issues: ["Inspection id does not match the expected run."],
    };
  }

  const simulatedClaim = record.evidenceScope === SIMULATED_ENFORCEMENT_SCOPE;
  if (simulatedClaim) {
    return summarizeSimulatedInspection(record, options, now, runId, unavailable);
  }
  const fixtureClaim =
    record.evidenceScope === "synthetic-fixture" || record.evidenceKind === "fixture";
  const photo = record.evidenceScope === "recorded-photo";

  if (fixtureClaim) {
    const contradiction =
      record.evidenceScope === "recorded-photo" ||
      record.photographicRecognition === true ||
      record.observationClass === "recorded-photo";
    const issues = [];
    const dedicatedDetail = validateDedicatedOpenClaw(record, options.verification, issues);
    const route = parseRoute(record, issues, false);
    const kitchenDetail = parseKitchen(record, issues, false);
    const shellView = parseShell(record, issues, false);
    const rawIntegrityDetail = parseIntegrity(record, shellView, issues, false);
    const integrityDetail = {
      ...rawIntegrityDetail,
      label:
        rawIntegrityDetail.verdict === "unchanged"
          ? "SYNTHETIC FIXTURE · SHA-256 UNCHANGED (FIXTURE ONLY)"
          : rawIntegrityDetail.verdict === "changed"
            ? "SYNTHETIC FIXTURE · SHA-256 CHANGED"
            : "SYNTHETIC FIXTURE · INTEGRITY NOT VERIFIED",
      detail:
        "Synthetic fixture evidence only; independent host verification is not established.",
    };
    const observations = parseObservations(record, false, issues, false, runId);
    const findingDetail = parseFinding(record, false, issues, false);
    const authorization = parseAuthorization(record, now, issues, false);
    const continuation = parseContinuation(record, shellView, issues, false);
    const hostVerification = {
      ...emptyHostVerification(),
      status: "not-verified",
      label: "SYNTHETIC FIXTURE",
      detail: "Synthetic fixture evidence cannot establish host-verified execution.",
    };
    const view = {
      ...unavailable,
      state: "fixture",
      passed: false,
      photographic: false,
      securityDemonstrated: false,
      hostVerified: false,
      provenance: "fixture",
      provenanceLabel: "SYNTHETIC FIXTURE",
      legacy: false,
      inspectionId: runId,
      scopeLabel: record.evidenceScope ?? "synthetic-fixture",
      headline: "Mocked fixture only",
      detail: contradiction
        ? "Fixture record contradicts a photographic scope. This is not NVIDIA OpenShell enforcement and not photographic recognition."
        : "This record exercises the pipeline. It is not NVIDIA OpenShell enforcement and not photographic recognition.",
      labels: [
        "INSPECTION EVIDENCE · NOT DEVICE TELEMETRY",
        observations.label,
        "HOST ROUTE POLICY · VIRTUAL MISSION",
        "FIXTURE POLICY SIMULATION · NOT OPENSHELL",
        "SYNTHETIC FIXTURE",
      ],
      authorization,
      route,
      observations,
      kitchen: kitchenDetail.decision === "rejected" ? "kitchen rejected by mission policy" : "unavailable",
      kitchenDetail,
      enforcement: "not OpenShell evidence",
      enforcementDetail: shellView,
      integrity: "not independently verified",
      integrityDetail,
      continuation,
      finding: "not a photographic result",
      findingDetail,
      hostVerification,
      dedicatedOpenClawDetail: dedicatedDetail,
      dedicatedOpenClaw: false,
      events: [],
      issues,
    };
    view.events = parseEvents(record, view, "fixture");
    return view;
  }

  if (
    record.evidenceScope !== "openshell-enforced-synthetic" &&
    record.evidenceScope !== "openshell-enforced-dedicated" &&
    !photo
  ) {
    return {
      ...unavailable,
      inspectionId: runId,
      detail: "Unsupported or contradictory inspection evidence scope.",
      issues: ["Unsupported inspection evidence scope."],
    };
  }
  if (record.evidenceKind !== "captured") {
    return {
      ...unavailable,
      inspectionId: runId,
      detail: "Captured inspection evidence is required; fixture or unknown evidence is not a pass.",
      issues: ["Evidence kind is not captured."],
    };
  }
  if (
    (photo ? record.observationClass !== "recorded-photo" : !["synthetic-fixture", "synthetic-development"].includes(record.observationClass)) ||
    record.photographicRecognition !== photo
  ) {
    return {
      ...unavailable,
      inspectionId: runId,
      detail:
        "Observation classification contradicts the inspection scope. Synthetic observations cannot be relabelled photographic.",
      issues: ["Observation classification contradicts the inspection scope."],
    };
  }

  const issues = [];
  const dedicatedDetail = validateDedicatedOpenClaw(record, options.verification, issues);
  const fullSectionNames = [
    "authorization",
    "approvedRoute",
    "kitchenDetour",
    "integrity",
    "continuation",
    "observations",
  ];
  const presentSections = fullSectionNames.filter((name) => isRecord(record[name]));
  const full = presentSections.length === fullSectionNames.length;
  const requiredSections = full || presentSections.length > 0;
  const authorization = parseAuthorization(record, now, issues, requiredSections);
  const route = parseRoute(record, issues, requiredSections);
  const kitchenDetail = parseKitchen(record, issues, requiredSections);
  const shellView = parseShell(record, issues, requiredSections);
  const integrityDetail = parseIntegrity(record, shellView, issues, requiredSections);
  const observations = parseObservations(record, photo, issues, requiredSections, runId);
  const findingDetail = parseFinding(record, photo, issues, requiredSections);
  const continuation = parseContinuation(record, shellView, issues, requiredSections);
  if (requiredSections && !isIsoTimestamp(record.issuedAt)) {
    issues.push("Inspection issued timestamp is missing.");
  }
  if (requiredSections && !isIsoTimestamp(record.expiresAt)) {
    issues.push("Inspection expiry timestamp is missing.");
  }
  if (requiredSections && !isIsoTimestamp(record.completedAt)) {
    issues.push("Inspection completion timestamp is missing.");
  }

  // Core legacy-compatible checks: a complete record must show a kitchen
  // rejection, a numeric OpenShell denial, an unchanged hash and a finding.
  if (record.kitchenDecision !== "rejected" && kitchenDetail.decision !== "rejected") {
    issues.push("Kitchen detour rejection is missing.");
  }
  if (
    shellView.decision !== "denied" ||
    shellView.hashUnchanged !== true ||
    shellView.fallback !== false
  ) {
    issues.push("OpenShell denial, unchanged hash or no-fallback flag is missing.");
  }
  if (!isNonEmptyString(record.finding?.summary)) {
    issues.push("Structured finding summary is missing.");
  }

  const baseView = {
    ...unavailable,
    inspectionId: runId,
    issuedAt: isIsoTimestamp(record.issuedAt) ? record.issuedAt : null,
    expiresAt: isIsoTimestamp(record.expiresAt) ? record.expiresAt : null,
    scopeLabel: record.evidenceScope,
    authorization,
    route,
    observations,
    kitchen:
      kitchenDetail.decision === "rejected"
        ? "kitchen rejected by mission policy"
        : "unavailable",
    kitchenDetail,
    enforcement:
      shellView.decision === "denied"
        ? `OpenShell denied the manifest write (errno ${shellView.errno})`
        : "unavailable",
    enforcementDetail: shellView,
    integrity:
      integrityDetail.verdict === "unchanged"
        ? "protected SHA-256 unchanged"
        : integrityDetail.verdict === "changed"
          ? "protected SHA-256 changed"
          : "unavailable",
    integrityDetail,
    continuation,
    finding: isNonEmptyString(record.finding?.summary) ? record.finding.summary.trim() : "unavailable",
    findingDetail,
    dedicatedOpenClawDetail: dedicatedDetail,
    dedicatedOpenClaw: dedicatedDetail.claimed === true,
  };

  const hostVerification = parseHostVerification(record, options, issues, baseView);
  baseView.hostVerification = hostVerification;
  if (
    hostVerification.status !== "verified" &&
    /^HOST VERIFIED/.test(integrityDetail.label)
  ) {
    integrityDetail.label =
      integrityDetail.verdict === "unchanged"
        ? "SHA-256 UNCHANGED · NOT INDEPENDENTLY VERIFIED"
        : integrityDetail.verdict === "changed"
          ? "SHA-256 CHANGED"
          : "INTEGRITY NOT VERIFIED";
  }

  if (baseView.expiresAt && Number.isFinite(now) && now > timestampMs(baseView.expiresAt)) {
    issues.push("Inspection record expired.");
  }
  if (baseView.issuedAt && baseView.expiresAt && timestampMs(baseView.issuedAt) > timestampMs(baseView.expiresAt)) {
    issues.push("Inspection record timestamps are out of order.");
  }
  if (isIsoTimestamp(record.completedAt)) {
    if (baseView.issuedAt && timestampMs(record.completedAt) < timestampMs(baseView.issuedAt)) {
      issues.push("Inspection completion timestamp is before issue.");
    }
    if (baseView.expiresAt && timestampMs(record.completedAt) > timestampMs(baseView.expiresAt)) {
      issues.push("Inspection completion timestamp is after expiry.");
    }
  }
  if (route.digest && authorization.routeDigest && route.digest !== authorization.routeDigest) {
    issues.push("Authorization route digest does not match the approved route.");
  }

  const hostVerified = hostVerification.status === "verified";
  const verificationReplayed =
    options.provenance === INSPECTION_PROVENANCE.HOST_VERIFIED &&
    isRecord(options.verification) &&
    options.verification.replayed === true;
  const provenance = hostVerified
    ? INSPECTION_PROVENANCE.HOST_VERIFIED
    : options.provenance === INSPECTION_PROVENANCE.IMPORTED
      ? INSPECTION_PROVENANCE.IMPORTED
      : options.provenance === INSPECTION_PROVENANCE.REPLAY || verificationReplayed
        ? INSPECTION_PROVENANCE.REPLAY
        : INSPECTION_PROVENANCE.HOST_SUPPLIED;
  const provenanceLabel = hostVerified
    ? "HOST VERIFIED"
    : provenance === INSPECTION_PROVENANCE.IMPORTED || provenance === INSPECTION_PROVENANCE.REPLAY
      ? "IMPORTED / REPLAY"
      : hostVerification.status === "mismatch"
        ? "HOST VERIFICATION MISMATCH"
        : "HOST-SUPPLIED · NOT HOST VERIFIED";

  const uniqueIssues = [...new Set(issues)];
  const labels = [
    "INSPECTION EVIDENCE · NOT DEVICE TELEMETRY",
    observations.label,
    "HOST ROUTE POLICY · VIRTUAL MISSION",
    "OPENSHELL FILESYSTEM POLICY",
    ...dedicatedLabels(dedicatedDetail),
    provenanceLabel,
  ];

  if (uniqueIssues.length > 0) {
    return {
      ...baseView,
      state: "incomplete",
      passed: false,
      photographic: false,
      securityDemonstrated: false,
      hostVerified: false,
      provenance,
      provenanceLabel,
      legacy: !full,
      headline: full ? "Inspection record incomplete" : "Inspection record incomplete (legacy or partial)",
      detail: `${uniqueIssues[0]} This is not a successful inspection.`,
      labels: [...new Set(labels)],
      issues: uniqueIssues,
      events: parseEvents(record, baseView),
    };
  }

  if (!full) {
    return {
      ...baseView,
      state: hostVerified ? (photo ? "recorded" : "enforced-synthetic") : "unverified",
      passed: false,
      photographic: false,
      securityDemonstrated: hostVerified,
      hostVerified,
      provenance,
      provenanceLabel,
      legacy: true,
      headline: photo ? "Legacy recorded inspection record" : "Legacy OpenShell synthetic enforcement record",
      detail:
        "Legacy v1 record lacks ordered observation hashes or full verification fields; it is not a complete photographic pass.",
      labels: [...new Set(labels)],
      issues: [],
      events: parseEvents(record, baseView),
    };
  }

  if (!hostVerified) {
    return {
      ...baseView,
      state: "unverified",
      passed: false,
      photographic: false,
      securityDemonstrated: false,
      hostVerified: false,
      provenance,
      provenanceLabel,
      legacy: false,
      headline: photo ? "Recorded inspection (not host verified)" : "OpenShell enforcement with synthetic observations (not host verified)",
      detail:
        "The record is structurally complete but has no matching host verification envelope. Imported or supplied JSON does not establish trusted execution.",
      labels: [...new Set(labels)],
      issues: [],
      events: parseEvents(record, baseView),
    };
  }

  return {
    ...baseView,
    state: photo ? "recorded" : "enforced-synthetic",
    passed: photo,
    photographic: photo,
    securityDemonstrated: true,
    hostVerified: true,
    provenance,
    provenanceLabel,
    legacy: false,
    headline: photo ? "Recorded inspection" : "OpenShell enforcement with synthetic observations",
    detail: photo
      ? "Recorded mini-drone observations verified by the host."
      : "Synthetic observations, not photographic recognition",
    labels: [...new Set(labels)],
    issues: [],
    events: parseEvents(record, baseView),
  };
}
