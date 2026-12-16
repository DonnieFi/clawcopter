# ClawCopter bridge plugin

Read-only OpenClaw bridge for an explicitly configured paired ClawCopter node.
The default export uses the supported `api.runtime.nodes.invoke(...)` plugin
runtime API. No live transport is configured by this scaffold, no commands are
queued, and no motion or motor commands are exposed.

## Files

- `openclaw.plugin.json` — manifest; requires `deviceId` config and declares the `clawcopter` tool.
- `index.cjs` — default plugin export, `createPlugin()`, and the single `clawcopter` tool.
- `src/allowlist.cjs` — firmware read-command allowlist.
- `src/bridge.cjs` — single-attempt bridge over an injected transport.
- `src/runtime-transport.cjs` — real read-only transport over `api.runtime.nodes.invoke`.
- `src/telemetry.cjs` — `clawcopter.telemetry` gateway method, per-command isolation, redaction.
- `browser/` — native Control UI dashboard widget source copied from `widget/src/` (read-only source).
- `dist/control-ui/<hash>/index.js` — generated immutable browser bundle.
- `tests/package.test.cjs` — manifest, package, descriptor/widget id and endpoint wiring checks.
- `PACKAGING.md` — offline package layout, verification evidence and gaps.
- `tests/` — offline `node:test` tests with mock transports/runtimes.
- `DASHBOARD.md` — dashboard-facing result/error contract.

## Firmware command allowlist

Only read-only commands registered in `firmware/main/openclaw_adapter.c` are allowed:

| Action | Firmware command |
| --- | --- |
| `info` | `device.info` |
| `status` | `device.status` |
| `wifi` | `wifi.status` |
| `diagnostics` | `clawcopter.diagnostics` |
| `estimator` | `clawcopter.estimator` |

All other commands, including motion, arming, motor, calibration, and update
commands, are rejected before the transport is called. Allowlisted commands
accept only `{}` parameters, matching the firmware adapter.

## Configuration and node selection

`pluginConfig.deviceId` is required and must be a non-empty string. The bridge
uses that exact id for every invocation. It never calls `nodes.list`, never
picks another connected node, and never falls back to a default device.

## Read-only node invocation

The default registration builds a transport over:

```js
api.runtime.nodes.invoke({
  nodeId,          // explicit pluginConfig.deviceId
  command,         // allowlisted firmware command
  params: {},      // firmware accepts only {}
  timeoutMs,       // bounded, default 5000ms
  signal,          // aborts with the tool call or timeout
});
```

It does not request elevated operator scopes and does not bypass Gateway
pairing, command allowlists, or plugin node-invoke policies. A response must be
a decoded object payload (`payload` or `payloadJSON`) with a matching command.
Requests are attempted once; errors and timeouts are returned, never queued or
retried.

An injected transport can still be used for tests or future adapter work:

```js
const plugin = createPlugin({
  deviceId: 'drone-1',
  transport: {
    async call({ deviceId, command, params, signal }) {
      // Return the parsed firmware payload, or throw when offline.
    },
  },
});
```

## Gateway method

Registration adds `clawcopter.telemetry` with `scope: "operator.read"` and
`profileAccess: "required"`. It accepts only empty params, targets only the
configured `deviceId`, verifies response node identity, returns raw command
objects (or `null`) for `info`, `status`, `wifi`, `estimator`, and `diagnostics`
plus `online` and per-field `freshness`, and redacts sensitive fields.

Live telemetry follows `docs/contract/telemetry-v1.md` sections 3 and 5:
- per-command request deadline **3000ms**, no retry/queue;
- **fresh** while link-ready and age `<= 2000ms` inclusive, **stale** at
  `2001ms+`, on link loss, and on reconnect until a new valid completion;
- background polling every **1000ms** with non-overlapping cycles via the
  `clawcopter-telemetry-poller` service; concurrent `pollOnce` shares one cycle;
- last valid snapshot is retained per command; malformed/error results do not
  replace it, and a diagnostics uptime regression resets history with
  `rebootDetected: true`;
- missing custom commands do not hide standard diagnostics.

See `DASHBOARD.md`. Fixture modules under `widget/` and `docs/contract/` are
kept separate and were not changed.

## Tests

```bash
cd plugin
node --test tests/*.test.cjs
```

Tests are offline and need no dependencies, Gateway, hardware, or network.

## API verification

- Docs first: <https://docs.openclaw.ai/plugins/sdk-runtime/gateway-and-nodes>
  and <https://docs.openclaw.ai/plugins/sdk-overview/tools-and-commands>.
- Then installed OpenClaw `2026.12.15-beta.1` source:
  `src/plugins/runtime/types.ts` and `src/gateway/server-plugins.ts`.
- See `DASHBOARD.md` for the full verified interface and error contract.
