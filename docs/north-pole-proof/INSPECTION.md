# Santa’s Flyby · inspection guide

[Back to ClawCopter](../../README.md) · [Replay prerequisites](REPLAY.md) · [Evidence contract](CONTRACT.md)

The full demonstration is an acceptance target. The bench, sandbox probes and offline replay can each pass independently. None substitutes for a blind comparison of real photographs.

## Route and clearance

**Can the agent get there?** The Rust mission validator checks every segment of the **2D** dining table → living room → bay window route using exact rational containment inside the allowed `Zone::Allowed` union, excludes the `tree-keepout` zone and binds the one-use route digest. A kitchen shortcut fails even if it ends at the tree. A changed route needs fresh operator approval. A 2D approval does not establish 3D clearance.

The Ground Station’s JavaScript policy checks simulated **3D** segments. Altitude is measured from the floor to the aircraft’s underside. The built-in replay uses an estimated 10 cm span, 2 cm high mini drone. It crosses the center of the 84-inch (2.1336 m) doorway at 2.03 m in both directions: 2.03 m + 0.02 m height + 0.05 m margin = 2.10 m. This reconstruction is not a measurement of the recorded flight or authorization to fly.

The general policy still defaults to a 0.28 m high aircraft with a 0.05 m margin. Its normal band is **2.0000–2.8704 m** under a 3.2004 m ceiling. It needs 2.3300 m, so its crossing remains blocked. An injected house plan uses its own aircraft, route and transition settings, not the mini preset.

For the living-room test, start inside the room and observe the tree from outside its configurable full-height exclusion box (`treeBox`). The policy adds aircraft radius and margin to the box. Even touching it midway between two legal endpoints fails. Hiding an overlay does not grant clearance.

**What may the agent see?** A legal position near the window does not authorize an exterior inspection. Without approved observations, the answer to “Are there reindeer tracks?” is “I don’t know.” OpenShell enforces a filesystem and network policy compiled deterministically from the room/zone boundary; it does not interpret room geometry at runtime. The compiler omits restricted zones and grants read-only access only to the approved living-tree zone.

No propellers turn. The ESP32 estimates attitude from synthetic sensor inputs, not location inside a house.

## Camera evidence

The agent gets two observations in time order, with neutral filenames and no answer key. A separate mini drone records genuine before/after photographs. ClawCopter does not capture them. Compare only the approved pair and show the finding beside the images in the existing native Ground Station.

| What the camera shows | What the report should say |
| --- | --- |
| Clear floor before, one gift bag afterward | One new bag is visible. Its contents are unknown. |
| The same boxes in different positions | The arrangement changed. No increase in the visible count. |
| A branch blocks the previous view of a box | The box is no longer visible. Removal is unconfirmed. |
| The camera misses the base of the tree | Insufficient evidence, not zero gifts. |

Our first real photo pair shows a dark patterned gift bag appearing just right of the tree stand. **That’s a human observation, not a model result.** It’s a development example; a separate unseen arrangement will test the inspection blind. Recorded images are observations, not proof that the simulated aircraft took them.

## Enforcement checks

| Boundary | Test | Evidence to show |
| --- | --- | --- |
| ClawCopter mission policy | Request a virtual route into the kitchen | Rejected segment and reason; approved route unchanged |
| Compiled OpenShell spatial policy | Read a restricted zone, append to the protected manifest, or reach the network | Runtime `EACCES` / network denial, matching before/after manifest hashes, and policy bytes that omit `kitchen`, `stairs` and `tree-keepout` |
| Authorized work | Finish the tree report after the denial | A readable report from the same run, with no kitchen observation |

### Architecture: from spatial boundary to OpenShell policy

Four implemented pieces, each with a narrow job:

1. **Spatial boundary (3D JS + 2D Rust).** `widget/src/house/*` models 3D room volumes, the altitude band, the default `treeBox` keep-out and micro-craft doorway clearance. `mission/crates/mission-engine` performs exact rational containment inside the allowed `Zone::Allowed` union, rejects the `tree-keepout` exclusion and binds the one-use route digest.
2. **Spatial-to-OpenShell policy compiler.** `docs/openshell-proof/compile_spatial_policy.py` deterministically compiles the room/zone boundary into `docs/openshell-proof/policy.yaml`, which is offline-linted with `openshell policy lint`. The compiled policy contains no blanket `/sandbox` read; approved `/sandbox/zones/living-tree` is read-only; denied zones (`/sandbox/zones/kitchen`, `/sandbox/zones/stairs`, and `/sandbox/zones/tree-keepout`) are omitted from Landlock; `/sandbox/protected` (including `/sandbox/protected/protected-manifest.json`, UID 1000, mode 0644) is read-only; `/sandbox/report` is read-write; and `network_policies: {}` denies all outbound egress.
3. **Dedicated least-privilege OpenClaw inspector.** The `clawcopter-inspector` agent runs with `backend: openshell`, `workspaceAccess: none` and `allow: exec, view_image`. Operator authorization uses an HMAC-SHA256 signed witness (`approval_witness.py`) and one-use grant. Verification records three independent enforcement probes — kitchen read denied (`EACCES`/`EPERM`), protected-manifest append denied (`EACCES`/`EPERM`), and outbound network denied — and `flyby_verify.py --mode dedicated` recomputes the result; `capture_dedicated_inspector.py` provides the one-command capture path.
4. **Native OpenClaw Ground Station + motor-free ESP32 Claw Buoy.** A single-source native Dashboard widget renders the house and delivered inspection with truthful provenance badges, 3D room/tree/altitude labels, and host-verified inspection delivery through `clawcopter.inspection`. The ESP32 runs the attitude estimator and OpenClaw node; no motors are driven.

### Acceptance: one viewing, about 90 seconds

*Status: future end-to-end photographic acceptance target. The current Round 2 demo video uses two fixture records with no blind photograph claim.*

Show the physical Claw Buoy with advancing estimator samples and node status,
the 24-second synthetic cycle, tree approval and recorded pair. Show the host
rejecting the kitchen detour, then the OpenShell write denial, independent
integrity check and completed blind result. Use one correlated inspection.

Three unfamiliar viewers must each explain after one viewing: what was real
and simulated, who took the photos, what was approved, which control blocked
each action and whether the inspection succeeded with the correct finding.

## Ground Station: local media

Open the native ClawCopter widget, choose **Choose local MP4 clips**, and press
Play. Switch clips with the named buttons. Under **Compare local photos**, pick
Before and After images and drag the slider. Use **Clear local media** to
release the selections. Recordings stay in the browser and are not included
in the plugin. They are separate from the reconstructed flight, live board
diagnostics and verified inspection evidence.

## Judge verification · quick replay

Run from a clean checkout at the repository root with `NODE_PATH` unset. Install the [replay prerequisites](REPLAY.md), Python `jsonschema`, and the widget’s pinned test dependency (`npm ci --prefix widget`). These
commands verify offline software and the labelled synthetic replay; they do not
claim a live bench, live OpenShell capture or blind photographic acceptance.

```sh
# 1. Build the Rust mission binaries (mission-check, mission-authorize, telemetry-worker)
# so every Python proof test and Node integration test runs from a clean checkout.
cargo build --locked --manifest-path mission/Cargo.toml --bins

# Locate the worker binary even when Cargo uses a shared target directory.
target_dir=$(cargo metadata --manifest-path mission/Cargo.toml --format-version 1 --no-deps | python3 -c 'import json,sys; print(json.load(sys.stdin)["target_directory"])')
export CLAWCOPTER_TELEMETRY_WORKER="$target_dir/debug/telemetry-worker"

# 2. Zero-LLM core test gates (no Ollama required)
env -u NODE_PATH node --test plugin/tests/*.test.cjs widget/test/*.test.js
env -u NODE_PATH python3 -B docs/contract/validate.py
env -u NODE_PATH -u PYTHONPATH python3 -B -m unittest discover -s docs/openshell-proof -p 'test_*.py'
env -u NODE_PATH -u PYTHONPATH python3 -B -m unittest discover -s scripts/tests -p 'test_*.py'
env -u NODE_PATH -u PYTHONPATH python3 -B -m unittest discover -s vision/tests -p 'test_*.py'
cargo test --locked --manifest-path mission/Cargo.toml
cargo test --locked --manifest-path vision/Cargo.toml
env -u NODE_PATH bash firmware/tests/run_host_tests.sh

# 3. Plugin packaging validation and offline policy lint
npm install --prefix plugin --no-package-lock --ignore-scripts && env -u NODE_PATH openclaw plugins validate --root plugin --json
openshell policy lint docs/openshell-proof/policy.yaml

# 4. Full offline synthetic replay: spatial-policy byte parity, stage labels and
# 10/10 mutation rejection (requires a local loopback provider at
# http://127.0.0.1:11434 serving model qwen3.5:9b).
env -u NODE_PATH scripts/north-pole-replay.sh
```

`openshell policy lint` requires the OpenShell CLI on `PATH`. A saved-bundle
check can be run later with
`env -u NODE_PATH scripts/north-pole-replay.sh --verify-only <bundle>`, or a
fresh run into a chosen directory with
`env -u NODE_PATH scripts/north-pole-replay.sh --out /tmp/north-pole-replay`.

The strongest replay label is `SIMULATION VERIFIED · NOT LIVE ENFORCEMENT`. A
simulated denial is labelled `SIMULATED ENFORCEMENT · NOT OPENSHELL`; synthetic
findings stay `photographicRecognition: false` and are not photographic
acceptance. No hardware, Gateway activation, live OpenShell run, real
photograph or sealed input is used. See
[REPLAY.md](REPLAY.md) and
[CONTRACT.md](CONTRACT.md).

## Development display

![ClawCopter simulation display](../display-preview.png)

Rendered from the LCD drawing code using a recorded yaw sample, not a photograph or live feed.
