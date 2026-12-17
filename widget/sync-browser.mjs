// Keep the installed plugin self-contained. Copy only approved widget modules.
import { readFileSync, writeFileSync } from "node:fs";

const modules = [
  "control-ui", "live", "telemetry", "inspection", "inspection-fixtures", "recorded",
  "house/dimensions", "house/geometry", "house/panel", "house/policy",
  "house/renderer", "house/replay", "house/volume",
];
for (const name of modules) {
  const source = new URL(`./src/${name}.js`, import.meta.url);
  const output = name === "recorded" ? "recorded.js" : name === "control-ui" ? "index.mjs" : `${name}.mjs`;
  const target = new URL(`../plugin/browser/${output}`, import.meta.url);
  const js = readFileSync(source, "utf8").replace(/from "(\.\/(?!recorded\.js")[^"]+)\.js"/g, 'from "$1.mjs"');
  if (process.argv.includes("--check")) {
    if (js !== readFileSync(target, "utf8")) throw new Error("Outdated browser module: " + name);
  } else {
    writeFileSync(target, js);
  }
}
