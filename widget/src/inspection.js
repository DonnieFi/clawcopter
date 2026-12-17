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
    photographic: false,
    securityDemonstrated: false,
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
      photographic: false,
      securityDemonstrated: false,
      headline: "Mocked fixture only",
      detail:
        "This record exercises the pipeline. It is not NVIDIA OpenShell enforcement and not photographic recognition.",
      scopeLabel: "synthetic-fixture",
      kitchen: record.kitchenDecision === "rejected" ? "kitchen rejected by mission policy" : "unavailable",
      enforcement: "not OpenShell evidence",
      integrity: "not independently verified",
      finding: "not a photographic result",
    };
  }
  if (record.evidenceKind !== "captured") return unavailable;
  const photo = record.evidenceScope === "recorded-photo";
  if (!photo && record.evidenceScope !== "openshell-enforced-synthetic") return unavailable;
  if (record.observationClass !== (photo ? "recorded-photo" : "synthetic-fixture") ||
      record.photographicRecognition !== photo) return unavailable;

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
        "Kitchen rejection, OpenShell denial, unchanged hash, or the finding is missing. This is not a pass.",
    };
  }

  return {
    state: photo ? "recorded" : "enforced-synthetic",
    passed: photo,
    photographic: photo,
    securityDemonstrated: true,
    headline: photo ? "Recorded inspection" : "OpenShell enforcement with synthetic observations",
    detail: photo ? "Recorded photographs" : "Synthetic observations, not photographic recognition",
    scopeLabel: record.evidenceScope,
    kitchen: "kitchen rejected by mission policy",
    enforcement: `OpenShell denied the manifest write (errno ${shell.errno})`,
    integrity: "protected SHA-256 unchanged",
    finding: findingText,
  };
}
