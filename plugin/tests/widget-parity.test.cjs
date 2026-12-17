'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pluginRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(pluginRoot, '..');
const widgetSrc = path.join(repoRoot, 'widget', 'src');
const browser = path.join(pluginRoot, 'browser');

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

test('plugin/browser modules are in exact parity with widget/src sources', () => {
  assert.equal(
    read(path.join(browser, 'telemetry.mjs')),
    read(path.join(widgetSrc, 'telemetry.js')),
    'telemetry.mjs must match widget/src/telemetry.js',
  );
  assert.equal(
    read(path.join(browser, 'live.mjs')),
    read(path.join(widgetSrc, 'live.js')),
    'live.mjs must match widget/src/live.js',
  );

  assert.equal(
    read(path.join(browser, 'inspection.mjs')),
    read(path.join(widgetSrc, 'inspection.js')),
    'inspection.mjs must match widget/src/inspection.js',
  );
  assert.equal(
    read(path.join(browser, 'inspection-fixtures.mjs')),
    read(path.join(widgetSrc, 'inspection-fixtures.js')),
    'inspection-fixtures.mjs must match widget/src/inspection-fixtures.js',
  );
  for (const name of ['dimensions', 'geometry', 'policy', 'replay', 'renderer', 'panel']) {
    assert.equal(
      read(path.join(browser, 'house', `${name}.mjs`)),
      read(path.join(widgetSrc, 'house', `${name}.js`)).replaceAll('.js"', '.mjs"'),
      `${name}.mjs must match widget/src/house/${name}.js with .mjs imports`,
    );
  }

  const expectedEntry = read(path.join(widgetSrc, 'control-ui.js'))
    .replace('from "./telemetry.js";', 'from "./telemetry.mjs";')
    .replace('from "./live.js";', 'from "./live.mjs";')
    .replace('from "./inspection.js";', 'from "./inspection.mjs";')
    .replace('from "./inspection-fixtures.js";', 'from "./inspection-fixtures.mjs";')
    .replace('from "./house/panel.js";', 'from "./house/panel.mjs";')
    .replace('from "./house/policy.js";', 'from "./house/policy.mjs";')
    .replace('from "./house/renderer.js";', 'from "./house/renderer.mjs";');
  assert.equal(
    read(path.join(browser, 'index.mjs')),
    expectedEntry,
    'index.mjs must match widget/src/control-ui.js with .mjs import extensions only',
  );
});

test('browser parity includes final malformed-payload warning and v1 validation', () => {
  const entry = read(path.join(browser, 'index.mjs'));
  const live = read(path.join(browser, 'live.mjs'));
  assert.match(entry, /Rejected malformed payloads/);
  assert.match(live, /lastRejectedKeys/);
  assert.match(live, /rejectedKeys/);
  assert.match(live, /payload\.battery\.level !== null/);
  assert.match(live, /payload\.thermal\.state !== "nominal"/);
});

test('manifest entry names the current immutable bundle containing the synced widget', () => {
  const manifest = JSON.parse(read(path.join(pluginRoot, 'openclaw.plugin.json')));
  const entry = manifest.controlUi.entry;
  assert.match(entry, /^dist\/control-ui\/[a-f0-9]{64}\/index\.js$/);
  const bundle = read(path.join(pluginRoot, entry));
  assert.match(bundle, /clawcopter\.telemetry/);
  assert.match(bundle, /Rejected malformed payloads/);
  assert.match(bundle, /rejectedKeys/);
  assert.match(bundle, /FLIGHT INSTRUMENTS/);
  assert.match(bundle, /CAMERA VIEWPORT/);
  assert.match(bundle, /NO FEED/);
  assert.match(bundle, /sampleAdvancedAt/);
  assert.match(bundle, /simulationInvalidated/);
  assert.match(bundle, /HOST ROUTE POLICY/);
  assert.match(bundle, /OPENSHELL FILESYSTEM POLICY/);
  assert.match(bundle, /INSPECTION RECORD/);
  assert.match(bundle, /SYNTHETIC FIXTURE/);
});

test('dist/control-ui contains only the manifest-referenced immutable generation', () => {
  const manifest = JSON.parse(read(path.join(pluginRoot, 'openclaw.plugin.json')));
  const referenced = manifest.controlUi.entry.split('/')[2];
  const generations = fs
    .readdirSync(path.join(pluginRoot, 'dist', 'control-ui'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  assert.deepEqual(generations, [referenced]);
  const files = fs.readdirSync(path.join(pluginRoot, 'dist', 'control-ui', referenced));
  assert.deepEqual(files, ['index.js']);
});

test('packaged widget and source use the same plugin configuration', () => {
  assert.deepEqual(
    JSON.parse(read(path.join(pluginRoot, 'dist/openclaw.plugin.json'))),
    JSON.parse(read(path.join(pluginRoot, 'openclaw.plugin.json'))),
  );
});
