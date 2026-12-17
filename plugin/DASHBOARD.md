# Dashboard interface — ClawCopter Bridge

This document is the read-only contract dashboard/widget code can consume from
the `clawcopter` tool. It does not grant any motion or motor capability.

## Tool

- Name: `clawcopter`
- Input: `{ "action": "info" | "status" | "wifi" | "diagnostics" | "estimator" }`
- `additionalProperties: false`; no device id can be passed per call.
- Device target: `pluginConfig.deviceId`, required and explicit. There is no
  fallback node, discovery, or automatic selection.

## Action map

| Action | Firmware command | Payload source |
| --- | --- | --- |
| `info` | `device.info` | `firmware/main/openclaw_adapter.c` |
| `status` | `device.status` | same |
| `wifi` | `wifi.status` | same |
| `diagnostics` | `clawcopter.diagnostics` | same |
| `estimator` | `clawcopter.estimator` | same |

All commands are read-only, allowlisted in `src/allowlist.cjs`, and sent with
empty `{}` params.

## Success result (`details`)

```json
{
  "ok": true,
  "command": "clawcopter.estimator",
  "deviceId": "clawcopter-01",
  "receivedAt": "2026-12-16T18:00:00.000Z",
  "data": { "schema": "clawcopter.estimator.v1", "simulated": true }
}
```

- `ok` is always boolean.
- `command` is the exact firmware command invoked.
- `deviceId` is the trimmed configured node id.
- `receivedAt` is the Gateway-side receive time (ISO 8601), not device time.
- `data` is the decoded firmware payload. Diagnostics and estimator payloads
  include `simulated` and `motorOutputs` fields; render them as simulated/read-only
  and keep real link/heap/uptime; diagnostic data separate.
- The tool call result `isError` is `true` only when `ok === false`.

## Error result (`details`)

```json
{
  "ok": false,
  "error": { "code": "REQUEST_TIMEOUT", "message": "status failed: node command timed out after 3000ms" }
}
```

| Code | Meaning | Dashboard handling |
| --- | --- | --- |
| `UNSUPPORTED_ACTION` | Action is not exposed | Do not retry |
| `UNSUPPORTED_COMMAND` | Internal allowlist rejection | Do not retry |
| `INVALID_PARAMS` | Non-empty params rejected | Do not retry |
| `CONFIGURATION_REQUIRED` | `pluginConfig.deviceId` missing/empty | Prompt operator to configure; no fallback |
| `OFFLINE` | No ready link or plugin runtime nodes API missing | Show bridge unavailable; no queue/retry |
| `NODE_ERROR` | Node unauthorized/rejected or unknown failure | Mark data unavailable; no automatic replay |
| `REQUEST_TIMEOUT` | Bounded timeout (default 3000ms) elapsed | Mark data stale/unavailable; no automatic replay |
| `MALFORMED_PAYLOAD` | `payloadJSON` invalid JSON/non-object or fails v1 schema | Reject payload; keep prior snapshot |
| `UNSUPPORTED_SCHEMA` | Payload schema is not the required v1 schema | Reject payload; do not show as v1 |
| `DUPLICATE_RESULT` | Duplicate/late completion for an already completed/expired id | Ignore; never replay |
| `INVALID_RESPONSE` | Malformed/forged/mismatched node envelope | Reject payload |
| `INVALID_PARAMS` | Firmware reported invalid params | Do not retry |
| `UNSUPPORTED_COMMAND` | Firmware reported unsupported command | Do not retry |
| `INTERNAL` | Firmware payload allocation/serialization failure | Mark data unavailable |
| `INVALID_REQUEST` | Firmware rejected invocation (e.g. sessionKey) | Do not retry |

Every request makes exactly one `api.runtime.nodes.invoke(...)` attempt. The
bridge never queues offline commands, retries, or replays requests. Payloads are
validated against the v1 schema before use; a malformed or unsupported payload
never replaces a retained snapshot. Requests use a 3000ms local deadline and
late completions are ignored. A dashboard
should treat all error results as final for that request; a new explicit tool
call is required to read again.

## Gateway telemetry method

The plugin also registers `clawcopter.telemetry` with
`{ scope: "operator.read", profileAccess: "required" }`.

- Params: `{}` only. Any other param (including `nodeId`, `deviceId`, or an
action) is rejected with `INVALID_REQUEST`.
- Target: only `pluginConfig.deviceId`. No discovery or fallback node.
- Identity: host requires an authenticated verified profile
  (`profileAccess: "required"`) and `operator.read`; the invoke envelope's
  `nodeId` and `command` must match the configured node and requested command.
- Result: `respond(true, payload)` with **raw command objects or `null`**:

```json
{
  "online": true,
  "info": { "deviceName": "ClawCopter" },
  "status": { "uptimeSeconds": 99 },
  "wifi": { "connected": true, "rssi": -52, "ip": "[redacted]" },
  "estimator": { "schema": "clawcopter.estimator.v1", "simulated": true },
  "diagnostics": { "schema": "clawcopter.diagnostics.v1", "simulated": true },
  "freshness": {
    "info": { "state": "fresh", "ageMs": 120, "receivedMonotonicMs": 10120, "rebootDetected": false },
    "status": { "state": "fresh", "ageMs": 121, "receivedMonotonicMs": 10121, "rebootDetected": false },
    "wifi": { "state": "fresh", "ageMs": 122, "receivedMonotonicMs": 10122, "rebootDetected": false },
    "estimator": { "state": "fresh", "ageMs": 80, "receivedMonotonicMs": 10080, "rebootDetected": false },
    "diagnostics": { "state": "fresh", "ageMs": 90, "receivedMonotonicMs": 10090, "rebootDetected": false }
  }
}
```

- `online` is `true` when at least one field returned a payload in the latest poll cycle.
- `freshness.<field>` is `unknown` with `ageMs: null` before any valid snapshot;
  otherwise `fresh` while link-ready and `ageMs <= 2000` **inclusive**, and
  `stale` after 2001ms, when link is not ready, or after reconnect until a new
  valid completion arrives. Reconnect alone never refreshes old data.
- Request deadline is **3000ms** per command; failures never retry or queue.
- Polling runs every **1000ms** without overlapping cycles (background service
  plus non-overlapping on-demand `pollOnce`).
- Each field is attempted once per cycle. If a custom command
  (`clawcopter.estimator`, `clawcopter.diagnostics`) or any single command is
  missing/errors, that field retains its last valid snapshot (or `null` if none)
  and ages toward stale; standard `info`/`status`/`wifi` remain populated.
- On link loss all retained snapshots become stale immediately and values are
  frozen. A diagnostics uptime regression starts fresh with `rebootDetected: true`
  and discards prior history. Malformed payloads or estimator sample regressions
  never replace a retained snapshot.
- Sensitive keys are recursively replaced with `"[redacted]"`: tokens,
  passwords, secrets, credentials, authorization, cookies, SSIDs/BSSIDs, MAC/IP
  addresses, netmask, gateway, gateway auth, serials, setup codes, QR URLs.
- Missing config returns `INVALID_REQUEST` with a configuration message; callers
  must not infer or select another node.

## Supported OpenClaw API verification

Verified against docs.openclaw.ai first, then the installed SDK/source:

- Docs: <https://docs.openclaw.ai/plugins/sdk-runtime/gateway-and-nodes>
  (`api.runtime.nodes.invoke({ nodeId, command, params, timeoutMs, signal })`,
  cancellation via `signal`, Gateway node pairing/allowlist still enforced).
- Docs: <https://docs.openclaw.ai/plugins/sdk-overview/tools-and-commands>
  (node-host commands and agent tool registration).
- Installed OpenClaw `2026.12.15-beta.1` source:
  `$OPENCLAW/src/plugins/runtime/types.ts` (`RuntimeNodeInvokeParams`,
  `PluginRuntime["nodes"]["invoke"]`) and `$OPENCLAW/src/gateway/server-plugins.ts`
  (`createGatewayNodesRuntime` invoking `node.invoke`; normal response is decoded
  `{ ok, nodeId, command, payload, payloadJSON }`).
- No `scopes` are requested, no raw Gateway permission bypass is used, and the
  app relies on the host's normal pairing/command policy checks.

## Native inspection presentation

The same widget also presents a correlated inspection record
(`clawcopter.inspection.v1`). See `INSPECTION.md` for the additive field
contract, the separate host-verification envelope, trust/provenance rules and
the observation-resource limits. Imported JSON and synthetic fixtures never
establish trusted execution or photographic recognition.
