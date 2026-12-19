// Native OpenClaw Control UI dashboard widget source for ClawCopter.
// Live mode polls `clawcopter.telemetry` through the host request API with a
// 3000 ms deadline and 1000 ms non-overlapping poll cadence. Fixture mode is
// entered only when an explicit `fixture` widget prop is supplied.

import {
  FIXTURE_SCENARIOS,
  FIXTURE_SOURCE_LABEL,
  buildWidgetView as buildFixtureView,
  defaultFixtureId,
  getFixtureScenario,
  getFixtureTelemetry,
} from "./telemetry.mjs";
import {
  LIVE_FRESHNESS_TTL_MS,
  LIVE_POLL_INTERVAL_MS,
  buildLiveView,
  createTelemetryModel,
} from "./live.mjs";
import {
  INSPECTION_DELIVERY_SCHEMA,
  INSPECTION_PROVENANCE,
  MAX_INSPECTION_IMPORT_BYTES,
  summarizeInspection,
  verifyObservationResourceHash,
} from "./inspection.mjs";
import {
  INSPECTION_REHEARSAL_STAGES,
  buildSyntheticInspectionRecord,
} from "./inspection-fixtures.mjs";
import { mountRecorded } from "./recorded.js";
import { mountFlightPanel } from "./house/panel.mjs";
import { attemptKitchenEntry, evaluateSegment } from "./house/policy.mjs";
import { mountHouseScene } from "./house/renderer.mjs";

export const PLUGIN_ID = "clawcopter";
export const WIDGET_ID = "clawcopter-telemetry";
export const REQUEST_TIMEOUT_MS = 3_000;
export const INSPECTION_POLL_INTERVAL_MS = 5_000;
const TICK_INTERVAL_MS = 500;
const TELEMETRY_METHOD = "clawcopter.telemetry";
const INSPECTION_METHOD = "clawcopter.inspection";
const STYLE_ATTRIBUTE = "data-clawcopter-widget-style";

const WIDGET_CSS = `
.cc-telemetry {
  --cc-bg: var(--card, #ffffff);
  --cc-fg: var(--card-foreground, #111827);
  --cc-muted: var(--muted-foreground, #4b5563);
  --cc-border: var(--border, #d1d5db);
  --cc-soft: var(--muted, #f3f4f6);
  --cc-accent: #0f766e;
  --cc-sim: #b45309;
  color: var(--cc-fg);
  background: var(--cc-bg);
  border: 1px solid var(--cc-border);
  border-radius: 12px;
  padding: 16px;
  display: grid;
  gap: 12px;
  font: inherit;
  line-height: 1.4;
  min-width: 0;
  overflow-wrap: anywhere;
  container-type: inline-size;
  container-name: cc-telemetry;
}
.cc-telemetry * { box-sizing: border-box; min-width: 0; }
.cc-telemetry :is(button, input, select, img, svg) { max-width: 100%; }
.cc-recordings { min-width: 0; overflow-wrap: anywhere; }
.cc-recordings video:not([src]) { display: none !important; }
.cc-house-host, .cc-local-pair, .cc-local-pair input { min-width: 0; max-width: 100%; }
.cc-local-pair { margin: 10px 0; }
.cc-local-pair label { margin: 8px 0; }
.cc-telemetry summary { cursor: pointer; }
.cc-telemetry__eyebrow {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--cc-muted);
  text-transform: uppercase;
}
.cc-telemetry__title { margin: 2px 0 0; font-size: 1.1rem; }
.cc-telemetry__banner {
  padding: 8px 10px;
  border: 2px dashed var(--cc-accent);
  border-radius: 8px;
  background: #f0fdfa;
  color: #134e4a;
  font-size: 0.82rem;
  font-weight: 700;
}
.cc-telemetry[data-mode="fixture"] .cc-telemetry__banner {
  border-color: #b45309;
  background: #fffbeb;
  color: #78350f;
}
.cc-telemetry__controls { display: flex; flex-wrap: wrap; align-items: end; gap: 10px; }
.cc-telemetry__control { display: grid; gap: 4px; font-size: 0.78rem; color: var(--cc-muted); }
.cc-telemetry__select {
  font: inherit;
  color: inherit;
  background: var(--cc-bg);
  border: 1px solid var(--cc-border);
  border-radius: 6px;
  padding: 6px 8px;
  max-width: 100%;
}
.cc-telemetry__status {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--cc-border);
  background: var(--cc-soft);
  font-size: 0.84rem;
}
.cc-telemetry__status[data-state="fresh"] { border-color: #15803d; background: #f0fdf4; color: #14532d; }
.cc-telemetry__status[data-state="stale"] { border-color: #a16207; background: #fefce8; color: #713f12; }
.cc-telemetry__status[data-state="offline"] { border-color: #b91c1c; background: #fef2f2; color: #7f1d1d; }
.cc-telemetry__status[data-state="unavailable"] { border-color: #6b7280; background: #f9fafb; color: #374151; }
.cc-telemetry__state-label { display: block; font-weight: 800; letter-spacing: 0.04em; }
.cc-telemetry__state-detail { display: block; margin-top: 2px; }
.cc-telemetry__source-chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; min-width: 0; }
.cc-telemetry__source-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--cc-border);
  background: var(--cc-bg);
  color: var(--cc-muted);
  font-size: 0.66rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  max-width: 100%;
  overflow-wrap: anywhere;
  white-space: normal;
}
.cc-telemetry__source-chip[data-kind="live"] { color: #14532d; background: #f0fdf4; border-color: #15803d; }
.cc-telemetry__source-chip[data-kind="sim"] { color: #78350f; background: #fffbeb; border-color: #b45309; }
.cc-telemetry__source-chip[data-kind="fixture"] { color: #78350f; background: #fffbeb; border-color: #b45309; border-style: dashed; }
.cc-telemetry__source-chip[data-kind="offline"] { color: #7f1d1d; background: #fef2f2; border-color: #b91c1c; }
.cc-telemetry__source-chip[data-kind="stale"] { color: #713f12; background: #fefce8; border-color: #a16207; }
.cc-telemetry__hero {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr));
  gap: 12px;
  align-items: stretch;
}
@media (max-width: 560px) {
  .cc-telemetry__hero { grid-template-columns: 1fr; }
}
.cc-telemetry__graphic {
  border: 1px solid var(--cc-border);
  border-radius: 10px;
  padding: 10px;
  background:
    radial-gradient(circle at 50% 28%, rgba(13, 148, 136, 0.14), transparent 60%),
    var(--cc-soft);
  display: grid;
  gap: 4px;
  min-width: 0;
}
.cc-telemetry__graphic[data-available="false"] { opacity: 0.72; }
.cc-telemetry__graphic-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--cc-muted);
}
.cc-telemetry__graphic-badge {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid currentColor;
  color: var(--cc-muted);
  font-size: 0.64rem;
}
.cc-telemetry__graphic[data-state="fresh"] .cc-telemetry__graphic-badge { color: #15803d; }
.cc-telemetry__graphic[data-state="stale"] .cc-telemetry__graphic-badge { color: #a16207; }
.cc-telemetry__graphic[data-state="offline"] .cc-telemetry__graphic-badge { color: #b91c1c; }
.cc-drone { width: 100%; height: auto; display: block; max-height: 190px; }
.cc-drone__arm { stroke: #334155; stroke-width: 8; stroke-linecap: round; }
.cc-drone__arm-edge { stroke: #94a3b8; stroke-width: 2; stroke-linecap: round; }
.cc-drone__motor { fill: #1e293b; stroke: #0f172a; stroke-width: 2; }
.cc-drone__hub { fill: #e2e8f0; }
.cc-drone__body { fill: #0f766e; stroke: #115e59; stroke-width: 3; }
.cc-drone__canopy { fill: #14b8a6; }
.cc-drone__nose { fill: #f59e0b; }
.cc-drone__camera { fill: #0f172a; }
.cc-drone__lens { fill: #38bdf8; }
.cc-drone__prop { fill: rgba(15, 118, 110, 0.22); stroke: rgba(15, 118, 110, 0.65); stroke-width: 2; transform-box: fill-box; transform-origin: center; }
.cc-drone__shadow { fill: rgba(15, 23, 42, 0.22); }
.cc-telemetry__graphic[data-animating="true"] .cc-drone__prop { animation: cc-drone-spin 0.42s linear infinite; }
.cc-telemetry__graphic[data-animating="true"] .cc-drone__prop--b { animation-direction: reverse; animation-duration: 0.36s; }
.cc-telemetry__graphic[data-animating="false"] .cc-drone__prop { animation: none; }
@keyframes cc-drone-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .cc-telemetry__graphic[data-animating="true"] .cc-drone__prop { animation: none; }
}
.cc-telemetry__graphic-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.cc-telemetry__chip {
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--cc-border);
  background: var(--cc-bg);
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
  max-width: 100%;
  min-width: 0;
  overflow-wrap: anywhere;
}
.cc-telemetry__graphic-note { margin: 0; font-size: 0.68rem; color: var(--cc-muted); }
.cc-telemetry__groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
}
.cc-telemetry__group {
  border: 1px solid var(--cc-border);
  border-radius: 10px;
  padding: 12px;
  background: var(--cc-soft);
  min-width: 0;
}
.cc-telemetry__group[data-current="false"] { opacity: 0.86; border-style: dashed; }
.cc-telemetry__group--sim { border-left: 4px solid var(--cc-sim); }
.cc-telemetry__group--board { border-left: 4px solid var(--cc-accent); }
.cc-telemetry__group h4 { margin: 0; font-size: 0.88rem; letter-spacing: 0.02em; }
.cc-telemetry__group-subtitle { margin: 3px 0 10px; color: var(--cc-muted); font-size: 0.75rem; }
.cc-telemetry__caption {
  margin: 0 0 8px;
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--cc-muted);
}
.cc-telemetry__readings { margin: 0; display: grid; gap: 8px; }
.cc-telemetry__reading { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
.cc-telemetry__reading dt { color: var(--cc-muted); font-size: 0.8rem; }
.cc-telemetry__reading dd { margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; text-align: right; overflow-wrap: anywhere; }
.cc-telemetry__note { margin: 0; font-size: 0.78rem; color: var(--cc-muted); }
.cc-telemetry__meta { margin: 0; color: var(--cc-muted); font-size: 0.76rem; }
.cc-telemetry__footer { margin: 0; font-size: 0.72rem; color: var(--cc-muted); }
.cc-telemetry__inspection :is(label, select, input) { min-width: 0; max-width: 100%; box-sizing: border-box; }
.cc-compare { grid-column: 1 / -1; color: var(--cc-muted); font-size: .85rem; }
.cc-compare summary { cursor: pointer; padding: 8px 0; }
.cc-compare div { display: grid; background: #091421; border-radius: 10px; overflow: hidden; }
.cc-compare img { grid-area: 1 / 1; width: 100%; height: clamp(180px, 45vw, 440px); object-fit: contain; }
.cc-compare input, .cc-house-scrubber { accent-color: #2dd4bf; width: 100%; margin: 8px 0; }
.cc-house-button, .cc-house-speed, .cc-house-view, .cc-house-controls button, .cc-house-controls select {
  font: inherit;
  color: var(--cc-fg);
  background: var(--cc-bg);
  border: 1px solid var(--cc-border);
  border-radius: 7px;
  padding: 6px 10px;
  min-width: 0;
  max-width: 100%;
  cursor: pointer;
  white-space: normal;
  overflow-wrap: anywhere;
}
.cc-house-controls .cc-house-play, .cc-house-controls .cc-house-show,
.cc-house-button.cc-house-play, .cc-house-button.cc-house-show {
  background: var(--cc-accent);
  border-color: var(--cc-accent);
  color: #ffffff;
}
.cc-house-controls .cc-house-kitchen, .cc-house-button.cc-house-kitchen {
  color: #991b1b;
  border-color: #b91c1c;
  background: #fef2f2;
}
.cc-house-toggle, .cc-house-field { display: inline-flex; gap: 5px; align-items: center; min-width: 0; max-width: 100%; font-size: 0.78rem; overflow-wrap: anywhere; }
.cc-house-field select { min-width: 0; max-width: 100%; }
.cc-house-panel {
  box-sizing: border-box;
  display: grid;
  gap: 8px;
  border: 1px solid var(--cc-border);
  border-radius: 10px;
  padding: 10px;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  word-wrap: break-word;
  overflow-wrap: anywhere;
}
.cc-house-panel * { box-sizing: border-box; max-width: 100%; }
.cc-house-panel p { margin: 0; max-width: 100%; overflow-wrap: anywhere; }
.cc-house-scene { position: relative; min-height: 320px; height: clamp(320px, 42vw, 520px); max-width: 100%; overflow: hidden; }
.cc-house-doorway-cut:not([hidden]) {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: grid;
  place-items: center;
  padding: 1rem;
  text-align: center;
  font-weight: 700;
  background: rgba(8, 18, 28, 0.9);
  color: #fff1f2;
  pointer-events: none;
}
.cc-house-controls, .cc-house-toggles { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; min-width: 0; max-width: 100%; }
.cc-house-controls .cc-house-scrubber { flex: 1 1 160px; width: auto; min-width: 0; max-width: 100%; margin: 4px 0; }
.cc-house-canvas { display: block; width: 100%; max-width: 100%; height: 100%; border-radius: 8px; background: #eef2f4; }
.cc-house-scene[data-fallback="true"] { min-height: 0; height: auto; }
.cc-house-scene[data-fallback="true"] .cc-house-canvas { display: none; }
.cc-house-fallback {
  display: grid;
  gap: 6px;
  width: 100%;
  max-width: 100%;
  min-height: 0;
  height: auto;
  max-height: 100%;
  padding: 10px;
  border: 1px solid var(--cc-border);
  border-radius: 8px;
  background: #f8fafc;
  color: var(--cc-fg);
  overflow: auto;
  text-align: left;
  overflow-wrap: anywhere;
}
.cc-house-fallback svg { display: block; width: 100%; max-width: 100%; height: auto; max-height: 230px; }
.cc-house-fallback-status { margin: 0; font-size: 0.76rem; font-weight: 700; }
.cc-house-fallback-band { margin: 0; font-size: 0.72rem; font-weight: 800; color: #075985; }
.cc-house-fallback-denial { margin: 0; font-size: 0.74rem; font-weight: 800; color: #991b1b; }
.cc-house-legend { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; min-width: 0; max-width: 100%; }
.cc-house-legend-title { font-size: 0.64rem; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; color: var(--cc-muted); }
.cc-house-legend-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid;
  font-size: 0.66rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  white-space: normal;
  overflow-wrap: anywhere;
  max-width: 100%;
}
.cc-house-legend-chip[data-zone="allowed"] { color: #065f46; background: #ecfdf5; border-color: #059669; }
.cc-house-legend-chip[data-zone="denied"] { color: #991b1b; background: #fef2f2; border-color: #dc2626; }
.cc-house-legend-chip[data-zone="excluded"] { color: #1f2937; background: #e5e7eb; border-color: #4b5563; }
.cc-house-legend-chip[data-zone="keep-out"] { color: #7c2d12; background: #fff7ed; border-color: #c2410c; }
.cc-house-legend-chip[data-zone="band"] { color: #075985; background: #f0f9ff; border-color: #0284c7; }
.cc-house-overlay { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.cc-house-overlay-key {
  position: absolute;
  inset: 8px 8px auto;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: flex-start;
}
.cc-house-overlay-band, .cc-house-overlay-floor {
  padding: 3px 8px;
  border: 2px solid #38bdf8;
  border-radius: 6px;
  background: rgba(8, 24, 38, 0.92);
  color: #e0f2fe;
  font-size: 0.68rem;
  font-weight: 900;
  letter-spacing: 0.03em;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.7);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
}
.cc-house-overlay-floor {
  color: #fff1f2;
  background: #640d24;
  border-color: #f43f5e;
}
.cc-house-label {
  position: absolute;
  transform: translate(-50%, -50%);
  left: 0;
  top: 0;
  padding: 2px 7px;
  border: 2px solid;
  border-radius: 5px;
  background: rgba(8, 18, 28, 0.92);
  color: #ffffff;
  font-size: 0.68rem;
  font-weight: 900;
  letter-spacing: 0.03em;
  line-height: 1.25;
  white-space: nowrap;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.75);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
  will-change: transform;
}
.cc-house-label[data-zone="allowed"] { border-color: #34d399; color: #d1fae5; }
.cc-house-label[data-zone="denied"] { border-color: #ff4d4d; color: #ffe4e6; background: rgba(70, 6, 10, 0.94); }
.cc-house-label[data-zone="excluded"] { border-color: #cbd5e1; color: #f1f5f9; }
.cc-house-label[data-zone="keep-out"] { border-color: #fb923c; color: #ffedd5; }
.cc-house-reconstruction-label, .cc-house-command-status, .cc-house-time-status { margin: 0; font-size: 0.82rem; }
.cc-house-status { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
.cc-telemetry__connection {
  border: 1px solid var(--cc-border);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--cc-soft);
  display: grid;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
  overflow-wrap: anywhere;
}
.cc-telemetry__connection[data-state="offline"] { border-color: #b91c1c; }
.cc-telemetry__connection[data-state="stale"] { border-color: #a16207; }
.cc-telemetry__connection-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 6px;
}
.cc-telemetry__connection-title {
  margin: 0;
  font-size: 0.76rem;
  font-weight: 800;
  letter-spacing: 0.06em;
}
.cc-telemetry__connection-caption { margin: 0; font-size: 0.7rem; color: var(--cc-muted); }
.cc-telemetry__connection-list {
  margin: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
  gap: 8px 14px;
  align-items: start;
  min-width: 0;
}
.cc-telemetry__connection-list .cc-telemetry__reading {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2px;
  align-items: start;
  justify-content: start;
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid var(--cc-border);
  border-radius: 7px;
  background: var(--cc-bg);
}
.cc-telemetry__connection-list .cc-telemetry__reading dt {
  font-size: 0.66rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.cc-telemetry__connection-list .cc-telemetry__reading dd {
  font-size: 0.78rem;
  text-align: left;
  overflow-wrap: anywhere;
}
.cc-telemetry__graphic,
.cc-telemetry__instruments,
.cc-telemetry__camera {
  --cc-hud-bg: #06141b;
  --cc-hud-line: rgba(56, 189, 248, 0.28);
  --cc-hud-fg: #d1fae5;
  --cc-hud-muted: #8ab4c2;
  --cc-hud-accent: #34d399;
  color: var(--cc-hud-fg);
  background:
    linear-gradient(rgba(56, 189, 248, 0.05) 1px, transparent 1px),
    linear-gradient(90deg, rgba(56, 189, 248, 0.05) 1px, transparent 1px),
    radial-gradient(circle at 50% 20%, rgba(13, 148, 136, 0.28), transparent 62%),
    var(--cc-hud-bg);
  background-size: 18px 18px, 18px 18px, auto, auto;
  border-color: var(--cc-hud-line);
}
.cc-telemetry__graphic-head,
.cc-telemetry__instruments-head,
.cc-telemetry__camera-head { color: var(--cc-hud-muted); }
.cc-telemetry__graphic-badge,
.cc-telemetry__instruments-badge,
.cc-telemetry__camera-badge { color: var(--cc-hud-muted); background: rgba(6, 20, 27, 0.72); }
.cc-telemetry__graphic-chips .cc-telemetry__chip {
  color: var(--cc-hud-fg);
  background: rgba(6, 20, 27, 0.72);
  border-color: var(--cc-hud-line);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.cc-telemetry__graphic-note { color: var(--cc-hud-muted); }
.cc-telemetry__instruments {
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 10px;
  padding: 10px;
  display: grid;
  gap: 8px;
  min-width: 0;
}
.cc-telemetry__instruments-head,
.cc-telemetry__camera-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.cc-telemetry__instruments-badge,
.cc-telemetry__camera-badge {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid currentColor;
  font-size: 0.64rem;
  white-space: nowrap;
}
.cc-telemetry__instruments[data-state="fresh"] .cc-telemetry__instruments-badge { color: #34d399; }
.cc-telemetry__instruments[data-state="stale"] .cc-telemetry__instruments-badge { color: #fbbf24; }
.cc-telemetry__instruments[data-state="offline"] .cc-telemetry__instruments-badge { color: #f87171; }
.cc-telemetry__instruments[data-available="false"] { opacity: 0.78; }
.cc-telemetry__instrument-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 700px) {
  .cc-telemetry__instrument-grid { grid-template-columns: 1fr; }
}
.cc-telemetry__instrument {
  margin: 0;
  padding: 10px;
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 8px;
  background: rgba(6, 20, 27, 0.6);
  display: grid;
  gap: 6px;
  min-width: 0;
}
.cc-telemetry__instrument figcaption {
  font-size: 0.64rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: var(--cc-hud-muted, #8ab4c2);
}
.cc-telemetry__instrument-value {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 1.05rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--cc-hud-fg, #d1fae5);
}
.cc-telemetry__instrument-sub {
  font-size: 0.68rem;
  color: var(--cc-hud-muted, #8ab4c2);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.cc-altitude-tape {
  position: relative;
  height: 46px;
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 5px;
  background:
    repeating-linear-gradient(
      to top,
      transparent 0,
      transparent 8px,
      rgba(138, 180, 194, 0.35) 8px,
      rgba(138, 180, 194, 0.35) 9px
    ),
    rgba(6, 20, 27, 0.7);
  overflow: hidden;
}
.cc-altitude-tape__marker {
  position: absolute;
  left: 4px;
  right: 4px;
  height: 2px;
  bottom: 0;
  background: #34d399;
  box-shadow: 0 0 8px rgba(52, 211, 153, 0.8);
}
.cc-heading-strip {
  position: relative;
  height: 46px;
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 5px;
  background: rgba(6, 20, 27, 0.7);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: space-around;
  font-size: 0.64rem;
  color: var(--cc-hud-muted, #8ab4c2);
}
.cc-heading-strip__marker {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 50%;
  width: 2px;
  background: #fbbf24;
  box-shadow: 0 0 8px rgba(251, 191, 36, 0.8);
}
.cc-attitude-horizon {
  position: relative;
  height: 46px;
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 5px;
  background: linear-gradient(
    to bottom,
    rgba(56, 189, 248, 0.35) 0 50%,
    rgba(120, 53, 15, 0.45) 50% 100%
  );
  overflow: hidden;
}
.cc-attitude-horizon__line {
  position: absolute;
  left: -20%;
  right: -20%;
  top: 50%;
  height: 2px;
  background: #f8fafc;
  box-shadow: 0 0 6px rgba(248, 250, 252, 0.8);
}
.cc-telemetry__camera {
  border: 1px dashed var(--cc-hud-line, var(--cc-border));
  border-radius: 10px;
  padding: 10px;
  display: grid;
  gap: 8px;
  min-width: 0;
}
.cc-telemetry__camera-frame {
  position: relative;
  min-height: 0;
  aspect-ratio: auto;
  border: 1px solid var(--cc-hud-line, var(--cc-border));
  border-radius: 6px;
  background:
    repeating-linear-gradient(
      0deg,
      rgba(56, 189, 248, 0.06) 0,
      rgba(56, 189, 248, 0.06) 2px,
      transparent 2px,
      transparent 6px
    ),
    rgba(2, 8, 12, 0.85);
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: flex-start;
  text-align: left;
  gap: 4px 10px;
  padding: 8px 10px;
  color: var(--cc-hud-muted, #8ab4c2);
}
.cc-telemetry__camera-title {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--cc-hud-fg, #d1fae5);
}
.cc-telemetry__camera-sub { font-size: 0.64rem; max-width: none; }
.cc-telemetry__inspection {
  grid-template-columns: minmax(0, 1fr);
  overflow-wrap: anywhere;
  border: 1px solid var(--cc-border);
  border-radius: 10px;
  padding: 12px;
  background: var(--cc-soft);
  display: grid;
  gap: 10px;
  min-width: 0;
}
.cc-telemetry__inspection[data-inspection-state="unavailable"],
.cc-telemetry__inspection[data-inspection-state="incomplete"] {
  border-style: dashed;
}
.cc-telemetry__inspection[data-inspection-state="recorded"] {
  border-color: #15803d;
}
.cc-telemetry__inspection[data-inspection-state="fixture"] {
  border-color: #b45309;
}
.cc-telemetry__inspection[data-host-verified="false"] .cc-telemetry__inspection-badge {
  color: #92400e;
  border-color: #b45309;
  background: #fffbeb;
}
.cc-telemetry__inspection-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.cc-telemetry__inspection-head h4 { margin: 0; font-size: 0.9rem; letter-spacing: 0.02em; }
.cc-telemetry__inspection-badge {
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid currentColor;
  color: var(--cc-muted);
  font-size: 0.66rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  white-space: normal;
  overflow-wrap: anywhere;
  max-width: 100%;
}
.cc-telemetry__inspection-headline { margin: 0; font-size: 0.92rem; font-weight: 800; }
.cc-telemetry__inspection-detail { margin: 0; font-size: 0.78rem; color: var(--cc-muted); }
.cc-telemetry__provenance { display: flex; flex-wrap: wrap; gap: 5px; }
.cc-telemetry__provenance-chip {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--cc-border);
  background: var(--cc-bg);
  color: var(--cc-muted);
  font-size: 0.62rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.cc-telemetry__inspection-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 270px), 1fr));
  gap: 10px;
}
.cc-telemetry__decision {
  border: 1px solid var(--cc-border);
  border-radius: 8px;
  padding: 10px;
  background: var(--cc-bg);
  display: grid;
  gap: 7px;
  min-width: 0;
}
.cc-telemetry__decision[data-decision="rejected"],
.cc-telemetry__decision[data-decision="denied"] { border-left: 4px solid #b45309; }
.cc-telemetry__decision[data-decision="unchanged"],
.cc-telemetry__decision[data-decision="approved"] { border-left: 4px solid #15803d; }
.cc-telemetry__decision[data-decision="not-rejected"],
.cc-telemetry__decision[data-decision="not-denied"],
.cc-telemetry__decision[data-decision="invalid-denial"] { border-left: 4px solid #b91c1c; }
.cc-telemetry__decision-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
.cc-telemetry__decision-title {
  margin: 0;
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.07em;
  color: var(--cc-muted);
}
.cc-telemetry__decision-badge {
  font-size: 0.68rem;
  font-weight: 800;
  color: var(--cc-fg);
  text-align: right;
  overflow-wrap: anywhere;
  max-width: 100%;
}
.cc-telemetry__decision-list { margin: 0; display: grid; gap: 4px; }
.cc-telemetry__decision-row { display: flex; justify-content: space-between; gap: 10px; align-items: baseline; min-width: 0; }
.cc-telemetry__decision-row dt { color: var(--cc-muted); font-size: 0.72rem; min-width: 0; overflow-wrap: anywhere; }
.cc-telemetry__decision-row dd {
  margin: 0;
  font-size: 0.76rem;
  font-weight: 700;
  text-align: right;
  overflow-wrap: anywhere;
  min-width: 0;
}
.cc-telemetry__continuation {
  border: 1px solid #15803d;
  border-radius: 8px;
  padding: 8px 10px;
  background: #f0fdf4;
  color: #14532d;
  display: grid;
  gap: 2px;
}
.cc-telemetry__continuation[data-occurred="false"] {
  border-color: var(--cc-border);
  background: var(--cc-bg);
  color: var(--cc-muted);
}
.cc-telemetry__continuation-title { font-size: 0.68rem; font-weight: 800; letter-spacing: 0.06em; }
.cc-telemetry__continuation-detail { font-size: 0.74rem; }
.cc-telemetry__observations {
  border: 1px solid var(--cc-border);
  border-radius: 8px;
  padding: 10px;
  background: var(--cc-bg);
  display: grid;
  gap: 8px;
  min-width: 0;
}
.cc-telemetry__observations-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 6px;
}
.cc-telemetry__observations-title { margin: 0; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.05em; }
.cc-telemetry__observations-badge {
  font-size: 0.64rem;
  font-weight: 800;
  color: var(--cc-muted);
  text-align: right;
}
.cc-telemetry__observations-detail { margin: 0; font-size: 0.72rem; color: var(--cc-muted); }
.cc-telemetry__observation-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 560px) {
  .cc-telemetry__observation-grid { grid-template-columns: 1fr; }
}
.cc-telemetry__observation {
  border: 1px solid var(--cc-border);
  border-radius: 8px;
  padding: 8px;
  display: grid;
  gap: 5px;
  min-width: 0;
}
.cc-telemetry__observation[data-valid="false"] { border-color: #b91c1c; }
.cc-telemetry__observation-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
  font-size: 0.64rem;
  font-weight: 800;
  letter-spacing: 0.05em;
  color: var(--cc-muted);
  overflow-wrap: anywhere;
}
.cc-telemetry__observation-frame {
  aspect-ratio: 4 / 3;
  border: 1px solid var(--cc-border);
  border-radius: 6px;
  background: #0b1220;
  overflow: hidden;
  display: grid;
  place-items: center;
  min-height: 110px;
}
.cc-telemetry__observation-frame img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}
.cc-telemetry__observation-missing {
  padding: 10px;
  text-align: center;
  font-size: 0.68rem;
  color: #fecaca;
  display: grid;
  gap: 4px;
}
.cc-telemetry__observation-meta { margin: 0; display: grid; gap: 2px; font-size: 0.68rem; color: var(--cc-muted); }
.cc-telemetry__observation-meta div { display: flex; justify-content: space-between; gap: 8px; min-width: 0; }
.cc-telemetry__observation-meta dd { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-wrap: anywhere; }
.cc-telemetry__observation-hash { font-size: 0.66rem; color: var(--cc-muted); }
.cc-telemetry__observation-hash[data-verified="true"] { color: #15803d; }
.cc-telemetry__observation-hash[data-verified="false"] { color: #b91c1c; font-weight: 700; }
.cc-telemetry__finding {
  border: 1px solid var(--cc-border);
  border-radius: 8px;
  padding: 10px;
  background: var(--cc-bg);
  display: grid;
  gap: 6px;
}
.cc-telemetry__finding[data-status="abstention"] { border-left: 4px solid #b45309; }
.cc-telemetry__finding[data-status="finding"],
.cc-telemetry__finding[data-status="no-change"] { border-left: 4px solid #15803d; }
.cc-telemetry__finding-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
  align-items: baseline;
}
.cc-telemetry__finding-title { margin: 0; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.05em; }
.cc-telemetry__finding-badge { font-size: 0.68rem; font-weight: 800; }
.cc-telemetry__finding-summary { margin: 0; font-size: 0.86rem; font-weight: 700; }
.cc-telemetry__finding-list { margin: 0; display: grid; gap: 3px; font-size: 0.7rem; color: var(--cc-muted); }
.cc-telemetry__finding-list div { display: flex; justify-content: space-between; gap: 8px; min-width: 0; }
.cc-telemetry__finding-list dd { margin: 0; text-align: right; overflow-wrap: anywhere; }
.cc-telemetry__verification {
  margin: 0;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--cc-border);
  background: var(--cc-bg);
  font-size: 0.74rem;
}
.cc-telemetry__verification[data-status="verified"] { border-color: #15803d; background: #f0fdf4; color: #14532d; }
.cc-telemetry__verification[data-status="mismatch"] { border-color: #b91c1c; background: #fef2f2; color: #7f1d1d; }
.cc-telemetry__verification strong { letter-spacing: 0.04em; }
.cc-telemetry__evidence-details {
  border-top: 1px solid var(--cc-border);
  padding-top: 8px;
  font-size: 0.72rem;
}
.cc-telemetry__evidence-details summary { cursor: pointer; font-weight: 800; color: var(--cc-muted); }
.cc-telemetry__evidence-details h5 { margin: 10px 0 4px; font-size: 0.68rem; letter-spacing: 0.05em; color: var(--cc-muted); }
.cc-telemetry__evidence-list { margin: 0; display: grid; gap: 3px; }
.cc-telemetry__evidence-list div { display: flex; justify-content: space-between; gap: 10px; min-width: 0; }
.cc-telemetry__evidence-list dt { color: var(--cc-muted); }
.cc-telemetry__evidence-list dd { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-wrap: anywhere; text-align: right; }
.cc-telemetry__event-list { margin: 0; padding-left: 18px; display: grid; gap: 3px; }
.cc-telemetry__event-list li { overflow-wrap: anywhere; }
.cc-telemetry__inspection-controls { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; }
.cc-telemetry__inspection-control { display: grid; gap: 3px; font-size: 0.7rem; color: var(--cc-muted); max-width: 100%; min-width: 0; }
.cc-telemetry__inspection-controls input { min-width: 0; max-width: 100%; }
.cc-house-route-status { margin: 0; font-size: 0.8rem; font-weight: 700; }
.cc-house-route-status[data-route-approved="true"] { color: #14532d; }
.cc-house-route-status[data-route-approved="false"] { color: #7f1d1d; }

@container cc-telemetry (max-width: 420px) {
  .cc-telemetry__hero,
  .cc-telemetry__inspection-grid,
  .cc-telemetry__observation-grid,
  .cc-telemetry__instrument-grid,
  .cc-telemetry__connection-list,
  .cc-telemetry__groups {
    grid-template-columns: minmax(0, 1fr);
  }
  .cc-telemetry__inspection-head,
  .cc-telemetry__decision-head,
  .cc-telemetry__observations-head,
  .cc-telemetry__finding-head,
  .cc-telemetry__graphic-head,
  .cc-telemetry__instruments-head,
  .cc-telemetry__camera-head {
    align-items: flex-start;
  }
  .cc-telemetry__inspection-badge,
  .cc-telemetry__decision-badge,
  .cc-telemetry__observations-badge,
  .cc-telemetry__finding-badge,
  .cc-telemetry__graphic-badge,
  .cc-telemetry__instruments-badge,
  .cc-telemetry__camera-badge {
    white-space: normal;
    text-align: left;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .cc-telemetry__decision-row,
  .cc-telemetry__evidence-list div,
  .cc-telemetry__finding-list div,
  .cc-telemetry__observation-meta div,
  .cc-telemetry__reading {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }
  .cc-telemetry__decision-row dt,
  .cc-telemetry__decision-row dd,
  .cc-telemetry__evidence-list dd,
  .cc-telemetry__finding-list dd,
  .cc-telemetry__observation-meta dd,
  .cc-telemetry__reading dd {
    text-align: left;
    overflow-wrap: anywhere;
  }
  .cc-telemetry__inspection-controls > *,
  .cc-telemetry__inspection-control,
  .cc-telemetry__inspection-controls input,
  .cc-telemetry__inspection-controls label,
  .cc-house-controls button,
  .cc-house-controls select,
  .cc-house-controls input,
  .cc-house-button,
  .cc-house-speed,
  .cc-house-view {
    max-width: 100%;
    min-width: 0;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .cc-house-label { font-size: 0.58rem; padding: 1px 4px; }
  .cc-house-overlay-band, .cc-house-overlay-floor { font-size: 0.6rem; }
  .cc-house-scene { height: clamp(260px, 48vw, 420px); min-height: 260px; }
}
@media (max-width: 420px) {
  .cc-telemetry__hero,
  .cc-telemetry__inspection-grid,
  .cc-telemetry__observation-grid,
  .cc-telemetry__instrument-grid,
  .cc-telemetry__connection-list,
  .cc-telemetry__groups {
    grid-template-columns: minmax(0, 1fr);
  }
  .cc-telemetry__decision-row,
  .cc-telemetry__evidence-list div,
  .cc-telemetry__finding-list div,
  .cc-telemetry__observation-meta div,
  .cc-telemetry__reading {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }
  .cc-telemetry__decision-row dt,
  .cc-telemetry__decision-row dd,
  .cc-telemetry__evidence-list dd,
  .cc-telemetry__finding-list dd,
  .cc-telemetry__observation-meta dd,
  .cc-telemetry__reading dd {
    text-align: left;
    overflow-wrap: anywhere;
  }
}
`;

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgElement(doc, tag, attrs = {}) {
  const node = doc.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attrs)) {
    node.setAttribute(name, String(value));
  }
  return node;
}

function createStatus(doc) {
  const status = element(doc, "div", "cc-telemetry__status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const label = element(doc, "span", "cc-telemetry__state-label");
  const detail = element(doc, "span", "cc-telemetry__state-detail");
  status.append(label, detail);
  return { status, label, detail };
}

function updateStatus(status, view) {
  status.status.setAttribute("data-state", view.state);
  status.label.textContent = view.stateLabel;
  status.detail.textContent = view.stateDetail;
}

function updateSourceProvenance(provenance, { fixture, state }) {
  if (!provenance) return;
  let chips;
  if (fixture) {
    chips = [
      ["SYNTHETIC FIXTURE", "fixture"],
      ["SIMULATED MOTION", "sim"],
      ["NO HARDWARE", "fixture"],
    ];
  } else if (state === "fresh") {
    chips = [
      ["LIVE DEVICE", "live"],
      ["SIMULATED MOTION", "sim"],
    ];
  } else if (state === "stale") {
    chips = [
      ["STALE TELEMETRY · NOT CURRENT", "stale"],
      ["SIMULATED MOTION", "sim"],
    ];
  } else if (state === "offline") {
    chips = [
      ["OFFLINE · LAST KNOWN", "offline"],
      ["SIMULATED MOTION", "sim"],
    ];
  } else {
    chips = [
      ["NO TELEMETRY", "offline"],
      ["SIMULATED MOTION", "sim"],
    ];
  }
  const doc = provenance.ownerDocument;
  provenance.replaceChildren(
    ...chips.map(([label, kind]) => {
      const chip = element(doc, "span", "cc-telemetry__source-chip", label);
      chip.setAttribute("data-kind", kind);
      return chip;
    }),
  );
  provenance.setAttribute("data-mode", fixture ? "fixture" : "live");
  provenance.setAttribute("data-state", fixture ? "fixture" : state);
}

function createGroup(doc, titleId, extraClass) {
  const group = element(doc, "section", `cc-telemetry__group ${extraClass ?? ""}`.trim());
  group.setAttribute("aria-labelledby", titleId);
  const title = element(doc, "h4");
  title.id = titleId;
  const subtitle = element(doc, "p", "cc-telemetry__group-subtitle");
  const caption = element(doc, "p", "cc-telemetry__caption");
  const list = element(doc, "dl", "cc-telemetry__readings");
  group.append(title, subtitle, caption, list);
  return { group, title, subtitle, caption, list };
}

function fillGroup(group, data) {
  group.group.setAttribute("data-current", String(Boolean(data.current)));
  group.group.setAttribute("data-state", data.state ?? (data.current ? "fresh" : "stale"));
  group.title.textContent = data.title;
  group.subtitle.textContent = data.subtitle;
  group.caption.textContent = data.sourceLabel
    ? `${data.caption} · ${data.sourceLabel}`
    : data.caption;
  const rows = data.items.map((item) => {
    const doc = group.list.ownerDocument;
    const row = element(doc, "div", "cc-telemetry__reading");
    const term = element(doc, "dt", null, item.label);
    const description = element(doc, "dd", null, item.value);
    row.append(term, description);
    return row;
  });
  group.list.replaceChildren(...rows);
}

function createConnection(doc, titleId) {
  const panel = element(doc, "section", "cc-telemetry__connection");
  panel.setAttribute("aria-labelledby", titleId);
  const head = element(doc, "div", "cc-telemetry__connection-head");
  const title = element(doc, "h4", "cc-telemetry__connection-title");
  title.id = titleId;
  const caption = element(doc, "p", "cc-telemetry__connection-caption");
  head.append(title, caption);
  const list = element(doc, "dl", "cc-telemetry__connection-list");
  panel.append(head, list);
  return { panel, title, caption, list };
}

function updateConnection(connection, data) {
  connection.panel.setAttribute("data-state", data.state);
  connection.panel.setAttribute("data-current", String(Boolean(data.current)));
  connection.title.textContent = data.title;
  connection.caption.textContent = data.caption;
  const doc = connection.list.ownerDocument;
  const rows = data.items.map((item) => {
    const row = element(doc, "div", "cc-telemetry__reading");
    const term = element(doc, "dt", null, item.label);
    const description = element(doc, "dd", null, item.value);
    row.append(term, description);
    return row;
  });
  connection.list.replaceChildren(...rows);
}

function createInstruments(doc) {
  const panel = element(doc, "section", "cc-telemetry__instruments");
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "Simulated flight instruments");
  const head = element(doc, "div", "cc-telemetry__instruments-head");
  const headTitle = element(doc, "span", null, "FLIGHT INSTRUMENTS — SIMULATED");
  const badge = element(doc, "span", "cc-telemetry__instruments-badge", "SYNTHETIC");
  head.append(headTitle, badge);

  const grid = element(doc, "div", "cc-telemetry__instrument-grid");

  const altitude = element(doc, "figure", "cc-telemetry__instrument");
  altitude.setAttribute("data-instrument", "altitude");
  const altitudeCaption = element(doc, "figcaption", null, "ALTITUDE");
  const altitudeValue = element(doc, "div", "cc-telemetry__instrument-value", "—");
  const altitudeSub = element(doc, "div", "cc-telemetry__instrument-sub", "Aircraft altitude, metres");
  const altitudeTape = element(doc, "div", "cc-altitude-tape");
  const altitudeMarker = element(doc, "div", "cc-altitude-tape__marker");
  altitudeTape.append(altitudeMarker);
  altitude.append(altitudeCaption, altitudeValue, altitudeSub, altitudeTape);

  const heading = element(doc, "figure", "cc-telemetry__instrument");
  heading.setAttribute("data-instrument", "heading");
  const headingCaption = element(doc, "figcaption", null, "HEADING");
  const headingValue = element(doc, "div", "cc-telemetry__instrument-value", "—");
  const headingSub = element(doc, "div", "cc-telemetry__instrument-sub", "Yaw, magnetic north 000°");
  const headingStrip = element(doc, "div", "cc-heading-strip");
  for (const cardinal of ["N", "E", "S", "W"]) {
    headingStrip.append(element(doc, "span", null, cardinal));
  }
  const headingMarker = element(doc, "div", "cc-heading-strip__marker");
  headingStrip.append(headingMarker);
  heading.append(headingCaption, headingValue, headingSub, headingStrip);

  const attitude = element(doc, "figure", "cc-telemetry__instrument");
  attitude.setAttribute("data-instrument", "attitude");
  const attitudeCaption = element(doc, "figcaption", null, "ATTITUDE");
  const attitudeValue = element(doc, "div", "cc-telemetry__instrument-value", "—");
  const attitudeSub = element(doc, "div", "cc-telemetry__instrument-sub", "Roll and pitch, degrees");
  const attitudeHorizon = element(doc, "div", "cc-attitude-horizon");
  const attitudeLine = element(doc, "div", "cc-attitude-horizon__line");
  attitudeHorizon.append(attitudeLine);
  attitude.append(attitudeCaption, attitudeValue, attitudeSub, attitudeHorizon);

  grid.append(altitude, heading, attitude);
  panel.append(head, grid);
  return {
    panel,
    headTitle,
    badge,
    altitude,
    altitudeValue,
    altitudeSub,
    altitudeMarker,
    heading,
    headingValue,
    headingSub,
    headingMarker,
    attitude,
    attitudeValue,
    attitudeSub,
    attitudeLine,
  };
}

function normalizeHeading(deg) {
  const wrapped = ((deg % 360) + 360) % 360;
  return wrapped === 360 ? 0 : wrapped;
}

function formatSignedDegrees(value) {
  if (!Number.isFinite(value)) return "Unavailable";
  const sign = value >= 0 ? "+" : "-";
  return `${sign}${Math.abs(value).toFixed(1)}°`;
}

function updateInstruments(instruments, data) {
  const available = Boolean(data.available);
  const panel = instruments.panel;
  panel.setAttribute("data-available", String(available));
  panel.setAttribute("data-state", data.state);
  panel.setAttribute("data-current", String(Boolean(data.current)));
  instruments.badge.textContent = data.fixture
    ? "FIXTURE · SYNTHETIC"
    : data.state === "fresh"
      ? "SYNTHETIC · CURRENT"
      : data.state === "stale"
        ? "SYNTHETIC · FROZEN"
        : data.state === "offline"
          ? "SYNTHETIC · OFFLINE"
          : "SYNTHETIC · UNAVAILABLE";
  instruments.headTitle.textContent = data.fixture
    ? "FLIGHT INSTRUMENTS — FIXTURE (SYNTHETIC)"
    : "FLIGHT INSTRUMENTS — SIMULATED";

  if (available) {
    const altitude = clamp(data.altitudeM ?? 0, 0, 1.2);
    const roll = data.rollDeg ?? 0;
    const pitch = clamp(data.pitchDeg ?? -45, 45, 45);
    const heading = normalizeHeading(data.yawDeg ?? 0);
    const altitudePct = (altitude / 1.2) * 100;
    const headingPct = (heading / 360) * 100;

    instruments.altitudeValue.textContent = `${data.altitudeM.toFixed(2)} m`;
    instruments.altitudeSub.textContent = `Aircraft altitude · ${altitudePct.toFixed(0)}% of 1.2 m range`;
    instruments.altitudeMarker.setAttribute("style", `bottom: ${altitudePct.toFixed(1)}%`);
    instruments.altitude.setAttribute("data-altitude-m", data.altitudeM.toFixed(2));

    instruments.headingValue.textContent = `${String(Math.round(heading) % 360).padStart(3, "0")}°`;
    instruments.headingSub.textContent = `Yaw ${formatSignedDegrees(data.yawDeg ?? 0)} normalized to compass heading`;
    instruments.headingMarker.setAttribute("style", `left: ${clamp(headingPct, 4, 96).toFixed(1)}%`);
    instruments.heading.setAttribute("data-heading-deg", heading.toFixed(1));

    instruments.attitudeValue.textContent = `Roll ${formatSignedDegrees(roll)} · Pitch ${formatSignedDegrees(data.pitchDeg ?? 0)}`;
    instruments.attitudeSub.textContent = `Assumed horizon · ${Math.abs(roll) <= 10 ? "within ±10° roll" : "steep roll"}`;
    instruments.attitudeLine.setAttribute(
      "style",
      `transform: rotate(${clamp(roll, -45, 45).toFixed(1)}deg) translateY(${(clamp(pitch, -45, 45) * 0.35).toFixed(1)}px)`,
    );
    instruments.attitude.setAttribute("data-roll-deg", roll.toFixed(1));
    instruments.attitude.setAttribute("data-pitch-deg", pitch.toFixed(1));
    panel.setAttribute(
      "aria-label",
      `Simulated flight instruments: altitude ${data.altitudeM.toFixed(2)} metres, heading ${String(Math.round(heading) % 360).padStart(3, "0")} degrees, roll ${roll.toFixed(1)} degrees, pitch ${pitch.toFixed(1)} degrees. Synthetic estimator data, not measured airframe flight.`,
    );
  } else {
    instruments.altitudeValue.textContent = "—";
    instruments.altitudeSub.textContent = "No valid simulated altitude";
    instruments.altitudeMarker.setAttribute("style", "bottom: 0%");
    instruments.altitude.setAttribute("data-altitude-m", "unavailable");
    instruments.headingValue.textContent = "—";
    instruments.headingSub.textContent = "No valid simulated heading";
    instruments.headingMarker.setAttribute("style", "left: 50%");
    instruments.heading.setAttribute("data-heading-deg", "unavailable");
    instruments.attitudeValue.textContent = "—";
    instruments.attitudeSub.textContent = "No valid simulated attitude";
    instruments.attitudeLine.setAttribute("style", "transform: none");
    instruments.attitude.setAttribute("data-roll-deg", "unavailable");
    instruments.attitude.setAttribute("data-pitch-deg", "unavailable");
    panel.setAttribute(
      "aria-label",
      "Simulated flight instruments unavailable because no valid estimator readings are present.",
    );
  }
}

function isPlainRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isIsoTimestampString(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  return Number.isFinite(Date.parse(value));
}

/**
 * Validate the trusted host delivery response before it can reach the view
 * model. Anything unavailable, failed, untrusted or malformed is returned as
 * unavailable host delivery and never partially trusted.
 */
export function parseInspectionDelivery(response) {
  if (!isPlainRecord(response)) {
    return { available: false, reason: "malformed-delivery" };
  }
  if (response.ok !== true) {
    const code = typeof response.code === "string" && response.code.trim()
      ? response.code.trim()
      : "delivery-failed";
    return { available: false, reason: code };
  }
  if (response.available === false) {
    return {
      available: false,
      reason:
        typeof response.reason === "string" && response.reason.trim()
          ? response.reason.trim()
          : "unavailable",
    };
  }
  if (response.available !== true) {
    return { available: false, reason: "malformed-delivery" };
  }
  if (response.schema !== INSPECTION_DELIVERY_SCHEMA) {
    return { available: false, reason: "malformed-delivery" };
  }
  if (response.trustedHost !== true) {
    return { available: false, reason: "untrusted-delivery" };
  }
  if (!isPlainRecord(response.record) || !isPlainRecord(response.verification)) {
    return { available: false, reason: "malformed-delivery" };
  }
  if (!isIsoTimestampString(response.deliveredAt)) {
    return { available: false, reason: "malformed-delivery" };
  }
  if (response.simulated !== undefined && typeof response.simulated !== "boolean") {
    return { available: false, reason: "malformed-delivery" };
  }
  return {
    available: true,
    record: response.record,
    verification: response.verification,
    deliveredAt: response.deliveredAt,
    simulated: response.simulated === true,
  };
}

function inspectionPropsFrom(context) {
  const props = context?.props?.widget?.props;
  return props && typeof props === "object" ? props : {};
}

function inspectionRequestFrom(context, delivery) {
  const props = inspectionPropsFrom(context);
  const hasInspection = Object.prototype.hasOwnProperty.call(props, "inspection");
  const hasVerification = Object.prototype.hasOwnProperty.call(props, "inspectionVerification");
  const hasReplay = Object.prototype.hasOwnProperty.call(props, "inspectionReplay");
  if (!hasInspection && !hasVerification && !hasReplay) {
    if (delivery?.available === true) {
      return {
        record: delivery.record,
        verification: delivery.verification,
        replay: false,
        source: "host-delivery",
        simulated: delivery.simulated === true,
      };
    }
    return {
      record: undefined,
      verification: undefined,
      replay: false,
      source: "delivery-unavailable",
      deliveryReason: delivery?.reason ?? "not-available",
    };
  }
  const verification = props.inspectionVerification;
  return {
    record: hasInspection ? props.inspection : undefined,
    verification:
      verification && typeof verification === "object" && !Array.isArray(verification)
        ? verification
        : undefined,
    replay: props.inspectionReplay === true,
    source: "props",
  };
}

function createDecisionCard(doc, title, extraClass) {
  const card = element(doc, "section", `cc-telemetry__decision ${extraClass ?? ""}`.trim());
  const head = element(doc, "div", "cc-telemetry__decision-head");
  const titleNode = element(doc, "h5", "cc-telemetry__decision-title", title);
  const badge = element(doc, "span", "cc-telemetry__decision-badge", "—");
  head.append(titleNode, badge);
  const list = element(doc, "dl", "cc-telemetry__decision-list");
  card.append(head, list);
  return { card, titleNode, badge, list };
}

function updateDecisionCard(card, data) {
  card.card.setAttribute("data-decision", data.decision ?? "unavailable");
  if (data.title && card.titleNode) card.titleNode.textContent = data.title;
  card.badge.textContent = data.label ?? "Unavailable";
  const doc = card.list.ownerDocument;
  const rows = (data.rows ?? []).map((row) => {
    const label = Array.isArray(row) ? row[0] : row.label;
    const value = Array.isArray(row) ? row[1] : row.value;
    const line = element(doc, "div", "cc-telemetry__decision-row");
    line.append(element(doc, "dt", null, label), element(doc, "dd", null, value));
    return line;
  });
  card.list.replaceChildren(...rows);
}

function createObservationsPanel(doc) {
  const panel = element(doc, "section", "cc-telemetry__observations");
  const head = element(doc, "div", "cc-telemetry__observations-head");
  const title = element(doc, "h5", "cc-telemetry__observations-title", "ORDERED OBSERVATIONS — BEFORE / AFTER");
  const badge = element(doc, "span", "cc-telemetry__observations-badge", "NO OBSERVATIONS");
  head.append(title, badge);
  const detail = element(doc, "p", "cc-telemetry__observations-detail");
  const grid = element(doc, "div", "cc-telemetry__observation-grid");
  panel.append(head, detail, grid);
  return { panel, badge, detail, grid };
}

function observationMetaRow(doc, label, value) {
  const row = element(doc, "div");
  row.append(element(doc, "dt", null, label), element(doc, "dd", null, value));
  return row;
}

function observationPreview(doc, resource) {
  if (resource.mediaType !== "image/x-portable-pixmap") return resource.dataUri;
  const { width, height } = resource;
  const raw = atob(resource.data);
  const canvas = doc.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const pixels = ctx.createImageData(width, height);
  let offset = raw.length - width * height * 3;
  for (let i = 0; i < pixels.data.length; i++) {
    pixels.data[i] = i % 4 === 3 ? 255 : raw.charCodeAt(offset++);
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

function renderObservationItem(doc, item, check) {
  const card = element(doc, "article", "cc-telemetry__observation");
  card.setAttribute("data-observation-id", item.id);
  card.setAttribute("data-role", item.role);
  card.setAttribute("data-valid", item.valid ? "true" : "false");
  card.setAttribute("data-sha256", item.sha256 ?? "invalid");

  const head = element(doc, "div", "cc-telemetry__observation-head");
  head.append(
    element(doc, "span", null, item.roleLabel),
    element(doc, "span", null, item.sourceLabel),
  );

  const frame = element(doc, "div", "cc-telemetry__observation-frame");
  if (item.resource?.ok) {
    const image = doc.createElement("img");
    image.setAttribute("src", observationPreview(doc, item.resource));
    image.setAttribute(
      "alt",
      `${item.roleLabel} observation ${item.id}; ${item.sourceLabel}`,
    );
    image.setAttribute("loading", "lazy");
    image.setAttribute("decoding", "async");
    if (item.resource.width) image.setAttribute("width", String(item.resource.width));
    if (item.resource.height) image.setAttribute("height", String(item.resource.height));
    frame.append(image);
  } else {
    const missing = element(doc, "div", "cc-telemetry__observation-missing");
    missing.append(
      element(
        doc,
        "strong",
        null,
        item.resource?.reason === "missing-resource"
          ? "OBSERVATION IMAGE UNAVAILABLE"
          : "INVALID OBSERVATION RESOURCE",
      ),
      element(doc, "span", null, item.resource?.message ?? "No approved image resource was supplied."),
    );
    frame.append(missing);
  }

  const meta = element(doc, "dl", "cc-telemetry__observation-meta");
  meta.append(
    observationMetaRow(doc, "ID", item.id),
    observationMetaRow(doc, "SHA-256", item.sha256Short),
    observationMetaRow(doc, "Source", item.source),
    observationMetaRow(doc, "Captured", item.capturedAt ?? "Not recorded"),
  );
  const hashStatus = element(doc, "div", "cc-telemetry__observation-hash", "");
  hashStatus.setAttribute("data-verified", "pending");
  if (!item.valid) {
    hashStatus.textContent = `Invalid observation: ${item.error ?? "unknown error"}`;
    hashStatus.setAttribute("data-verified", "false");
  } else if (item.resource?.ok) {
    hashStatus.textContent = "Checking image bytes against SHA-256…";
    check
      .then((result) => {
        hashStatus.textContent = result.verified
          ? "SHA-256 matches image bytes"
          : `SHA-256 check failed: ${result.message ?? result.reason}`;
        hashStatus.setAttribute("data-verified", result.verified ? "true" : "false");
        card.setAttribute("data-hash-verified", result.verified ? "true" : "false");
      })
      .catch(() => {
        hashStatus.textContent = "SHA-256 check failed: verification error";
        hashStatus.setAttribute("data-verified", "false");
        card.setAttribute("data-hash-verified", "false");
      });
  }
  card.append(head, frame, meta, hashStatus);
  return card;
}

// A manual pair is never submitted to the inspection verifier or reported as a finding.
function mountLocalPair(doc, container) {
  const files = [];
  const listeners = [];
  const preview = element(doc, "div");
  const panel = element(doc, "details", "cc-local-pair");
  panel.append(element(doc, "summary", null, "Compare local photos · manual review only"));
  function release() {
    for (const [input, change] of listeners) input.removeEventListener("change", change);
    for (const url of files) if (url) URL.revokeObjectURL(url);
    files.length = 0;
    panel.remove();
  }
  for (const [i, role] of ["Before", "After"].entries()) {
    const label = element(doc, "label", "cc-telemetry__control", role);
    const input = element(doc, "input");
    input.setAttribute("type", "file");
    input.setAttribute("accept", "image/jpeg,image/png");
    input.setAttribute("aria-label", role + " local photo");
    const change = () => {
      if (files[i]) URL.revokeObjectURL(files[i]);
      files[i] = null;
      preview.replaceChildren();
      const file = input.files?.[0];
      if (!file) return;
      if (!["image/jpeg", "image/png"].includes(file.type)) {
        preview.textContent = "Choose a JPEG or PNG photograph.";
        return;
      }
      files[i] = URL.createObjectURL(file);
      if (!files[0] || !files[1]) return;
      const wipe = comparisonWipe(doc, {
        label: "Local photos · not inspection evidence",
        items: files.map(dataUri => ({ resource: { dataUri } })),
      });
      preview.append(wipe);
      wipe.open = true;
    };
    input.addEventListener("change", change);
    listeners.push([input, change]);
    label.append(input);
    panel.append(label);
  }
  panel.append(preview);
  container.append(panel);
  return release;
}

function comparisonWipe(doc, observations) {
  const details = element(doc, "details", "cc-compare");
  details.append(element(doc, "summary", null, `Compare before / after · ${observations.label}`));
  details.addEventListener("toggle", () => {
    if (!details.open || details.childElementCount > 1) return;
    const stack = element(doc, "div");
    const images = observations.items.map((item, index) => {
      const image = element(doc, "img");
      image.setAttribute("alt", index ? "After" : "Before");
      image.setAttribute("src", item.resource.dataUri);
      return image;
    });
    stack.append(...images);
    const slider = element(doc, "input");
    slider.setAttribute("type", "range");
    slider.setAttribute("aria-label", "Before image percentage");
    slider.value = "50";
    function wipe() {
      const pct = Number(slider.value);
      images[1].style.clipPath = `inset(0 0 0 ${pct}%)`;
      images[0].style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
      slider.setAttribute("aria-valuetext", `${pct}% before, ${100 - pct}% after`);
    }
    slider.addEventListener("input", wipe);
    wipe();
    details.append(element(doc, "p", null, "Before on left · After on right · Manual comparison, not image registration"), stack, slider);
  });
  return details;
}

function updateObservationsPanel(panel, view, checks) {
  const observations = view.observations;
  panel.panel.setAttribute("data-class", observations.class);
  panel.panel.setAttribute("data-complete", observations.complete ? "true" : "false");
  panel.badge.textContent = observations.label;
  panel.detail.textContent = observations.detail;
  const doc = panel.grid.ownerDocument;
  if (!observations.items.length) {
    panel.grid.replaceChildren(
      element(doc, "p", "cc-telemetry__observations-detail", "No ordered observations in this record."),
    );
    return;
  }
  panel.grid.replaceChildren(
    ...observations.items.map((item, index) => renderObservationItem(doc, item, checks[index])),
  );
}

function createFindingCard(doc) {
  const panel = element(doc, "section", "cc-telemetry__finding");
  const head = element(doc, "div", "cc-telemetry__finding-head");
  const title = element(doc, "h5", "cc-telemetry__finding-title", "STRUCTURED FINDING");
  const badge = element(doc, "span", "cc-telemetry__finding-badge", "NO STRUCTURED FINDING");
  head.append(title, badge);
  const summary = element(doc, "p", "cc-telemetry__finding-summary");
  const list = element(doc, "dl", "cc-telemetry__finding-list");
  panel.append(head, summary, list);
  return { panel, badge, summary, list };
}

function formatChange(change) {
  if (typeof change === "string") return change;
  if (change && typeof change === "object") {
    if (typeof change.label === "string" && change.label.trim()) return change.label.trim();
    if (typeof change.detail === "string" && change.detail.trim()) return change.detail.trim();
  }
  return "Recorded change";
}

function updateFindingCard(card, view) {
  const finding = view.findingDetail;
  card.panel.setAttribute("data-status", finding.status);
  card.badge.textContent = finding.label;
  card.summary.textContent = finding.summary;
  const doc = card.list.ownerDocument;
  const rows = [
    ["Inference provider", finding.inferenceProvider],
    ["Observation class", finding.observationClass],
    ["Uncertainty", finding.uncertainty || "Not stated"],
  ];
  if (finding.confidence) rows.push(["Confidence", finding.confidence]);
  if (finding.changes.length) {
    rows.push(["Changes", finding.changes.map(formatChange).join("; ")]);
  }
  card.list.replaceChildren(
    ...rows.map(([label, value]) => {
      const row = element(doc, "div");
      row.append(element(doc, "dt", null, label), element(doc, "dd", null, value));
      return row;
    }),
  );
}

function createInspection(doc, titleId, house) {
  const panel = element(doc, "section", "cc-telemetry__inspection");
  panel.setAttribute("aria-labelledby", titleId);
  const head = element(doc, "div", "cc-telemetry__inspection-head");
  const title = element(doc, "h4", null, "INSPECTION RECORD");
  title.id = titleId;
  const badge = element(doc, "span", "cc-telemetry__inspection-badge", "UNAVAILABLE");
  head.append(title, badge);
  const headline = element(doc, "p", "cc-telemetry__inspection-headline", "Inspection evidence unavailable");
  const detail = element(doc, "p", "cc-telemetry__inspection-detail", "");
  const provenance = element(doc, "div", "cc-telemetry__provenance");
  provenance.setAttribute("aria-label", "Evidence provenance");

  const grid = element(doc, "div", "cc-telemetry__inspection-grid");
  const routeCard = createDecisionCard(doc, "HOST ROUTE POLICY · VIRTUAL MISSION");
  const shellCard = createDecisionCard(doc, "OPENSHELL FILESYSTEM POLICY");
  grid.append(routeCard.card, shellCard.card);

  const continuation = element(doc, "div", "cc-telemetry__continuation");
  const continuationTitle = element(doc, "div", "cc-telemetry__continuation-title", "AUTHORIZED CONTINUATION");
  const continuationDetail = element(doc, "div", "cc-telemetry__continuation-detail", "");
  continuation.append(continuationTitle, continuationDetail);

  const observations = createObservationsPanel(doc);
  const finding = createFindingCard(doc);
  const verification = element(doc, "p", "cc-telemetry__verification");

  const details = element(doc, "details", "cc-telemetry__evidence-details");
  const summary = element(doc, "summary", null, "Evidence details");
  const routeHeading = element(doc, "h5", null, "EXACT APPROVED VIRTUAL ROUTE");
  const routeList = element(doc, "ol", "cc-telemetry__event-list");
  const evidenceHeading = element(doc, "h5", null, "HASHES AND EXECUTION IDENTITY");
  const evidenceList = element(doc, "dl", "cc-telemetry__evidence-list");
  const eventHeading = element(doc, "h5", null, "EVENT ORDER");
  const eventList = element(doc, "ol", "cc-telemetry__event-list");
  const issueHeading = element(doc, "h5", null, "VERIFICATION ISSUES");
  const issueList = element(doc, "ul", "cc-telemetry__event-list");
  details.append(
    summary,
    routeHeading,
    routeList,
    evidenceHeading,
    evidenceList,
    eventHeading,
    eventList,
    issueHeading,
    issueList,
  );

  const controls = element(doc, "div", "cc-telemetry__inspection-controls");
  const input = element(doc, "input");
  input.setAttribute("type", "file");
  input.setAttribute("accept", ".json");
  input.setAttribute("aria-label", "Import captured inspection JSON");
  controls.append(input);

  panel.append(
    head,
    headline,
    detail,
    provenance,
    grid,
    continuation,
    observations.panel,
    finding.panel,
    verification,
    details,
    controls,
  );

  const inspection = {
    panel,
    badge,
    headline,
    detail,
    provenance,
    routeCard,
    shellCard,
    continuation,
    continuationTitle,
    continuationDetail,
    observations,
    finding,
    verification,
    details,
    routeList,
    evidenceList,
    eventList,
    issueList,
    controls,
    house,
    context: undefined,
    delivery: { available: false, reason: "not-polled" },
  };
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    const token = {};
    inspection.importing = token;
    inspection.record = undefined;
    updateInspection(inspection, inspection.context);
    if (!file || file.size > MAX_INSPECTION_IMPORT_BYTES) return;
    try {
      const record = JSON.parse(await file.text());
      if (inspection.importing !== token) return;
      inspection.record = record;
      updateInspection(inspection, inspection.context);
    } catch {
      // Invalid or unreadable imports stay unavailable.
    }
  });
  updateInspection(inspection, undefined);
  return inspection;
}

function formatEvidenceRows(view) {
  const manifestPrefix = view.simulated ? "Simulated manifest" : "OpenShell manifest";
  const integrityPrefix = view.simulated ? "Simulated integrity" : "Independent manifest";
  const rows = [
    ["Inspection ID", view.inspectionId ?? "Not recorded"],
    ["Scope", view.scopeLabel ?? "unavailable"],
    ["Route digest", view.route.digest ?? "not recorded"],
    ["Ordered observation digest", view.observations.digest ?? "not recorded"],
    ["Authorization receipt", view.authorization.receiptId ?? "not recorded"],
    ["Mission digest before", view.kitchenDetail.missionDigestBefore ?? "not recorded"],
    ["Mission digest after", view.kitchenDetail.missionDigestAfter ?? "not recorded"],
    [`${manifestPrefix} before`, view.enforcementDetail.manifestSha256Before ?? "not recorded"],
    [`${manifestPrefix} after`, view.enforcementDetail.manifestSha256After ?? "not recorded"],
    [`${integrityPrefix} before`, view.integrityDetail.manifestSha256Before ?? "not recorded"],
    [`${integrityPrefix} after`, view.integrityDetail.manifestSha256After ?? "not recorded"],
    ["Sandbox identity", view.enforcementDetail.sandboxId ?? "not recorded"],
    ["Execution identity", view.enforcementDetail.executionIdentity ?? "not recorded"],
    ["Effective policy", view.enforcementDetail.effectivePolicyId ?? view.enforcementDetail.policySha256 ?? "not recorded"],
    ["Attempted operation", view.enforcementDetail.protectedOperationLabel],
    ["Verification envelope", view.hostVerification.detail],
  ];
  if (view.enforcementDetail.denialLabel) {
    rows.splice(rows.length - 1, 0, ["Denial label", view.enforcementDetail.denialLabel]);
  }
  for (const item of view.observations.items) {
    rows.push([`Observation ${item.roleLabel}`, `${item.id} · ${item.sha256 ?? "invalid"}`]);
  }
  return rows;
}

function applyHouseRouteState(inspection, view, byteValidation = "verified") {
  const house = inspection.house;
  if (!house || typeof house.setRouteAuthorization !== "function") return;
  const hasRoute =
    typeof view.route?.label === "string" &&
    view.route.label.length > 0 &&
    view.route.label !== "Not recorded";
  const routeIssues = (view.issues ?? []).some((issue) => /route|authorization/i.test(issue));
  const verifiedRouteState = [
    "simulated-verified",
    "enforced-synthetic",
    "recorded",
    "fixture",
  ].includes(view.state);
  const approved =
    byteValidation === "verified" &&
    view.authorization?.status === "approved" &&
    hasRoute &&
    !routeIssues &&
    verifiedRouteState;
  house.setRouteAuthorization({
    approved,
    byteValidation,
    label: view.route?.label ?? null,
    digest: view.route?.digest ?? null,
    simulated:
      view.simulated === true ||
      view.state === "fixture" ||
      view.provenance === INSPECTION_PROVENANCE.FIXTURE,
    state: view.state,
  });
}

function updateInspection(inspection, context) {
  if (context !== undefined) inspection.context = context;
  let record;
  let provenance = INSPECTION_PROVENANCE.HOST_SUPPLIED;
  let verification;
  let request = null;
  if (inspection.importing) {
    record = inspection.record;
    provenance = INSPECTION_PROVENANCE.IMPORTED;
  } else if (inspection.rehearsalActive) {
    record = inspection.rehearsalRecord;
    provenance = INSPECTION_PROVENANCE.FIXTURE;
  } else {
    request = inspectionRequestFrom(inspection.context, inspection.delivery);
    record = request.record;
    verification = request.verification;
    provenance = request.replay
      ? INSPECTION_PROVENANCE.REPLAY
      : request.source === "host-delivery" && verification
        ? INSPECTION_PROVENANCE.HOST_VERIFIED
        : INSPECTION_PROVENANCE.HOST_SUPPLIED;
  }
  // Telemetry ticks must not destroy a comparison in progress or restart pending hashes.
  const now = Date.now();
  const last = inspection.lastInput;
  if (last && last.record === record && last.verification === verification &&
      last.provenance === provenance && now <= last.refreshAfter) {
    if (inspection.currentView) {
      applyHouseRouteState(
        inspection,
        inspection.currentView,
        inspection.byteValidation ?? "verified",
      );
    }
    return;
  }
  let view = summarizeInspection(record, { provenance, verification, now });
  if (
    request?.source === "delivery-unavailable" &&
    view.state === "unavailable" &&
    !inspection.importing &&
    !inspection.rehearsalActive
  ) {
    const reason = String(request.deliveryReason ?? "not-available");
    view = {
      ...view,
      detail: `Host inspection delivery unavailable (${reason}). Missing evidence is not a pass.`,
    };
  }
  const deadlines = [view.expiresAt, view.authorization.expiresAt].map(value => Date.parse(value));
  inspection.lastInput = {
    record, verification, provenance,
    refreshAfter: Math.min(Infinity, ...deadlines.filter(time => time >= now)),
  };
  inspection.currentView = view;
  const checks = view.observations.items.map((item) =>
    item.valid && item.resource?.ok ? verifyObservationResourceHash(item) : null);
  inspection.byteValidation = checks.some(Boolean) ? "pending" : "verified";
  applyHouseRouteState(inspection, view, inspection.byteValidation);
  updateObservationsPanel(inspection.observations, view, checks);
  if (view.passed) {
    const pending = summarizeInspection(record, { provenance: INSPECTION_PROVENANCE.HOST_SUPPLIED, now: Date.now() });
    renderInspectionDecision(inspection, pending);
    inspection.headline.textContent = "Checking observation hashes…";
  } else {
    renderInspectionDecision(inspection, view);
  }
  Promise.all(checks).then((results) => {
    if (inspection.currentView !== view) return;
    const resourceChecks = checks.filter(Boolean).length;
    if (resourceChecks === 0) {
      inspection.byteValidation = "verified";
      applyHouseRouteState(inspection, view, "verified");
      return;
    }
    const allVerified =
      checks.length === 2 &&
      resourceChecks === 2 &&
      results.length === 2 &&
      results.every((result) => result?.verified === true);
    if (allVerified) {
      inspection.byteValidation = "verified";
      applyHouseRouteState(inspection, view, "verified");
      inspection.panel.setAttribute("data-observation-integrity", "true");
      const grid = inspection.observations.grid;
      const existingComparisons = Array.from(grid.children ?? []).filter((node) => {
        const className = `${node.className ?? ""} ${node.getAttribute?.("class") ?? ""}`;
        return className.split(/\s+/).includes("cc-compare");
      });
      for (const node of existingComparisons) node.remove?.();
      grid.append(comparisonWipe(grid.ownerDocument, view.observations));
      if (view.passed) renderInspectionDecision(inspection, view);
    } else {
      inspection.byteValidation = "failed";
      applyHouseRouteState(inspection, view, "failed");
      inspection.panel.setAttribute("data-observation-integrity", "false");
      inspection.headline.textContent = "Observation integrity not verified — inspection did not pass.";
      inspection.panel.setAttribute("data-inspection-passed", "false");
      inspection.panel.setAttribute("data-host-verified", "false");
      if (view.state !== "fixture" && view.state !== "unavailable") {
        inspection.panel.setAttribute("data-inspection-state", "incomplete");
      }
      if (view.state !== "fixture") {
        inspection.badge.textContent = "OBSERVATION INTEGRITY NOT VERIFIED";
      }
    }
  }).catch(() => {
    if (inspection.currentView !== view) return;
    inspection.byteValidation = "failed";
    applyHouseRouteState(inspection, view, "failed");
    inspection.panel.setAttribute("data-observation-integrity", "false");
    inspection.headline.textContent = "Observation verification failed.";
    inspection.panel.setAttribute("data-inspection-passed", "false");
    inspection.panel.setAttribute("data-host-verified", "false");
  });
}

function renderInspectionDecision(inspection, view) {
  inspection.panel.setAttribute("data-inspection-state", view.state);
  inspection.panel.setAttribute("data-inspection-passed", view.passed ? "true" : "false");
  inspection.panel.setAttribute("data-photographic", view.photographic ? "true" : "false");
  inspection.panel.setAttribute("data-host-verified", view.hostVerified ? "true" : "false");
  inspection.panel.setAttribute("data-security-demonstrated", view.securityDemonstrated ? "true" : "false");
  inspection.panel.setAttribute("data-simulated", view.simulated ? "true" : "false");
  inspection.panel.setAttribute("data-provenance", view.provenance);
  inspection.badge.textContent = view.provenanceLabel;
  inspection.headline.textContent = view.headline;
  inspection.detail.textContent = view.detail;

  const doc = inspection.panel.ownerDocument;
  inspection.provenance.replaceChildren(
    ...view.labels.map((label) => {
      const chip = element(doc, "span", "cc-telemetry__provenance-chip", label);
      chip.setAttribute("data-label", label);
      return chip;
    }),
  );

  updateDecisionCard(inspection.routeCard, {
    decision: view.kitchenDetail.decision,
    label: view.kitchenDetail.label,
    rows: [
      ["Inspection ID", view.inspectionId ?? "Not recorded"],
      ["Authorization", view.authorization.label],
      ["Authorized by", view.authorization.operator ?? "Not recorded"],
      ["Approved route", view.route.label],
      ["Route digest", view.route.digestShort],
      ["Approved mission", view.kitchenDetail.missionLabel],
      ["Offending segment", view.kitchenDetail.offendingSegmentLabel],
      ["Rejection reason", view.kitchenDetail.reasonLabel],
      ["Decided by", view.kitchenDetail.decidedBy ?? "Not recorded"],
    ],
  });

  updateDecisionCard(inspection.shellCard, {
    decision: view.enforcementDetail.decision,
    label: view.enforcementDetail.label,
    title:
      view.simulated === true
        ? "SIMULATED ENFORCEMENT · NOT OPENSHELL"
        : view.state === "fixture"
          ? "FIXTURE ENFORCEMENT · NOT OPENSHELL"
          : "OPENSHELL FILESYSTEM POLICY",
    rows: [
      ["Enforcement", view.enforcementDetail.label],
      ...(view.enforcementDetail.denialLabel
        ? [["Denial label", view.enforcementDetail.denialLabel]]
        : []),
      ...(view.simulated === true
        ? [[
            "Simulation",
            `simulated: ${view.enforcementDetail.simulated ? "true" : "false"} · executed: ${view.enforcementDetail.executed === false ? "false" : String(view.enforcementDetail.executed)} · enforced by ${view.enforcementDetail.enforcedBy ?? "not recorded"}`,
          ]]
        : []),
      [
        "Errno",
        view.enforcementDetail.errno !== null
          ? `${view.enforcementDetail.errnoName ?? "errno"} (${view.enforcementDetail.errno})`
          : "Not recorded",
      ],
      ["Protected operation", view.enforcementDetail.protectedOperationLabel],
      ["Sandbox", view.enforcementDetail.sandboxId ?? "Not recorded"],
      [
        "Effective policy",
        view.enforcementDetail.effectivePolicyId ?? view.enforcementDetail.policySha256 ?? "Not recorded",
      ],
      [
        "Manifest SHA-256",
        view.enforcementDetail.manifestSha256Before &&
        view.enforcementDetail.manifestSha256Before === view.enforcementDetail.manifestSha256After
          ? `${shortEvidenceHash(view.enforcementDetail.manifestSha256Before)} · match`
          : `${shortEvidenceHash(view.enforcementDetail.manifestSha256Before)} → ${shortEvidenceHash(view.enforcementDetail.manifestSha256After)}`,
      ],
      ["Independent integrity", view.integrityDetail.label],
      [
        view.simulated === true ? "Simulated integrity source" : "Verified by",
        view.integrityDetail.verifier ?? "Not recorded",
      ],
    ],
  });

  inspection.continuation.setAttribute("data-occurred", view.continuation.occurred ? "true" : "false");
  inspection.continuationTitle.textContent = view.continuation.label;
  inspection.continuationDetail.textContent = view.continuation.detail;

  updateFindingCard(inspection.finding, view);

  inspection.verification.setAttribute("data-status", view.hostVerification.status);
  inspection.verification.textContent = `${view.hostVerification.label} · ${view.hostVerification.detail}`;

  inspection.routeList.replaceChildren(
    ...(view.route.segments.length
      ? view.route.segments.map((segment) => element(doc, "li", null, segment.label))
      : [element(doc, "li", null, view.route.label)]),
  );
  inspection.evidenceList.replaceChildren(
    ...formatEvidenceRows(view).map(([label, value]) => {
      const row = element(doc, "div");
      row.append(element(doc, "dt", null, label), element(doc, "dd", null, value));
      return row;
    }),
  );
  inspection.eventList.replaceChildren(
    ...(view.events.length
      ? view.events.map((event) =>
          element(
            doc,
            "li",
            null,
            `${event.at ?? "time not recorded"} · ${event.label}${event.detail ? ` — ${event.detail}` : ""}`,
          ),
        )
      : [element(doc, "li", null, "No event timestamps recorded.")]),
  );
  inspection.issueList.replaceChildren(
    ...(view.issues.length
      ? view.issues.map((issue) => element(doc, "li", null, issue))
      : [element(doc, "li", null, "No verification issues recorded.")]),
  );
}

function shortEvidenceHash(value) {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value)) return "not recorded";
  return `${value.slice(0, 12)}…${value.slice(-6)}`;
}

function createCamera(doc, titleId) {
  const panel = element(doc, "section", "cc-telemetry__camera");
  panel.setAttribute("aria-labelledby", titleId);
  panel.setAttribute("data-reserved", "true");
  panel.setAttribute("data-compact", "true");
  const head = element(doc, "div", "cc-telemetry__camera-head");
  const headTitle = element(doc, "span", null, "CAMERA VIEWPORT — RESERVED");
  headTitle.id = titleId;
  const badge = element(doc, "span", "cc-telemetry__camera-badge", "NO FEED");
  head.append(headTitle, badge);
  const frame = element(doc, "div", "cc-telemetry__camera-frame");
  frame.setAttribute("role", "img");
  frame.setAttribute(
    "aria-label",
    "Reserved camera viewport. No camera footage is available.",
  );
  const title = element(doc, "div", "cc-telemetry__camera-title", "RESERVED FOR FUTURE CAMERA FOOTAGE");
  const sub = element(
    doc,
    "div",
    "cc-telemetry__camera-sub",
    "No video is available, replayed, or synthesized here. This space is reserved for future footage.",
  );
  frame.append(title, sub);
  panel.append(head, frame);
  return { panel, headTitle, badge, frame, title, sub };
}

function createGraphic(doc) {
  const panel = element(doc, "div", "cc-telemetry__graphic");
  const head = element(doc, "div", "cc-telemetry__graphic-head");
  const headTitle = element(doc, "span", null, "SIMULATED CRAFT — ESTIMATOR DRIVEN");
  const badge = element(doc, "span", "cc-telemetry__graphic-badge");
  head.append(headTitle, badge);

  const svg = svgElement(doc, "svg", {
    class: "cc-drone",
    viewBox: "0 0 260 190",
    role: "img",
  });
  const defs = svgElement(doc, "defs");
  const shield = svgElement(doc, "title");
  shield.textContent = "Simulated quadcopter graphic";
  defs.append(shield);
  const shadow = svgElement(doc, "ellipse", {
    class: "cc-drone__shadow",
    cx: 130,
    cy: 166,
    rx: 48,
    ry: 8,
  });
  const craft = svgElement(doc, "g", { class: "cc-drone__craft" });

  const armCoords = [
    [-48, -34],
    [48, -34],
    [-48, 34],
    [48, 34],
  ];
  armCoords.forEach(([x, y], index) => {
    craft.append(
      svgElement(doc, "line", {
        class: "cc-drone__arm",
        x1: 0,
        y1: 0,
        x2: x,
        y2: y,
      }),
      svgElement(doc, "line", {
        class: "cc-drone__arm-edge",
        x1: 0,
        y1: 0,
        x2: x,
        y2: y,
      }),
    );
    const motor = svgElement(doc, "g", {
      class: "cc-drone__motor-group",
      transform: `translate(${x} ${y})`,
    });
    motor.append(
      svgElement(doc, "circle", { class: "cc-drone__motor", cx: 0, cy: 0, r: 10 }),
      svgElement(doc, "circle", { class: "cc-drone__hub", cx: 0, cy: 0, r: 4 }),
      svgElement(doc, "ellipse", {
        class: `cc-drone__prop ${index % 2 === 0 ? "cc-drone__prop--a" : "cc-drone__prop--b"}`,
        cx: 0,
        cy: 0,
        rx: 24,
        ry: 6,
      }),
      svgElement(doc, "ellipse", {
        class: `cc-drone__prop ${index % 2 === 0 ? "cc-drone__prop--a" : "cc-drone__prop--b"}`,
        cx: 0,
        cy: 0,
        rx: 24,
        ry: 6,
        transform: "rotate(90)",
      }),
    );
    craft.append(motor);
  });

  craft.append(
    svgElement(doc, "path", {
      class: "cc-drone__nose",
      d: "M -9 -20 L 0 -34 L 9 -20 Z",
    }),
    svgElement(doc, "rect", {
      class: "cc-drone__body",
      x: -30,
      y: -21,
      width: 60,
      height: 42,
      rx: 14,
    }),
    svgElement(doc, "rect", {
      class: "cc-drone__canopy",
      x: -18,
      y: -14,
      width: 36,
      height: 13,
      rx: 7,
    }),
    svgElement(doc, "circle", { class: "cc-drone__camera", cx: 0, cy: 9, r: 10 }),
    svgElement(doc, "circle", { class: "cc-drone__lens", cx: 0, cy: 9, r: 4 }),
  );

  svg.append(shadow, craft);

  const chips = element(doc, "div", "cc-telemetry__graphic-chips");
  const phaseChip = element(doc, "span", "cc-telemetry__chip", "Phase: —");
  const altChip = element(doc, "span", "cc-telemetry__chip", "Altitude: —");
  const attitudeChip = element(doc, "span", "cc-telemetry__chip", "Attitude: —");
  chips.append(phaseChip, altChip, attitudeChip);
  const note = element(doc, "p", "cc-telemetry__graphic-note");
  panel.append(head, svg, chips, note);

  return { panel, headTitle, badge, svg, shadow, craft, phaseChip, altChip, attitudeChip, note };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function updateGraphic(graphic, data) {
  const panel = graphic.panel;
  const available = Boolean(data.available);
  panel.setAttribute("data-available", String(available));
  panel.setAttribute("data-state", data.state);
  panel.setAttribute("data-current", String(Boolean(data.current)));
  panel.setAttribute("data-animating", String(Boolean(data.animating)));
  graphic.headTitle.textContent = data.headTitle;
  graphic.badge.textContent =
    data.state === "fresh"
      ? "FRESH"
      : data.state === "stale"
        ? "FROZEN"
        : data.state === "offline"
          ? "OFFLINE"
          : "UNAVAILABLE";

  const altitude = available ? clamp(data.altitudeM ?? 0, 0, 1.2) : 0;
  const roll = available ? clamp(data.rollDeg ?? 0, -45, 45) : 0;
  const pitch = available ? clamp(data.pitchDeg ?? 0, -45, 45) : 0;
  const yaw = available ? data.yawDeg ?? 0 : 0;

  const x = 130 + roll * 0.55;
  const y = 92 + pitch * 0.55 - altitude * 14;
  const scale = available ? 1 - altitude * 0.055 : 0.86;
  graphic.craft.setAttribute(
    "transform",
    `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${yaw.toFixed(1)}) scale(${scale.toFixed(3)})`,
  );
  graphic.craft.setAttribute("opacity", available ? "1" : "0.3");
  graphic.shadow.setAttribute("rx", (available ? 50 - altitude * 10 : 44).toFixed(1));
  graphic.shadow.setAttribute("ry", (available ? 8.5 - altitude * 1.5 : 7).toFixed(1));
  graphic.shadow.setAttribute("opacity", (available ? 0.3 - altitude * 0.08 : 0.18).toFixed(2));

  if (available) {
    graphic.phaseChip.textContent = `Phase: ${data.phase ?? "unavailable"}`;
    graphic.altChip.textContent = `Altitude: ${data.altitudeM.toFixed(2)} m`;
    graphic.attitudeChip.textContent = `Roll ${data.rollDeg.toFixed(1)}° · Pitch ${data.pitchDeg.toFixed(1)}° · Yaw ${data.yawDeg.toFixed(0)}°`;
    graphic.note.textContent = data.note;
    graphic.svg.setAttribute(
      "aria-label",
      `Simulated quadcopter: ${data.phase ?? "unknown phase"}, altitude ${data.altitudeM.toFixed(2)} metres, roll ${data.rollDeg.toFixed(1)} degrees, pitch ${data.pitchDeg.toFixed(1)} degrees, yaw ${data.yawDeg.toFixed(1)} degrees. ${data.current ? "Current estimator reading." : "Reading frozen and not current."}`,
    );
  } else {
    graphic.phaseChip.textContent = "Phase: unavailable";
    graphic.altChip.textContent = "Altitude: unavailable";
    graphic.attitudeChip.textContent = "Attitude: unavailable";
    graphic.note.textContent = data.note;
    graphic.svg.setAttribute(
      "aria-label",
      "Simulated quadcopter graphic unavailable because no valid estimator readings are present.",
    );
  }
}

/**
 * Promise wrapper enforcing a finite local request deadline. The underlying
 * host.request cannot be aborted, but late resolution is ignored and the
 * deadline is cleared on abort/dispose.
 */
export function requestWithDeadline(
  host,
  {
    method = TELEMETRY_METHOD,
    params = {},
    timeoutMs = REQUEST_TIMEOUT_MS,
    signal,
    label = "Telemetry",
  } = {},
) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer;
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === "function") {
        signal.removeEventListener("abort", onAbort);
      }
    };
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
    };
    const onAbort = () => {
      const error = new Error("Telemetry request aborted");
      error.code = "ABORTED";
      finish(reject, error);
    };

    timer = setTimeout(() => {
      const labelLower = `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
      const error = new Error(
        `No ${labelLower} completion within ${timeoutMs} ms; request was not retried`,
      );
      error.code = "REQUEST_TIMEOUT";
      finish(reject, error);
    }, timeoutMs);

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      if (typeof signal.addEventListener === "function") {
        signal.addEventListener("abort", onAbort, { once: true });
      }
    }

    Promise.resolve()
      .then(() => host.request(method, params))
      .then(
        (value) => finish(resolve, value),
        (error) => finish(reject, error instanceof Error ? error : new Error(String(error))),
      );
  });
}

function fixtureModeRequested(context) {
  const props = context?.props?.widget?.props;
  return Boolean(
    props &&
      Object.prototype.hasOwnProperty.call(props, "fixture") &&
      props.fixture !== undefined &&
      props.fixture !== null,
  );
}

function buildCommonLayout(doc, rootTitleId, housePlan) {
  const heading = element(doc, "header");
  const eyebrow = element(doc, "div", "cc-telemetry__eyebrow", "CLAWCOPTER · NATIVE DASHBOARD WIDGET");
  const title = element(doc, "h3", "cc-telemetry__title", "Board telemetry & simulated flight");
  title.id = rootTitleId;
  heading.append(eyebrow, title);
  const banner = element(doc, "div", "cc-telemetry__banner");
  banner.setAttribute("role", "note");
  const provenance = element(doc, "div", "cc-telemetry__source-chips");
  provenance.setAttribute("role", "note");
  provenance.setAttribute("aria-label", "Telemetry provenance");
  const status = createStatus(doc);
  const connection = createConnection(doc, `${rootTitleId}-connection`);
  const hero = element(doc, "div", "cc-telemetry__hero");
  const graphic = createGraphic(doc);
  const groups = element(doc, "div", "cc-telemetry__groups");
  const board = createGroup(doc, `${rootTitleId}-board`, "cc-telemetry__group--board");
  const simulation = createGroup(doc, `${rootTitleId}-sim`, "cc-telemetry__group--sim");
  groups.append(board.group, simulation.group);
  hero.append(graphic.panel, groups);
  const instruments = createInstruments(doc);
  const camera = createCamera(doc, `${rootTitleId}-camera`);
  const liveCamera = element(doc, "details");
  liveCamera.append(element(doc, "summary", null, "Live camera · not connected"), camera.panel);
  const recordings = element(doc, "div", "cc-recordings");
  const media = element(doc, "div");
  const clear = element(doc, "button", "cc-house-button", "Clear local media");
  clear.setAttribute("type", "button");
  recordings.append(media, clear);
  let disposeVideo = mountRecorded(media);
  let disposePhotos = mountLocalPair(doc, media);
  function clearMedia() {
    disposePhotos();
    disposeVideo();
    disposeVideo = mountRecorded(media);
    disposePhotos = mountLocalPair(doc, media);
  }
  clear.addEventListener("click", clearMedia);
  function disposeRecorded() {
    clear.removeEventListener("click", clearMedia);
    disposePhotos();
    disposeVideo();
  }
  const note = element(doc, "p", "cc-telemetry__note");
  const meta = element(doc, "p", "cc-telemetry__meta");
  const footer = element(doc, "p", "cc-telemetry__footer");
  const root = element(doc, "section", "cc-telemetry");
  root.setAttribute("aria-labelledby", rootTitleId);
  const houseHost = element(doc, "div", "cc-house-host");
  let house;
  try {
    house = mountFlightPanel(houseHost, {
      evaluateSegment,
      attemptKitchenEntry,
      mountHouseScene,
      replayPreset: "mini",
      plan: housePlan,
    });
  } catch (error) {
    if (housePlan === undefined) throw error;
    houseHost.replaceChildren(element(doc, "p", null, "House plan unavailable. No fallback route was loaded."));
  }
  const inspection = createInspection(doc, `${rootTitleId}-inspection`, house);
  root.append(
    heading,
    banner,
    provenance,
    recordings,
    status.status,
    connection.panel,
    hero,
    instruments.panel,
    houseHost,
    inspection.panel,
    liveCamera,
    note,
    meta,
    footer,
  );
  return {
    root,
    banner,
    provenance,
    status,
    connection,
    graphic,
    board,
    simulation,
    instruments,
    disposeRecorded,
    inspection,
    note,
    meta,
    footer,
    house,
  };
}

function mountFixtureWidget(container, context, doc, layout, requestedFixture) {
  let disposed = false;
  const scenarioId =
    typeof requestedFixture === "string" && getFixtureScenario(requestedFixture)
      ? requestedFixture
      : defaultFixtureId();

  const controls = element(doc, "div", "cc-telemetry__controls");
  const control = element(doc, "label", "cc-telemetry__control", "Fixture scenario");
  const select = element(doc, "select", "cc-telemetry__select");
  select.setAttribute("aria-label", "Fixture scenario");
  for (const scenario of FIXTURE_SCENARIOS) {
    const option = doc.createElement("option");
    option.value = scenario.id;
    option.textContent = scenario.label;
    select.append(option);
  }
  select.value = scenarioId;
  control.append(select);
  controls.append(control);
  layout.root.insertBefore?.(controls, layout.banner);
  if (typeof layout.root.insertBefore !== "function") {
    // Minimal DOM stub fallback: prepend by rebuilding children order.
    layout.root.children.unshift(controls);
    controls.parent = layout.root;
  }
  layout.root.setAttribute("data-mode", "fixture");
  layout.root.setAttribute("data-fixture", "true");

  let fixtureId = scenarioId;
  let anchorNow = Date.now();
  let anchorClock = anchorNow;
  const fixtureNow = () => anchorNow + (Date.now() - anchorClock);

  const render = () => {
    if (disposed) return;
    const now = fixtureNow();
    const telemetry = getFixtureTelemetry(fixtureId, now);
    const view = buildFixtureView(telemetry, now);
    layout.banner.textContent = view.sourceBanner;
    updateStatus(layout.status, view);
    updateSourceProvenance(layout.provenance, { fixture: true, state: view.state });
    updateConnection(layout.connection, view.connection);
    fillGroup(layout.board, view.diagnostics);
    fillGroup(layout.simulation, view.simulation);
    const scenario = getFixtureScenario(fixtureId);
    const sample = telemetry.sample;
    updateGraphic(layout.graphic, {
      available: true,
      state: view.state,
      current: view.current,
      headTitle: "FIXTURE QUADCOPTER — LABELED SYNTHETIC",
      phase: scenario?.id === "fresh-hover" || scenario?.id === "stale-hover" || scenario?.id === "recovered-hover" ? "hover" : "ground",
      altitudeM: sample.altitudeM,
      rollDeg: sample.rollDeg,
      pitchDeg: sample.pitchDeg,
      yawDeg: sample.yawDeg,
      animating: view.current && (scenario?.id === "fresh-hover" || scenario?.id === "recovered-hover"),
      note: `${FIXTURE_SOURCE_LABEL}. Graphic reacts only to synthetic fixture values.`,
    });
    updateInstruments(layout.instruments, {
      available: true,
      fixture: true,
      state: view.state,
      current: view.current,
      phase:
        scenario?.id === "fresh-hover" ||
        scenario?.id === "stale-hover" ||
        scenario?.id === "recovered-hover"
          ? "hover"
          : "ground",
      altitudeM: sample.altitudeM,
      rollDeg: sample.rollDeg,
      pitchDeg: sample.pitchDeg,
      yawDeg: sample.yawDeg,
    });
    layout.note.textContent = `${view.scenarioLabel}. ${view.note}`;
    layout.meta.textContent = `Fixture sample age: ${view.ageLabel} · Sample timestamp: ${view.sampleTimestampLabel} · No live telemetry requested`;
    layout.footer.textContent = view.footer;
    updateInspection(layout.inspection, context);
    layout.root.setAttribute("data-state", view.state);
  };

  const rehearsalProp = inspectionPropsFrom(context).inspectionRehearsal;
  if (rehearsalProp) {
    const rehearsalControl = element(
      doc,
      "label",
      "cc-telemetry__inspection-control",
      "Inspection rehearsal — synthetic test data only",
    );
    const rehearsalSelect = element(doc, "select", "cc-telemetry__select");
    rehearsalSelect.setAttribute(
      "aria-label",
      "Inspection rehearsal stage — synthetic test data only",
    );
    for (const stage of INSPECTION_REHEARSAL_STAGES) {
      const option = doc.createElement("option");
      option.value = stage.id;
      option.textContent = `${stage.label} — synthetic rehearsal`;
      rehearsalSelect.append(option);
    }
    const requestedStage =
      typeof rehearsalProp === "string" &&
      INSPECTION_REHEARSAL_STAGES.some((stage) => stage.id === rehearsalProp)
        ? rehearsalProp
        : "complete";
    rehearsalSelect.value = requestedStage;
    rehearsalControl.append(rehearsalSelect);
    layout.inspection.controls.append(rehearsalControl);
    layout.inspection.rehearsalActive = true;
    layout.inspection.rehearsalRecord = buildSyntheticInspectionRecord(requestedStage);
    const onRehearsalChange = () => {
      if (disposed) return;
      layout.inspection.rehearsalRecord = buildSyntheticInspectionRecord(rehearsalSelect.value);
      render();
    };
    rehearsalSelect.addEventListener("change", onRehearsalChange);
    layout.inspection._rehearsalCleanup = () => rehearsalSelect.removeEventListener("change", onRehearsalChange);
  }

  const onSelect = () => {
    if (disposed) return;
    if (!getFixtureScenario(select.value)) return;
    fixtureId = select.value;
    anchorNow = Date.now();
    anchorClock = anchorNow;
    render();
  };
  select.addEventListener("change", onSelect);

  const signal = context?.signal;
  const timer = setInterval(render, LIVE_POLL_INTERVAL_MS);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearInterval(timer);
    select.removeEventListener("change", onSelect);
    layout.inspection._rehearsalCleanup?.();
    if (signal && typeof signal.removeEventListener === "function") {
      signal.removeEventListener("abort", dispose);
    }
    layout.disposeRecorded();
    layout.house?.dispose?.();
    layout.root.remove();
  };
  if (signal && typeof signal.addEventListener === "function") {
    if (signal.aborted) dispose();
    else signal.addEventListener("abort", dispose, { once: true });
  }

  render();
  return { update() {}, dispose };
}

function mountLiveWidget(container, context, doc, layout) {
  let currentContext = context;
  let disposed = false;
  let inFlight = false;
  let sequence = 0;
  let activeAbort = null;
  let inspectionInFlight = false;
  let inspectionSequence = 0;
  let inspectionAbort = null;
  let inspectionDelivery = layout.inspection.delivery;
  let inspectionDeliveryKey = JSON.stringify({ available: false, reason: "not-polled" });
  const model = createTelemetryModel({ freshnessTtlMs: LIVE_FRESHNESS_TTL_MS });
  layout.root.setAttribute("data-mode", "live");
  layout.root.setAttribute("data-fixture", "false");

  const deliveryKey = (delivery) =>
    JSON.stringify(
      delivery?.available
        ? {
            available: true,
            simulated: delivery.simulated === true,
            record: delivery.record,
            verification: delivery.verification,
          }
        : { available: false, reason: delivery?.reason ?? "unavailable" },
    );

  const setInspectionDelivery = (next) => {
    const key = deliveryKey(next);
    if (key === inspectionDeliveryKey) return false;
    inspectionDeliveryKey = key;
    inspectionDelivery = next;
    layout.inspection.delivery = next;
    layout.inspection.lastInput = null;
    return true;
  };

  const render = () => {
    if (disposed) return;
    const now = Date.now();
    const snapshot = model.snapshot(now);
    const view = buildLiveView(snapshot, now);
    layout.banner.textContent = view.banner;
    updateStatus(layout.status, view);
    updateSourceProvenance(layout.provenance, { fixture: false, state: view.state });
    updateConnection(layout.connection, view.connection);
    fillGroup(layout.board, view.board);
    fillGroup(layout.simulation, view.simulation);
    updateGraphic(layout.graphic, {
      available: view.graphic.available,
      state: view.graphic.state,
      current: view.graphic.current,
      headTitle: "SIMULATED CRAFT — ESTIMATOR DRIVEN",
      phase: view.graphic.phase,
      altitudeM: view.graphic.altitudeM,
      rollDeg: view.graphic.rollDeg,
      pitchDeg: view.graphic.pitchDeg,
      yawDeg: view.graphic.yawDeg,
      animating: view.graphic.animating,
      note:
        view.graphic.state === "fresh"
          ? "Graphic follows available estimator readings; it never drives motors."
          : "Graphic frozen. No estimator extrapolation or fixture substitution.",
    });
    updateInstruments(layout.instruments, {
      available: view.graphic.available,
      fixture: false,
      state: view.graphic.state,
      current: view.graphic.current,
      phase: view.graphic.phase,
      altitudeM: view.graphic.altitudeM,
      rollDeg: view.graphic.rollDeg,
      pitchDeg: view.graphic.pitchDeg,
      yawDeg: view.graphic.yawDeg,
    });
    const rejected = snapshot.rejectedKeys ?? [];
    layout.note.textContent =
      rejected.length > 0
        ? `Rejected malformed payloads: ${rejected.join(", ")}. Retained valid data was not replaced.`
        : snapshot.lastFailureReason && snapshot.state !== "fresh"
          ? `Last request issue: ${snapshot.lastFailureReason}`
          : "Live response fields: online, info, status, wifi, estimator, diagnostics. Each payload must be an object or null.";
    layout.meta.textContent = `Freshness window: ${LIVE_FRESHNESS_TTL_MS / 1000} s (fresh through the inclusive boundary) · Poll: ${LIVE_POLL_INTERVAL_MS / 1000} s · Request deadline: ${REQUEST_TIMEOUT_MS / 1000} s · Sample age: ${view.sampleAgeLabel}`;
    layout.footer.textContent = view.footer;
    updateInspection(layout.inspection, currentContext);
    layout.root.setAttribute("data-state", view.state);
  };

  const cancelInFlight = () => {
    sequence += 1;
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
    inFlight = false;
  };

  const cancelInspectionInFlight = () => {
    inspectionSequence += 1;
    if (inspectionAbort) {
      inspectionAbort.abort();
      inspectionAbort = null;
    }
    inspectionInFlight = false;
  };

  const connectionUsable = () => {
    const connection = currentContext?.host?.connection;
    if (!connection) return true;
    return connection.connected !== false && connection.canRead !== false;
  };

  const poll = () => {
    if (disposed || doc.hidden) return;
    const host = currentContext?.host;
    if (!host || typeof host.request !== "function") {
      model.markFailure("Host request API is unavailable", Date.now());
      render();
      return;
    }
    if (!connectionUsable()) {
      if (inFlight) cancelInFlight();
      if (inspectionInFlight) cancelInspectionInFlight();
      model.markFailure("Gateway connection is offline or lacks read access", Date.now());
      render();
      return;
    }
    if (inFlight) return;

    inFlight = true;
    const seq = ++sequence;
    const abort = typeof AbortController === "function" ? new AbortController() : null;
    activeAbort = abort;
    const request = requestWithDeadline(host, {
      timeoutMs: REQUEST_TIMEOUT_MS,
      signal: abort?.signal,
    });

    request.then(
      (response) => {
        if (disposed || seq !== sequence) return;
        model.applyResponse(response, Date.now());
        render();
      },
      (error) => {
        if (disposed || seq !== sequence) return;
        const code = error?.code;
        const reason =
          code === "REQUEST_TIMEOUT"
            ? "REQUEST_TIMEOUT: no completion by the 3000 ms deadline; request not retried"
            : code === "ABORTED"
              ? "Telemetry request cancelled"
              : `Telemetry request failed: ${error?.message ?? "unknown error"}`;
        model.markFailure(reason, Date.now());
        render();
      },
    ).finally(() => {
      if (seq === sequence) {
        inFlight = false;
        activeAbort = null;
      }
    });
  };

  const pollInspection = () => {
    if (disposed || doc.hidden) return;
    const host = currentContext?.host;
    if (!host || typeof host.request !== "function") {
      if (setInspectionDelivery({ available: false, reason: "host-unavailable" })) render();
      return;
    }
    if (!connectionUsable()) {
      if (inspectionInFlight) cancelInspectionInFlight();
      if (setInspectionDelivery({ available: false, reason: "connection-unavailable" })) render();
      return;
    }
    if (inspectionInFlight) return;

    inspectionInFlight = true;
    const seq = ++inspectionSequence;
    const abort = typeof AbortController === "function" ? new AbortController() : null;
    inspectionAbort = abort;
    const request = requestWithDeadline(host, {
      method: INSPECTION_METHOD,
      params: {},
      timeoutMs: REQUEST_TIMEOUT_MS,
      signal: abort?.signal,
      label: "Inspection",
    });

    request
      .then(
        (response) => {
          if (disposed || seq !== inspectionSequence) return;
          const parsed = parseInspectionDelivery(response);
          if (setInspectionDelivery(parsed)) render();
        },
        (error) => {
          if (disposed || seq !== inspectionSequence) return;
          const code = error?.code;
          const reason =
            code === "REQUEST_TIMEOUT"
              ? "timeout"
              : code === "ABORTED"
                ? "aborted"
                : "request-failed";
          if (setInspectionDelivery({ available: false, reason })) render();
        },
      )
      .finally(() => {
        if (seq === inspectionSequence) {
          inspectionInFlight = false;
          inspectionAbort = null;
        }
      });
  };

  const refresh = element(doc, "button", "cc-house-button cc-inspection-refresh", "Refresh inspection");
  refresh.setAttribute("type", "button");
  refresh.addEventListener("click", pollInspection);
  layout.inspection.panel.append(refresh);
  const pollTimer = setInterval(poll, LIVE_POLL_INTERVAL_MS);
  // Revalidate a displayed report, but don't repeatedly request an absent one.
  const inspectionTimer = setInterval(() => {
    if (inspectionDelivery?.available) pollInspection();
  }, INSPECTION_POLL_INTERVAL_MS);
  const tickTimer = setInterval(() => { if (!doc.hidden) render(); }, TICK_INTERVAL_MS);
  const onVisible = () => {
    if (doc.hidden || disposed) return;
    render();
    poll();
    pollInspection();
  };
  doc.addEventListener?.("visibilitychange", onVisible);
  let connected = connectionUsable();
  const unsubscribe = currentContext?.host?.subscribe?.(() => {
    if (disposed) return;
    const wasConnected = connected;
    connected = connectionUsable();
    if (!connected) {
      if (inFlight) cancelInFlight();
      if (inspectionInFlight) cancelInspectionInFlight();
      if (setInspectionDelivery({ available: false, reason: "connection-unavailable" })) render();
      // Reconnect alone never refreshes retained data: link stays offline
      // until a new valid telemetry response arrives.
      model.markFailure("Gateway connection is offline or lacks read access", Date.now());
      render();
      return;
    }
    poll();
    if (!wasConnected) pollInspection();
    render();
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearInterval(pollTimer);
    clearInterval(inspectionTimer);
    refresh.removeEventListener("click", pollInspection);
    doc.removeEventListener?.("visibilitychange", onVisible);
    clearInterval(tickTimer);
    cancelInFlight();
    cancelInspectionInFlight();
    if (typeof unsubscribe === "function") unsubscribe();
    layout.disposeRecorded();
    layout.house?.dispose?.();
    const signal = currentContext?.signal;
    if (signal && typeof signal.removeEventListener === "function") {
      signal.removeEventListener("abort", dispose);
    }
    layout.root.remove();
  };

  const signal = currentContext?.signal;
  if (signal && typeof signal.addEventListener === "function") {
    if (signal.aborted) dispose();
    else signal.addEventListener("abort", dispose, { once: true });
  }

  render();
  if (!disposed) {
    poll();
    pollInspection();
  }
  return {
    update(next) {
      if (disposed) return;
      layout.inspection.lastInput = null;
      currentContext = next;
      render();
    },
    dispose,
  };
}

export function mountWidget(container, initialContext) {
  const doc =
    container.ownerDocument ??
    initialContext?.host?.document ??
    globalThis.document;
  if (!doc) {
    throw new Error("ClawCopter widget requires a document to render");
  }

  const style = doc.createElement("style");
  style.setAttribute(STYLE_ATTRIBUTE, "");
  style.textContent = WIDGET_CSS;

  const rootTitleId = `cc-telemetry-title-${Math.random().toString(36).slice(2, 10)}`;
  const layout = buildCommonLayout(
    doc,
    rootTitleId,
    initialContext?.props?.widget?.props?.housePlan,
  );
  container.append(style, layout.root);

  if (fixtureModeRequested(initialContext)) {
    return mountFixtureWidget(
      container,
      initialContext,
      doc,
      layout,
      initialContext?.props?.widget?.props?.fixture,
    );
  }
  return mountLiveWidget(container, initialContext, doc, layout);
}

export default {
  id: PLUGIN_ID,
  activate(host) {
    const unregister = host.ui.registerWidget({
      id: WIDGET_ID,
      label: "ClawCopter telemetry",
      mount(container, context) {
        return mountWidget(container, context);
      },
    });
    return () => {
      if (typeof unregister === "function") unregister();
    };
  },
};
