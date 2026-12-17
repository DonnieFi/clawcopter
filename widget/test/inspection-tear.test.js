import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/node";
import assert from "node:assert/strict";
import {
  computeOrderedObservationsSha256,
  summarizeInspection,
} from "../../plugin/browser/inspection.mjs";
import { buildSyntheticInspectionRecord } from "../../plugin/browser/inspection-fixtures.mjs";

function baseRecord(suffix) {
  const record = buildSyntheticInspectionRecord("complete");
  const safeSuffix = String(suffix).replace(/[^A-Za-z0-9._-]/g, "_");
  record.runId = "test-" + safeSuffix;
  record.inspectionId = record.runId;
  record.evidenceScope = "openshell-enforced-synthetic";
  record.evidenceKind = "captured";
  record.observationClass = "synthetic-fixture";
  record.photographicRecognition = false;
  record.observations.class = "synthetic-fixture";
  for (const item of record.observations.items) item.source = "synthetic-development";
  record.finding = {
    status: "finding",
    summary: "Synthetic observation result " + suffix,
    inferenceProvider: "synthetic-deterministic-v1",
    observationClass: "synthetic-fixture",
    uncertainty: "Synthetic test data.",
  };
  record.approvedObservationsSha256 = computeOrderedObservationsSha256({
    inspectionId: record.runId,
    observationClass: record.observationClass,
    items: record.observations.items,
  });
  return record;
}

propTest("relabeling synthetic input cannot establish photo recognition", { maxRuns: 100 },
  property(gen.string({ maxLength: 32 }), suffix => {
    const record = baseRecord(suffix);
    const verification = {
      ok: true,
      runId: record.runId,
      evidenceKind: "captured",
      manifestSha256: record.integrity.manifestSha256After,
      routeDigest: record.approvedRoute.digest,
      observationsSha256: record.approvedObservationsSha256,
      denialErrno: record.openshell.errno,
    };

    // A synthetic-enforcement record is never a photographic pass, even when
    // the host verification envelope matches it.
    const enforced = summarizeInspection(record, {
      provenance: "host-verified",
      verification,
      now: Date.parse("2026-12-20T18:01:00Z"),
    });
    assert.equal(enforced.passed, false);
    assert.equal(enforced.photographic, false);
    assert.equal(enforced.securityDemonstrated, true);

    // Imported or supplied records never become trusted because fields say so.
    for (const provenance of ["imported", "host-supplied", "replay"]) {
      const view = summarizeInspection(record, { provenance });
      assert.equal(view.passed, false);
      assert.equal(view.hostVerified, false);
      assert.equal(view.securityDemonstrated, false);
    }

    // Relabelling the scope or classification cannot upgrade the record.
    const relabelled = {
      ...record,
      evidenceScope: "recorded-photo",
      photographicRecognition: true,
      finding: { ...record.finding, observationClass: "recorded-photo" },
    };
    const rejected = summarizeInspection(relabelled, {
      provenance: "host-verified",
      verification: { ...verification, routeDigest: relabelled.approvedRoute.digest },
      now: Date.parse("2026-12-20T18:01:00Z"),
    });
    assert.equal(rejected.passed, false);
    assert.equal(rejected.photographic, false);

    const fixture = summarizeInspection(
      { ...record, evidenceKind: "fixture", evidenceScope: "synthetic-fixture" },
    );
    assert.equal(fixture.securityDemonstrated, false);
    assert.equal(fixture.passed, false);
    assert.equal(fixture.state, "fixture");
  }));
