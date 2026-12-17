import { buildSyntheticInspectionRecord } from "../src/inspection-fixtures.js";
import { computeOrderedObservationsSha256 } from "../src/inspection.js";

export const NOW = Date.parse("2026-12-20T18:01:00Z");

export function fullRecord({ photo = true } = {}) {
  const record = buildSyntheticInspectionRecord("complete", { now: NOW });
  record.evidenceScope = photo ? "recorded-photo" : "openshell-enforced-synthetic";
  record.evidenceKind = "captured";
  record.observationClass = photo ? "recorded-photo" : "synthetic-fixture";
  record.photographicRecognition = photo;
  record.observations.class = photo ? "recorded-photo" : "synthetic-fixture";
  for (const item of record.observations.items) {
    item.source = photo ? "recorded-mini-drone" : "synthetic-development";
  }
  record.finding = {
    status: "finding",
    summary: "One new bag is visible right of the tree stand. Its contents are unknown.",
    inferenceProvider: photo ? "photo-provider-v1" : "synthetic-deterministic-v1",
    observationClass: record.observationClass,
    uncertainty: "The contents of the new bag are not visible.",
    structured: { changes: [{ type: "added", label: "new bag" }] },
  };
  record.approvedObservationsSha256 = computeOrderedObservationsSha256({
    inspectionId: record.inspectionId ?? record.runId,
    observationClass: record.observationClass,
    items: record.observations.items,
  });
  record.hostVerification = { verified: true };
  return record;
}

export function verificationFor(record) {
  return {
    ok: true,
    runId: record.runId,
    evidenceKind: record.evidenceKind,
    manifestSha256: record.integrity.manifestSha256After,
    routeDigest: record.approvedRoute.digest,
    observationsSha256: record.approvedObservationsSha256,
    denialErrno: record.openshell.errno,
    verifier: "host-protected-inspection-verifier",
    verifiedAt: "2026-12-20T18:00:23Z",
  };
}
