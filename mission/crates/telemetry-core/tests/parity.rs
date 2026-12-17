//! Runs the frozen v1 parity corpus against the Rust core. The corpus is
//! generated from the JavaScript bridge baseline by
//! `mission/scripts/parity.cjs`; every payload and clock value is synthetic.

use serde_json::{json, Value};
use telemetry_core::{parse_command_payload_json, validate_command_payload, TelemetryStore};

const CORPUS_JSON: &str = include_str!("../../../parity/v1/cases.json");

fn validation_result(result: Result<(), telemetry_core::ValidationError>) -> Value {
    match result {
        Ok(()) => json!({ "ok": true, "code": null }),
        Err(error) => json!({ "ok": false, "code": error.code }),
    }
}

#[test]
fn frozen_v1_parity_corpus_matches_rust_core() {
    let corpus: Value = serde_json::from_str(CORPUS_JSON).expect("corpus parses");
    assert_eq!(corpus["schema"], json!("clawcopter.telemetry-parity.v1"));
    assert_eq!(corpus["version"], json!(1));
    let cases = corpus["cases"].as_array().expect("cases array");
    assert_eq!(cases.len(), 11, "expected frozen case count");

    for case in cases {
        let name = case["name"].as_str().expect("case name");
        let mut store = TelemetryStore::new();
        let mut now = case["initialNowMs"].as_u64().unwrap_or(0);
        let steps = case["steps"].as_array().expect("steps array");
        for (step_index, step) in steps.iter().enumerate() {
            let op = step["op"].as_str().expect("op");
            let context = format!("case {name} step {step_index} op {op}");
            match op {
                "setLinkReady" => {
                    store.set_link_ready(step["ready"].as_bool().expect("ready"));
                }
                "advanceTime" => {
                    now += step["ms"].as_u64().expect("ms");
                }
                "record" => {
                    let command = step["command"].as_str().expect("command");
                    let ok = store.record(command, &step["payload"], now);
                    assert_eq!(
                        json!({ "ok": ok }),
                        step["expected"],
                        "record result mismatch: {context}"
                    );
                }
                "recordError" => {
                    let command = step["command"].as_str().expect("command");
                    let code = step.get("code").and_then(Value::as_str);
                    store.record_error(command, code);
                }
                "freshness" => {
                    let command = step["command"].as_str().expect("command");
                    let actual = serde_json::to_value(store.freshness(command, now))
                        .expect("freshness serializes");
                    assert_eq!(actual, step["expected"], "freshness mismatch: {context}");
                }
                "getPayload" => {
                    let command = step["command"].as_str().expect("command");
                    let actual = store.get_payload(command).cloned().unwrap_or(Value::Null);
                    assert_eq!(actual, step["expected"], "payload mismatch: {context}");
                }
                "lastError" => {
                    let command = step["command"].as_str().expect("command");
                    let actual = json!(store.last_error(command));
                    assert_eq!(actual, step["expected"], "lastError mismatch: {context}");
                }
                "validatePayload" => {
                    let command = step["command"].as_str().expect("command");
                    let actual = validation_result(
                        validate_command_payload(command, &step["payload"]).map(|_| ()),
                    );
                    assert_eq!(actual, step["expected"], "validation mismatch: {context}");
                }
                "parsePayloadJSON" => {
                    let command = step["command"].as_str().expect("command");
                    let payload_json = step["payloadJSON"].as_str().expect("payloadJSON");
                    let actual = validation_result(
                        parse_command_payload_json(command, payload_json).map(|_| ()),
                    );
                    assert_eq!(actual, step["expected"], "parse mismatch: {context}");
                }
                other => panic!("unknown parity op {other} in {context}"),
            }
        }
    }
}
