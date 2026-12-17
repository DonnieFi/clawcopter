#!/usr/bin/env node
// Generate clearly labelled synthetic inspection records for rehearsal and
// presentation tests. These records are synthetic fixtures and can never
// establish photographic recognition or host-verified execution.

import fs from "node:fs";
import path from "node:path";
import {
  INSPECTION_REHEARSAL_STAGES,
  buildSyntheticAbstentionRecord,
  buildSyntheticInspectionRecord,
} from "../../widget/src/inspection-fixtures.js";

function parseArgs(argv) {
  const args = { all: false, stage: null, out: null, outDir: null };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--all") args.all = true;
    else if (token === "--stage") args.stage = argv[++index];
    else if (token === "--out") args.out = argv[++index];
    else if (token === "--out-dir") args.outDir = argv[++index];
    else if (token === "--help" || token === "-h") args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

function usage() {
  return [
    "Usage:",
    "  node plugin/tests/generate-synthetic-record.mjs --stage complete --out /mnt/adata/tmp/rehearsal.json",
    "  node plugin/tests/generate-synthetic-record.mjs --all --out-dir /mnt/adata/tmp/clawcopter-rehearsal",
    "",
    "Stages: " + INSPECTION_REHEARSAL_STAGES.map((stage) => stage.id).join(", "),
    "Plus: abstention",
  ].join("\n");
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return file;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(usage());
  process.exit(0);
}

if (args.all) {
  if (!args.outDir) {
    console.error("--all requires --out-dir");
    process.exit(2);
  }
  const written = [];
  for (const stage of INSPECTION_REHEARSAL_STAGES) {
    const record = buildSyntheticInspectionRecord(stage.id);
    if (!record) continue;
    const file = path.join(args.outDir, `${stage.id}.json`);
    writeJson(file, record);
    written.push(file);
  }
  const abstention = path.join(args.outDir, "abstention.json");
  writeJson(abstention, buildSyntheticAbstentionRecord());
  written.push(abstention);
  console.log(written.join("\n"));
} else {
  if (!args.stage || !args.out) {
    console.error(usage());
    process.exit(2);
  }
  const record =
    args.stage === "abstention"
      ? buildSyntheticAbstentionRecord()
      : buildSyntheticInspectionRecord(args.stage);
  if (!record) {
    console.error(`Stage ${args.stage} is telemetry-only and has no inspection record yet.`);
    process.exit(2);
  }
  console.log(writeJson(args.out, record));
}
