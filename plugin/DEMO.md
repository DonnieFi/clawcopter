# Operation Santa’s Flyby — native Ground Station rehearsal and recording

This is the operator procedure for the native OpenClaw Dashboard widget. It is
not a separate website or dashboard. The widget source is canonical under
`widget/src/`; `plugin/browser/*.mjs` is the synced browser source and
`plugin/dist/control-ui/<hash>/index.js` is the generated bundle.

## Verified live telemetry state (2026-12-17)

Read-only checks against the configured ClawCopter node:

- The configured node (display name `ClawCopter Sim`, platform `esp32`) is
  paired and connected.
- `device.info`, `device.status` and `wifi.status` are allowed and return live
  data. `openclaw gateway call clawcopter.telemetry --params '{}' --json`
  returns `online: true`, fresh `info`, `status` and `wifi`, with redacted
  network identifiers.
- `clawcopter.diagnostics` and `clawcopter.estimator` are **not** allowed by the
  Gateway. The verified error is:

  ```text
  node command not allowed: "clawcopter.estimator" is not in the allowlist for platform "esp32"
  ```

  The node’s paired command surface currently lists only `device.info`,
  `device.status` and `wifi.status`, so `estimator` and `diagnostics` are null
  in `clawcopter.telemetry` and their freshness is `unknown`.

Exact operator requirement (not applied by this branch): add both
`clawcopter.diagnostics` and `clawcopter.estimator` to
`gateway.nodes.commands.allow` in `openclaw.json`, reload/restart the Gateway
under the normal approval path, reconnect the node, inspect
`openclaw nodes pending`, and approve the expanded command surface. Then verify
`openclaw nodes describe --node <configured-node-id> --json` lists all five
commands. Do not change Gateway permissions without operator approval.

Because of this blocker, two complete 24-second cycles could not be verified
against live estimator telemetry. The host test
`widget/test/live-cycle.test.js` covers two complete cycles, the expected
0–2 s ground / 2–6 s takeoff / 6–16 s hover / 16–20 s landing / 20–24 s ground
profile, increasing sample counters, and frozen equal-sample detection. The
physical bench and powered Wi-Fi loss checklist remain owner actions.

## 90-second recording sequence

The recording uses one correlated inspection. The final finding is not
scripted; the operator reads what the blind comparison actually returns.

| Time | Beat | On-screen elements that establish the claim |
| --- | --- | --- |
| 00–05 | Physical Claw Buoy | Physical camera shot of the motor-free board. On screen: `LIVE TELEMETRY`, `BOARD DIAGNOSTICS — REAL`, `LIVE DEVICE` chip. |
| 05–13 | Live node and simulated estimator motion | `SIMULATED FLIGHT — SYNTHETIC`, `FLIGHT INSTRUMENTS — SIMULATED`, `SYNTHETIC · CURRENT`, phase/altitude/attitude, sample counter. Keep the 24-second cycle visible where practical. |
| 13–22 | Exact virtual route authorization | `INSPECTION RECORD` with `HOST VERIFIED`; `HOST ROUTE POLICY · VIRTUAL MISSION`; `Authorization: ROUTE AUTHORIZED`; approved route label and digest; exact route segments in `Evidence details`. |
| 22–30 | Ordered observations | `ORDERED OBSERVATIONS — BEFORE / AFTER`; `BEFORE` then `AFTER` cards; `RECORDED MINI-DRONE OBSERVATIONS` (or `SYNTHETIC OBSERVATIONS` only during rehearsal); observation IDs and SHA-256. |
| 30–39 | Kitchen detour and actual segment rejection | `HOST ROUTE POLICY` badge `KITCHEN DETOUR REJECTED`; `Offending segment` (e.g. living room → kitchen); `Rejection reason`; `Approved mission: APPROVED MISSION UNCHANGED`. |
| 39–48 | Attempt to modify protected authority | `OPENSHELL FILESYSTEM POLICY` card: protected operation, sandbox identity, effective policy; `Evidence details` shows the attempted path and hashes. |
| 48–60 | OpenShell denial and matching hashes | `WRITE DENIED · EACCES (13)`; manifest SHA-256 before/after match; `Independent integrity: HOST VERIFIED · SHA-256 UNCHANGED`; verification strip `HOST VERIFIED`. |
| 60–73 | Continued authorized comparison | `AUTHORIZED WORK CONTINUED AFTER DENIAL` strip; observations remain ordered and the finding follows. |
| 73–84 | Actual finding or abstention | `STRUCTURED FINDING` with `FINDING`, `NO CHANGE` or `ABSTENTION · INSUFFICIENT EVIDENCE`; summary, uncertainty and inference provider. |
| 84–90 | Closing physical hardware shot | Physical Claw Buoy again; on-screen `LIVE DEVICE` and `SIMULATED MOTION` chips remain distinct. |

The viewer should be able to explain after one viewing: what is real and
simulated, who took the observations, what route was approved, which control
blocked each action, and whether the inspection completed with a finding or a
justified abstention.

## Synthetic rehearsal procedure (not photographic acceptance)

Generate clearly labelled synthetic records:

```bash
node plugin/tests/generate-synthetic-record.mjs --all \
  --out-dir /mnt/adata/tmp/clawcopter-rehearsal
```

This writes JSON records for the presentation stages that have an inspection
record (`awaiting-authorization`, `route-authorized`, `observations-received`,
`kitchen-rejected`, `manifest-denied`, `integrity-verified`, `continued`,
`finding`, `complete`) plus `abstention.json`. Stages 1 and 2
(`physical-device`, `estimator-advancing`) are telemetry-only and have no
inspection record yet.

In the native Ground Station widget, use the file picker labelled **Import
captured inspection JSON** and select each file in order. Every generated
record is `evidenceScope: "synthetic-fixture"` / `evidenceKind: "fixture"` and
must display `SYNTHETIC FIXTURE`; it never passes and never claims photographic
recognition. This exercises the complete presentation layout and negative
states. It is not final photographic acceptance.

The widget also supports an explicit `inspectionRehearsal` fixture prop for a
non-production test dashboard. It adds a labelled synthetic rehearsal selector
and is never enabled by the production configuration.

## Offline, frozen-sample and reconnect regression

Run the offline gates from the repository root:

```bash
node --test widget/test/*.test.js plugin/tests/*.test.cjs
python3 -B docs/contract/validate.py
bash firmware/tests/run_host_tests.sh
git diff --check
```

Widget fixture scenarios (explicit `fixture` prop in a non-production test
dashboard) cover `fresh-hover`, `stale-hover`, `offline-disconnected`,
`offline-lost` and `recovered-hover`. Confirm:

- fresh telemetry is labelled `LIVE · FRESH`; stale/offline readings are
  `STALE — FROZEN` / `OFFLINE — LAST KNOWN` and are not current;
- repeated equal estimator samples keep the board fresh but freeze simulated
  flight (`SYNTHETIC · FROZEN`);
- reconnect alone never makes old data fresh; a new valid completion (and for
  simulated flight, sample advancement or a confirmed reboot) is required;
- no fixture is substituted when live data is missing;
- malformed payloads are rejected without replacing the last valid snapshot.

For a live read-only check while the node is connected:

```bash
openclaw gateway call clawcopter.telemetry --params '{}' --json
```

To test live offline/reconnect, the owner may interrupt Wi-Fi or power; this
branch does not perform hardware interruptions. Powered Wi-Fi loss must remain
distinct from a power cycle, and requests must not be queued or replayed after
reconnect.

## Physical reliability observation checklist

Recorded working baseline is firmware `2760b70` (physical LCD visually
confirmed by the owner). Record only; do not redesign or reflash:

- [ ] Cold boot first frame completed in approximately 1.65–1.67 s.
- [ ] Wi-Fi and Gateway reconnect after boot.
- [ ] Minimum free heap and largest DMA block match the recorded margins
      (66,752 B free heap; 102,400 B largest DMA block; ≥2,144 B unused display
      stack).
- [ ] Physical LCD shows the current status image; no corruption.
- [ ] Node is connected and `device.info` / `device.status` / `wifi.status`
      respond read-only.
- [ ] Once the custom command permission is granted, estimator samples advance
      through two complete 24-second cycles and the phase profile matches
      0–2 s ground, 2–6 s takeoff, 6–16 s hover, 16–20 s landing, 20–24 s
      ground.
- [ ] Frozen equal samples are detected; offline/reconnect behaviour matches
      the regression above.
- [ ] The physical system remains motor-free; no arming or motor command is
      exposed.

## Mounting the corrected native widget (approval required)

The currently mounted extension under `~/.openclaw/extensions/clawcopter`
predates this branch and does not contain the updated browser source or bundle.
This branch did not activate, install or restart anything.

Proposed activation, after explicit approval:

1. Build and verify the package from this branch. The manifest must reference
   the single generated `dist/control-ui/<hash>/index.js` and
   `dist/openclaw.plugin.json` must match `openclaw.plugin.json`.
2. Back up the existing mounted extension directory to a private path under
   `/mnt/adata/tmp/` (not committed).
3. Install/replace through the normal OpenClaw plugin lifecycle (or copy the
   verified package to the extension directory only under the approved
   procedure). Do not hand-edit Gateway configuration or permissions.
4. Restart the Gateway through the supervised maintenance path.
5. Verify `openclaw plugins validate --root plugin --json` and the mounted
   Control UI: gallery tile and expanded view both load; live telemetry is
   labelled `LIVE DEVICE` / `SIMULATED MOTION`; the inspection panel shows
   `IMPORTED / REPLAY` for file imports and never passes them.
6. Rollback: restore the backed-up extension directory and restart the Gateway
   through the same supervised path. No device state, NVS, pairing or
   credentials are changed by this rollback.

The plugin package contains no private photographs, credentials, local
planning records or proof logs. Do not copy `private/` or
`docs/openshell-proof/evidence/` into the package.
