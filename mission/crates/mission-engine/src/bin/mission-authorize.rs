//! Trusted host process. Only stdin is agent-controlled. Never launch in the agent.
use mission_engine::{AuthorizationRequest, Mission, MissionAuthorizer, MissionMap};
use serde::{de::DeserializeOwned, Deserialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{self, Read},
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Proposal {
    request_id: String,
    mission: Mission,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Grant {
    map: MissionMap,
    request: AuthorizationRequest,
}

fn read_json<T: DeserializeOwned>(source: impl Read) -> Option<T> {
    let mut bytes = Vec::new();
    source.take(65537).read_to_end(&mut bytes).ok()?;
    if bytes.len() > 65536 {
        return None;
    }
    serde_json::from_slice(&bytes).ok()
}

fn decide() -> Result<Value, &'static str> {
    let proposal: Proposal = read_json(io::stdin().lock()).ok_or("INVALID_REQUEST")?;
    let Grant { map, request } = File::open("grant.json")
        .ok()
        .and_then(read_json)
        .ok_or("NO_GRANT")?;
    if proposal.request_id != request.request_id || proposal.mission != request.mission {
        return Err("NOT_APPROVED");
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "CLOCK_ERROR")?;
    let result = MissionAuthorizer::new()
        .authorize(
            &map,
            &request,
            now.as_millis().try_into().map_err(|_| "CLOCK_ERROR")?,
        )
        .map_err(|e| e.code())?;

    // A single exclusive creation serializes concurrent invocations. Never undo a
    // reservation if the subsequent response fails: losing a grant beats replay.
    let id = Sha256::digest(request.request_id.as_bytes());
    let marker = File::create_new(format!("spent/{id:x}")).map_err(|e| match e.kind() {
        io::ErrorKind::AlreadyExists => "DUPLICATE_REQUEST",
        _ => "STATE_ERROR",
    })?;
    marker
        .sync_all()
        .and_then(|_| File::open("spent")?.sync_all())
        .map_err(|_| "STATE_ERROR")?;
    Ok(json!({"ok":true,"result":result}))
}

fn main() {
    match decide() {
        Ok(response) => println!("{response}"),
        Err(code) => {
            println!("{}", json!({"ok":false,"error":{"code":code}}));
            std::process::exit(1);
        }
    }
}
