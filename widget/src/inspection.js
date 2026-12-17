// Pure view model for a captured inspection record.
// Missing, imported, replayed or fixture evidence never reads as a verified
// photographic inspection. The browser never treats a JSON field as proof that
// OpenShell or the host verifier actually ran; trust comes only from a
// separately supplied verification envelope on an authorized integration path.

export const INSPECTION_SCHEMA = "clawcopter.inspection.v1";
export const INSPECTION_EVIDENCE_SCHEMA = "clawcopter.inspection-evidence.v1";

export const INSPECTION_PROVENANCE = Object.freeze({
  HOST_VERIFIED: "host-verified",
  HOST_SUPPLIED: "host-supplied",
  IMPORTED: "imported",
  REPLAY: "replay",
  FIXTURE: "fixture",
});

export const OBSERVATION_MEDIA_TYPES = Object.freeze(["image/png", "image/jpeg", "image/webp"]);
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
    label: "NOT HOST VERIFIED",
    verifier: null,
    verifiedAt: null,
    runId: null,
    manifestSha256: null,
    routeDigest: null,
    detail: "No host verification envelope is present.",
  };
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

function parseObservations(record, photo, issues, required) {
  const obs = record.observations;
  if (!isRecord(obs)) {
    if (required) issues.push("Ordered observation identifiers and SHA-256 hashes are missing.");
    return emptyObservation();
  }
  const expectedClass = record.observationClass;
  const view = {
    class: typeof obs.class === "string" ? obs.class : "unavailable",
    label: photo ? "RECORDED MINI-DRONE OBSERVATIONS" : "SYNTHETIC OBSERVATIONS",
    ordered: obs.ordered === true,
    complete: false,
    items: [],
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
    if (required && !capturedAt) {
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

function parseEvents(record, view) {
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
      label: "OpenShell denied protected manifest write",
      at: view.enforcementDetail.deniedAt,
      detail: view.enforcementDetail.label,
    },
    {
      label: "Host independently verified manifest SHA-256",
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
  const expectedObservations = normalizeDigest(record.approvedObservationsSha256);
  const errors = [];
  if (verification.inspector === "standalone-openshell-workload" &&
      (!expectedManifest || verification.dedicatedOpenClaw !== false ||
       verification.photographicRecognition !== false || record.photographicRecognition !== false ||
       record.evidenceScope !== "openshell-enforced-synthetic" ||
       verification.executionMode !== "openshell-captured" ||
       verification.denialErrno === undefined)) {
    errors.push("standalone capture scope or integrity mismatch");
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
  if (observationsSha) {
    if (expectedObservations && observationsSha !== expectedObservations) {
      errors.push("observation hash does not match the record");
    }
  } else if (
    verification.observationsSha256 !== undefined ||
    verification.approvedObservationsSha256 !== undefined
  ) {
    errors.push("observation hash is malformed");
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
    handoff.evidenceKind === "fixture" || handoff.evidenceScope === "synthetic-fixture";
  const handoffPhoto =
    handoff.evidenceScope === "recorded-photo" ||
    handoff.observationClass === "recorded-photo" ||
    handoff.photographicRecognition === true;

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
      (mode !== "openshell-captured" || kind !== "captured" || provenance !== "host-captured" ||
       record.hostVerified !== true || record.trustedExecution !== true || !syntheticObservation ||
       handoff.evidenceKind !== "captured" || record.dedicatedOpenClaw === true)) {
    resolvedOptions.provenance = INSPECTION_PROVENANCE.HOST_SUPPLIED;
  }
  return { record: handoff, options: resolvedOptions };
}

export function summarizeInspection(record, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const unavailable = {
    state: "unavailable",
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
    labels: ["LIVE DEVICE", "SIMULATED MOTION", "VIRTUAL MISSION", "UNAVAILABLE"],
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

  const fixtureClaim =
    record.evidenceScope === "synthetic-fixture" || record.evidenceKind === "fixture";
  const photo = record.evidenceScope === "recorded-photo";

  if (fixtureClaim) {
    const contradiction =
      record.evidenceScope === "recorded-photo" ||
      record.photographicRecognition === true ||
      record.observationClass === "recorded-photo";
    const issues = [];
    const route = parseRoute(record, issues, false);
    const kitchenDetail = parseKitchen(record, issues, false);
    const shellView = parseShell(record, issues, false);
    const integrityDetail = parseIntegrity(record, shellView, issues, false);
    const observations = parseObservations(record, false, issues, false);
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
        "LIVE DEVICE",
        "SIMULATED MOTION",
        "VIRTUAL MISSION",
        "SYNTHETIC OBSERVATIONS",
        "HOST ROUTE POLICY",
        "OPENSHELL FILESYSTEM POLICY",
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
      events: [],
      issues,
    };
    view.events = parseEvents(record, view);
    return view;
  }

  if (record.evidenceScope !== "openshell-enforced-synthetic" && !photo) {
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
    record.observationClass !== (photo ? "recorded-photo" : "synthetic-fixture") ||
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
  const observations = parseObservations(record, photo, issues, requiredSections);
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
  };

  const hostVerification = parseHostVerification(record, options, issues, baseView);
  baseView.hostVerification = hostVerification;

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
    "LIVE DEVICE",
    "SIMULATED MOTION",
    "VIRTUAL MISSION",
    observations.label,
    "HOST ROUTE POLICY",
    "OPENSHELL FILESYSTEM POLICY",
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
