# Rust migration v1 parity corpus and measurements

Status: **offline synthetic parity evidence; JavaScript remains selectable and
default.** No Gateway, plugin activation, firmware, hardware or deployment
changes are included.

## 1. Frozen corpus

`mission/parity/v1/cases.json` is the frozen golden telemetry corpus for schema
`clawcopter.telemetry-parity.v1` version 1. It was captured from the existing
JavaScript baseline (`plugin/src/live-telemetry.cjs` and
`plugin/src/validation.cjs`) by `mission/scripts/parity.cjs --write`. All
payloads, ids, counters and clock values are synthetic test data, never board
captures.

The corpus contains 11 named cases covering:

- malformed input and validation failures: non-object payload, missing or
  unsupported schema, `motorOutputs: true`, negative/fractional uint32
  counters, altitude/phase/auth/IPv4/interface errors, forbidden estimator
  fields, unknown command, malformed/array payloadJSON;
- malformed records never replacing retained snapshots, with per-command error
  codes and aging toward stale;
- freshness at the inclusive 2000 ms boundary and one millisecond beyond;
- frozen counters during link loss and reconnect without a new completion;
- reconnect requiring a new valid completion to become fresh;
- reboot detected by uptime regression, discarding prior snapshots and marking
  the new snapshot `rebootDetected: true`;
- samples regression without reboot rejected as `MALFORMED_PAYLOAD`;
- a different `deviceId` treated as a different record, not a reboot;
- failed completions (`REQUEST_TIMEOUT`) leaving the retained snapshot intact
  and link loss freezing it stale;
- repeated identical `samples` accepted while freshness remains receipt age;
- unknown commands and unsupported schemas not creating snapshots.

Verify the frozen corpus still matches the JS baseline and the Rust core:

```sh
node mission/scripts/parity.cjs --check
cargo test --manifest-path mission/Cargo.toml --locked -p telemetry-core --test parity
```

`mission/scripts/parity.cjs --write` is only for an intentional new corpus
version; inspect diffs before regenerating.

## 2. Current latency and Rust comparison

Measured with `node mission/scripts/benchmark.cjs 200000 2000` on the
worktree host (Node v26.15.0, linux x64, 2026-12-16). The benchmark compares
the same synthetic estimator `record` + `freshness` loop in the JS store and
the Rust pure core, plus sequential local stdio worker round trips. Results
from that run:

| Path | Ops | ns/op | Notes |
| --- | --- | --- | --- |
| JavaScript baseline store | 400,000 | ~138 | Current working bridge path, synthetic in-process |
| Rust pure core | 400,000 | ~534 | Same loop, prebuilt payload; parity-first Value validation/cloning |
| Rust worker stdio IPC | 4,000 | ~29,700 | ~59 us per two-request record+freshness round trip over pipes |

The current JS baseline remains faster than the Rust core on this small
in-process microbenchmark, and the local IPC boundary adds per-request
serialization/pipe latency. These are single-host synthetic measurements, not
hardware, flight or real-time guarantees, and run-to-run scheduling noise is
expected. They support keeping the JS path selectable and default until a
future opt-in adapter demonstrates packaging, parity, latency and rollback
requirements. Reproduce with:

```sh
node mission/scripts/benchmark.cjs 200000 2000
```

## 3. Rollback

The corpus generator and verifier only read the JS bridge modules; they do not
change them. The Rust workspace and worker are standalone under `mission/` and
are not imported by `plugin/`, `widget/`, `firmware/` or Gateway config.
Rollback is to stop using or remove `mission/` and keep the existing JS
plugin path; no runtime state or credentials are involved.
