//! Retained v1 telemetry snapshots and deterministic freshness transitions.
//!
//! Freshness is age since the caller accepted a valid response using the
//! caller-supplied monotonic `now_ms`, not exact sample age. Link loss freezes
//! retained data as stale immediately, reconnect alone does not refresh, and a
//! diagnostics uptime regression resets prior history as a reboot.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::validation::validate_command_payload;

pub const FRESHNESS_TTL_MS: u64 = 2_000;
const MAX_TRACKED_ERRORS: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FreshnessState {
    Fresh,
    Stale,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Freshness {
    pub state: FreshnessState,
    pub age_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub received_monotonic_ms: Option<u64>,
    pub reboot_detected: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Snapshot {
    pub payload: Value,
    pub received_monotonic_ms: u64,
    pub device_uptime_ms: Option<f64>,
    pub previous_device_uptime_ms: Option<f64>,
    pub device_id: Option<String>,
    pub samples: Option<f64>,
    pub sample_advanced_monotonic_ms: Option<u64>,
    pub simulation_invalidated: bool,
    pub reboot_detected: bool,
    pub invalidated: bool,
}

/// Simulated-flight freshness: age since the simulator sample counter last
/// advanced (or a confirmed reboot reset the device). Independent of command
/// receipt freshness so board health can stay live while a frozen simulator
/// snapshot goes stale.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SimulationFreshness {
    pub state: FreshnessState,
    pub age_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sample_advanced_monotonic_ms: Option<u64>,
    pub samples: Option<u64>,
    pub reboot_detected: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SnapshotView {
    pub command: String,
    pub received_monotonic_ms: u64,
    pub device_uptime_ms: Option<u64>,
    pub previous_device_uptime_ms: Option<u64>,
    pub device_id: Option<String>,
    pub samples: Option<u64>,
    pub reboot_detected: bool,
    pub invalidated: bool,
}

fn uptime_of(payload: &Value) -> Option<f64> {
    payload
        .get("real")
        .and_then(|real| real.get("uptimeMs"))
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite())
}

fn samples_of(command: &str, payload: &Value) -> Option<f64> {
    let value = if command == "clawcopter.estimator" {
        payload.get("samples")
    } else if command == "clawcopter.diagnostics" {
        payload
            .get("simulation")
            .and_then(|simulation| simulation.get("samples"))
    } else {
        None
    };
    value.and_then(Value::as_f64).filter(|v| v.is_finite())
}

fn device_id_of(payload: &Value) -> Option<String> {
    payload
        .get("device")
        .and_then(|device| device.get("deviceId"))
        .and_then(Value::as_str)
        .map(str::to_string)
}

#[derive(Debug, Clone, Default)]
pub struct TelemetryStore {
    snapshots: BTreeMap<String, Snapshot>,
    last_errors: BTreeMap<String, String>,
    link_ready: bool,
}

impl TelemetryStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_link_ready(&mut self, ready: bool) {
        if !ready && self.link_ready {
            for snapshot in self.snapshots.values_mut() {
                snapshot.invalidated = true;
                if snapshot.sample_advanced_monotonic_ms.is_some() {
                    snapshot.simulation_invalidated = true;
                }
            }
        }
        self.link_ready = ready;
    }

    pub fn is_link_ready(&self) -> bool {
        self.link_ready
    }

    fn set_last_error(&mut self, command: &str, code: &str) {
        if !self.last_errors.contains_key(command) && self.last_errors.len() >= MAX_TRACKED_ERRORS {
            self.last_errors.pop_first();
        }
        self.last_errors
            .insert(command.to_string(), code.to_string());
    }

    /// Validate and retain a payload at caller-supplied monotonic `now_ms`.
    /// Returns false without replacing retained data when validation fails.
    pub fn record(&mut self, command: &str, payload: &Value, now_ms: u64) -> bool {
        let valid_payload = match validate_command_payload(command, payload) {
            Ok(valid) => valid.clone(),
            Err(error) => {
                self.set_last_error(command, error.code);
                return false;
            }
        };

        let next_uptime = if command == "clawcopter.diagnostics" {
            uptime_of(&valid_payload)
        } else {
            None
        };
        let next_samples = samples_of(command, &valid_payload);
        let next_device_id = if command == "clawcopter.diagnostics" {
            device_id_of(&valid_payload)
        } else {
            None
        };
        let mut previous_device_uptime_ms = None;
        let mut reboot_detected = false;

        if command == "clawcopter.diagnostics" {
            if let Some(existing) = self.snapshots.get(command) {
                let old_uptime = existing.device_uptime_ms;
                let old_samples = existing.samples;
                let old_device_id = existing.device_id.clone();

                let different_device = match (&next_device_id, &old_device_id) {
                    (Some(next), Some(old)) => next != old,
                    _ => false,
                };
                if different_device {
                    // A different deviceId is a different device record, not a
                    // reboot.
                    self.snapshots.clear();
                } else if match (next_uptime, old_uptime) {
                    (Some(next), Some(old)) => next < old,
                    _ => false,
                } {
                    reboot_detected = true;
                    previous_device_uptime_ms = old_uptime;
                    self.snapshots.clear();
                } else if match (next_samples, old_samples) {
                    (Some(next), Some(old)) => next < old,
                    _ => false,
                } {
                    // Samples cannot regress without a reboot.
                    self.set_last_error(command, "MALFORMED_PAYLOAD");
                    return false;
                }
            }
        } else if command == "clawcopter.estimator" {
            if let Some(existing) = self.snapshots.get(command) {
                if match (existing.samples, next_samples) {
                    (Some(old), Some(next)) => next < old,
                    _ => false,
                } {
                    self.set_last_error(command, "MALFORMED_PAYLOAD");
                    return false;
                }
            }
        }

        // Sample advancement is tracked separately from transport receipt. A
        // repeated equal sample refreshes board receipt freshness, but must not
        // refresh simulated-flight freshness; only a higher simulator counter
        // or a confirmed reboot (which clears prior snapshots above) advances
        // it.
        let prior = self.snapshots.get(command);
        let mut sample_advanced_monotonic_ms = None;
        let mut simulation_invalidated = false;
        if next_samples.is_some() {
            let repeated_equal_sample = prior.is_some_and(|snapshot| {
                snapshot.samples == next_samples && snapshot.sample_advanced_monotonic_ms.is_some()
            });
            if repeated_equal_sample {
                if let Some(snapshot) = prior {
                    sample_advanced_monotonic_ms = snapshot.sample_advanced_monotonic_ms;
                    simulation_invalidated = snapshot.simulation_invalidated;
                }
            } else {
                sample_advanced_monotonic_ms = Some(now_ms);
            }
        }

        self.snapshots.insert(
            command.to_string(),
            Snapshot {
                payload: valid_payload,
                received_monotonic_ms: now_ms,
                device_uptime_ms: next_uptime,
                previous_device_uptime_ms,
                device_id: next_device_id,
                samples: next_samples,
                sample_advanced_monotonic_ms,
                simulation_invalidated,
                reboot_detected,
                invalidated: false,
            },
        );
        self.last_errors.remove(command);
        true
    }

    pub fn record_error(&mut self, command: &str, code: Option<&str>) {
        let code = code.filter(|value| !value.is_empty()).unwrap_or("ERROR");
        self.set_last_error(command, code);
    }

    pub fn freshness(&self, command: &str, now_ms: u64) -> Freshness {
        self.freshness_with_link(command, None, now_ms)
    }

    pub fn freshness_with_link(
        &self,
        command: &str,
        link_is_ready: Option<bool>,
        now_ms: u64,
    ) -> Freshness {
        let Some(snapshot) = self.snapshots.get(command) else {
            return Freshness {
                state: FreshnessState::Unknown,
                age_ms: None,
                received_monotonic_ms: None,
                reboot_detected: false,
            };
        };
        let age_ms = now_ms.saturating_sub(snapshot.received_monotonic_ms);
        let link_ready = link_is_ready.unwrap_or(self.link_ready);
        let fresh = link_ready && !snapshot.invalidated && age_ms <= FRESHNESS_TTL_MS;
        Freshness {
            state: if fresh {
                FreshnessState::Fresh
            } else {
                FreshnessState::Stale
            },
            age_ms: Some(age_ms),
            received_monotonic_ms: Some(snapshot.received_monotonic_ms),
            reboot_detected: snapshot.reboot_detected,
        }
    }

    pub fn simulation_freshness(&self, command: &str, now_ms: u64) -> SimulationFreshness {
        self.simulation_freshness_with_link(command, None, now_ms)
    }

    pub fn simulation_freshness_with_link(
        &self,
        command: &str,
        link_is_ready: Option<bool>,
        now_ms: u64,
    ) -> SimulationFreshness {
        let Some(snapshot) = self.snapshots.get(command) else {
            return SimulationFreshness {
                state: FreshnessState::Unknown,
                age_ms: None,
                sample_advanced_monotonic_ms: None,
                samples: None,
                reboot_detected: false,
            };
        };
        let Some(sample_advanced_monotonic_ms) = snapshot.sample_advanced_monotonic_ms else {
            return SimulationFreshness {
                state: FreshnessState::Unknown,
                age_ms: None,
                sample_advanced_monotonic_ms: None,
                samples: None,
                reboot_detected: false,
            };
        };
        let age_ms = now_ms.saturating_sub(sample_advanced_monotonic_ms);
        let link_ready = link_is_ready.unwrap_or(self.link_ready);
        let fresh = link_ready && !snapshot.simulation_invalidated && age_ms <= FRESHNESS_TTL_MS;
        SimulationFreshness {
            state: if fresh {
                FreshnessState::Fresh
            } else {
                FreshnessState::Stale
            },
            age_ms: Some(age_ms),
            sample_advanced_monotonic_ms: Some(sample_advanced_monotonic_ms),
            samples: snapshot.samples.map(|value| value as u64),
            reboot_detected: snapshot.reboot_detected,
        }
    }

    pub fn get_payload(&self, command: &str) -> Option<&Value> {
        self.snapshots
            .get(command)
            .map(|snapshot| &snapshot.payload)
    }

    pub fn get_snapshot(&self, command: &str) -> Option<&Snapshot> {
        self.snapshots.get(command)
    }

    pub fn snapshot_view(&self, command: &str) -> Option<SnapshotView> {
        self.snapshots.get(command).map(|snapshot| SnapshotView {
            command: command.to_string(),
            received_monotonic_ms: snapshot.received_monotonic_ms,
            device_uptime_ms: snapshot.device_uptime_ms.map(|v| v as u64),
            previous_device_uptime_ms: snapshot.previous_device_uptime_ms.map(|v| v as u64),
            device_id: snapshot.device_id.clone(),
            samples: snapshot.samples.map(|v| v as u64),
            reboot_detected: snapshot.reboot_detected,
            invalidated: snapshot.invalidated,
        })
    }

    pub fn last_error(&self, command: &str) -> Option<&str> {
        self.last_errors.get(command).map(String::as_str)
    }

    pub fn snapshot_count(&self) -> usize {
        self.snapshots.len()
    }
}
