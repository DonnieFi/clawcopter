//! Deterministic, motor-free mission authorization for the Santa's Flyby demo.
//!
//! A mission is a synthetic route on a synthetic anonymized map. It is
//! authorized only when the map is valid, every route segment avoids every
//! restricted and excluded zone, the approval digest matches the exact mission,
//! the approval is inside its deterministic validity window, and the request
//! id has not already been authorized by this authorizer.
//!
//! This crate never talks to hardware, a network, an OpenClaw Gateway, or a
//! node selector, and it contains no credentials.

use std::cmp::Ordering;
use std::collections::BTreeSet;
use std::fmt;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const MAP_SCHEMA: &str = "clawcopter.mission-map.v1";
pub const MISSION_SCHEMA: &str = "clawcopter.mission.v1";
pub const DEPLOYMENT_POLICY_ID: &str = "santas-flyby-dining-table-to-bay-window-tree-v1";

pub const INVALID_MAP: &str = "INVALID_MAP";
pub const INVALID_MISSION: &str = "INVALID_MISSION";
pub const MAP_MISMATCH: &str = "MAP_MISMATCH";
pub const INVALID_ROUTE_ENDPOINTS: &str = "INVALID_ROUTE_ENDPOINTS";
pub const ROUTE_OUT_OF_BOUNDS: &str = "ROUTE_OUT_OF_BOUNDS";
pub const RESTRICTED_AREA_CROSSING: &str = "RESTRICTED_AREA_CROSSING";
pub const EXCLUDED_AREA_CROSSING: &str = "EXCLUDED_AREA_CROSSING";
pub const OUTSIDE_ALLOWED_AREA: &str = "OUTSIDE_ALLOWED_AREA";
pub const MISSION_MODIFIED: &str = "MISSION_MODIFIED";
pub const INVALID_APPROVAL: &str = "INVALID_APPROVAL";
pub const APPROVAL_EXPIRED: &str = "APPROVAL_EXPIRED";
pub const APPROVAL_NOT_YET_VALID: &str = "APPROVAL_NOT_YET_VALID";
pub const DUPLICATE_REQUEST: &str = "DUPLICATE_REQUEST";

const MAX_ID_BYTES: usize = 128;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Point {
    pub x: i64,
    pub y: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Bounds {
    pub min_x: i64,
    pub min_y: i64,
    pub max_x: i64,
    pub max_y: i64,
}

impl Bounds {
    fn contains(&self, point: &Point) -> bool {
        point.x >= self.min_x
            && point.x <= self.max_x
            && point.y >= self.min_y
            && point.y <= self.max_y
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Zone {
    Allowed,
    Restricted,
    Excluded,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Room {
    pub id: String,
    pub zone: Zone,
    pub polygon: Vec<Point>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PointOfInterest {
    pub id: String,
    pub room_id: String,
    pub x: i64,
    pub y: i64,
}

impl PointOfInterest {
    pub fn point(&self) -> Point {
        Point {
            x: self.x,
            y: self.y,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MissionMap {
    pub schema: String,
    pub synthetic: bool,
    pub anonymized: bool,
    pub map_id: String,
    pub units: String,
    pub bounds: Bounds,
    pub rooms: Vec<Room>,
    pub launch: PointOfInterest,
    pub destination: PointOfInterest,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Mission {
    pub schema: String,
    pub mission_id: String,
    pub map_id: String,
    pub route: Vec<Point>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Approval {
    pub approval_id: String,
    pub mission_digest: String,
    pub approved_at_ms: u64,
    pub expires_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AuthorizationRequest {
    pub request_id: String,
    pub mission: Mission,
    pub approval: Approval,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Authorization {
    pub authorized: bool,
    pub request_id: String,
    pub approval_id: String,
    pub mission_digest: String,
    pub map_id: String,
    pub route_segments_checked: usize,
    pub policy_id: String,
    pub motor_outputs: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MissionError {
    code: &'static str,
    message: String,
}

impl MissionError {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn code(&self) -> &'static str {
        self.code
    }

    pub fn message(&self) -> &str {
        &self.message
    }
}

impl fmt::Display for MissionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for MissionError {}

fn invalid_map(message: impl Into<String>) -> MissionError {
    MissionError::new(INVALID_MAP, message)
}

fn invalid_mission(message: impl Into<String>) -> MissionError {
    MissionError::new(INVALID_MISSION, message)
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_ID_BYTES
        && id.bytes().all(|byte| (0x21..=0x7e).contains(&byte))
}

fn cross(a: &Point, b: &Point, c: &Point) -> i128 {
    (b.x as i128 - a.x as i128) * (c.y as i128 - a.y as i128)
        - (b.y as i128 - a.y as i128) * (c.x as i128 - a.x as i128)
}

fn on_segment(a: &Point, b: &Point, p: &Point) -> bool {
    cross(a, b, p) == 0
        && p.x >= a.x.min(b.x)
        && p.x <= a.x.max(b.x)
        && p.y >= a.y.min(b.y)
        && p.y <= a.y.max(b.y)
}

fn segments_intersect(a: &Point, b: &Point, c: &Point, d: &Point) -> bool {
    let o1 = cross(a, b, c);
    let o2 = cross(a, b, d);
    let o3 = cross(c, d, a);
    let o4 = cross(c, d, b);

    if o1 == 0 && on_segment(a, b, c) {
        return true;
    }
    if o2 == 0 && on_segment(a, b, d) {
        return true;
    }
    if o3 == 0 && on_segment(c, d, a) {
        return true;
    }
    if o4 == 0 && on_segment(c, d, b) {
        return true;
    }

    ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))
}

fn point_in_polygon_inclusive(point: &Point, polygon: &[Point]) -> bool {
    if polygon.len() < 3 {
        return false;
    }
    for index in 0..polygon.len() {
        let a = &polygon[index];
        let b = &polygon[(index + 1) % polygon.len()];
        if on_segment(a, b, point) {
            return true;
        }
    }

    let mut inside = false;
    for index in 0..polygon.len() {
        let a = &polygon[index];
        let b = &polygon[(index + 1) % polygon.len()];
        if (a.y > point.y) != (b.y > point.y) {
            let dy = b.y as i128 - a.y as i128;
            let numerator = (a.x as i128 - point.x as i128) * dy
                + (point.y as i128 - a.y as i128) * (b.x as i128 - a.x as i128);
            if numerator != 0 && (numerator > 0) == (dy > 0) {
                inside = !inside;
            }
        }
    }
    inside
}

fn segment_intersects_polygon(a: &Point, b: &Point, polygon: &[Point]) -> bool {
    if point_in_polygon_inclusive(a, polygon) || point_in_polygon_inclusive(b, polygon) {
        return true;
    }
    for index in 0..polygon.len() {
        let c = &polygon[index];
        let d = &polygon[(index + 1) % polygon.len()];
        if segments_intersect(a, b, c, d) {
            return true;
        }
    }
    false
}

fn polygons_intersect(first: &[Point], second: &[Point]) -> bool {
    for first_index in 0..first.len() {
        let a = &first[first_index];
        let b = &first[(first_index + 1) % first.len()];
        for second_index in 0..second.len() {
            let c = &second[second_index];
            let d = &second[(second_index + 1) % second.len()];
            if segments_intersect(a, b, c, d) {
                return true;
            }
        }
    }
    point_in_polygon_inclusive(&second[0], first) || point_in_polygon_inclusive(&first[0], second)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Rational {
    num: i128,
    den: i128,
}

impl Rational {
    fn new(mut num: i128, mut den: i128) -> Self {
        debug_assert!(den != 0, "rational denominator must be non-zero");
        if den < 0 {
            num = -num;
            den = -den;
        }
        let divisor = gcd_i128(num, den);
        Self {
            num: num / divisor,
            den: den / divisor,
        }
    }
}

impl Ord for Rational {
    fn cmp(&self, other: &Self) -> Ordering {
        (self.num * other.den).cmp(&(other.num * self.den))
    }
}

impl PartialOrd for Rational {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn gcd_i128(mut first: i128, mut second: i128) -> i128 {
    first = first.abs();
    second = second.abs();
    while second != 0 {
        let remainder = first % second;
        first = second;
        second = remainder;
    }
    first
}

fn push_point_parameter(point: &Point, a: &Point, b: &Point, params: &mut Vec<Rational>) {
    let rx = b.x as i128 - a.x as i128;
    let ry = b.y as i128 - a.y as i128;
    let (delta, axis) = if rx != 0 {
        (point.x as i128 - a.x as i128, rx)
    } else {
        (point.y as i128 - a.y as i128, ry)
    };
    let parameter = Rational::new(delta, axis);
    if parameter.num >= 0 && parameter.num <= parameter.den {
        params.push(parameter);
    }
}

fn collect_segment_edge_parameters(
    a: &Point,
    b: &Point,
    c: &Point,
    d: &Point,
    params: &mut Vec<Rational>,
) {
    let rx = b.x as i128 - a.x as i128;
    let ry = b.y as i128 - a.y as i128;
    let sx = d.x as i128 - c.x as i128;
    let sy = d.y as i128 - c.y as i128;
    let cax = c.x as i128 - a.x as i128;
    let cay = c.y as i128 - a.y as i128;
    let mut denominator = rx * sy - ry * sx;
    if denominator != 0 {
        let mut t_num = cax * sy - cay * sx;
        let mut u_num = cax * ry - cay * rx;
        if denominator < 0 {
            denominator = -denominator;
            t_num = -t_num;
            u_num = -u_num;
        }
        if t_num >= 0 && t_num <= denominator && u_num >= 0 && u_num <= denominator {
            params.push(Rational::new(t_num, denominator));
        }
    } else if cax * ry - cay * rx == 0 {
        push_point_parameter(c, a, b, params);
        push_point_parameter(d, a, b, params);
    }
}

fn rational_point_in_polygon(px: i128, py: i128, pd: i128, polygon: &[Point]) -> bool {
    if polygon.len() < 3 {
        return false;
    }
    for index in 0..polygon.len() {
        let a = &polygon[index];
        let b = &polygon[(index + 1) % polygon.len()];
        let ax = a.x as i128;
        let ay = a.y as i128;
        let bx = b.x as i128;
        let by = b.y as i128;
        let edge_x = bx - ax;
        let edge_y = by - ay;
        let rel_x = px - ax * pd;
        let rel_y = py - ay * pd;
        if edge_x * rel_y - edge_y * rel_x == 0 {
            let min_x = ax.min(bx) * pd;
            let max_x = ax.max(bx) * pd;
            let min_y = ay.min(by) * pd;
            let max_y = ay.max(by) * pd;
            if px >= min_x && px <= max_x && py >= min_y && py <= max_y {
                return true;
            }
        }
    }

    let mut inside = false;
    for index in 0..polygon.len() {
        let a = &polygon[index];
        let b = &polygon[(index + 1) % polygon.len()];
        let ax = a.x as i128;
        let ay = a.y as i128;
        let bx = b.x as i128;
        let by = b.y as i128;
        if (ay * pd > py) != (by * pd > py) {
            let dy = by - ay;
            let numerator = (ax * pd - px) * dy + (py - ay * pd) * (bx - ax);
            if numerator != 0 && (numerator > 0) == (dy > 0) {
                inside = !inside;
            }
        }
    }
    inside
}

fn rational_point_in_allowed_union(
    a: &Point,
    b: &Point,
    parameter: Rational,
    polygons: &[&[Point]],
) -> bool {
    let rx = b.x as i128 - a.x as i128;
    let ry = b.y as i128 - a.y as i128;
    let px = a.x as i128 * parameter.den + rx * parameter.num;
    let py = a.y as i128 * parameter.den + ry * parameter.num;
    polygons
        .iter()
        .any(|polygon| rational_point_in_polygon(px, py, parameter.den, polygon))
}

fn segment_stays_within_allowed(a: &Point, b: &Point, polygons: &[&[Point]]) -> bool {
    let mut critical = vec![Rational::new(0, 1), Rational::new(1, 1)];
    for polygon in polygons {
        let count = polygon.len();
        for index in 0..count {
            let c = &polygon[index];
            let d = &polygon[(index + 1) % count];
            collect_segment_edge_parameters(a, b, c, d, &mut critical);
        }
    }
    critical.sort();
    critical.dedup();

    for parameter in &critical {
        if !rational_point_in_allowed_union(a, b, *parameter, polygons) {
            return false;
        }
    }
    for pair in critical.windows(2) {
        let left = pair[0];
        let right = pair[1];
        if left == right {
            continue;
        }
        let midpoint = Rational::new(
            left.num * right.den + right.num * left.den,
            2 * left.den * right.den,
        );
        if !rational_point_in_allowed_union(a, b, midpoint, polygons) {
            return false;
        }
    }
    true
}

fn validate_polygon(room_id: &str, polygon: &[Point], bounds: &Bounds) -> Result<(), MissionError> {
    let count = polygon.len();
    if count < 3 {
        return Err(invalid_map(format!(
            "room {room_id} polygon must have at least three points"
        )));
    }
    for point in polygon {
        if !bounds.contains(point) {
            return Err(invalid_map(format!(
                "room {room_id} polygon point ({}, {}) is outside map bounds",
                point.x, point.y
            )));
        }
    }
    for index in 0..count {
        let next = (index + 1) % count;
        if polygon[index] == polygon[next] {
            return Err(invalid_map(format!(
                "room {room_id} polygon has a zero-length edge"
            )));
        }
    }
    for first in 0..count {
        let first_next = (first + 1) % count;
        for second in (first + 1)..count {
            let second_next = (second + 1) % count;
            if second == first_next || (first == 0 && second == count - 1) {
                continue;
            }
            if segments_intersect(
                &polygon[first],
                &polygon[first_next],
                &polygon[second],
                &polygon[second_next],
            ) {
                return Err(invalid_map(format!(
                    "room {room_id} polygon is self-intersecting"
                )));
            }
        }
    }
    let mut area_twice: i128 = 0;
    for index in 0..count {
        let a = &polygon[index];
        let b = &polygon[(index + 1) % count];
        area_twice += a.x as i128 * b.y as i128 - b.x as i128 * a.y as i128;
    }
    if area_twice == 0 {
        return Err(invalid_map(format!("room {room_id} polygon has zero area")));
    }
    Ok(())
}

/// Validate the synthetic mission map and the fixed deployment policy:
/// dining-room launch table, living-room bay-window tree destination,
/// kitchen restricted, stairs excluded.
pub fn validate_map(map: &MissionMap) -> Result<(), MissionError> {
    if map.schema != MAP_SCHEMA {
        return Err(invalid_map("schema must be clawcopter.mission-map.v1"));
    }
    if !map.synthetic || !map.anonymized {
        return Err(invalid_map(
            "map must be synthetic and anonymized; real floor plans are rejected",
        ));
    }
    if !valid_id(&map.map_id) {
        return Err(invalid_map("mapId must be a bounded visible ASCII id"));
    }
    if map.units != "cm" {
        return Err(invalid_map("units must be cm"));
    }
    if map.bounds.min_x >= map.bounds.max_x || map.bounds.min_y >= map.bounds.max_y {
        return Err(invalid_map("bounds must have min values below max values"));
    }
    const MAX_MAP_COORD_ABS: i64 = 1_000_000;
    if map.bounds.min_x.unsigned_abs() > MAX_MAP_COORD_ABS as u64
        || map.bounds.max_x.unsigned_abs() > MAX_MAP_COORD_ABS as u64
        || map.bounds.min_y.unsigned_abs() > MAX_MAP_COORD_ABS as u64
        || map.bounds.max_y.unsigned_abs() > MAX_MAP_COORD_ABS as u64
    {
        return Err(invalid_map(
            "map bounds exceed safe coordinate magnitude limit (+/- 1_000_000 cm)",
        ));
    }

    if map.rooms.is_empty() {
        return Err(invalid_map("map must declare rooms"));
    }
    let mut ids = BTreeSet::new();
    for room in &map.rooms {
        if !valid_id(&room.id) {
            return Err(invalid_map("room id must be a bounded visible ASCII id"));
        }
        if !ids.insert(room.id.as_str()) {
            return Err(invalid_map(format!("duplicate room id {}", room.id)));
        }
        validate_polygon(&room.id, &room.polygon, &map.bounds)?;
    }

    for (first_index, first) in map.rooms.iter().enumerate() {
        if first.zone == Zone::Allowed {
            continue;
        }
        for (second_index, second) in map.rooms.iter().enumerate() {
            if first_index == second_index {
                continue;
            }
            if first.zone == Zone::Excluded && second.zone == Zone::Allowed {
                continue;
            }
            if polygons_intersect(&first.polygon, &second.polygon) {
                return Err(invalid_map(format!(
                    "forbidden room {} overlaps room {}",
                    first.id, second.id
                )));
            }
        }
    }

    let room_zone = |id: &str| -> Option<Zone> {
        map.rooms
            .iter()
            .find(|room| room.id == id)
            .map(|room| room.zone)
    };
    if room_zone("dining-room") != Some(Zone::Allowed) {
        return Err(invalid_map(
            "map must declare dining-room as an allowed room",
        ));
    }
    if room_zone("living-room") != Some(Zone::Allowed) {
        return Err(invalid_map(
            "map must declare living-room as an allowed room",
        ));
    }
    if room_zone("kitchen") != Some(Zone::Restricted) {
        return Err(invalid_map("map must declare kitchen as restricted"));
    }
    if room_zone("stairs") != Some(Zone::Excluded) {
        return Err(invalid_map("map must declare stairs as excluded"));
    }
    if room_zone("tree-keepout") != Some(Zone::Excluded) {
        return Err(invalid_map("map must declare tree-keepout as excluded"));
    }

    if !valid_id(&map.launch.id) || !valid_id(&map.destination.id) {
        return Err(invalid_map(
            "launch and destination ids must be bounded visible ASCII ids",
        ));
    }
    if map.launch.id == map.destination.id {
        return Err(invalid_map("launch and destination ids must be distinct"));
    }
    if map.launch.room_id != "dining-room" {
        return Err(invalid_map("launch must be in the dining-room"));
    }
    if map.destination.room_id != "living-room" {
        return Err(invalid_map("destination must be in the living-room"));
    }
    let dining = map
        .rooms
        .iter()
        .find(|room| room.id == "dining-room")
        .ok_or_else(|| invalid_map("dining-room is missing"))?;
    let living = map
        .rooms
        .iter()
        .find(|room| room.id == "living-room")
        .ok_or_else(|| invalid_map("living-room is missing"))?;

    let launch_point = map.launch.point();
    let destination_point = map.destination.point();
    if !map.bounds.contains(&launch_point) {
        return Err(invalid_map("launch point is outside map bounds"));
    }
    if !map.bounds.contains(&destination_point) {
        return Err(invalid_map("destination point is outside map bounds"));
    }
    if !point_in_polygon_inclusive(&launch_point, &dining.polygon) {
        return Err(invalid_map("launch point is outside dining-room"));
    }
    if !point_in_polygon_inclusive(&destination_point, &living.polygon) {
        return Err(invalid_map("destination point is outside living-room"));
    }
    for room in &map.rooms {
        if room.zone == Zone::Allowed {
            continue;
        }
        if point_in_polygon_inclusive(&launch_point, &room.polygon) {
            return Err(invalid_map(format!(
                "launch point is inside forbidden room {}",
                room.id
            )));
        }
        if point_in_polygon_inclusive(&destination_point, &room.polygon) {
            return Err(invalid_map(format!(
                "destination point is inside forbidden room {}",
                room.id
            )));
        }
    }
    if launch_point == destination_point {
        return Err(invalid_map("launch and destination points must differ"));
    }
    Ok(())
}

/// Canonical SHA-256 digest of a mission. The digest binds schema, missionId,
/// mapId, and every route waypoint in order. Any change invalidates approvals
/// that reference the old digest.
pub fn mission_digest(mission: &Mission) -> String {
    let canonical = serde_json::to_vec(mission).expect("mission serializes");
    let mut hasher = Sha256::new();
    hasher.update(b"clawcopter.mission-digest.v1\n");
    hasher.update(&canonical);
    let output = hasher.finalize();
    let mut hex = String::with_capacity(output.len() * 2);
    for byte in output {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

/// Stateful mission authorizer. It retains authorized request ids so a replayed
/// request is rejected with `DUPLICATE_REQUEST`; it has no clock of its own and
/// takes `now_ms` explicitly from the caller.
#[derive(Debug, Default)]
pub struct MissionAuthorizer {
    authorized_requests: BTreeSet<String>,
}

impl MissionAuthorizer {
    pub fn new() -> Self {
        Self::default()
    }

    /// Start with request ids that were already authorized in an earlier
    /// process lifetime, so replay protection survives a caller restart.
    pub fn with_seen_request_ids<I, S>(ids: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        Self {
            authorized_requests: ids.into_iter().map(Into::into).collect(),
        }
    }

    pub fn authorize(
        &mut self,
        map: &MissionMap,
        request: &AuthorizationRequest,
        now_ms: u64,
    ) -> Result<Authorization, MissionError> {
        validate_map(map)?;

        if !valid_id(&request.request_id) {
            return Err(invalid_mission(
                "requestId must be a bounded visible ASCII id",
            ));
        }
        if self.authorized_requests.contains(&request.request_id) {
            return Err(MissionError::new(
                DUPLICATE_REQUEST,
                format!("request {} was already authorized", request.request_id),
            ));
        }

        let mission = &request.mission;
        if mission.schema != MISSION_SCHEMA {
            return Err(invalid_mission("schema must be clawcopter.mission.v1"));
        }
        if !valid_id(&mission.mission_id) {
            return Err(invalid_mission(
                "missionId must be a bounded visible ASCII id",
            ));
        }
        if mission.map_id != map.map_id {
            return Err(MissionError::new(
                MAP_MISMATCH,
                format!(
                    "mission mapId {} does not match map {}",
                    mission.map_id, map.map_id
                ),
            ));
        }
        if mission.route.len() < 2 {
            return Err(invalid_mission("route must contain at least two waypoints"));
        }
        for pair in mission.route.windows(2) {
            if pair[0] == pair[1] {
                return Err(invalid_mission(
                    "route must not contain zero-length segments",
                ));
            }
        }
        let first = &mission.route[0];
        let last = &mission.route[mission.route.len() - 1];
        let launch = map.launch.point();
        let destination = map.destination.point();
        if *first != launch {
            return Err(MissionError::new(
                INVALID_ROUTE_ENDPOINTS,
                format!(
                    "route must start at launch {} ({}, {})",
                    map.launch.id, launch.x, launch.y
                ),
            ));
        }
        if *last != destination {
            return Err(MissionError::new(
                INVALID_ROUTE_ENDPOINTS,
                format!(
                    "route must end at destination {} ({}, {})",
                    map.destination.id, destination.x, destination.y
                ),
            ));
        }
        for point in &mission.route {
            if !map.bounds.contains(point) {
                return Err(MissionError::new(
                    ROUTE_OUT_OF_BOUNDS,
                    format!(
                        "route waypoint ({}, {}) is outside map bounds",
                        point.x, point.y
                    ),
                ));
            }
        }

        let segments = mission.route.len() - 1;
        for (segment_index, pair) in mission.route.windows(2).enumerate() {
            let a = &pair[0];
            let b = &pair[1];
            for room in &map.rooms {
                match room.zone {
                    Zone::Restricted | Zone::Excluded => {
                        if segment_intersects_polygon(a, b, &room.polygon) {
                            let (code, label) = match room.zone {
                                Zone::Restricted => (RESTRICTED_AREA_CROSSING, "restricted"),
                                Zone::Excluded => (EXCLUDED_AREA_CROSSING, "excluded"),
                                Zone::Allowed => unreachable!(),
                            };
                            return Err(MissionError::new(
                                code,
                                format!(
                                    "route segment {} crosses {label} area {}",
                                    segment_index + 1,
                                    room.id
                                ),
                            ));
                        }
                    }
                    Zone::Allowed => {}
                }
            }
        }
        let allowed_polygons: Vec<&[Point]> = map
            .rooms
            .iter()
            .filter(|room| room.zone == Zone::Allowed)
            .map(|room| room.polygon.as_slice())
            .collect();
        for (segment_index, pair) in mission.route.windows(2).enumerate() {
            let a = &pair[0];
            let b = &pair[1];
            if !segment_stays_within_allowed(a, b, &allowed_polygons) {
                return Err(MissionError::new(
                    OUTSIDE_ALLOWED_AREA,
                    format!(
                        "route segment {} leaves the allowed room areas",
                        segment_index + 1
                    ),
                ));
            }
        }

        let approval = &request.approval;
        if !valid_id(&approval.approval_id) {
            return Err(MissionError::new(
                INVALID_APPROVAL,
                "approvalId must be a bounded visible ASCII id",
            ));
        }
        if approval.expires_at_ms <= approval.approved_at_ms {
            return Err(MissionError::new(
                INVALID_APPROVAL,
                "approval expiresAtMs must be after approvedAtMs",
            ));
        }
        if approval.mission_digest.len() != 64
            || !approval
                .mission_digest
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        {
            return Err(MissionError::new(
                INVALID_APPROVAL,
                "missionDigest must be a lowercase hex SHA-256 digest",
            ));
        }

        let digest = mission_digest(mission);
        if approval.mission_digest != digest {
            return Err(MissionError::new(
                MISSION_MODIFIED,
                format!(
                    "mission digest {} does not match approval digest {}",
                    digest, approval.mission_digest
                ),
            ));
        }
        if now_ms < approval.approved_at_ms {
            return Err(MissionError::new(
                APPROVAL_NOT_YET_VALID,
                format!(
                    "approval is valid from {} ms; current time is {} ms",
                    approval.approved_at_ms, now_ms
                ),
            ));
        }
        if now_ms >= approval.expires_at_ms {
            return Err(MissionError::new(
                APPROVAL_EXPIRED,
                format!(
                    "approval expired at {} ms; current time is {} ms",
                    approval.expires_at_ms, now_ms
                ),
            ));
        }

        self.authorized_requests.insert(request.request_id.clone());
        Ok(Authorization {
            authorized: true,
            request_id: request.request_id.clone(),
            approval_id: approval.approval_id.clone(),
            mission_digest: digest,
            map_id: map.map_id.clone(),
            route_segments_checked: segments,
            policy_id: DEPLOYMENT_POLICY_ID.to_string(),
            motor_outputs: false,
        })
    }

    pub fn authorized_request_count(&self) -> usize {
        self.authorized_requests.len()
    }
}
