# ClawCopter native widget (source)

Native OpenClaw Control UI dashboard widget source for plugin id **`clawcopter`**.
It is a read-only gallery/dashboard view for `clawcopter.telemetry`; it does not
send commands, drive motors, or install itself.

## Modes

### Live default

Unless an explicit `fixture` widget prop is present, the widget calls:

```js
await context.host.request("clawcopter.telemetry", {})
await context.host.request("clawcopter.inspection", {})
```

with no other parameters. Telemetry is polled on the 1000 ms non-overlapping
cadence below; inspection host delivery is polled on the same cadence with its
own 3000 ms deadline and no retry queue. An unavailable, failed, untrusted or
malformed inspection delivery is shown as unavailable host delivery and never
substituted with fixtures.

The telemetry response is expected to be:

```json
{
  "online": true,
  "info": {},
  "status": {},
  "wifi": {},
  "estimator": {},
  "diagnostics": {}
}
```

Each command payload is a raw object or `null`. Payloads are validated against
the v1 shapes in `docs/contract/telemetry-v1.md` before display:
`info`/`status`/`wifi` use their standard read fields, `estimator` requires
`schema: "clawcopter.estimator.v1"`, and `diagnostics` requires
`schema: "clawcopter.diagnostics.v1"`. Both custom payloads must keep
`simulated: true` and `motorOutputs: false`.

- `online !== true`, a rejected request, or a missing/unusable host API shows
  **offline/unavailable**. No fixtures are substituted.
- `estimator` is preferred for the simulated-flight section and quadcopter
  graphic; if no valid estimator snapshot exists, a valid
  `diagnostics.simulation` payload is used and labeled as that source.
- `status.battery.level: null` is never shown as a measured battery. The widget
  says `Not reported by v1`.
- Real board diagnostics and synthetic flight data are always visually and
  textually separate: **BOARD DIAGNOSTICS — REAL** vs
  **SIMULATED FLIGHT — SYNTHETIC**.

The widget also renders:

- **Connection health** (`CONNECTION HEALTH — LIVE LINK`) with gateway poll
  status, board link, Wi-Fi connectivity, RSSI, gateway reachability/auth, and
  the last failure reason. Fixture mode labels this strip
  `CONNECTION HEALTH — SYNTHETIC FIXTURE`.
- **Flight instruments** (`FLIGHT INSTRUMENTS — SIMULATED`) for altitude,
  compass heading (yaw normalized to 000–359°), and roll/pitch attitude.
  Values are driven by the same validated synthetic estimator snapshot as the
  quadcopter graphic and freeze or clear with its state.
- **Recorded video**: choose one or more local MP4 files, select a clip and press
  Play. The browser supplies the decoder. There is no upload, autoplay or
  telemetry synchronization. **Clear local media** releases the video and photo
  object URLs. The separate live camera panel remains marked `NO FEED`.
- **Compare local photos**: select a JPEG or PNG for each side. Drag the wipe or
  use the arrow keys. This manual comparison does not enter the verified
  inspection record, change the finding or grant a pass.
- **Reconstructed route**: the optional `housePlan` mount prop accepts raw room
  polygons, openings (including the dining partition), a launch table and
  timed waypoints in metres with Y up. Keep private geometry out of saved
  dashboard configuration. Invalid plans disable the map, not the player.
  Without a plan the built-in layout is an estimate, not a survey.
  Replaying a path does not authorize it or imply physical clearance.

### Explicit fixture prop

Fixtures are entered only when the widget receives a `fixture` prop, for example:

```json
{ "fixture": "fresh-hover" }
```

In fixture mode the widget makes **zero** `host.request` calls and labels every
reading with a `FIXTURE DATA — simulated board, no hardware connected` banner.
Invalid fixture names fall back to `fresh-hover` within fixture mode only.
Inspection rehearsal fixtures remain explicit `SYNTHETIC FIXTURE` presentation.

## Lifecycle, freshness, and deadlines

- Poll cadence: **1000 ms**, never overlapping. A request still in flight blocks
  the next poll.
- Request deadline: **3000 ms** local finite deadline. On timeout the widget
  marks the data offline/frozen and does **not** retry that invocation; late
  completions are ignored.
- Freshness window: **2000 ms inclusive**. A source received at `t` is fresh at
  `t + 2000` and stale at `t + 2001`. Simulated-flight freshness is measured
  from the last `samples` counter advancement instead of receipt time, so a
  repeated equal sample leaves the simulation stale while board health can stay
  live. Simulator progress or a confirmed reboot (diagnostics uptime regression)
  refreshes it.
- Link loss or request failure marks data **offline immediately** and forces
  retained snapshots stale. Reconnect alone never makes old data fresh; only a
  new valid completion for that source starts a new receipt freshness window,
  and simulated flight also requires counter progress or a confirmed reboot.
- Malformed or unsupported payloads are rejected and do not replace the last
  valid snapshot. A request returning only `null` payloads updates nothing;
  retained readings age toward stale.
- Dispose and `signal` abort clear timers, unsubscribe from host updates, cancel
  both deadlines, ignore late responses, and remove only this widget's nodes.

## Inspection presentation

- **Trusted host delivery**: live mode reads `{ ok, schema:
  "clawcopter.inspection-delivery.v1", available, trustedHost, deliveredAt,
  record, verification }` from `clawcopter.inspection`. `available: false`,
  `ok: false`, a missing/invalid delivery field or a rejected request is shown
  as `UNAVAILABLE` without keeping a partially trusted record. Explicit
  `inspection` / `inspectionVerification` props remain for tests and
  non-production mounting; native JSON file import is always
  `IMPORTED / REPLAY`.
- **Simulated prototype scope**: `evidenceScope:
  "simulated-enforcement-synthetic"` with a matching
  `clawcopter.inspection-verification.v1` envelope whose `simulated` is `true`
  shows `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT`,
  `SIMULATED ENFORCEMENT · NOT OPENSHELL` and
  `SIMULATED EACCES (13) · NOT OPENSHELL`. It always reports `passed: false`,
  `hostVerified: false` and `securityDemonstrated: false`. Fixture scope stays
  `SYNTHETIC FIXTURE` even if an envelope insists otherwise; fixture integrity
  is never rendered as host verified. Genuine `openshell-captured` and
  `recorded-photo` host-verified behavior remains distinct.
- **Canonical observation binding**: the widget exports
  `computeOrderedObservationsSha256` / `orderedObservationsMessage`, validates
  the fixed contract vector, recomputes the ordered observation digest from
  the before/after IDs and SHA-256 values, and compares it with both
  `record.approvedObservationsSha256` and the envelope. Envelope `finding`
  fields must match the structured finding. Browser byte verification rejects
  swapped observation image bytes even when roles, order, hashes and the
  envelope look unchanged.
- **Evidence separation**: inspection panels never claim `LIVE DEVICE`; board
  diagnostics, simulated flight/motion, reconstructed house playback, local
  recorded media, and synthetic/simulated inspection evidence stay distinct.
  When the inspection record carries a host-authorised virtual route, the house
  panel shows that approved simulation route state while kitchen/stairs remain
  denied and no physical flight is claimed.
- **Narrow dashboard tiles**: the root is an inline-size container; container
  queries at 420 px and below (plus a media-query fallback) collapse decision
  grids and decision rows to one column with `min-width: 0`,
  `overflow-wrap: anywhere` and wrapping badges/hashes/buttons. Offline Chrome
  measurement at 360 px and 380 px tile widths reports no clipped elements.

## Quadcopter graphic

The SVG quadcopter responds only to available valid estimator readings:
`altitudeM`, `rollDeg`, `pitchDeg`, `yawDeg`, `phase`, and `estimatorReady`.
Altitude changes the craft offset/scale and shadow; roll/pitch offset it slightly;
yaw rotates it. Rotors animate only while the simulated source is fresh, the
estimator is not marked not-ready, and the phase is not `ground`. Animations stop
when data is stale, offline, unavailable, or when `prefers-reduced-motion` is set.
The graphic has an accessible `aria-label` and is always labeled as simulated —
it is not a real airframe view.

## Flight instruments and FPV layout

The three instruments sit on dark, grid-lined HUD surfaces with monospace
numeric readouts in an FPV-style visual identity:

- **Altitude** — numeric metres plus a vertical tape marker scaled over the
  estimator's 0–1.2 m range.
- **Heading** — normalized compass heading plus a cardinal strip marker.
- **Attitude** — signed roll/pitch readout plus an artificial-horizon line
  that rotates and offsets with the simulated orientation.

The camera placeholder uses the same HUD frame. The hero, diagnostic groups,
instrument grid, and connection strip use responsive grids that collapse to a
single column on narrow dashboard columns. Instruments remain labelled
`SYNTHETIC` in live mode and `FIXTURE · SYNTHETIC` in fixture mode; they are
never presented as measured airframe flight.

## Exact host API used

Verified against the installed OpenClaw Control UI SDK
(`src/plugin-sdk/control-ui.ts`), the installed `oc-family-pack` gallery widget,
and the native `extensions/workboard` widget registrations.

- Browser entry default export: `{ id: "clawcopter", activate(host) }`.
- `host.ui.registerWidget({ id, label, mount })` returns a disposer.
  - `id`: `clawcopter-telemetry`
  - `label`: `ClawCopter telemetry`
  - `mount(container, context)` returns `{ update(next), dispose() }`.
- `context` supplies:
  - `context.props.widget.props.fixture` for the explicit fixture prop.
  - `context.host.request(method, params)` for Gateway requests.
  - `context.host.connection.connected` / `.canRead` to avoid live calls when
    the Gateway is disconnected or read access is denied.
  - `context.host.subscribe(listener)` for connection-change re-checks plus the
    returned unsubscribe disposer.
  - `context.signal` for view retirement.
- `activate` returns the registration disposer.

In live mode the widget uses only `clawcopter.telemetry` and
`clawcopter.inspection`, both with `{}` parameters. It never calls either
method in fixture mode.

## Files

- `src/control-ui.js` — plugin entry, DOM/SVG rendering, polling controller,
  deadline wrapper, injected scoped CSS.
- `src/live.js` — live response validation, retained-source state model,
  per-source freshness, live view model.
- `src/telemetry.js` — explicit fixture scenarios and fixture view model.
- `src/inspection.js` — inspection evidence view model, trust/provenance
  separation, additive field validation, observation resource checks.
- `src/inspection-fixtures.js` — deterministic synthetic rehearsal records and
  images (never photographic or host-verified).
- `test/control-ui.test.js` — mount/lifecycle, live default, failure, reconnect,
  explicit fixture isolation, no-overlap polling, graphic attributes, flight
  instruments, connection health, reserved camera viewport.
- `test/inspection.test.js` — positive and negative inspection evidence cases.
- `test/inspection-presentation.test.js` — native DOM presentation, import
  isolation, observation images, rehearsal states and negative states.
- `test/north-pole-presentation.test.js` — host inspection delivery, canonical
  observation digest vector, simulated/offline labels, envelope binding
  negatives, fixture upgrade refusal, host route agreement and narrow CSS
  container checks.
- `test/live-cycle.test.js` — two complete 24-second synthetic cycles and
  frozen equal-sample detection.
- `test/live.test.js` — schema validation, 2000/2001 ms freshness boundary,
  offline/reconnect rules, malformed payload handling, timeout wrapper.
- `test/telemetry.test.js` — fixture labeling and states.
- `test/fake-dom.js` — dependency-free DOM stub.
- `PACKAGING.md` — bundle/manifest guidance for embedding in plugin `clawcopter`.

## Run tests offline

```bash
cd widget
npm ci            # installs the pinned @anomaly/tear devDependency
node --test test/*.test.js
```

The tests use Node's built-in runner, a local DOM stub, and `@anomaly/tear` for
property-based checks. Live tests stub `host.request`; no live Gateway, board,
or network calls are made.

## Scope

`widget/src/` is the canonical browser UI source for the native OpenClaw
Dashboard widget. `node widget/sync-browser.mjs` syncs it into `plugin/browser/`
and the immutable hashed Control UI bundle is built into
`plugin/dist/control-ui/` per `PACKAGING.md` and `plugin/PACKAGING.md`.
