//! Pure ClawCopter v1 telemetry validation and state transitions.
//!
//! The core has no wall clock, no network, no filesystem access, and no
//! credentials. Every time-dependent operation receives `now_ms` explicitly
//! from the caller. The local stdio worker in `protocol` is the only adapter
//! and communicates over bounded, versioned JSON lines on stdin/stdout.

pub mod protocol;
pub mod store;
pub mod validation;

pub use store::{
    Freshness, FreshnessState, SimulationFreshness, Snapshot, TelemetryStore, FRESHNESS_TTL_MS,
};
pub use validation::{
    parse_command_payload_json, validate_command_payload, ValidationError, ESTIMATOR_NAME,
    GATEWAY_AUTH, PHASES, UINT32_MAX,
};
