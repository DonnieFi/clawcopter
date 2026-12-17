'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const pluginRoot = path.resolve(__dirname, '..');
const manifest = require('../openclaw.plugin.json');
const pkg = require('../package.json');
const pluginModule = require('../index.cjs');

test('installable manifest declares one bridge tool, widget capability and generated Control UI entry', () => {
  assert.equal(manifest.id, 'clawcopter');
  assert.deepEqual(manifest.contracts.tools, ['clawcopter']);
  assert.deepEqual(manifest.uiCapabilities, ['widget']);
  assert.equal(manifest.configSchema.required[0], 'deviceId');
  assert.equal(manifest.configSchema.additionalProperties, false);
  assert.equal(manifest.configSchema.properties.inspectionDeliveryDir.type, 'string');
  assert.equal(manifest.configSchema.properties.inspectionDeliveryDir.minLength, 1);

  const entry = manifest.controlUi.entry;
  assert.match(entry, /^dist\/control-ui\/[a-f0-9]{64}\/index\.js$/);
  assert.equal(fs.existsSync(path.join(pluginRoot, entry)), true);
  assert.equal(entry.includes('..'), false);
});

test('package metadata points to one backend entry and one browser source', () => {
  assert.equal(pkg.type, 'module');
  assert.deepEqual(pkg.openclaw.extensions, ['./index.cjs']);
  assert.equal(pkg.openclaw.controlUi, './browser/index.mjs');
  assert.equal(fs.existsSync(path.join(pluginRoot, 'index.cjs')), true);
  assert.equal(fs.existsSync(path.join(pluginRoot, pkg.openclaw.controlUi)), true);
  assert.equal(fs.existsSync(path.join(pluginRoot, 'browser/telemetry.mjs')), true);
  assert.equal(fs.existsSync(path.join(pluginRoot, 'browser/live.mjs')), true);
});

test('backend registers matching widget descriptor, telemetry endpoint, tool and poller service', () => {
  const tools = [];
  const methods = [];
  const descriptors = [];
  const services = [];
  pluginModule.createPlugin().register({
    registrationMode: 'discovery',
    pluginConfig: { deviceId: 'clawcopter-01' },
    runtime: { nodes: { invoke: async () => ({ ok: true }) } },
    registerTool(tool) {
      tools.push(tool);
    },
    registerGatewayMethod(name, handler, options) {
      methods.push({ name, handler, options });
    },
    session: {
      controls: {
        registerControlUiDescriptor(descriptor) {
          descriptors.push(descriptor);
        },
      },
    },
    registerService(service) {
      services.push(service);
    },
  });

  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, 'clawcopter');
  assert.equal(methods.length, 2);
  assert.equal(methods[0].name, 'clawcopter.telemetry');
  assert.deepEqual(methods[0].options, { scope: 'operator.read', profileAccess: 'required' });
  assert.equal(methods[1].name, 'clawcopter.inspection');
  assert.deepEqual(methods[1].options, { scope: 'operator.read', profileAccess: 'required' });
  assert.equal(descriptors.length, 1);
  assert.deepEqual(descriptors[0], {
    surface: 'widget',
    id: 'clawcopter-telemetry',
    label: 'ClawCopter telemetry',
    requiredScopes: ['operator.read'],
  });
  assert.equal(services.length, 1);
  assert.equal(services[0].id, 'clawcopter-telemetry-poller');
});

test('generated browser bundle activates the matching dashboard widget and live endpoint', async () => {
  const entry = path.join(pluginRoot, manifest.controlUi.entry);
  const source = fs.readFileSync(entry, 'utf8');
  assert.match(source, /clawcopter\.telemetry/);
  assert.match(source, /clawcopter-telemetry/);

  const browserModule = await import(pathToFileURL(entry).href);
  const browserPlugin = browserModule.default;
  assert.equal(browserPlugin.id, 'clawcopter');
  assert.equal(typeof browserPlugin.activate, 'function');

  let widget;
  let unregistered = false;
  const unregister = browserPlugin.activate({
    ui: {
      registerWidget(registration) {
        widget = registration;
        return () => {
          unregistered = true;
        };
      },
    },
  });
  assert.equal(widget.id, 'clawcopter-telemetry');
  assert.equal(widget.label, 'ClawCopter telemetry');
  assert.equal(typeof widget.mount, 'function');
  assert.equal(typeof unregister, 'function');
  unregister();
  assert.equal(unregistered, true);
});
