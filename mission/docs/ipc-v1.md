# ClawCopter local telemetry worker IPC v1

Status: **local boundary used only by the opt-in TypeScript adapter**. The
JavaScript bridge in `plugin/` remains the working default and stays
selectable; `plugin/index.cjs` loads the built adapter and spawns this worker
only when `pluginConfig.adapter === "typescript"` with an explicit
`workerPath`.

## 1. Purpose and scope

`telemetry-core` implements pure v1 telemetry payload validation and retained
snapshot state transitions. The `telemetry-worker` binary exposes those
operations over a versioned, size-limited, local stdio protocol so a future
host adapter can compare it with the JavaScript implementation without
changing the Gateway.

The worker MUST:

- read only stdin and write protocol frames only to stdout, with diagnostics
  on stderr;
- use caller-supplied deterministic times from each request's `nowMs` field
  and never read the wall clock;
- process one request at a time with no queue, no retries and no replay;
- make no network calls, read no filesystem state, read no environment
  credentials and perform no node selection;
- carry no credentials or secrets in requests, results or logs.

The worker is separate from NVIDIA OpenShell and from motor/mission control.
It never sends a firmware command or controls a motor. A worker restart starts
with an empty store (all freshness is `unknown`) and no history recovery.

## 2. Framing and bounds

- Transport is newline-delimited JSON (NDJSON) on stdin/stdout. One JSON
  object per line, UTF-8, terminated by `\n`. EOF ends the connection cleanly.
- Maximum request frame: **65536 bytes** excluding the trailing `\n`. A longer
  frame is discarded through its next newline without unbounded buffering and
  the worker replies with `FRAME_TOO_LARGE`, `id: null`, then continues at the
  next frame.
- Maximum response frame: **65536 bytes** including the trailing `\n`. If a
  result would exceed this bound the worker replies with
  `RESPONSE_TOO_LARGE` instead of truncating or emitting partial JSON.
- Request `id`: non-empty, 1..128 bytes, printable ASCII `0x21..0x7E`. Invalid
  ids are rejected with `INVALID_REQUEST`, `id: null`.
- Command strings in params: non-empty, at most 128 printable ASCII bytes.
- The worker retains at most the five validated v1 command snapshots and at
  most 64 last-error entries (oldest key evicted deterministically). Each
  retained payload is itself bounded by the request frame limit.
- JSON nesting is bounded by `serde_json`'s default recursion limit (128).
- Lines that are not valid JSON objects are rejected without guessing an `id`.

## 3. Request envelope

Every request is one JSON object; unknown top-level or param fields are
rejected. This intentionally prevents a credential or token field from riding
along on a telemetry request.

```json
{
  "v": 1,
  "id": "req-1",
  "op": "record",
  "nowMs": 1000,
  "deadlineMonotonicMs": 4000,
  "params": {
    "command": "clawcopter.estimator",
    "payload": { "schema": "clawcopter.estimator.v1", "...": "..." }
  }
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `v` | yes | Protocol version; must be integer `1`. Other values return `UNSUPPORTED_PROTOCOL`. |
| `id` | yes | Caller correlation id, echoed unchanged in the response. |
| `op` | yes | Operation name from §5. |
| `nowMs` | yes | Caller-supplied deterministic monotonic milliseconds. The worker never reads the system clock. |
| `deadlineMonotonicMs` | no | Absolute deadline in the same monotonic clock. If `nowMs >= deadlineMonotonicMs`, the request is rejected with `DEADLINE_EXCEEDED` before any state change. |
| `params` | yes | Operation-specific JSON object; unknown members are rejected. |

## 4. Response envelope

Success:

```json
{
  "v": 1,
  "id": "req-1",
  "ok": true,
  "result": { "accepted": true, "lastError": null }
}
```

Protocol/transport failure:

```json
{
  "v": 1,
  "id": "req-1",
  "ok": false,
  "error": { "code": "DEADLINE_EXCEEDED", "message": "request deadline 4000 ms reached at 4000 ms" }
}
```

`id` is the echoed request id, or `null` when it could not be validated.
Protocol error codes are:

| Code | Meaning |
| --- | --- |
| `FRAME_TOO_LARGE` | Request exceeded 65536 bytes excluding newline; frame discarded. |
| `MALFORMED_REQUEST` | Frame was not a JSON object; no `id` is guessed. |
| `UNSUPPORTED_PROTOCOL` | `v` was not integer `1`. |
| `INVALID_REQUEST` | Invalid id, unknown/extra field, unknown op, invalid params, or unbounded command string. |
| `DEADLINE_EXCEEDED` | Request arrived at or after its declared deadline; no state change or retry occurred. |
| `RESPONSE_TOO_LARGE` | Serialized success/error result exceeded 65536 bytes; not truncated. |

Domain validation outcomes are **not** protocol errors: they appear inside a
successful response as `result.valid: false` with `result.error.code`, or as
`record`'s `accepted: false` and `lastError`. v1 telemetry codes from
`docs/contract/telemetry-v1.md` are preserved (`MALFORMED_PAYLOAD`,
`UNSUPPORTED_SCHEMA`, `UNSUPPORTED_COMMAND`, and the bridge-local codes passed
to `recordError`).

## 5. Operations

All times named `nowMs` use the request envelope value. A malformed payload
never replaces the last retained snapshot.

| `op` | `params` | `result` |
| --- | --- | --- |
| `setLinkReady` | `{ "ready": boolean }` | `{ "linkReady": boolean }` |
| `record` | `{ "command": string, "payload": any }` | `{ "accepted": boolean, "lastError": string \| null }` |
| `recordError` | `{ "command": string, "code"?: string }` | `{ "lastError": string }`; empty/missing code becomes `ERROR` |
| `freshness` | `{ "command": string, "linkIsReady"?: boolean }` | Freshness object (`state`, `ageMs`, optional `receivedMonotonicMs`, `rebootDetected`) |
| `simulationFreshness` | `{ "command": string, "linkIsReady"?: boolean }` | Simulated-flight freshness (`state`, `ageMs`, optional `sampleAdvancedMonotonicMs`, `samples`, `rebootDetected`) tracked from simulator sample advancement independently of receipt freshness |
| `getPayload` | `{ "command": string }` | `{ "payload": object \| null }` |
| `lastError` | `{ "command": string }` | `{ "lastError": string \| null }` |
| `validatePayload` | `{ "command": string, "payload": any }` | `{ "valid": boolean, "error": {code,message} \| null }` |
| `parsePayloadJSON` | `{ "command": string, "payloadJSON": string }` | `{ "valid": boolean, "error": {code,message} \| null }` |
| `shutdown` | `{}` | `{ "shuttingDown": true }`; flushes response then exits 0 |

Semantics match the frozen v1 parity corpus in `mission/parity/v1/cases.json`:
2000 ms inclusive freshness TTL, link loss immediately freezes retained data
as stale, reconnect alone does not refresh, diagnostics uptime regression
detects reboot and discards prior snapshots, samples regression without reboot
is malformed, and a different `deviceId` is a different record rather than a
reboot. `linkIsReady` overrides the store's link state only for that freshness
query.

## 6. Deadlines, cancellation and failure

- A request with `nowMs >= deadlineMonotonicMs` is rejected before dispatch
  with `DEADLINE_EXCEEDED`; no operation, mutation or replay occurs.
- The parent adapter MUST also enforce its own finite wall-clock deadline
  around the worker pipe. The v1 firmware request deadline of 3000 ms is a
  separate bridge obligation; any local worker deadline must be explicit and
  finite. The TypeScript adapter defaults to a 1000 ms `workerTimeoutMs` and
  kills the worker on timeout without retrying or replaying the request.
- The worker processes at most one request at a time and does not queue.
  Therefore v1 has no in-band `cancel` frame: an already-running pure operation
  cannot be interrupted. **Cancellation is out-of-band**: the parent abandons
  the request at its deadline, closes the worker's stdin pipe and/or reaps the
  process. The worker exits on EOF without emitting a late response; any late
  bytes after cancellation MUST be discarded and the request MUST NOT be
  replayed with the same or a new id.
- A worker crash or unexpected EOF is a visible failure to the parent, not a
  reason to substitute stale data, silently retry, or fall back to another
  board. The parent should surface the failure and let the consumer see the
  retained snapshot age to `stale`/`unknown`. The TypeScript adapter reports
  `WORKER_UNAVAILABLE`, `WORKER_CRASHED`, `WORKER_TIMEOUT`,
  `WORKER_VERSION_MISMATCH` or `WORKER_PROTOCOL_ERROR` and never issues a
  duplicate node invoke on those paths.
- The TypeScript adapter spawns the configured binary directly (no shell) with
  an empty environment and sends only telemetry frames; node selection,
  credentials and Gateway node invocation remain in the adapter, not in Rust.
- Adapters MUST NOT send firmware commands through this worker; it is a pure
  local telemetry validation/state boundary.

## 7. Rollback and activation

The worker is referenced by `plugin/dist/adapter` only: the default
`plugin/index.cjs` path never loads the adapter or spawns the worker unless
`pluginConfig.adapter` is explicitly `"typescript"` with a configured
`workerPath`. The JavaScript bridge remains the working default. Rollback is
simply setting `adapter: "javascript"` / omitting the flag (or removing the
built adapter); no device state, NVS, credentials or Gateway configuration is
touched. Worker activation still requires separate authorization for any live
Gateway deployment.
