'use strict';

const { ACTION_TO_COMMAND, FIRMWARE_COMMAND_ALLOWLIST, commandForAction } = require('./src/allowlist.cjs');
const { createBridge } = require('./src/bridge.cjs');
const { DEFAULT_TIMEOUT_MS, createNodeRuntimeTransport } = require('./src/runtime-transport.cjs');
const { createTelemetryHandler } = require('./src/telemetry.cjs');
const { createTelemetryPoller, createTelemetryStore } = require('./src/live-telemetry.cjs');

function textResult(value) {
  const isError = Boolean(value && value.ok === false);
  return {
    isError,
    details: value,
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  };
}

function createPlugin({ transport = null, deviceId = '', timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return {
    id: 'clawcopter',
    name: 'ClawCopter Bridge',
    description: 'Read-only bridge to a paired ClawCopter node. Firmware motion commands are not exposed.',
    register(api) {
      const configuredValue = api && api.pluginConfig ? api.pluginConfig.deviceId : undefined;
      const configured = typeof configuredValue === 'string' ? configuredValue : deviceId;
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
