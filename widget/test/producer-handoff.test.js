import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { mountWidget } from "../src/control-ui.js";
import { summarizeInspection } from "../src/inspection.js";
import {
  FakeElement,
  allText,
  createFakeDocument,
  findAll,
  findByClass,
} from "./fake-dom.js";

const PROOF_DIR = fileURLToPath(new URL("../../docs/openshell-proof/", import.meta.url));
const NOW = Date.parse("2026-12-17T16:07:00Z");
let cachedProducerOutput = null;

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function runPythonProducer(t) {
  if (cachedProducerOutput) return cachedProducerOutput;
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "clawcopter-producer-"));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const runDir = path.join(out, "offline");
  try {
    execFileSync(
      "python3",
      [
        path.join(PROOF_DIR, "flyby_inspection.py"),
        "run",
        "--mode",
        "offline",
        "--out",
        runDir,
        "--approve-exact-route",
        "--scene",
        "added",
      ],
      {
        cwd: PROOF_DIR,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 60000,
      },
    );
  } catch (error) {
    const stderr = String(error?.stderr ?? "");
    if (/mission-(check|authorize) is not built/.test(stderr)) {
      t.skip("Rust mission binaries are not built; Python producer integration test cannot run.");
      return null;
    }
    throw error;
  }
  const evidenceText = fs.readFileSync(path.join(runDir, "inspection-evidence.json"), "utf8");
  const widgetText = fs.readFileSync(path.join(runDir, "inspection-widget.json"), "utf8");
  cachedProducerOutput = {
    evidenceText,
    widgetText,
    evidence: JSON.parse(evidenceText),
    widget: JSON.parse(widgetText),
  };
  return cachedProducerOutput;
}

function mountFixtureWidget() {
  const doc = createFakeDocument();
  const container = new FakeElement(doc, "div");
  const host = {
    connection: { connected: true, canRead: true, canWrite: false },
    request: async () => {
      throw new Error("fixture mode must not request live telemetry");
    },
    subscribe: () => () => {},
  };
  const context = {
    props: { widget: { name: "telemetry", props: { fixture: "fresh-hover" } } },
    host,
    signal: new AbortController().signal,
  };
  const mounted = mountWidget(container, context);
  return { container, mounted };
}

test("actual Python producer output is consumed through its handoff and never passes", (t) => {
  const output = runPythonProducer(t);
  if (!output) return;
  const { evidence, widget } = output;

  assert.equal(evidence.schema, "clawcopter.inspection-evidence.v1");
  assert.equal(evidence.executionMode, "offline-synthetic");
  assert.equal(evidence.trustedExecution, false);
  assert.equal(evidence.hostVerified, true);
  assert.equal(evidence.hostVerification.outcome, "verified-offline-synthetic");
  assert.equal(widget.schema, "clawcopter.inspection.v1");
  assert.deepEqual(evidence.widgetHandoff, widget);

  const fromHandoff = summarizeInspection(widget, { provenance: "host-supplied", now: NOW });
  const fromEvidence = summarizeInspection(evidence, { provenance: "host-supplied", now: NOW });
  for (const view of [fromHandoff, fromEvidence]) {
    assert.equal(view.state, "fixture");
    assert.equal(view.passed, false);
    assert.equal(view.hostVerified, false);
    assert.equal(view.securityDemonstrated, false);
    assert.equal(view.provenanceLabel, "SYNTHETIC FIXTURE");
    assert.ok(view.labels.includes("SYNTHETIC FIXTURE"));
  }
});

test("imported producer evidence cannot elevate its handoff even with a matching envelope", (t) => {
  const output = runPythonProducer(t);
  if (!output) return;
  const imported = structuredClone(output.evidence);
  imported.executionMode = "imported-replay";
  imported.provenance = "imported";
  imported.evidenceKind = "imported";
  imported.widgetHandoff = {
    ...output.evidence.widgetHandoff,
    evidenceScope: "openshell-enforced-synthetic",
    evidenceKind: "captured",
    openshell: { denied: true, errno: 13, hashUnchanged: true, fallback: false },
  };

  const view = summarizeInspection(imported, {
    provenance: "host-verified",
    verification: {
      ok: true,
      runId: imported.inspectionId,
      evidenceKind: "captured",
      manifestSha256: "a".repeat(64),
      denialErrno: 13,
    },
    now: NOW,
  });
  assert.equal(view.state, "unverified");
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.equal(view.securityDemonstrated, false);
  assert.match(view.provenanceLabel, /IMPORTED|REPLAY/);
});

test("fixture or offline evidence with an elevated handoff fails closed", (t) => {
  const output = runPythonProducer(t);
  if (!output) return;
  const mutated = structuredClone(output.evidence);
  mutated.widgetHandoff = {
    ...output.evidence.widgetHandoff,
    evidenceScope: "openshell-enforced-synthetic",
    evidenceKind: "captured",
    openshell: { denied: true, errno: 13, hashUnchanged: true, fallback: false },
  };
  const view = summarizeInspection(mutated, {
    provenance: "host-verified",
    verification: {
      ok: true,
      runId: mutated.inspectionId,
      evidenceKind: "captured",
      manifestSha256: "a".repeat(64),
      denialErrno: 13,
    },
    now: NOW,
  });
  assert.equal(view.state, "unavailable");
  assert.equal(view.passed, false);
  assert.equal(view.hostVerified, false);
  assert.match(view.detail, /handoff/i);
});

test("native file import accepts actual producer evidence as labelled fixture, not a pass", async (t) => {
  const output = runPythonProducer(t);
  if (!output) return;
  const { container, mounted } = mountFixtureWidget();
  try {
    const panel = findByClass(container, "cc-telemetry__inspection")[0];
    const input = findAll(panel, (node) => node.getAttribute?.("type") === "file")[0];
    for (const data of [output.evidenceText, output.widgetText]) {
      input.files = [{ size: data.length, text: async () => data }];
      input.dispatch("change");
      await flush();
      assert.equal(panel.getAttribute("data-inspection-state"), "fixture");
      assert.equal(panel.getAttribute("data-inspection-passed"), "false");
      assert.equal(panel.getAttribute("data-host-verified"), "false");
      assert.match(allText(panel), /SYNTHETIC FIXTURE/);
    }
  } finally {
    mounted.dispose();
  }
});
