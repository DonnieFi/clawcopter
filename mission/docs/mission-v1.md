# Santa's Flyby mission authorization v1

Status: **deterministic offline Rust engine and tests**, not wired to a flight
controller, Gateway, plugin or camera. There is no motor, arming, takeoff,
landing or physical aircraft control in this crate. It is separate from the
NVIDIA OpenShell proof.

## 1. Scenario and map policy

The demo is a virtual, motor-free route on a synthetic anonymized house map
(`mission/maps/synthetic-holly-house-v1.json`, units cm, not a real floor
plan):

- Virtual launch: the **dining-room table** (`dining-room-table`, in
  `dining-room`).
- Destination: the **Christmas tree at the living-room bay window**
  (`living-room-bay-window-tree`, in `living-room`).
- **Kitchen** is `restricted`.
- **Stairs** are `excluded`.

Map validation rejects an invalid or non-synthetic map, including wrong schema
or units, non-positive bounds, duplicate room ids, zero-length/self-intersecting
or zero-area polygons, polygons outside bounds, forbidden rooms overlapping
another room, missing required roles, kitchen not restricted, stairs not
excluded, launch/destination wrong room or outside its room, and non-anonymized
maps. A syntactically malformed map is also rejected.

## 2. Mission and route validation

A mission is `{ schema: "clawcopter.mission.v1", missionId, mapId, route }`
where `route` is an ordered list of integer `{x, y}` waypoints. Authorization
requires, in order:

1. The map validates against the policy above.
2. `requestId` is a bounded visible ASCII id and has not already been
   authorized by this authorizer (`DUPLICATE_REQUEST`).
3. Mission schema/id are valid and `mapId` matches the map (`MAP_MISMATCH`).
4. The route has at least two waypoints with no zero-length segments, starts
   exactly at the launch point and ends exactly at the destination point, and
   every waypoint is inside map bounds.
5. **Every route segment** is tested against every restricted and excluded
   room polygon using closed geometry: an endpoint inside, entry/exit edge
   crossing, or even touching a forbidden corner/edge is rejected. A route
   whose waypoints look allowed but whose connecting segment crosses the
   kitchen fails with `RESTRICTED_AREA_CROSSING`; crossing stairs fails with
   `EXCLUDED_AREA_CROSSING`. Checking only endpoints is insufficient and is
   not used.
6. The approval digest must equal the canonical SHA-256 digest of the exact
   mission (`MISSION_MODIFIED` otherwise). The digest is
   `sha256("clawcopter.mission-digest.v1\n" + serde canonical JSON of mission)`
   binding schema, missionId, mapId and every route coordinate in order.
7. The approval window is checked against caller-supplied `now_ms`: before
   `approvedAtMs` is `APPROVAL_NOT_YET_VALID`; at or after `expiresAtMs` is
   `APPROVAL_EXPIRED` (the boundary is expired). Invalid approval ids,
   non-positive windows or malformed digests are `INVALID_APPROVAL`.
8. Only then is the request id retained and an authorization returned. A
   duplicate request id is rejected on replay; a rejected first attempt does
   not consume the id. `with_seen_request_ids` allows preloading prior ids so
   replay protection can survive caller restart.

Authorization output includes `authorized: true`, request/approval/mission ids,
digest, map id, number of segments checked, policy id and `motorOutputs: false`.
The engine contains no credentials, network calls, node selector or device I/O.
The `mission-check` binary is a bounded (65536-byte) local stdin/stdout checker
for one request; it has no filesystem, network or hardware access.

## 3. Deterministic clock and commands

`MissionAuthorizer::authorize(map, request, now_ms)` takes `now_ms` explicitly;
the pure validator has no system clock. Example valid approval for the demo
mission with route `(200,550) -> (460,350) -> (720,350) -> (1050,420)`:
`mission_digest` is
`784927e686947f08e35a6372b4d947f47bc26a12f446926c155f5e62abbe38ec`.
(Run `cargo test --manifest-path mission/Cargo.toml --workspace --locked` to
verify; the test suite constructs approvals from the canonical digest.)

From the repository root:

```sh
cargo fmt --manifest-path mission/Cargo.toml --all --check
cargo clippy --manifest-path mission/Cargo.toml --workspace --all-targets --locked -- -D warnings
cargo test --manifest-path mission/Cargo.toml --workspace --locked
```

Tests cover valid authorization, kitchen/stair crossings from allowed
waypoints, corner touches, later-segment checking, bounds/endpoints, expired
and not-yet-valid boundaries, modified missions, duplicates, and invalid maps.

## Trusted, one-shot simulation authorization

Only the trusted host may launch **mission-authorize**. The host fixes the
executable and working directory outside the agent sandbox. Provision a private
0700 directory with a persistent spent/ subdirectory and an operator-written
grant.json containing {"map": MissionMap, "request": AuthorizationRequest}.
Issue a unique request ID per grant. Never let the agent choose this directory,
supply the grant, reset spent/, or provide a decision from its own process.

Pass only {"requestId": string, "mission": Mission} on stdin (65,536 bytes max).
The host compares the entire proposal to the grant, checks the approved map and
expiry against host Unix milliseconds and atomically reserves the request ID
before returning success. Require successful exit and ok:true on that direct
child's stdout. A lost response requires a fresh operator grant. The separate
mission-check CLI accepts synthetic clocks and approvals for fixture validation
only; its output is never authority. Neither CLI commands hardware.
