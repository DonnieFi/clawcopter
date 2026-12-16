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

  const expectedEntry = read(path.join(widgetSrc, 'control-ui.js'))
    .replace('from "./telemetry.js";', 'from "./telemetry.mjs";')
    .replace('from "./live.js";', 'from "./live.mjs";');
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
});
