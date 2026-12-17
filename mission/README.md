# ClawCopter mission and Rust host-core workspace

Offline, motor-free work for Operation Santa's Flyby:

- `crates/mission-engine` — deterministic synthetic-map mission authorization
  (dining-room table launch to living-room bay-window tree, kitchen restricted,
  stairs excluded). Rejects invalid maps, restricted/excluded segment
  crossings (every segment, closed geometry), expired/not-yet-valid approvals,
  duplicate requests and modified missions. Includes the bounded local
  `mission-check` fixture validator and [trusted host authorization](docs/mission-v1.md#trusted-one-shot-simulation-authorization) via `mission-authorize`.
- `crates/telemetry-core` — pure v1 telemetry validation and state transitions
  using `serde`/`serde_json` and caller-supplied deterministic clocks, plus the
  `telemetry-worker` local NDJSON stdio binary and `telemetry-bench`.
- `parity/v1/cases.json` — frozen synthetic golden telemetry corpus captured
  from the JS baseline (malformed input, frozen counters, reconnect, reboot).
- `docs/ipc-v1.md` — versioned bounded local stdio IPC, deadlines,
  cancellation, errors and rollback.
- `docs/mission-v1.md` — mission map/mission policy and error codes.
- `docs/parity-v1.md` — corpus description, verification commands and
  synthetic latency measurements.
- `maps/synthetic-holly-house-v1.json` — synthetic anonymized map fixture (not
  a real floor plan).
- `scripts/parity.cjs` — regenerate/verify frozen corpus against the JS
  baseline (`--write` / `--check`).
- `scripts/benchmark.cjs` — JS vs Rust core and worker IPC benchmark.

Nothing here runs on hardware, talks to a network or Gateway, selects a node,
holds credentials, controls motors, or changes the NVIDIA OpenShell proof. The
existing JavaScript plugin remains the working/default path.

## Checks

Run from the repository root:

```sh
cargo fmt --manifest-path mission/Cargo.toml --all --check
cargo clippy --manifest-path mission/Cargo.toml --workspace --all-targets --locked -- -D warnings
cargo test --manifest-path mission/Cargo.toml --workspace --locked
node mission/scripts/parity.cjs --check
node --test plugin/tests/*.test.cjs widget/test/*.test.js
python3 -B docs/contract/validate.py
bash firmware/tests/run_host_tests.sh
```

Benchmark (synthetic, single-host; not hardware evidence):

```sh
node mission/scripts/benchmark.cjs 200000 2000
```

The Rust workspace pins dependencies in `mission/Cargo.lock`. The mission
engine intentionally lives under `mission/` and is separate from the OpenShell
and vision work.
