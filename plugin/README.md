# ClawCopter bridge plugin

Read-only OpenClaw bridge for an explicitly configured paired ClawCopter node.
The default export uses the supported `api.runtime.nodes.invoke(...)` plugin
runtime API. No live transport is configured by this scaffold, no commands are
queued, and no motion or motor commands are exposed.

## Files

- `openclaw.plugin.json` — manifest; requires `deviceId` config, optional opt-in `adapter`/`workerPath`/`workerTimeoutMs` and optional `inspectionDeliveryDir`, and declares the `clawcopter` tool.
- `index.cjs` — default plugin export, `createPlugin()`, and the single `clawcopter` tool. The existing JavaScript bridge is the default and remains selectable.
- `adapter/src/*.cts` — strict TypeScript source for the opt-in host adapter (loaded only when `pluginConfig.adapter === "typescript"`).
- `dist/adapter/*.cjs` — generated JS adapter entrypoint built by `npm run build:adapter`.
- `tsconfig.json` — strict TypeScript check/build config for `adapter/src`.
- `src/allowlist.cjs` — firmware read-command allowlist.
- `src/bridge.cjs` — single-attempt bridge over an injected transport; validates payloads and suppresses reused request ids.
- `src/runtime-transport.cjs` — real read-only transport over `api.runtime.nodes.invoke`; parses `payloadJSON`, enforces the 3000ms deadline.
- `src/validation.cjs` — telemetry v1 payload/schema validation.
- `src/invoke-correlator.cjs` — `params.id` correlation, duplicate/late result suppression for raw `node.invoke.result` envelopes.
- `src/live-telemetry.cjs` — retained snapshots, freshness/reboot rules, non-overlapping 1000ms poller.
- `src/telemetry.cjs` — `clawcopter.telemetry` gateway method, per-command isolation, redaction.
- `src/inspection-delivery.cjs` — shared read-only `clawcopter.inspection` host delivery validator for the fixed widget record and separate verification envelope (used by both the default JavaScript path and the opt-in TypeScript adapter).
- `browser/` — native Control UI dashboard widget source copied from `widget/src/` (read-only source), including `inspection.mjs` and `inspection-fixtures.mjs`.
- `dist/control-ui/<hash>/index.js` — generated immutable browser bundle.
- `tests/package.test.cjs` — manifest, package, descriptor/widget id and endpoint wiring checks.
- `PACKAGING.md` — offline package layout, verification evidence and gaps.
- `INSPECTION.md` — native inspection consumer contract, trust/provenance rules and additive field mapping.
- `DEMO.md` — 90-second recording procedure, synthetic rehearsal, offline/reconnect regression and mounting checklist.
- `tests/` — offline `node:test` tests with mock transports/runtimes, including `adapter.test.cjs` for the opt-in adapter and worker failure paths.
- `DASHBOARD.md` — dashboard-facing result/error contract.


## Opt-in TypeScript adapter and Rust telemetry worker

The default plugin path is unchanged: omit `adapter` (or set `adapter: "javascript"`) to use the existing JavaScript bridge, which never loads the built adapter or spawns a worker.

Set `pluginConfig.adapter: "typescript"` to opt in to the thin TypeScript adapter. It preserves explicit node binding (`pluginConfig.deviceId` only), the read-only firmware command allowlist, the widget descriptor, the `operator.read` + `profileAccess: "required"` Gateway method, and the 3000ms read-only `api.runtime.nodes.invoke(...)` transport with one attempt per request and no fallback node selection. Telemetry validation and retained state transitions run in the local Rust `telemetry-worker` binary; Node identity, permissions and Gateway transport stay in the adapter, while Rust only exchanges versioned NDJSON telemetry frames over local stdio.

```js
pluginConfig: {
  deviceId: 'clawcopter-01',
  adapter: 'typescript',
  workerPath: '/absolute/path/to/telemetry-worker',
  workerTimeoutMs: 1000, // optional finite local stdio deadline, default 1000ms
}
```

Worker boundaries and failure behavior:

- The adapter spawns only the explicitly configured `workerPath` without a shell and with an empty environment (`env: {}`), so no host credentials or tokens are inherited. The worker has no network access, node selection, firmware command path or credentials; no node id or secret is sent in worker IPC.
- The worker handles one request at a time; the adapter does not queue or retry requests. A concurrent call is rejected as `WORKER_BUSY`.
- Worker absence (`WORKER_UNAVAILABLE`) fails before any node invoke. A worker crash (`WORKER_CRASHED`), timeout (`WORKER_TIMEOUT`), version mismatch (`WORKER_VERSION_MISMATCH`), or malformed/protocol error (`WORKER_PROTOCOL_ERROR`) fails visibly and never retries or duplicates the node invoke. On timeout the adapter kills the worker and discards late bytes; a restarted worker starts with an empty store, so telemetry freshness becomes `unknown` rather than replaying stale data.
- Rollback is configuration-only: remove `adapter: "typescript"` (or set `adapter: "javascript"`) and the original JavaScript bridge is used again. No device state, NVS, credentials or Gateway configuration are touched.

Build, typecheck and test from `plugin/`:

```bash
npm install --no-package-lock --ignore-scripts
npm run typecheck                    # strict TypeScript check
npm run build:adapter                # rebuild dist/adapter/*.cjs
node --test tests/*.test.cjs
```

`tests/adapter.test.cjs` covers explicit binding, read-only permissions, Gateway transport, worker absence, crash, timeout, version mismatch, rollback and the real Rust worker when a built binary is available (`CLAWCOPTER_TELEMETRY_WORKER` or `mission/target/{debug,release}/telemetry-worker`).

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
  timeoutMs,       // bounded, default 3000ms
  signal,          // aborts with the tool call or timeout
});
```

It does not request elevated operator scopes and does not bypass Gateway
pairing, command allowlists, or plugin node-invoke policies. A response must be
a decoded object payload (`payload` or `payloadJSON`) with a matching command.
Requests are attempted once; errors and timeouts are returned, never queued or
retried. `payloadJSON` is parsed and validated against the v1 schema before any
payload is returned or retained.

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

Every payload passes `src/validation.cjs` (schema discriminator, constants,
field types/ranges, counters, and finite numbers); malformed payloads return
`MALFORMED_PAYLOAD`, other schema strings return `UNSUPPORTED_SCHEMA`, a
timed-out request returns `REQUEST_TIMEOUT`, and an unavailable link returns
`OFFLINE` without queueing. Late completions are ignored and duplicate/late
request completions return `DUPLICATE_RESULT`.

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

## Trusted inspection delivery

Registration also adds read-only `clawcopter.inspection` with
`{ scope: "operator.read", profileAccess: "required" }`. It accepts only `{}`
and never invokes a node. When the optional absolute
`pluginConfig.inspectionDeliveryDir` is omitted or blank it returns
`{ ok: true, schema: "clawcopter.inspection-delivery.v1", available: false,
reason: "not-configured" }`. When configured it reads only fixed
`inspection-widget.json` and `inspection-verification.json` files, rejects
symlinks/path escapes/oversize/missing/unreadable files and validates
freshness, record/envelope consistency and the canonical ordered-observation
digest before returning `simulated`, `record` and `verification`. Fixture
evidence stays simulated and is never labelled host verified; genuine captured
OpenShell standalone envelopes remain compatible. See `INSPECTION.md` for the
response shape, checks and stable error codes, and
`tests/inspection-delivery.test.cjs` for coverage.

## Tests

```bash
cd plugin
node --test tests/*.test.cjs
```

Tests are offline and need no dependencies, Gateway, hardware, or network.
`tests/validation.test.cjs` checks every valid and invalid contract fixture;
`tests/contract-integration.test.cjs` covers RPC fixtures, disconnect,
reconnect, stale retention, timeouts, late/duplicate results and malformed
payloads.

## API verification

- Docs first: <https://docs.openclaw.ai/plugins/sdk-runtime/gateway-and-nodes>
  and <https://docs.openclaw.ai/plugins/sdk-overview/tools-and-commands>.
- Then installed OpenClaw `2026.12.15-beta.1` source:
  `src/plugins/runtime/types.ts` and `src/gateway/server-plugins.ts`.
- See `DASHBOARD.md` for the interface and error contract, `PACKAGING.md` for
  packaging evidence/gaps, and `docs/developer-setup.md` for setup steps.
