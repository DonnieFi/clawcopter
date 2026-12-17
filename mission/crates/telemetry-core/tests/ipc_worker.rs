use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

use serde_json::{json, Value};

struct Worker {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

impl Worker {
    fn spawn() -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_telemetry-worker"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("spawn telemetry-worker");
        let stdin = child.stdin.take().expect("stdin");
        let stdout = BufReader::new(child.stdout.take().expect("stdout"));
        Self {
            child,
            stdin,
            stdout,
        }
    }

    fn send_raw(&mut self, line: &[u8]) {
        self.stdin.write_all(line).expect("write frame");
        self.stdin.write_all(b"\n").expect("write newline");
        self.stdin.flush().expect("flush");
    }

    fn send(&mut self, value: &Value) {
        let text = serde_json::to_vec(value).expect("request serializes");
        self.send_raw(&text);
    }

    fn recv(&mut self) -> Value {
        let mut line = String::new();
        let read = self.stdout.read_line(&mut line).expect("read response");
        assert!(read > 0, "worker closed stdout before responding");
        serde_json::from_str(&line).expect("response is JSON")
    }

    fn shutdown(mut self) {
        self.send(&json!({
            "v": 1,
            "id": "shutdown",
            "op": "shutdown",
            "nowMs": 0,
            "params": {}
        }));
        let response = self.recv();
        assert_eq!(response["ok"], json!(true));
        assert_eq!(response["result"]["shuttingDown"], json!(true));
        let status = self.child.wait().expect("wait for worker");
        assert!(status.success(), "worker must exit cleanly on shutdown");
    }
}

fn estimator(samples: u64) -> Value {
    json!({
        "schema": "clawcopter.estimator.v1",
        "simulated": true,
        "motorOutputs": false,
        "estimator": "esp-drone-sensfusion6",
        "estimatorReady": true,
        "commanderReady": true,
        "yawDeg": 18.37,
        "rollDeg": 0.02,
        "pitchDeg": -0.01,
        "altitudeM": 0.6,
        "phase": "takeoff",
        "samples": samples,
        "missedDeadlines": 2
    })
}

#[test]
fn worker_round_trips_telemetry_state_over_bounded_stdio() {
    let mut worker = Worker::spawn();

    worker.send(&json!({
        "v": 1,
        "id": "req-1",
        "op": "setLinkReady",
        "nowMs": 1000,
        "params": { "ready": true }
    }));
    let response = worker.recv();
    assert_eq!(response["v"], json!(1));
    assert_eq!(response["id"], json!("req-1"));
    assert_eq!(response["ok"], json!(true));
    assert_eq!(response["result"]["linkReady"], json!(true));

    worker.send(&json!({
        "v": 1,
        "id": "req-2",
        "op": "record",
        "nowMs": 1000,
        "params": {
            "command": "clawcopter.estimator",
            "payload": estimator(10)
        }
    }));
    let response = worker.recv();
    assert_eq!(response["ok"], json!(true));
    assert_eq!(response["result"]["accepted"], json!(true));
    assert_eq!(response["result"]["lastError"], Value::Null);

    worker.send(&json!({
        "v": 1,
        "id": "req-3",
        "op": "freshness",
        "nowMs": 3000,
        "params": { "command": "clawcopter.estimator" }
    }));
    let response = worker.recv();
    assert_eq!(response["result"]["state"], json!("fresh"));
    assert_eq!(response["result"]["ageMs"], json!(2000));
    assert_eq!(response["result"]["receivedMonotonicMs"], json!(1000));

    worker.send(&json!({
        "v": 1,
        "id": "req-4",
        "op": "freshness",
        "nowMs": 3001,
        "params": { "command": "clawcopter.estimator" }
    }));
    let response = worker.recv();
    assert_eq!(response["result"]["state"], json!("stale"));
    assert_eq!(response["result"]["ageMs"], json!(2001));

    worker.send(&json!({
        "v": 1,
        "id": "req-5",
        "op": "getPayload",
        "nowMs": 3001,
        "params": { "command": "clawcopter.estimator" }
    }));
    let response = worker.recv();
    assert_eq!(response["result"]["payload"], estimator(10));

    worker.send(&json!({
        "v": 1,
        "id": "req-6",
        "op": "parsePayloadJSON",
        "nowMs": 3001,
        "params": {
            "command": "clawcopter.estimator",
            "payloadJSON": "{\"schema\":\"clawcopter.estimator.v2\"}"
        }
    }));
    let response = worker.recv();
    assert_eq!(response["result"]["valid"], json!(false));
    assert_eq!(
        response["result"]["error"]["code"],
        json!("UNSUPPORTED_SCHEMA")
    );

    worker.shutdown();
}

#[test]
fn worker_rejects_malformed_oversized_protocol_and_expired_deadlines() {
    let mut worker = Worker::spawn();

    worker.send_raw(b"not json");
    let response = worker.recv();
    assert_eq!(response["ok"], json!(false));
    assert_eq!(response["id"], Value::Null);
    assert_eq!(response["error"]["code"], json!("MALFORMED_REQUEST"));

    worker.send(&json!({
        "v": 2,
        "id": "version-check",
        "op": "getPayload",
        "nowMs": 0,
        "params": { "command": "device.info" }
    }));
    let response = worker.recv();
    assert_eq!(response["id"], json!("version-check"));
    assert_eq!(response["error"]["code"], json!("UNSUPPORTED_PROTOCOL"));

    worker.send(&json!({
        "v": 1,
        "id": "credential-field",
        "op": "getPayload",
        "nowMs": 0,
        "params": { "command": "device.info" },
        "token": "must-not-be-accepted"
    }));
    let response = worker.recv();
    assert_eq!(response["id"], json!("credential-field"));
    assert_eq!(response["error"]["code"], json!("INVALID_REQUEST"));

    worker.send(&json!({
        "v": 1,
        "id": "unknown-op",
        "op": "shell",
        "nowMs": 0,
        "params": {}
    }));
    let response = worker.recv();
    assert_eq!(response["error"]["code"], json!("INVALID_REQUEST"));

    // Oversized frame is discarded through its newline without unbounded
    // allocation, and the stream remains usable for the next frame.
    let oversized = vec![b'a'; 70_000];
    worker.send_raw(&oversized);
    let response = worker.recv();
    assert_eq!(response["ok"], json!(false));
    assert_eq!(response["id"], Value::Null);
    assert_eq!(response["error"]["code"], json!("FRAME_TOO_LARGE"));

    // Deadline is checked before mutation; no replay happens after expiry.
    worker.send(&json!({
        "v": 1,
        "id": "expired-record",
        "op": "record",
        "nowMs": 5000,
        "deadlineMonotonicMs": 5000,
        "params": {
            "command": "clawcopter.estimator",
            "payload": estimator(1)
        }
    }));
    let response = worker.recv();
    assert_eq!(response["id"], json!("expired-record"));
    assert_eq!(response["error"]["code"], json!("DEADLINE_EXCEEDED"));

    worker.send(&json!({
        "v": 1,
        "id": "after-expiry",
        "op": "getPayload",
        "nowMs": 5000,
        "params": { "command": "clawcopter.estimator" }
    }));
    let response = worker.recv();
    assert_eq!(response["result"]["payload"], Value::Null);

    // A request one millisecond before its deadline is applied normally.
    worker.send(&json!({
        "v": 1,
        "id": "before-deadline",
        "op": "record",
        "nowMs": 4999,
        "deadlineMonotonicMs": 5000,
        "params": {
            "command": "clawcopter.estimator",
            "payload": estimator(2)
        }
    }));
    let response = worker.recv();
    assert_eq!(response["result"]["accepted"], json!(true));

    // Closed stdin without a shutdown frame is a clean EOF exit.
    drop(worker.stdin);
    let status = worker.child.wait().expect("wait for worker");
    assert!(status.success());
}

#[test]
fn worker_tracks_simulation_freshness_separately_from_receipt_freshness() {
    let mut worker = Worker::spawn();

    worker.send(&json!({
        "v": 1,
        "id": "link",
        "op": "setLinkReady",
        "nowMs": 1000,
        "params": { "ready": true }
    }));
    assert_eq!(worker.recv()["result"]["linkReady"], json!(true));

    worker.send(&json!({
        "v": 1,
        "id": "rec-1",
        "op": "record",
        "nowMs": 1000,
        "params": { "command": "clawcopter.estimator", "payload": estimator(10) }
    }));
    assert_eq!(worker.recv()["result"]["accepted"], json!(true));

    // Repeated equal sample refreshes receipt freshness only.
    worker.send(&json!({
        "v": 1,
        "id": "rec-2",
        "op": "record",
        "nowMs": 1500,
        "params": { "command": "clawcopter.estimator", "payload": estimator(10) }
    }));
    assert_eq!(worker.recv()["result"]["accepted"], json!(true));

    worker.send(&json!({
        "v": 1,
        "id": "fresh-board",
        "op": "freshness",
        "nowMs": 3001,
        "params": { "command": "clawcopter.estimator" }
    }));
    let board = worker.recv();
    assert_eq!(board["result"]["state"], json!("fresh"));
    assert_eq!(board["result"]["ageMs"], json!(1501));

    worker.send(&json!({
        "v": 1,
        "id": "fresh-sim",
        "op": "simulationFreshness",
        "nowMs": 3001,
        "params": { "command": "clawcopter.estimator" }
    }));
    let simulation = worker.recv();
    assert_eq!(simulation["result"]["state"], json!("stale"));
    assert_eq!(simulation["result"]["ageMs"], json!(2001));
    assert_eq!(
        simulation["result"]["sampleAdvancedMonotonicMs"],
        json!(1000)
    );
    assert_eq!(simulation["result"]["samples"], json!(10));

    worker.send(&json!({
        "v": 1,
        "id": "rec-3",
        "op": "record",
        "nowMs": 3100,
        "params": { "command": "clawcopter.estimator", "payload": estimator(11) }
    }));
    assert_eq!(worker.recv()["result"]["accepted"], json!(true));

    worker.send(&json!({
        "v": 1,
        "id": "fresh-sim-2",
        "op": "simulationFreshness",
        "nowMs": 3200,
        "params": { "command": "clawcopter.estimator" }
    }));
    let simulation = worker.recv();
    assert_eq!(simulation["result"]["state"], json!("fresh"));
    assert_eq!(simulation["result"]["ageMs"], json!(100));
    assert_eq!(simulation["result"]["samples"], json!(11));

    worker.shutdown();
}
