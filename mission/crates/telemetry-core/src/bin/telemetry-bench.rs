//! Small deterministic-core benchmark used by mission/scripts/benchmark.cjs.
//! The benchmark measures wall-clock timing only; the core operations still
//! take an explicit monotonic clock value.

use std::time::Instant;

use serde_json::{json, Value};
use telemetry_core::TelemetryStore;

fn estimator(samples: u64) -> Value {
    json!({
        "schema": "clawcopter.estimator.v1",
        "simulated": true,
        "motorOutputs": false,
        "estimator": "esp-drone-sensfusion6",
        "estimatorReady": true,
        "commanderReady": true,
        "yawDeg": 12.5,
        "rollDeg": 0.1,
        "pitchDeg": -0.1,
        "altitudeM": 0.6,
        "phase": "hover",
        "samples": samples,
        "missedDeadlines": 0
    })
}

fn main() {
    let iterations: u64 = std::env::args()
        .nth(1)
        .and_then(|value| value.parse().ok())
        .unwrap_or(200_000);
    let mut store = TelemetryStore::new();
    store.set_link_ready(true);
    let mut checksum: u64 = 0;
    let mut payload = estimator(0);
    let start = Instant::now();
    for index in 0..iterations {
        let now_ms = 1_000 + index;
        if let Some(object) = payload.as_object_mut() {
            object.insert("samples".to_string(), Value::from(index));
        }
        if store.record("clawcopter.estimator", &payload, now_ms) {
            checksum = checksum.wrapping_add(1);
        }
        let freshness = store.freshness("clawcopter.estimator", now_ms + 1);
        let state = match freshness.state {
            telemetry_core::FreshnessState::Fresh => 1,
            telemetry_core::FreshnessState::Stale => 2,
            telemetry_core::FreshnessState::Unknown => 3,
        };
        checksum = checksum.wrapping_add(state);
    }
    let elapsed = start.elapsed();
    let elapsed_ns = elapsed.as_nanos() as u64;
    let ns_per_op = elapsed_ns / (iterations * 2);
    let report = json!({
        "ops": iterations * 2,
        "elapsedMs": elapsed.as_secs_f64() * 1000.0,
        "nsPerOp": ns_per_op,
        "checksum": checksum
    });
    println!("{report}");
}
