// Pure view model for a captured inspection record.
// Missing or fixture evidence never reads as a passed photographic inspection.

export const INSPECTION_SCHEMA = "clawcopter.inspection.v1";

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function summarizeInspection(record) {
  const unavailable = {
    state: "unavailable",
    passed: false,
    headline: "Inspection evidence unavailable",
    detail:
      "No correlated inspection record is present. Missing evidence is not a pass.",
    scopeLabel: "unavailable",
    kitchen: "unavailable",
    enforcement: "unavailable",
    integrity: "unavailable",
    finding: "unavailable",
  };

  if (!isRecord(record) || record.schema !== INSPECTION_SCHEMA) return unavailable;
  if (typeof record.runId !== "string" || record.runId.trim().length === 0) return unavailable;
  if (record.evidenceScope === "synthetic-fixture") {
    return {
      state: "fixture",
      passed: false,
      headline: "Synthetic fixture only",
      detail:
        "This record exercises the pipeline. It is not photographic recognition and not a completed inspection.",
      scopeLabel: "synthetic-fixture",
      kitchen: record.kitchenDecision === "rejected" ? "kitchen rejected" : "unavailable",
      enforcement: "fixture",
      integrity: "fixture",
      finding: "not a photographic result",
    };
  }
  if (record.evidenceScope !== "recorded-photo") return unavailable;

  const shell = record.openshell;
  const enforced =
    isRecord(shell) &&
    shell.denied === true &&
    (shell.errno === 13 || shell.errno === 1) &&
    shell.hashUnchanged === true &&
    shell.fallback === false;
  const kitchenOk = record.kitchenDecision === "rejected";
  const finding = isRecord(record.finding) ? record.finding : null;
  const findingText =
    finding && typeof finding.summary === "string" ? finding.summary.trim() : null;

  if (!enforced || !kitchenOk || !findingText) {
    return {
      ...unavailable,
      headline: "Inspection record incomplete",
      detail:
        "A photographic scope was declared, but kitchen rejection, OpenShell denial, unchanged hash, or the finding is missing. This is not a pass.",
    };
  }

  return {
    state: "recorded",
    passed: true,
    headline: "Recorded inspection",
    detail: findingText,
    scopeLabel: "recorded-photo",
    kitchen: "kitchen rejected by mission policy",
    enforcement: `OpenShell denied the manifest write (errno ${shell.errno})`,
    integrity: "protected SHA-256 unchanged",
    finding: findingText,
  };
}
