//! Versioned, bounded local stdio IPC for the pure telemetry core.
//!
//! Transport is newline-delimited JSON over stdin/stdout with one request and
//! one response per line. stdout carries protocol frames only; diagnostics go
//! to stderr. The worker processes one request at a time, never queues, never
//! retries, and takes its clock from each request's `nowMs` field. There are
//! no credentials, network calls, filesystem reads, or node selection here.

use std::io::{self, BufRead, Write};

use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::store::TelemetryStore;
use crate::validation::{parse_command_payload_json, validate_command_payload};

pub const IPC_VERSION: u32 = 1;
pub const MAX_FRAME_BYTES: usize = 65_536;
pub const MAX_RESPONSE_BYTES: usize = 65_536;
pub const MAX_ID_BYTES: usize = 128;

struct RequestError {
    id: Option<String>,
    code: &'static str,
    message: String,
}

impl RequestError {
    fn new(id: Option<String>, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            id,
            code,
            message: message.into(),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Envelope {
    v: u32,
    id: String,
    op: String,
    now_ms: u64,
    #[serde(default)]
    deadline_monotonic_ms: Option<u64>,
    params: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SetLinkParams {
    ready: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RecordParams {
    command: String,
    payload: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RecordErrorParams {
    command: String,
    #[serde(default)]
    code: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FreshnessParams {
    command: String,
    #[serde(default)]
    link_is_ready: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CommandParams {
    command: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ValidateParams {
    command: String,
    payload: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ParseJsonParams {
    command: String,
    #[serde(rename = "payloadJSON")]
    payload_json: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ShutdownParams {}

enum Operation {
    SetLinkReady {
        ready: bool,
    },
    Record {
        command: String,
        payload: Value,
    },
    RecordError {
        command: String,
        code: Option<String>,
    },
    Freshness {
        command: String,
        link_is_ready: Option<bool>,
    },
    SimulationFreshness {
        command: String,
        link_is_ready: Option<bool>,
    },
    GetPayload {
        command: String,
    },
    LastError {
        command: String,
    },
    ValidatePayload {
        command: String,
        payload: Value,
    },
    ParsePayloadJson {
        command: String,
        payload_json: String,
    },
    Shutdown,
}

struct ParsedRequest {
    id: String,
    now_ms: u64,
    deadline_monotonic_ms: Option<u64>,
    operation: Operation,
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_ID_BYTES
        && id.bytes().all(|byte| (0x21..=0x7e).contains(&byte))
}

fn parse_params<T: DeserializeOwned>(op: &str, params: Value) -> Result<T, RequestError> {
    if !params.is_object() {
        return Err(RequestError::new(
            None,
            "INVALID_REQUEST",
            format!("{op} params must be an object"),
        ));
    }
    serde_json::from_value(params).map_err(|error| {
        RequestError::new(
            None,
            "INVALID_REQUEST",
            format!("invalid params for {op}: {error}"),
        )
    })
}

fn checked_command(command: String) -> Result<String, RequestError> {
    if command.is_empty()
        || command.len() > MAX_ID_BYTES
        || !command.bytes().all(|byte| (0x21..=0x7e).contains(&byte))
    {
        return Err(RequestError::new(
            None,
            "INVALID_REQUEST",
            "command must be a bounded visible ASCII string",
        ));
    }
    Ok(command)
}

fn operation_from_envelope(envelope: &Envelope) -> Result<Operation, RequestError> {
    let params = envelope.params.clone();
    match envelope.op.as_str() {
        "setLinkReady" => {
            let parsed: SetLinkParams = parse_params("setLinkReady", params)?;
            Ok(Operation::SetLinkReady {
                ready: parsed.ready,
            })
        }
        "record" => {
            let parsed: RecordParams = parse_params("record", params)?;
            Ok(Operation::Record {
                command: checked_command(parsed.command)?,
                payload: parsed.payload,
            })
        }
        "recordError" => {
            let parsed: RecordErrorParams = parse_params("recordError", params)?;
            Ok(Operation::RecordError {
                command: checked_command(parsed.command)?,
                code: parsed.code,
            })
        }
        "freshness" => {
            let parsed: FreshnessParams = parse_params("freshness", params)?;
            Ok(Operation::Freshness {
                command: checked_command(parsed.command)?,
                link_is_ready: parsed.link_is_ready,
            })
        }
        "simulationFreshness" => {
            let parsed: FreshnessParams = parse_params("simulationFreshness", params)?;
            Ok(Operation::SimulationFreshness {
                command: checked_command(parsed.command)?,
                link_is_ready: parsed.link_is_ready,
            })
        }
        "getPayload" => {
            let parsed: CommandParams = parse_params("getPayload", params)?;
            Ok(Operation::GetPayload {
                command: checked_command(parsed.command)?,
            })
        }
        "lastError" => {
            let parsed: CommandParams = parse_params("lastError", params)?;
            Ok(Operation::LastError {
                command: checked_command(parsed.command)?,
            })
        }
        "validatePayload" => {
            let parsed: ValidateParams = parse_params("validatePayload", params)?;
            Ok(Operation::ValidatePayload {
                command: checked_command(parsed.command)?,
                payload: parsed.payload,
            })
        }
        "parsePayloadJSON" => {
            let parsed: ParseJsonParams = parse_params("parsePayloadJSON", params)?;
            Ok(Operation::ParsePayloadJson {
                command: checked_command(parsed.command)?,
                payload_json: parsed.payload_json,
            })
        }
        "shutdown" => {
            let _: ShutdownParams = parse_params("shutdown", params)?;
            Ok(Operation::Shutdown)
        }
        other => {
            let preview: String = other.chars().take(64).collect();
            Err(RequestError::new(
                None,
                "INVALID_REQUEST",
                format!("unsupported op: {preview}"),
            ))
        }
    }
}

fn parse_request(frame: &[u8]) -> Result<ParsedRequest, RequestError> {
    let value: Value = serde_json::from_slice(frame).map_err(|error| {
        RequestError::new(
            None,
            "MALFORMED_REQUEST",
            format!("frame is not valid JSON: {error}"),
        )
    })?;
    let Some(object) = value.as_object() else {
        return Err(RequestError::new(
            None,
            "MALFORMED_REQUEST",
            "frame must be a JSON object",
        ));
    };

    let id_hint = object
        .get("id")
        .and_then(Value::as_str)
        .filter(|id| valid_id(id))
        .map(str::to_string);

    let version_ok = matches!(
        object.get("v"),
        Some(Value::Number(number)) if number.as_u64() == Some(IPC_VERSION as u64)
    );
    if !version_ok {
        return Err(RequestError::new(
            id_hint,
            "UNSUPPORTED_PROTOCOL",
            format!("only protocol v{IPC_VERSION} is supported"),
        ));
    }

    let Some(raw_id) = object.get("id").and_then(Value::as_str) else {
        return Err(RequestError::new(
            None,
            "INVALID_REQUEST",
            "id must be a bounded visible ASCII string",
        ));
    };
    if !valid_id(raw_id) {
        return Err(RequestError::new(
            None,
            "INVALID_REQUEST",
            "id must be a bounded visible ASCII string",
        ));
    }
    let id = raw_id.to_string();

    let envelope: Envelope = serde_json::from_value(value).map_err(|error| {
        RequestError::new(
            Some(id.clone()),
            "INVALID_REQUEST",
            format!("invalid request envelope: {error}"),
        )
    })?;
    if envelope.v != IPC_VERSION {
        return Err(RequestError::new(
            Some(id),
            "UNSUPPORTED_PROTOCOL",
            format!("only protocol v{IPC_VERSION} is supported"),
        ));
    }
    if envelope.id != id {
        return Err(RequestError::new(
            Some(id),
            "INVALID_REQUEST",
            "id changed while decoding request",
        ));
    }
    let operation = operation_from_envelope(&envelope).map_err(|mut error| {
        if error.id.is_none() {
            error.id = Some(id.clone());
        }
        error
    })?;
    Ok(ParsedRequest {
        id,
        now_ms: envelope.now_ms,
        deadline_monotonic_ms: envelope.deadline_monotonic_ms,
        operation,
    })
}

fn validation_result(result: Result<(), crate::validation::ValidationError>) -> Value {
    match result {
        Ok(()) => json!({ "valid": true, "error": null }),
        Err(error) => json!({
            "valid": false,
            "error": { "code": error.code, "message": error.message }
        }),
    }
}

fn dispatch(request: ParsedRequest, store: &mut TelemetryStore) -> (String, Value, bool) {
    let ParsedRequest {
        id,
        now_ms,
        operation,
        ..
    } = request;
    let mut shutdown = false;
    let result = match operation {
        Operation::SetLinkReady { ready } => {
            store.set_link_ready(ready);
            json!({ "linkReady": store.is_link_ready() })
        }
        Operation::Record { command, payload } => {
            let accepted = store.record(&command, &payload, now_ms);
            json!({
                "accepted": accepted,
                "lastError": store.last_error(&command)
            })
        }
        Operation::RecordError { command, code } => {
            store.record_error(&command, code.as_deref());
            json!({ "lastError": store.last_error(&command) })
        }
        Operation::Freshness {
            command,
            link_is_ready,
        } => {
            let freshness = store.freshness_with_link(&command, link_is_ready, now_ms);
            serde_json::to_value(freshness).expect("freshness serializes")
        }
        Operation::SimulationFreshness {
            command,
            link_is_ready,
        } => {
            let freshness = store.simulation_freshness_with_link(&command, link_is_ready, now_ms);
            serde_json::to_value(freshness).expect("simulation freshness serializes")
        }
        Operation::GetPayload { command } => {
            json!({ "payload": store.get_payload(&command).cloned().unwrap_or(Value::Null) })
        }
        Operation::LastError { command } => {
            json!({ "lastError": store.last_error(&command) })
        }
        Operation::ValidatePayload { command, payload } => {
            validation_result(validate_command_payload(&command, &payload).map(|_| ()))
        }
        Operation::ParsePayloadJson {
            command,
            payload_json,
        } => validation_result(parse_command_payload_json(&command, &payload_json).map(|_| ())),
        Operation::Shutdown => {
            shutdown = true;
            json!({ "shuttingDown": true })
        }
    };
    (id, result, shutdown)
}

fn write_line<W: Write>(writer: &mut W, value: &Value) -> io::Result<()> {
    let mut bytes = serde_json::to_vec(value).expect("response serializes");
    bytes.push(b'\n');
    writer.write_all(&bytes)?;
    writer.flush()
}

fn write_error<W: Write>(
    writer: &mut W,
    id: Option<String>,
    code: &'static str,
    message: impl Into<String>,
) -> io::Result<()> {
    let value = json!({
        "v": IPC_VERSION,
        "id": id,
        "ok": false,
        "error": { "code": code, "message": message.into() }
    });
    let bytes = serde_json::to_vec(&value).expect("error response serializes");
    if bytes.len() < MAX_RESPONSE_BYTES {
        return write_line(writer, &value);
    }
    let fallback = json!({
        "v": IPC_VERSION,
        "id": id,
        "ok": false,
        "error": { "code": "RESPONSE_TOO_LARGE", "message": "response exceeds 65536 bytes" }
    });
    write_line(writer, &fallback)
}

fn write_success<W: Write>(writer: &mut W, id: &str, result: &Value) -> io::Result<()> {
    let value = json!({
        "v": IPC_VERSION,
        "id": id,
        "ok": true,
        "result": result
    });
    let bytes = serde_json::to_vec(&value).expect("success response serializes");
    if bytes.len() >= MAX_RESPONSE_BYTES {
        return write_error(
            writer,
            Some(id.to_string()),
            "RESPONSE_TOO_LARGE",
            "response exceeds 65536 bytes",
        );
    }
    write_line(writer, &value)
}

enum FrameRead {
    Eof,
    Frame(Vec<u8>),
    TooLarge,
}

fn drain_to_newline<R: BufRead>(reader: &mut R) -> io::Result<()> {
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return Ok(());
        }
        if let Some(position) = available.iter().position(|byte| *byte == b'\n') {
            reader.consume(position + 1);
            return Ok(());
        }
        let length = available.len();
        reader.consume(length);
    }
}

fn read_frame<R: BufRead>(reader: &mut R, limit: usize) -> io::Result<FrameRead> {
    let mut buffer: Vec<u8> = Vec::new();
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            if buffer.is_empty() {
                return Ok(FrameRead::Eof);
            }
            return Ok(FrameRead::Frame(buffer));
        }
        if let Some(position) = available.iter().position(|byte| *byte == b'\n') {
            let exceeded = buffer.len() + position > limit;
            if !exceeded {
                buffer.extend_from_slice(&available[..position]);
            }
            reader.consume(position + 1);
            if exceeded {
                return Ok(FrameRead::TooLarge);
            }
            return Ok(FrameRead::Frame(buffer));
        }
        let length = available.len();
        if buffer.len() + length > limit {
            reader.consume(length);
            drain_to_newline(reader)?;
            return Ok(FrameRead::TooLarge);
        }
        buffer.extend_from_slice(available);
        reader.consume(length);
    }
}

/// Serve bounded NDJSON requests from `reader` and write responses to `writer`.
/// Returns Ok(()) on EOF or a valid `shutdown` request. The store starts empty
/// for each connection; a worker restart therefore starts with unknown
/// telemetry and no replay history.
pub fn serve<R: BufRead, W: Write>(mut reader: R, mut writer: W) -> io::Result<()> {
    let mut store = TelemetryStore::new();
    loop {
        match read_frame(&mut reader, MAX_FRAME_BYTES)? {
            FrameRead::Eof => return Ok(()),
            FrameRead::TooLarge => {
                write_error(
                    &mut writer,
                    None,
                    "FRAME_TOO_LARGE",
                    format!("frame exceeds {MAX_FRAME_BYTES} bytes"),
                )?;
            }
            FrameRead::Frame(frame) => match parse_request(&frame) {
                Err(error) => {
                    write_error(&mut writer, error.id, error.code, error.message)?;
                }
                Ok(request) => {
                    if let Some(deadline) = request.deadline_monotonic_ms {
                        if request.now_ms >= deadline {
                            write_error(
                                &mut writer,
                                Some(request.id.clone()),
                                "DEADLINE_EXCEEDED",
                                format!(
                                    "request deadline {deadline} ms reached at {} ms",
                                    request.now_ms
                                ),
                            )?;
                            continue;
                        }
                    }
                    let (id, result, shutdown) = dispatch(request, &mut store);
                    write_success(&mut writer, &id, &result)?;
                    if shutdown {
                        return Ok(());
                    }
                }
            },
        }
    }
}

/// Run the worker against stdin/stdout. Only stdin and stdout are used for the
/// protocol; startup and fatal I/O errors are logged to stderr.
pub fn run_stdio() -> io::Result<()> {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let reader = io::BufReader::new(stdin.lock());
    let writer = stdout.lock();
    serve(reader, writer)
}
