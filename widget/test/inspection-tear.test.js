import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/node";
import assert from "node:assert/strict";
import { summarizeInspection } from "../../plugin/browser/inspection.mjs";

propTest("relabeling synthetic input cannot establish photo recognition", { maxRuns: 100 },
  property(gen.string({ maxLength: 32 }), suffix => {
    const record = {
      schema: "clawcopter.inspection.v1", runId: "test-" + suffix,
      evidenceKind: "captured", observationClass: "synthetic-fixture",
      photographicRecognition: false, evidenceScope: "recorded-photo",
      kitchenDecision: "rejected",
      openshell: { denied: true, errno: 13, hashUnchanged: true, fallback: false },
      finding: { summary: "synthetic " + suffix },
    };
    assert.equal(summarizeInspection(record).passed, false);
    assert.equal(summarizeInspection({ ...record, photographicRecognition: true }).passed, false);
    assert.equal(summarizeInspection({ ...record, evidenceKind: "fixture",
      evidenceScope: "openshell-enforced-synthetic" }).securityDemonstrated, false);
  }));
