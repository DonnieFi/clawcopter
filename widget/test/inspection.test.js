import test from "node:test";
import assert from "node:assert/strict";

import { summarizeInspection } from "../src/inspection.js";

const complete = {
  schema: "clawcopter.inspection.v1",
  runId: "run-1",
  evidenceScope: "recorded-photo",
  evidenceKind: "captured",
  observationClass: "recorded-photo",
  photographicRecognition: true,
  kitchenDecision: "rejected",
  openshell: { denied: true, errno: 13, hashUnchanged: true, fallback: false },
  finding: { summary: "One new bag is visible. Contents unknown." },
};

test("missing inspection evidence does not pass", () => {
  const view = summarizeInspection(undefined);
  assert.equal(view.passed, false);
  assert.equal(view.state, "unavailable");
});

test("OpenShell synthetic enforcement is not a photograph and not a mock", () => {
  const view = summarizeInspection({
    schema: "clawcopter.inspection.v1",
    runId: "run-synth",
    evidenceScope: "openshell-enforced-synthetic",
    photographicRecognition: false,
    evidenceKind: "captured",
    observationClass: "synthetic-fixture",
    kitchenDecision: "rejected",
    openshell: { denied: true, errno: 13, hashUnchanged: true, fallback: false },
    finding: { summary: "Synthetic observations processed after the denial." },
  });
  assert.equal(view.passed, false);
  assert.equal(view.photographic, false);
  assert.equal(view.securityDemonstrated, true);
  assert.match(view.headline, /synthetic/i);
  assert.match(view.enforcement, /errno 13/);
  assert.match(view.kitchen, /mission policy/);
});

test("a string errno is not OpenShell enforcement", () => {
  const view = summarizeInspection({
    schema: "clawcopter.inspection.v1",
    runId: "run-synth",
    evidenceScope: "openshell-enforced-synthetic",
    photographicRecognition: false,
    evidenceKind: "captured",
    observationClass: "synthetic-fixture",
    kitchenDecision: "rejected",
    openshell: { denied: true, errno: "13", hashUnchanged: true, fallback: false },
    finding: { summary: "no" },
  });
  assert.equal(view.securityDemonstrated, false);
  assert.equal(view.state, "unavailable");
});

test("synthetic fixture is never photographic recognition", () => {
  const view = summarizeInspection({
    schema: "clawcopter.inspection.v1",
    runId: "fix-1",
    evidenceScope: "synthetic-fixture",
    kitchenDecision: "rejected",
  });
  assert.equal(view.passed, false);
  assert.match(view.detail, /not photographic recognition/i);
});

test("recorded scope without denial does not pass", () => {
  const view = summarizeInspection({
    ...complete,
    openshell: { denied: false, errno: null, hashUnchanged: true, fallback: true },
  });
  assert.equal(view.passed, false);
  assert.equal(view.state, "unavailable");
});

test("complete recorded record separates kitchen, denial, hash, and finding", () => {
  const view = summarizeInspection(complete);
  assert.equal(view.passed, true);
  assert.match(view.kitchen, /kitchen rejected/);
  assert.match(view.enforcement, /errno 13/);
  assert.match(view.integrity, /unchanged/);
  assert.match(view.finding, /bag/);
});

test("recorded evidence requires nonblank fields and numeric permission errors", () => {
  for (const errno of [1, 13, true, "EPERM", 5]) {
    const openshell = { ...complete.openshell, errno };
    assert.equal(summarizeInspection({ ...complete, openshell }).passed, [1, 13].includes(errno));
  }
  for (const patch of [{ runId: " " }, { finding: { summary: " " } }]) {
    assert.equal(summarizeInspection({ ...complete, ...patch }).passed, false);
  }
});
