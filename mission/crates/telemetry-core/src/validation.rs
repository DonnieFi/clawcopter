//! v1 payload validation with the same error codes and messages as the
//! JavaScript reference (`plugin/src/validation.cjs`).

use serde_json::{Map, Value};

pub const ESTIMATOR_NAME: &str = "esp-drone-sensfusion6";
pub const UINT32_MAX: f64 = 4_294_967_295.0;
pub const PHASES: [&str; 4] = ["ground", "takeoff", "hover", "land"];
pub const GATEWAY_AUTH: [&str; 6] = [
    "no-auth",
    "setup-code",
    "device-token",
    "shared-token",
    "gateway-password",
    "invalid",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidationError {
    pub code: &'static str,
    pub message: String,
}

impl ValidationError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

impl std::fmt::Display for ValidationError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for ValidationError {}

fn fail(code: &'static str, message: impl Into<String>) -> ValidationError {
    ValidationError::new(code, message)
}

fn malformed(command: &str, detail: impl AsRef<str>) -> ValidationError {
    fail(
        "MALFORMED_PAYLOAD",
        format!("{command} payload is malformed: {}", detail.as_ref()),
    )
}

fn finite_number(value: &Value) -> Option<f64> {
    value.as_f64().filter(|number| number.is_finite())
}

fn is_integer(value: &Value) -> bool {
    match finite_number(value) {
        Some(number) => number.fract() == 0.0,
        None => false,
    }
}

fn is_uint32(value: &Value) -> bool {
    match finite_number(value) {
        Some(number) => number.fract() == 0.0 && (0.0..=UINT32_MAX).contains(&number),
        None => false,
    }
}

fn is_non_empty_string(value: Option<&Value>) -> bool {
    matches!(value, Some(Value::String(text)) if !text.is_empty())
}

fn is_string(value: Option<&Value>) -> bool {
    matches!(value, Some(Value::String(_)))
}

fn is_zero(value: Option<&Value>) -> bool {
    value.and_then(finite_number) == Some(0.0)
}

fn is_ipv4(value: &Value) -> bool {
    let Some(text) = value.as_str() else {
        return false;
    };
    let parts: Vec<&str> = text.split('.').collect();
    if parts.len() != 4 {
        return false;
    }
    parts.iter().all(|part| {
        if part.is_empty() || part.len() > 3 {
            return false;
        }
        if !part.bytes().all(|byte| byte.is_ascii_digit()) {
            return false;
        }
        if part.len() > 1 && part.starts_with('0') {
            return false;
        }
        part.parse::<u16>()
            .map(|number| number <= 255)
            .unwrap_or(false)
    })
}

fn validate_simulation_fields(
    command: &str,
    object: &Map<String, Value>,
    prefix: &str,
) -> Result<(), ValidationError> {
    if object.get("estimator").and_then(Value::as_str) != Some(ESTIMATOR_NAME) {
        return Err(malformed(
            command,
            format!("{prefix}simulation.estimator must be {ESTIMATOR_NAME}"),
        ));
    }
    if !matches!(object.get("estimatorReady"), Some(Value::Bool(_))) {
        return Err(malformed(
            command,
            format!("{prefix}simulation.estimatorReady must be boolean"),
        ));
    }
    if !matches!(object.get("commanderReady"), Some(Value::Bool(_))) {
        return Err(malformed(
            command,
            format!("{prefix}simulation.commanderReady must be boolean"),
        ));
    }
    for key in ["yawDeg", "rollDeg", "pitchDeg"] {
        if !matches!(object.get(key), Some(value) if finite_number(value).is_some()) {
            return Err(malformed(
                command,
                format!("{prefix}simulation.{key} must be a finite number"),
            ));
        }
    }
    let altitude = object.get("altitudeM");
    match altitude {
        Some(value) if finite_number(value).is_some() => {
            let number = finite_number(value).unwrap_or(-1.0);
            if !(0.0..=1.2).contains(&number) {
                return Err(malformed(
                    command,
                    format!("{prefix}simulation.altitudeM must be between 0 and 1.2"),
                ));
            }
        }
        _ => {
            return Err(malformed(
                command,
                format!("{prefix}simulation.altitudeM must be between 0 and 1.2"),
            ))
        }
    }
    let phase_ok = object
        .get("phase")
        .and_then(Value::as_str)
        .map(|phase| PHASES.contains(&phase))
        .unwrap_or(false);
    if !phase_ok {
        return Err(malformed(
            command,
            format!("{prefix}simulation.phase is not a v1 phase"),
        ));
    }
    if !matches!(object.get("samples"), Some(value) if is_uint32(value)) {
        return Err(malformed(
            command,
            format!("{prefix}simulation.samples must be a uint32 counter"),
        ));
    }
    if !matches!(object.get("missedDeadlines"), Some(value) if is_uint32(value)) {
        return Err(malformed(
            command,
            format!("{prefix}simulation.missedDeadlines must be a uint32 counter"),
        ));
    }
    Ok(())
}

fn validate_diagnostics(command: &str, object: &Map<String, Value>) -> Result<(), ValidationError> {
    if object.get("simulated") != Some(&Value::Bool(true)) {
        return Err(malformed(command, "simulated must be true"));
    }
    if object.get("motorOutputs") != Some(&Value::Bool(false)) {
        return Err(malformed(command, "motorOutputs must be false"));
    }

    let Some(device) = object.get("device").and_then(Value::as_object) else {
        return Err(malformed(command, "device must be an object"));
    };
    for key in ["deviceId", "modelIdentifier", "displayName"] {
        if !is_non_empty_string(device.get(key)) {
            return Err(malformed(
                command,
                format!("device.{key} must be a non-empty string"),
            ));
        }
    }

    let Some(real) = object.get("real").and_then(Value::as_object) else {
        return Err(malformed(command, "real must be an object"));
    };
    if !matches!(real.get("wifi"), Some(Value::Bool(_))) {
        return Err(malformed(command, "real.wifi must be boolean"));
    }
    if !matches!(real.get("gateway"), Some(Value::Bool(_))) {
        return Err(malformed(command, "real.gateway must be boolean"));
    }
    match real.get("uptimeMs") {
        Some(value) if finite_number(value).map(|n| n >= 0.0).unwrap_or(false) => {}
        _ => {
            return Err(malformed(
                command,
                "real.uptimeMs must be a finite non-negative number",
            ))
        }
    }
    for key in ["freeHeapBytes", "minFreeHeapBytes"] {
        if !matches!(real.get(key), Some(value) if is_uint32(value)) {
            return Err(malformed(
                command,
                format!("real.{key} must be a uint32 integer"),
            ));
        }
    }
    match real.get("rssiDbm") {
        Some(Value::Null) => {}
        Some(value) if finite_number(value).is_none() => {
            return Err(malformed(
                command,
                "real.rssiDbm must be a finite number or null",
            ))
        }
        Some(value) if !is_integer(value) => {
            return Err(malformed(
                command,
                "real.rssiDbm must be an integer or null",
            ))
        }
        Some(_) => {}
        None => {
            return Err(malformed(
                command,
                "real.rssiDbm must be a finite number or null",
            ))
        }
    }
    let auth_ok = real
        .get("gatewayAuth")
        .and_then(Value::as_str)
        .map(|auth| GATEWAY_AUTH.contains(&auth))
        .unwrap_or(false);
    if !auth_ok {
        return Err(malformed(
            command,
            "real.gatewayAuth is not a v1 auth method name",
        ));
    }

    let Some(simulation_object) = object.get("simulation").and_then(Value::as_object) else {
        return Err(malformed(command, "simulation must be an object"));
    };
    validate_simulation_fields(command, simulation_object, "")?;
    let Some(synthetic) = simulation_object
        .get("syntheticInput")
        .and_then(Value::as_object)
    else {
        return Err(malformed(
            command,
            "simulation.syntheticInput must be an object",
        ));
    };
    match synthetic.get("gyroZDps") {
        Some(value)
            if finite_number(value)
                .map(|n| (-25.0..=25.0).contains(&n))
                .unwrap_or(false) => {}
        _ => {
            return Err(malformed(
                command,
                "simulation.syntheticInput.gyroZDps must be between -25 and 25",
            ))
        }
    }
    if synthetic.get("accZG").and_then(finite_number) != Some(1.0) {
        return Err(malformed(
            command,
            "simulation.syntheticInput.accZG must be 1 in v1",
        ));
    }
    Ok(())
}

fn validate_estimator(command: &str, object: &Map<String, Value>) -> Result<(), ValidationError> {
    if object.get("simulated") != Some(&Value::Bool(true)) {
        return Err(malformed(command, "simulated must be true"));
    }
    if object.get("motorOutputs") != Some(&Value::Bool(false)) {
        return Err(malformed(command, "motorOutputs must be false"));
    }
    for forbidden in ["device", "real", "syntheticInput", "uptimeMs"] {
        if object.contains_key(forbidden) {
            return Err(malformed(
                command,
                format!("estimator payload must not carry {forbidden}"),
            ));
        }
    }
    validate_simulation_fields(command, object, "")
}

fn validate_device_info(command: &str, object: &Map<String, Value>) -> Result<(), ValidationError> {
    for key in [
        "deviceName",
        "modelIdentifier",
        "systemName",
        "systemVersion",
        "appVersion",
        "appBuild",
        "locale",
    ] {
        if !is_string(object.get(key)) {
            return Err(malformed(command, format!("{key} must be a string")));
        }
    }
    for key in ["deviceName", "modelIdentifier", "systemVersion"] {
        if !is_non_empty_string(object.get(key)) {
            return Err(malformed(command, format!("{key} must be non-empty")));
        }
    }
    if object.get("systemName").and_then(Value::as_str) != Some("ESP-IDF") {
        return Err(malformed(command, "systemName must be ESP-IDF"));
    }
    if object.get("locale").and_then(Value::as_str) != Some("en-US") {
        return Err(malformed(command, "locale must be en-US"));
    }
    Ok(())
}

fn validate_device_status(
    command: &str,
    object: &Map<String, Value>,
) -> Result<(), ValidationError> {
    let Some(battery) = object.get("battery").and_then(Value::as_object) else {
        return Err(malformed(command, "battery must be an object"));
    };
    if battery.get("level") != Some(&Value::Null) {
        return Err(malformed(command, "battery.level must be null in v1"));
    }
    if battery.get("state").and_then(Value::as_str) != Some("unknown") {
        return Err(malformed(command, "battery.state must be unknown in v1"));
    }
    if battery.get("lowPowerModeEnabled") != Some(&Value::Bool(false)) {
        return Err(malformed(
            command,
            "battery.lowPowerModeEnabled must be false",
        ));
    }

    let Some(thermal) = object.get("thermal").and_then(Value::as_object) else {
        return Err(malformed(command, "thermal must be an object"));
    };
    if thermal.get("state").and_then(Value::as_str) != Some("nominal") {
        return Err(malformed(command, "thermal.state must be nominal"));
    }

    let Some(storage) = object.get("storage").and_then(Value::as_object) else {
        return Err(malformed(command, "storage must be an object"));
    };
    for key in ["totalBytes", "freeBytes", "usedBytes"] {
        if !is_zero(storage.get(key)) {
            return Err(malformed(command, format!("storage.{key} must be 0 in v1")));
        }
    }

    let Some(network) = object.get("network").and_then(Value::as_object) else {
        return Err(malformed(command, "network must be an object"));
    };
    match network.get("status").and_then(Value::as_str) {
        Some("satisfied") | Some("unsatisfied") => {}
        _ => {
            return Err(malformed(
                command,
                "network.status must be satisfied or unsatisfied",
            ))
        }
    }
    if network.get("isExpensive") != Some(&Value::Bool(false)) {
        return Err(malformed(command, "network.isExpensive must be false"));
    }
    if network.get("isConstrained") != Some(&Value::Bool(false)) {
        return Err(malformed(command, "network.isConstrained must be false"));
    }
    let Some(interfaces) = network.get("interfaces").and_then(Value::as_array) else {
        return Err(malformed(command, "network.interfaces must be an array"));
    };
    let mut seen_wifi = false;
    let bad_interface = interfaces.len() > 1
        || interfaces.iter().any(|item| {
            if item.as_str() != Some("wifi") {
                return true;
            }
            let duplicate = seen_wifi;
            seen_wifi = true;
            duplicate
        });
    if bad_interface {
        return Err(malformed(
            command,
            "network.interfaces must be [] or [\"wifi\"]",
        ));
    }

    match object.get("uptimeSeconds") {
        Some(value) if finite_number(value).map(|n| n >= 0.0).unwrap_or(false) => {}
        _ => {
            return Err(malformed(
                command,
                "uptimeSeconds must be a finite non-negative number",
            ))
        }
    }
    Ok(())
}

fn validate_wifi_status(command: &str, object: &Map<String, Value>) -> Result<(), ValidationError> {
    if !matches!(object.get("connected"), Some(Value::Bool(_))) {
        return Err(malformed(command, "connected must be boolean"));
    }
    match object.get("rssi") {
        Some(Value::Null) => {}
        Some(value) if is_integer(value) => {}
        _ => return Err(malformed(command, "rssi must be an integer or null")),
    }
    for key in ["ip", "netmask", "gateway"] {
        if let Some(value) = object.get(key) {
            if object.get("connected") != Some(&Value::Bool(true)) {
                return Err(malformed(
                    command,
                    format!("{key} is only present when connected"),
                ));
            }
            if !is_ipv4(value) {
                return Err(malformed(
                    command,
                    format!("{key} must be a dotted IPv4 string"),
                ));
            }
        }
    }
    if object.get("authMode").and_then(Value::as_str) != Some("unknown") {
        return Err(malformed(command, "authMode must be unknown in v1"));
    }
    Ok(())
}

/// Validate a decoded payload for a firmware command, returning it unchanged
/// on success. Unknown members are ignored within a v1 schema.
pub fn validate_command_payload<'a>(
    command: &str,
    payload: &'a Value,
) -> Result<&'a Value, ValidationError> {
    let expected_schema = match command {
        "device.info" | "device.status" | "wifi.status" => None,
        "clawcopter.diagnostics" => Some("clawcopter.diagnostics.v1"),
        "clawcopter.estimator" => Some("clawcopter.estimator.v1"),
        _ => {
            return Err(fail(
                "UNSUPPORTED_COMMAND",
                format!("{command} is not a v1 telemetry command"),
            ))
        }
    };
    let Some(object) = payload.as_object() else {
        return Err(malformed(command, "payload must be a JSON object"));
    };
    if let Some(expected) = expected_schema {
        let Some(schema_value) = object.get("schema") else {
            return Err(malformed(command, "schema is required"));
        };
        let Some(schema) = schema_value.as_str() else {
            return Err(malformed(command, "schema must be a string"));
        };
        if schema != expected {
            return Err(fail(
                "UNSUPPORTED_SCHEMA",
                format!("{command} payload schema {schema} is not supported; require {expected}"),
            ));
        }
    }
    match command {
        "device.info" => validate_device_info(command, object)?,
        "device.status" => validate_device_status(command, object)?,
        "wifi.status" => validate_wifi_status(command, object)?,
        "clawcopter.diagnostics" => validate_diagnostics(command, object)?,
        "clawcopter.estimator" => validate_estimator(command, object)?,
        _ => unreachable!("command checked above"),
    }
    Ok(payload)
}

/// Parse a firmware `payloadJSON` string and validate the decoded object.
pub fn parse_command_payload_json(
    command: &str,
    payload_json: &str,
) -> Result<Value, ValidationError> {
    let decoded: Value = serde_json::from_str(payload_json)
        .map_err(|error| malformed(command, format!("payloadJSON is not valid JSON ({error})")))?;
    if !decoded.is_object() {
        return Err(malformed(
            command,
            "payloadJSON must decode to a JSON object",
        ));
    }
    validate_command_payload(command, &decoded)?;
    Ok(decoded)
}
