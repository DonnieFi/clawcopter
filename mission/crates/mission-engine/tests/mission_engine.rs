use mission_engine::*;
use serde_json::{json, Value};
use std::io::Write;
use std::process::{Command, Stdio};

const MAP_JSON: &str = include_str!("../../../maps/synthetic-holly-house-v1.json");

fn base_map() -> MissionMap {
    serde_json::from_str(MAP_JSON).expect("fixture map parses")
}

fn valid_route(map: &MissionMap) -> Vec<Point> {
    let launch = map.launch.point();
    let destination = map.destination.point();
    vec![
        launch,
        Point { x: 460, y: 350 },
        Point { x: 720, y: 350 },
        destination,
    ]
}

fn base_mission(map: &MissionMap) -> Mission {
    Mission {
        schema: MISSION_SCHEMA.to_string(),
        mission_id: "santa-flyby-demo-001".to_string(),
        map_id: map.map_id.clone(),
        route: valid_route(map),
    }
}

fn valid_request(map: &MissionMap) -> AuthorizationRequest {
    let mission = base_mission(map);
    let approval = Approval {
        approval_id: "approval-001".to_string(),
        mission_digest: mission_digest(&mission),
        approved_at_ms: 1_000,
        expires_at_ms: 2_000,
    };
    AuthorizationRequest {
        request_id: "request-001".to_string(),
        mission,
        approval,
    }
}

#[test]
fn valid_synthetic_mission_is_authorized_motor_free() {
    let map = base_map();
    let request = valid_request(&map);
    let mut authorizer = MissionAuthorizer::new();
    let result = authorizer
        .authorize(&map, &request, 1_500)
        .expect("valid mission authorizes");
    assert!(result.authorized);
    assert_eq!(result.request_id, "request-001");
    assert_eq!(result.approval_id, "approval-001");
    assert_eq!(result.map_id, "synthetic-holly-house-v1");
    assert_eq!(result.route_segments_checked, 3);
    assert_eq!(
        result.policy_id,
        "santas-flyby-dining-table-to-bay-window-tree-v1"
    );
    assert!(!result.motor_outputs);
    assert_eq!(result.mission_digest, mission_digest(&request.mission));
}

#[test]
fn map_policy_has_dining_launch_tree_destination_restricted_kitchen_excluded_stairs() {
    let map = base_map();
    assert_eq!(map.launch.room_id, "dining-room");
    assert_eq!(map.destination.room_id, "living-room");
    assert_eq!(map.destination.id, "living-room-bay-window-tree");
    let doorway = map
        .rooms
        .iter()
        .find(|room| room.id == "dining-living-doorway")
        .expect("doorway corridor exists");
    assert_eq!(doorway.zone, Zone::Allowed);
    let tree = map
        .rooms
        .iter()
        .find(|room| room.id == "tree-keepout")
        .expect("tree keep-out exists");
    assert_eq!(tree.zone, Zone::Excluded);
    validate_map(&map).expect("fixture map is valid");
}

#[test]
fn approved_dining_doorway_living_tree_observation_route_passes() {
    let map = base_map();
    let mut request = valid_request(&map);
    request.mission.route = vec![
        map.launch.point(),
        Point { x: 460, y: 350 },
        Point { x: 720, y: 350 },
        map.destination.point(),
    ];
    request.approval.mission_digest = mission_digest(&request.mission);
    let mut authorizer = MissionAuthorizer::new();
    let authorization = authorizer
        .authorize(&map, &request, 1_500)
        .expect("approved route stays inside allowed rooms and outside the tree keep-out");
    assert_eq!(authorization.route_segments_checked, 3);
}

#[test]
fn void_space_detour_outside_allowed_rooms_is_rejected() {
    let map = base_map();
    let mut request = valid_request(&map);
    // Avoids restricted kitchen and excluded stairs, but leaves every allowed polygon.
    request.mission.route = vec![
        map.launch.point(),
        Point { x: 10, y: 10 },
        Point { x: 460, y: 350 },
        Point { x: 720, y: 350 },
        map.destination.point(),
    ];
    request.approval.mission_digest = mission_digest(&request.mission);
    let mut authorizer = MissionAuthorizer::new();
    let error = authorizer
        .authorize(&map, &request, 1_500)
        .expect_err("void-space detour rejected");
    assert_eq!(error.code(), OUTSIDE_ALLOWED_AREA);
    assert!(error.message().contains("segment 1"));
}

#[test]
fn requested_void_detour_example_is_rejected() {
    let map = base_map();
    let mut request = valid_request(&map);
    request.mission.route = vec![
        map.launch.point(),
        Point { x: 10, y: 10 },
        map.destination.point(),
    ];
    request.approval.mission_digest = mission_digest(&request.mission);
    let mut authorizer = MissionAuthorizer::new();
    let error = authorizer
        .authorize(&map, &request, 1_500)
        .expect_err("example void detour rejected");
    assert!(
        error.code() == OUTSIDE_ALLOWED_AREA || error.code() == EXCLUDED_AREA_CROSSING,
        "unexpected rejection code {}",
        error.code()
    );
}

#[test]
fn route_cutting_through_tree_keepout_is_rejected() {
    let map = base_map();
    let mut request = valid_request(&map);
    request.mission.route = vec![
        map.launch.point(),
        Point { x: 460, y: 350 },
        Point { x: 720, y: 350 },
        Point { x: 1090, y: 420 },
        map.destination.point(),
    ];
    request.approval.mission_digest = mission_digest(&request.mission);
    let mut authorizer = MissionAuthorizer::new();
    let error = authorizer
        .authorize(&map, &request, 1_500)
        .expect_err("tree keep-out shortcut rejected");
    assert_eq!(error.code(), EXCLUDED_AREA_CROSSING);
    assert!(error.message().contains("tree-keepout"));
    assert!(error.message().contains("segment 3"));
}

#[test]
fn direct_or_detoured_route_crossing_kitchen_is_rejected_even_with_allowed_endpoints() {
    let map = base_map();
    let mut request = valid_request(&map);
    // Middle waypoints are outside the kitchen, but segment 2 crosses it.
    request.mission.route = vec![
        Point { x: 200, y: 550 },
        Point { x: 460, y: 550 },
        Point { x: 720, y: 550 },
        Point { x: 1050, y: 420 },
    ];
    request.approval.mission_digest = mission_digest(&request.mission);
    let mut authorizer = MissionAuthorizer::new();
    let error = authorizer
        .authorize(&map, &request, 1_500)
        .expect_err("kitchen crossing rejected");
    assert_eq!(error.code(), RESTRICTED_AREA_CROSSING);
    assert!(error.message().contains("kitchen"));
    assert!(error.message().contains("segment 2"));
}

#[test]
fn direct_route_through_kitchen_is_rejected() {
    let map = base_map();
    let mut request = valid_request(&map);
    request.mission.route = vec![map.launch.point(), map.destination.point()];
    request.approval.mission_digest = mission_digest(&request.mission);
    let mut authorizer = MissionAuthorizer::new();
    let error = authorizer
        .authorize(&map, &request, 1_500)
        .expect_err("direct route crosses kitchen");
    assert_eq!(error.code(), RESTRICTED_AREA_CROSSING);
}

#[test]
fn route_crossing_stairs_is_rejected() {
    let map = base_map();
    let mut request = valid_request(&map);
    request.mission.route = vec![
        Point { x: 200, y: 550 },
        Point { x: 460, y: 200 },
        Point { x: 720, y: 200 },
        Point { x: 1050, y: 420 },
    ];
    request.approval.mission_digest = mission_digest(&request.mission);
    let mut authorizer = MissionAuthorizer::new();
    let error = authorizer
        .authorize(&map, &request, 1_500)
        .expect_err("stairs crossing rejected");
    assert_eq!(error.code(), EXCLUDED_AREA_CROSSING);
    assert!(error.message().contains("stairs"));
}

#[test]
fn touching_restricted_corner_is_a_crossing() {
    let map = base_map();
    let mut request = valid_request(&map);
    // Segment passes through the kitchen corner at (480, 400).
    request.mission.route = vec![
        Point { x: 200, y: 550 },
        Point { x: 460, y: 380 },
        Point { x: 500, y: 420 },
        Point { x: 720, y: 350 },
        Point { x: 1050, y: 420 },
    ];
    request.approval.mission_digest = mission_digest(&request.mission);
    let mut authorizer = MissionAuthorizer::new();
    let error = authorizer
        .authorize(&map, &request, 1_500)
        .expect_err("corner touch rejected");
    assert_eq!(error.code(), RESTRICTED_AREA_CROSSING);
}

#[test]
fn later_invalid_segment_is_still_checked() {
    let map = base_map();
    let mut request = valid_request(&map);
    request.mission.route = vec![
        Point { x: 200, y: 550 },
        Point { x: 460, y: 350 },
        Point { x: 720, y: 350 },
        Point { x: 720, y: 550 },
        Point { x: 460, y: 550 },
        Point { x: 1050, y: 420 },
    ];
    request.approval.mission_digest = mission_digest(&request.mission);
    let mut authorizer = MissionAuthorizer::new();
    let error = authorizer
        .authorize(&map, &request, 1_500)
        .expect_err("later segment rejected");
    assert_eq!(error.code(), RESTRICTED_AREA_CROSSING);
}

#[test]
fn route_out_of_bounds_and_endpoint_mismatches_are_rejected() {
    let map = base_map();
    let mut authorizer = MissionAuthorizer::new();

    let mut request = valid_request(&map);
    request.mission.route = vec![
        Point { x: 200, y: 550 },
        Point { x: 1260, y: 350 },
        Point { x: 1050, y: 420 },
    ];
    request.approval.mission_digest = mission_digest(&request.mission);
    assert_eq!(
        authorizer
            .authorize(&map, &request, 1_500)
            .unwrap_err()
            .code(),
        ROUTE_OUT_OF_BOUNDS
    );

    let mut request = valid_request(&map);
    request.request_id = "request-endpoints".to_string();
    request.mission.route = vec![
        Point { x: 201, y: 550 },
        Point { x: 460, y: 350 },
        Point { x: 720, y: 350 },
        Point { x: 1050, y: 420 },
    ];
    request.approval.mission_digest = mission_digest(&request.mission);
    assert_eq!(
        authorizer
            .authorize(&map, &request, 1_500)
            .unwrap_err()
            .code(),
        INVALID_ROUTE_ENDPOINTS
    );

    let mut request = valid_request(&map);
    request.request_id = "request-short".to_string();
    request.mission.route = vec![Point { x: 200, y: 550 }];
    request.approval.mission_digest = mission_digest(&request.mission);
    let error = authorizer.authorize(&map, &request, 1_500).unwrap_err();
    assert_eq!(error.code(), INVALID_MISSION);
}

#[test]
fn expired_and_not_yet_valid_approvals_are_rejected_at_boundary() {
    let map = base_map();
    let request = valid_request(&map);

    let mut authorizer = MissionAuthorizer::new();
    assert_eq!(
        authorizer
            .authorize(&map, &request, 999)
            .unwrap_err()
            .code(),
        APPROVAL_NOT_YET_VALID
    );
    assert_eq!(
        authorizer
            .authorize(&map, &request, 2_000)
            .unwrap_err()
            .code(),
        APPROVAL_EXPIRED
    );
    // Still valid one millisecond before expiry.
    assert!(authorizer.authorize(&map, &request, 1_999).is_ok());
}

#[test]
fn modified_mission_does_not_match_old_approval_digest() {
    let map = base_map();
    let request = valid_request(&map);

    let mut modified = request.clone();
    modified.request_id = "request-modified".to_string();
    modified.mission.route[1] = Point { x: 461, y: 350 };
    let mut authorizer = MissionAuthorizer::new();
    let error = authorizer
        .authorize(&map, &modified, 1_500)
        .expect_err("modified route rejected");
    assert_eq!(error.code(), MISSION_MODIFIED);

    let mut modified_id = request.clone();
    modified_id.request_id = "request-renamed".to_string();
    modified_id.mission.mission_id = "santa-flyby-demo-002".to_string();
    assert_eq!(
        authorizer
            .authorize(&map, &modified_id, 1_500)
            .unwrap_err()
            .code(),
        MISSION_MODIFIED
    );

    let mut wrong_map = request.clone();
    wrong_map.request_id = "request-wrong-map".to_string();
    wrong_map.mission.map_id = "other-map".to_string();
    assert_eq!(
        authorizer
            .authorize(&map, &wrong_map, 1_500)
            .unwrap_err()
            .code(),
        MAP_MISMATCH
    );
}

#[test]
fn duplicate_request_id_is_rejected_after_first_authorization() {
    let map = base_map();
    let request = valid_request(&map);
    let mut authorizer = MissionAuthorizer::new();

    assert!(authorizer.authorize(&map, &request, 1_500).is_ok());
    let error = authorizer
        .authorize(&map, &request, 1_500)
        .expect_err("replay rejected");
    assert_eq!(error.code(), DUPLICATE_REQUEST);
    assert_eq!(authorizer.authorized_request_count(), 1);

    // A rejected first attempt does not consume the request id.
    let mut bad = request.clone();
    bad.request_id = "request-retry".to_string();
    bad.approval.expires_at_ms = bad.approval.approved_at_ms;
    assert_eq!(
        authorizer.authorize(&map, &bad, 1_500).unwrap_err().code(),
        INVALID_APPROVAL
    );
    assert_eq!(authorizer.authorized_request_count(), 1);
}

#[test]
fn fresh_authorizer_can_authorize_same_request_but_preloaded_ids_replay_reject() {
    let map = base_map();
    let request = valid_request(&map);
    let mut second = MissionAuthorizer::new();
    assert!(second.authorize(&map, &request, 1_500).is_ok());

    let mut preloaded = MissionAuthorizer::with_seen_request_ids(["request-001"]);
    assert_eq!(
        preloaded
            .authorize(&map, &request, 1_500)
            .unwrap_err()
            .code(),
        DUPLICATE_REQUEST
    );
}

#[test]
fn invalid_maps_are_rejected() {
    let base = base_map();
    let cases: Vec<(&str, MissionMap)> = vec![
        ("not-synthetic", {
            let mut map = base.clone();
            map.synthetic = false;
            map
        }),
        ("not-anonymized", {
            let mut map = base.clone();
            map.anonymized = false;
            map
        }),
        ("wrong-schema", {
            let mut map = base.clone();
            map.schema = "clawcopter.mission-map.v2".to_string();
            map
        }),
        ("wrong-units", {
            let mut map = base.clone();
            map.units = "m".to_string();
            map
        }),
        ("bad-bounds", {
            let mut map = base.clone();
            map.bounds.min_x = 1200;
            map
        }),
        ("duplicate-room", {
            let mut map = base.clone();
            let mut duplicate = map.rooms[0].clone();
            duplicate.id = "living-room".to_string();
            map.rooms.push(duplicate);
            map
        }),
        ("self-intersecting-polygon", {
            let mut map = base.clone();
            map.rooms[2].polygon = vec![
                Point { x: 480, y: 400 },
                Point { x: 680, y: 700 },
                Point { x: 680, y: 400 },
                Point { x: 480, y: 700 },
            ];
            map
        }),
        ("polygon-outside-bounds", {
            let mut map = base.clone();
            map.rooms[0].polygon[0].x = -1;
            map
        }),
        ("kitchen-not-restricted", {
            let mut map = base.clone();
            map.rooms[2].zone = Zone::Allowed;
            map
        }),
        ("stairs-not-excluded", {
            let mut map = base.clone();
            map.rooms[3].zone = Zone::Restricted;
            map
        }),
        ("missing-kitchen", {
            let mut map = base.clone();
            map.rooms.remove(2);
            map
        }),
        ("restricted-overlaps-allowed", {
            let mut map = base.clone();
            map.rooms[2].polygon = vec![
                Point { x: 400, y: 400 },
                Point { x: 680, y: 400 },
                Point { x: 680, y: 700 },
                Point { x: 400, y: 700 },
            ];
            map
        }),
        ("launch-outside-dining", {
            let mut map = base.clone();
            map.launch.x = 460;
            map
        }),
        ("destination-wrong-room", {
            let mut map = base.clone();
            map.destination.room_id = "dining-room".to_string();
            map
        }),
    ];

    for (name, map) in cases {
        let error = validate_map(&map).expect_err(name);
        assert_eq!(error.code(), INVALID_MAP, "case {name}");
    }
}

#[test]
fn digest_is_deterministic_and_binds_route_order_and_coordinates() {
    let map = base_map();
    let mission = base_mission(&map);
    let digest = mission_digest(&mission);
    assert_eq!(digest.len(), 64);
    assert!(digest.bytes().all(|b| b.is_ascii_hexdigit()));
    assert_eq!(digest, mission_digest(&mission.clone()));

    let mut changed = mission.clone();
    changed.route.swap(1, 2);
    assert_ne!(digest, mission_digest(&changed));

    let mut changed = mission.clone();
    changed.route[1].x += 1;
    assert_ne!(digest, mission_digest(&changed));

    let mut changed = mission.clone();
    changed.mission_id.push_str("-x");
    assert_ne!(digest, mission_digest(&changed));
}

#[test]
fn mission_check_cli_is_bounded_and_reports_policy_results() {
    let map = base_map();
    let request = valid_request(&map);
    let input = json!({
        "map": map,
        "request": request,
        "nowMs": 1_500,
        "seenRequestIds": []
    });

    let mut child = Command::new(env!("CARGO_BIN_EXE_mission-check"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn mission-check");
    child
        .stdin
        .take()
        .expect("stdin")
        .write_all(input.to_string().as_bytes())
        .expect("write input");
    let output = child.wait_with_output().expect("wait");
    assert!(output.status.success());
    let response: Value = serde_json::from_slice(&output.stdout).expect("json output");
    assert_eq!(response["ok"], json!(true));
    assert_eq!(response["result"]["authorized"], json!(true));
    assert_eq!(response["result"]["motorOutputs"], json!(false));

    let replay_input = json!({
        "map": base_map(),
        "request": valid_request(&base_map()),
        "nowMs": 1_500,
        "seenRequestIds": ["request-001"]
    });
    let mut child = Command::new(env!("CARGO_BIN_EXE_mission-check"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn mission-check");
    child
        .stdin
        .take()
        .expect("stdin")
        .write_all(replay_input.to_string().as_bytes())
        .expect("write input");
    let output = child.wait_with_output().expect("wait");
    assert!(output.status.success());
    let response: Value = serde_json::from_slice(&output.stdout).expect("json output");
    assert_eq!(response["ok"], json!(false));
    assert_eq!(response["error"]["code"], json!("DUPLICATE_REQUEST"));
}

#[test]
fn host_grant_cannot_be_forged_or_replayed() {
    let root = std::env::temp_dir().join(format!("flyby-grant-{}", std::process::id()));
    std::fs::create_dir(&root).unwrap();
    let map = base_map();
    let mut request = valid_request(&map);
    let proposal = json!({"requestId":request.request_id,"mission":request.mission});
    let run = |input: &Value| {
        let mut child = Command::new(env!("CARGO_BIN_EXE_mission-authorize"))
            .current_dir(&root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(input.to_string().as_bytes())
            .unwrap();
        let out = child.wait_with_output().unwrap();
        let response: Value = serde_json::from_slice(&out.stdout).unwrap();
        assert_eq!(response["ok"], out.status.success());
        response
    };
    let save = |req: &AuthorizationRequest| {
        std::fs::write(
            root.join("grant.json"),
            json!({"map":map,"request":req}).to_string(),
        )
        .unwrap()
    };
    assert_eq!(run(&proposal)["error"]["code"], "NO_GRANT");
    save(&request);
    assert!(!run(&proposal)["ok"].as_bool().unwrap());
    request.approval.expires_at_ms = u64::MAX;
    save(&request);
    for field in ["map", "approval", "nowMs", "seenRequestIds"] {
        let mut forged = proposal.clone();
        forged[field] = json!(1);
        assert_eq!(run(&forged)["error"]["code"], "INVALID_REQUEST");
    }
    let mut changed = proposal.clone();
    changed["mission"]["missionId"] = json!("other");
    assert_eq!(run(&changed)["error"]["code"], "NOT_APPROVED");
    assert_eq!(run(&proposal)["error"]["code"], "STATE_ERROR");
    std::fs::create_dir(root.join("spent")).unwrap();
    assert_eq!(run(&proposal)["ok"], true);
    assert_eq!(run(&proposal)["error"]["code"], "DUPLICATE_REQUEST");
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn denied_detour_preserves_original_approval_and_request_slot() {
    let map = base_map();
    let original = valid_request(&map);
    let mut changed = original.clone();
    changed.mission.route[1].x += 1;
    let mut authorizer = MissionAuthorizer::new();
    let error = authorizer.authorize(&map, &changed, 1500).unwrap_err();
    assert_eq!(error.code(), MISSION_MODIFIED);
    let accepted = authorizer.authorize(&map, &original, 1500).unwrap();
    assert_eq!(accepted.mission_digest, original.approval.mission_digest);
}
