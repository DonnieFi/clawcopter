//! Bounded local stdin/stdout checker for one mission authorization request.
//!
//! Input on stdin is one JSON object:
//! `{ "map": ..., "request": ..., "nowMs": 1234, "seenRequestIds": ["..."] }`.
//! Output on stdout is one JSON object with either `{ "ok": true, "result": ... }`
//! or `{ "ok": false, "error": { "code": ..., "message": ... } }`.
//!
//! The checker reads only stdin, writes only stdout, and performs no network,
//! filesystem, credential, hardware, or node-selection work. Input is bounded.

use std::io::{self, Read, Write};

use mission_engine::{AuthorizationRequest, MissionAuthorizer, MissionMap, INVALID_MAP};
use serde::Deserialize;
use serde_json::{json, Value};

const MAX_STDIN_BYTES: u64 = 65_536;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CheckInput {
    map: Value,
    request: Value,
    now_ms: u64,
    #[serde(default)]
    seen_request_ids: Vec<String>,
}

fn emit(value: &Value) -> io::Result<()> {
    let mut stdout = io::stdout().lock();
    let text = serde_json::to_string(value).expect("value serializes");
    stdout.write_all(text.as_bytes())?;
    stdout.write_all(b"\n")?;
    stdout.flush()
}

fn main() {
    let mut input = Vec::new();
    let read = io::stdin()
        .lock()
        .take(MAX_STDIN_BYTES + 1)
        .read_to_end(&mut input);
    if let Err(error) = read {
        let _ = emit(&json!({
            "ok": false,
            "error": { "code": "IO_ERROR", "message": format!("failed to read stdin: {error}") }
        }));
        std::process::exit(1);
    }
    if input.len() as u64 > MAX_STDIN_BYTES {
        let _ = emit(&json!({
            "ok": false,
            "error": { "code": "INPUT_TOO_LARGE", "message": "stdin exceeds 65536 bytes" }
        }));
        std::process::exit(2);
    }

    let parsed: CheckInput = match serde_json::from_slice(&input) {
        Ok(value) => value,
        Err(error) => {
            let _ = emit(&json!({
                "ok": false,
                "error": { "code": "INVALID_REQUEST", "message": format!("input is not a valid checker request: {error}") }
            }));
            std::process::exit(2);
        }
    };

    let map: MissionMap = match serde_json::from_value(parsed.map) {
        Ok(map) => map,
        Err(error) => {
            let _ = emit(&json!({
                "ok": false,
                "error": { "code": INVALID_MAP, "message": format!("map is not a valid mission map: {error}") }
            }));
            return;
        }
    };
    let request: AuthorizationRequest = match serde_json::from_value(parsed.request) {
        Ok(request) => request,
        Err(error) => {
            let _ = emit(&json!({
                "ok": false,
                "error": { "code": "INVALID_REQUEST", "message": format!("request is not valid: {error}") }
            }));
            return;
        }
    };

    let mut authorizer = MissionAuthorizer::with_seen_request_ids(parsed.seen_request_ids);
    let result = authorizer.authorize(&map, &request, parsed.now_ms);
    match result {
        Ok(authorization) => {
            let _ = emit(&json!({ "ok": true, "validationOnly": true, "result": authorization }));
        }
        Err(error) => {
            let _ = emit(&json!({
                "ok": false,
                "error": { "code": error.code(), "message": error.message() }
            }));
        }
    }
}
