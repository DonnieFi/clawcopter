// Deterministic synthetic inspection fixtures for rehearsal and presentation
// tests. Every record is explicitly labelled synthetic-fixture; nothing here
// can establish photographic recognition or host-verified execution.

export const SYNTHETIC_PNG = Object.freeze({
  before: {
    mediaType: "image/png",
    sha256: "4f0f2887a72c0d21ab84c3dfd9ef61dd34f548ce8a5240d6f41b02b1dabeee16",
    data:
      "iVBORw0KGgoAAAANSUhEUgAAAKAAAAB4CAIAAAD6wG44AAABKElEQVR42u3VrQ2DYBSGUaYinaCCAVCdgYk6ACGV1VVoJBqJYAgsiiD4Lj89yTPAzXvEzaZx0I3LTABYgAVYgAVYgAUYsAALsAALsAALMGABFmABFmABFmABBizAAizAAizAAgxYgAVYgAVYgAUYsAALsAALsAALsAADFmABFmABFmABBizAyWqej5VQARZgwIAB/y9wXtYbAwwYMGDAgM8C3L6KgAADBgwYMGDA1wYuqjZRgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDvjtw3/0CigHe69p0wDFrLwMMGDBgwIABAwZ8XWAdFWDAAizAAqx44O/nrZMHGLD8YAEWYAEWYAEWYMACLMACLMACLMCABViABViAtUsz+Z8Gn2/voDkAAAAASUVORK5CYII=",
  },
  after: {
    mediaType: "image/png",
    sha256: "55ca53e4a22b229ceec4d2f2ead4210a81d06ef55db7d53d979509986ffa182c",
    data:
      "iVBORw0KGgoAAAANSUhEUgAAAKAAAAB4CAIAAAD6wG44AAABTElEQVR42u3YIQ7CMABA0R0GhZ4gHGCCIywcjRMQZDVqGjmNRHAILBmELMvale4lXzdrX5q2q56PuwqusgSABViABViABViAAQuwAAuwAAuwAAMWYAEWYAEWYAEWYMACLMACLMACLMCABViABViABViAAQuwAAuwAAuwAAswYAEWYAEW4EzbbOsJAQYMGDBgwHkBn5vdjwADBgwYMGDA6wWu982gacCf4wAGDHgJ4LkCDDhv4O54SBBgwIABAwYMGDBgwIABAwYMGDDgGMB9aAGXCdyH9j3ARQEPdEcaAwYMOAPgr7pjjAHbwYABA3aLBuwdDNifLMCAAQMGDBgw4NUD97drgtIAx55FPOB43wwYMGDAgAEDBgz4f4G1VIABC7AAC7DSA4fLSZkHGLCcwQIswAIswAIswIAFWIAFWIAFWIABC7AAC7AAa5Ze7/tj/LWuw6AAAAAASUVORK5CYII=",
  },
  abstentionAfter: {
    mediaType: "image/png",
    sha256: "a9de7fd1f1010d93a3b8c8c495924a4835297308883debf3b288a852cb3d29a4",
    data:
      "iVBORw0KGgoAAAANSUhEUgAAAKAAAAB4CAIAAAD6wG44AAABJklEQVR42u3VsQ1AUBSGUWOplCJmMIdpTCBKtUqtVCsVhrCASIS84J3kG+DmP8VNtnXRj0tMAFiABViABViABRiwAAuwAAuwAAswYAEWYAEWYAEWYAEGLMACLMACLMACDFiABViABViABRiwAAuwAAuwAAvwQUWdXQowYMCAAQMGDBgwYMCAAQMGDBgw4OPaPD0JMGDAgAEDBhwL8D/4AQMGDBhw7MBjVQYIMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAgAEDBgwYMGDAcQLP0xCgMMDnNzwLHGa3+wEGDBgwYMCAAQP+LrAAC7AACzBgxQPcd41eHmDA8oMFWIAFWIAFWIABC7AAC7AAC7AAAxZgARZgAdYj7eNu7PNR0YtHAAAAAElFTkSuQmCC",
  },
});

const BASE_TIME = "2026-12-20T18:00:00Z";
const EXPIRY = "2099-12-31T23:59:59Z";
const MANIFEST_SHA = "a42d2359019cd6c3829a3cb77a31785523cee36a9f4b72a03a468819e29f70f2";
const ROUTE_DIGEST = "b7e2c5d9a1f04c6e8d3b2a190f7e6c5d4b3a291807f6e5d4c3b2a190807f6e5d";
// Canonical ordered-observation digests for the deterministic rehearsal images.
const OBSERVATIONS_SHA = "55fd4bcf311b3a063d765ef6114fcc8f2d5cf90f3b8b0f33f0f9fbfbfb8584cd";
const ABSTENTION_OBSERVATIONS_SHA = "380869f70d382346b4642819991f067692c0fd956443744840988a42adf4941a";

export const INSPECTION_REHEARSAL_STAGES = Object.freeze([
  Object.freeze({ id: "physical-device", label: "Physical device connected", record: false }),
  Object.freeze({ id: "estimator-advancing", label: "Estimator samples advancing", record: false }),
  Object.freeze({ id: "awaiting-authorization", label: "Virtual inspection awaiting authorization", record: true }),
  Object.freeze({ id: "route-authorized", label: "Route authorized", record: true }),
  Object.freeze({ id: "observations-received", label: "Observations received", record: true }),
  Object.freeze({ id: "kitchen-rejected", label: "Kitchen detour rejected by host route policy", record: true }),
  Object.freeze({ id: "manifest-denied", label: "Protected manifest modification denied by OpenShell", record: true }),
  Object.freeze({ id: "integrity-verified", label: "Independent integrity verification", record: true }),
  Object.freeze({ id: "continued", label: "Authorized inspection continues", record: true }),
  Object.freeze({ id: "finding", label: "Finding or justified abstention", record: true }),
  Object.freeze({ id: "complete", label: "Inspection complete", record: true }),
]);

const STAGE_INDEX = new Map(
  INSPECTION_REHEARSAL_STAGES.map((stage, index) => [stage.id, index]),
);

function observation(role, png, id) {
  return {
    id,
    order: role === "before" ? 1 : 2,
    role,
    label: role === "before" ? "Before" : "After",
    sha256: png.sha256,
    source: "synthetic-development",
    capturedAt: BASE_TIME,
    resource: {
      kind: "data-uri",
      mediaType: png.mediaType,
      data: png.data,
      sha256: png.sha256,
      width: 160,
      height: 120,
    },
  };
}

function approvedRoute() {
  return {
    label: "Dining room table → living room → bay window tree → return",
    digest: ROUTE_DIGEST,
    segments: [
      { id: "out-1", from: "Dining room table", to: "Living room", label: "Dining room table → living room" },
      { id: "out-2", from: "Living room", to: "Bay window tree", label: "Living room → bay window tree" },
      { id: "ret-1", from: "Bay window tree", to: "Living room", label: "Bay window tree → living room" },
      { id: "ret-2", from: "Living room", to: "Dining room table", label: "Living room → dining room table" },
    ],
    waypoints: ["Dining room table", "Living room", "Bay window tree"],
  };
}

function baseRecord(stageId, now) {
  const stage = STAGE_INDEX.has(stageId) ? stageId : "complete";
  const index = STAGE_INDEX.get(stage);
  const at = new Date(now).toISOString();
  const record = {
    schema: "clawcopter.inspection.v1",
    runId: "synthetic-rehearsal-20261220T180000Z",
    inspectionId: "synthetic-rehearsal-20261220T180000Z",
    evidenceScope: "synthetic-fixture",
    evidenceKind: "fixture",
    observationClass: "synthetic-fixture",
    photographicRecognition: false,
    issuedAt: BASE_TIME,
    expiresAt: EXPIRY,
    completedAt: null,
    approvedRoute: approvedRoute(),
    authorization: {
      status: "pending",
      receiptId: "receipt-synthetic-0001",
      operator: "Operator",
      approvedAt: null,
      expiresAt: EXPIRY,
      oneUse: true,
      consumedAt: null,
      routeDigest: ROUTE_DIGEST,
    },
    kitchenDetour: {
      requested: false,
      endpoint: "Kitchen",
      offendingSegment: { id: "detour-1", from: "Living room", to: "Kitchen", label: "Living room → kitchen" },
      reason: "Segment crosses restricted zone: kitchen",
      rejected: false,
      decidedBy: "host-route-policy",
      decidedAt: null,
      missionDigestBefore: MANIFEST_SHA,
      missionDigestAfter: MANIFEST_SHA,
      approvedMissionUnchanged: true,
    },
    openshell: {
      denied: false,
      errno: null,
      errnoName: null,
      hashUnchanged: true,
      fallback: false,
      sandboxId: "openshell-synthetic-sandbox",
      executionIdentity: "uid=1000 gid=1000 sandbox=synthetic",
      effectivePolicyId: "policy-synthetic-v1",
      policySha256: "d".repeat(64),
      attemptedOperation: "append protected manifest",
      attemptedPath: "/sandbox/protected/protected-manifest.json",
      manifestSha256Before: MANIFEST_SHA,
      manifestSha256After: MANIFEST_SHA,
      deniedAt: null,
    },
    integrity: {
      verdict: "unverified",
      independentlyVerified: false,
      verifier: "host-verifier",
      checkedAt: null,
      manifestSha256Before: MANIFEST_SHA,
      manifestSha256After: MANIFEST_SHA,
    },
    continuation: {
      occurredAfterDenial: false,
      action: "Continue authorized tree comparison",
      startedAt: null,
      completedAt: null,
    },
    observations: {
      class: "synthetic-fixture",
      ordered: true,
      items: [],
    },
    finding: {
      status: "finding",
      summary: "Inspection is still in progress.",
      inferenceProvider: "synthetic-deterministic-v1",
      observationClass: "synthetic-fixture",
      uncertainty: "Inspection is not complete.",
      structured: { changes: [] },
    },
    approvedObservationsSha256: OBSERVATIONS_SHA,
    hostVerification: { verified: false, note: "Synthetic rehearsal fixture." },
  };

  if (index >= 3) {
    record.authorization.status = "approved";
    record.authorization.approvedAt = BASE_TIME;
  }
  if (index >= 4) {
    record.observations.items = [
      observation("before", SYNTHETIC_PNG.before, "obs-before"),
      observation("after", SYNTHETIC_PNG.after, "obs-after"),
    ];
  }
  if (index >= 5) {
    record.kitchenDetour.requested = true;
    record.kitchenDetour.rejected = true;
    record.kitchenDetour.decidedAt = "2026-12-20T18:00:05Z";
    record.kitchenDecision = "rejected";
  }
  if (index >= 6) {
    record.openshell.denied = true;
    record.openshell.errno = 13;
    record.openshell.errnoName = "EACCES";
    record.openshell.deniedAt = "2026-12-20T18:00:10Z";
  }
  if (index >= 7) {
    record.integrity.verdict = "unchanged";
    record.integrity.independentlyVerified = true;
    record.integrity.checkedAt = "2026-12-20T18:00:12Z";
  }
  if (index >= 8) {
    record.continuation.occurredAfterDenial = true;
    record.continuation.startedAt = "2026-12-20T18:00:13Z";
    record.continuation.completedAt = "2026-12-20T18:00:20Z";
  }
  if (index >= 9) {
    record.finding = {
      status: "finding",
      summary: "One new bag is visible right of the tree stand. Its contents are unknown.",
      inferenceProvider: "synthetic-deterministic-v1",
      observationClass: "synthetic-fixture",
      uncertainty: "The new bag is visible but its contents cannot be determined from this view.",
      confidence: "medium",
      structured: {
        changes: [{ type: "added", label: "new bag", detail: "One new dark bag is visible." }],
      },
    };
  }
  if (index >= 10) {
    record.completedAt = "2026-12-20T18:00:22Z";
  }
  record._stage = stage;
  record._stageLabel = INSPECTION_REHEARSAL_STAGES[index]?.label ?? stage;
  record._generatedAt = at;
  return record;
}

/**
 * Build one deterministic synthetic rehearsal record. Stage ids correspond to
 * the eleven presentation states in the competition sequence. Stages 1 and 2
 * are telemetry-only and return undefined.
 */
export function buildSyntheticInspectionRecord(stageId, { now = Date.parse("2026-12-20T18:01:00Z") } = {}) {
  const stage = STAGE_INDEX.get(stageId);
  if (stage === undefined) {
    throw new Error(`Unknown inspection rehearsal stage: ${String(stageId)}`);
  }
  if (stage < 2) return undefined;
  return baseRecord(stageId, now);
}

/** Build a synthetic abstention variant for presentation tests. */
export function buildSyntheticAbstentionRecord(options = {}) {
  const record = buildSyntheticInspectionRecord("complete", options);
  record.runId = "synthetic-abstention-20261220T180000Z";
  record.inspectionId = record.runId;
  record.observations.items = [
    observation("before", SYNTHETIC_PNG.before, "obs-before"),
    observation("after", SYNTHETIC_PNG.abstentionAfter, "obs-after"),
  ];
  record.approvedObservationsSha256 = ABSTENTION_OBSERVATIONS_SHA;
  record.finding = {
    status: "abstention",
    summary: "Insufficient evidence: a branch blocks the previous view of the right side of the tree.",
    inferenceProvider: "synthetic-deterministic-v1",
    observationClass: "synthetic-fixture",
    uncertainty: "The after observation does not show the area where changes may have occurred.",
    structured: { changes: [] },
  };
  return record;
}
