'use strict';

const { ACTION_TO_COMMAND, FIRMWARE_COMMAND_ALLOWLIST, commandForAction } = require('./src/allowlist.cjs');
const { createBridge } = require('./src/bridge.cjs');
const { DEFAULT_TIMEOUT_MS, createNodeRuntimeTransport } = require('./src/runtime-transport.cjs');
const { createTelemetryHandler } = require('./src/telemetry.cjs');
const { createTelemetryPoller, createTelemetryStore } = require('./src/live-telemetry.cjs');
const { createInspectionDeliveryHandler } = require('./src/inspection-delivery.cjs');

function textResult(value) {
  const isError = Boolean(value && value.ok === false);
  return {
    isError,
    details: value,
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  };
}

function resolveAdapter(config, options) {
  const configured = config && config.adapter !== undefined ? config.adapter : options.adapter;
  if (configured === undefined || configured === null || configured === 'javascript') return 'javascript';
  if (configured === 'typescript') return 'typescript';
  throw new Error(
    `unsupported clawcopter.adapter: ${String(configured)}; expected "javascript" (default) or "typescript"`,
  );
}

function createPlugin({
  transport = null,
  deviceId = '',
  timeoutMs = DEFAULT_TIMEOUT_MS,
  adapter = undefined,
  workerPath = undefined,
  workerTimeoutMs = undefined,
  now = undefined,
} = {}) {
  return {
    id: 'clawcopter',
    name: 'ClawCopter Bridge',
    description: 'Read-only bridge to a paired ClawCopter node. Firmware motion commands are not exposed.',
    register(api) {
      const pluginConfig = api && api.pluginConfig ? api.pluginConfig : {};
      const selectedAdapter = resolveAdapter(pluginConfig, { adapter });
      if (selectedAdapter === 'typescript') {
        if (transport) {
          throw new Error('clawcopter.adapter "typescript" uses api.runtime.nodes.invoke and does not accept an injected transport');
        }
        // Built from adapter/src/*.cts by `npm run build:adapter`; the default
        // JavaScript path never loads or requires this entrypoint.
        const { registerTypeScriptAdapter } = require('./dist/adapter/index.cjs');
        return registerTypeScriptAdapter(api, {
          deviceId,
          timeoutMs,
          workerPath: pluginConfig.workerPath !== undefined ? pluginConfig.workerPath : workerPath,
          workerTimeoutMs:
            pluginConfig.workerTimeoutMs !== undefined ? pluginConfig.workerTimeoutMs : workerTimeoutMs,
          now,
        });
      }
      const configuredValue = pluginConfig.deviceId;
      const configured = typeof configuredValue === 'string' ? configuredValue : deviceId;
      const deliveryNow =
        typeof now === 'function'
          ? now
          : typeof now === 'number' && Number.isFinite(now)
            ? () => now
            : () => Date.now();
      const runtimeTransport = transport || createNodeRuntimeTransport({
        runtime: api && api.runtime,
        timeoutMs,
      });
      const bridge = createBridge({ transport: runtimeTransport, deviceId: configured });
      const widgetDescriptor = {
        surface: 'widget',
        id: 'clawcopter-telemetry',
        label: 'ClawCopter telemetry',
        requiredScopes: ['operator.read'],
      };
      if (api.session && api.session.controls && typeof api.session.controls.registerControlUiDescriptor === 'function') {
        api.session.controls.registerControlUiDescriptor(widgetDescriptor);
      } else if (typeof api.registerControlUiDescriptor === 'function') {
        api.registerControlUiDescriptor(widgetDescriptor);
      }
      if (typeof api.registerGatewayMethod === 'function') {
        const telemetryStore = createTelemetryStore();
        const telemetryPoller = createTelemetryPoller({ bridge, store: telemetryStore });
        api.registerGatewayMethod(
          'clawcopter.telemetry',
          createTelemetryHandler({
            bridge,
            getDeviceId: () => configured,
            store: telemetryStore,
            poller: telemetryPoller,
          }),
          { scope: 'operator.read', profileAccess: 'required' },
        );
        api.registerGatewayMethod(
          'clawcopter.inspection',
          createInspectionDeliveryHandler({
            getDeliveryDir: () => pluginConfig.inspectionDeliveryDir,
            now: deliveryNow,
          }),
          { scope: 'operator.read', profileAccess: 'required' },
        );
        if (typeof api.registerService === 'function') {
          api.registerService({
            id: 'clawcopter-telemetry-poller',
            start() {
              telemetryPoller.start();
            },
            stop() {
              telemetryPoller.stop();
            },
          });
        }
      }
      api.registerTool(
        {
          name: 'clawcopter',
          label: 'ClawCopter Bridge',
          description:
            'Read-only telemetry from the explicitly configured ClawCopter node. Actions map to allowlisted firmware ' +
            'read commands: info=device.info, status=device.status, wifi=wifi.status, ' +
            'diagnostics=clawcopter.diagnostics, estimator=clawcopter.estimator. Motion, arming, and motor ' +
            'controls are not available. Commands are attempted once with a bounded timeout and are never queued.',
          parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
              action: {
                type: 'string',
                enum: Object.keys(ACTION_TO_COMMAND),
                description: 'Read-only firmware command to request.',
              },
            },
            required: ['action'],
          },
          execute: async (_toolCallId, params, signal) => {
            const action = params && params.action;
            const command = commandForAction(action);
            if (!command) {
              return textResult({
                ok: false,
                error: {
                  code: 'UNSUPPORTED_ACTION',
                  message: `action is not exposed by the read-only bridge: ${String(action)}`,
                },
              });
            }
            return textResult(await bridge.executeCommand(command, {}, { signal }));
          },
        },
        { name: 'clawcopter' },
      );
    },
  };
}

const plugin = createPlugin();

module.exports = {
  ...plugin,
  createPlugin,
  ACTION_TO_COMMAND,
  FIRMWARE_COMMAND_ALLOWLIST,
  DEFAULT_TIMEOUT_MS,
};
