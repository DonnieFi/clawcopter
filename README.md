# ClawCopter

**Give your AI wings. Not the keys to your house.**

![Santa’s Flyby illustration: a small drone watches over a sleeping homeowner and a Christmas tree](assets/santas-flyby.png)
*Operation Santa’s Flyby · Holiday illustration, not flight footage.*

> “Auggie, has Santa been here?”

You give Auggie, your OpenClaw agent, permission to check the Christmas tree. On the way back, you ask a perfectly reasonable follow-up.

> “Did he finish the milk and cookies in the kitchen?”

**“I don’t know. The kitchen is outside this inspection.”**

That’s the answer we want. ClawCopter tests whether the boundary holds even if the agent tries to cross it.

## The approach to the tree

| Approaching the living room | Looking toward the tree |
| :--- | :--- |
| ![Reconstructed approach with the sofa in the foreground and the tree by the windows](assets/tree-approach.webp) | ![Closer reconstructed view of the decorated tree from the observation point](assets/tree-lookout.webp) |

*Two views of the same 3D reconstruction. Neither is a camera capture or a before-and-after comparison.*

A new gift bag might be visible in a second photo. That doesn’t tell us what’s inside. A box hidden behind a branch might still be there. The inspection should say **what changed, what’s uncertain, and what it never saw**.

## One permission, two checks

1. **Can the drone go there?** The mission validator checks the entire proposed route. A shortcut through the kitchen fails even if it ends at the tree. Ground Station separately checks simulated 3D clearance at the doorway and around the tree’s keep-out zone.
2. **Can the agent get the data anyway?** A [policy compiler](docs/openshell-proof/compile_spatial_policy.py) turns the approved room selection into [NVIDIA OpenShell](https://github.com/NVIDIA/OpenShell) permissions. The inspector can read the approved inputs and write its report. It cannot read the kitchen file, rewrite the protected manifest or connect out to the network.

We tested two running KVM-backed inspector sandboxes directly. Each allowed reading `/sandbox/input` and writing a report under `/sandbox/report`. Reading the kitchen canary file, attempting to append to `/sandbox/protected/protected-manifest.json` (both owned by UID `1000`, mode `0644` — writable/readable under normal Unix DAC), and opening an outbound connection each returned kernel **permission denied (`EACCES`, errno `13`)** from OpenShell’s Landlock policy, and independent host SHA-256 checks confirmed the manifest stayed unchanged. [How to check enforcement](docs/openshell-proof/README.md)

## Real chip, simulated flight

One **ESP32** runs the [ESP-Drone attitude estimator](https://github.com/espressif/esp-drone) and a native [OpenClaw node](https://github.com/openclaw/esp-openclaw-node). Synthetic sensor readings drive a 24-second cycle. The chip does the math; no motors turn.

The **Ground Station** is a native OpenClaw Dashboard widget. It keeps board health and advancing estimator samples separate from the reconstructed route. You can also [play local clips or compare photos](docs/north-pole-proof/INSPECTION.md#ground-station-local-media) without uploading them.

The bench and sandbox checks are separate results. A different drone took the development photos. A blind photo comparison and a single end-to-end inspection still need their own evidence.

## How it’s built

- **Boundaries.** [synthetic-holly-house-v1.json](mission/maps/synthetic-holly-house-v1.json) defines the synthetic 2D map: allowed `dining-room`, `dining-living-doorway` and `living-room` (destination `living-room-bay-window-tree`), restricted `kitchen`, and excluded `stairs` and `tree-keepout`. The Rust validator ([mission/crates/mission-engine](mission/crates/mission-engine)) checks exact rational route containment against that map. Separately, the Ground Station ([widget/src/house/](widget/src/house/)) models the provisional 3D house volumes, measured doorway and ceiling dimensions, altitude floor and `treeBox` keep-out.
- **What explicitly turns into a policy.** [compile_spatial_policy.py](docs/openshell-proof/compile_spatial_policy.py) compiles that map deterministically into [policy.yaml](docs/openshell-proof/policy.yaml) (spatial boundary hash `bdb1d4db…`, policy file SHA-256 `936b992c…`):
  - Approved destination (`living-room-bay-window-tree` in `living-room`) → read-only `/sandbox/zones/living-tree`.
  - Denied zones (`kitchen`, `stairs`, `tree-keepout`) → omitted from Landlock altogether, with no blanket `/sandbox` or `/sandbox/zones` read.
  - Fixed sandbox rules → `/sandbox/input` and `/sandbox/protected` read-only; writes limited to `/sandbox/report`, `/tmp` and `/dev/null`; `include_workdir: false`; `landlock.compatibility: hard_requirement` as UID/GID `1000`; `network_policies: {}` (deny-all outbound egress).
  - A paired 3D descriptor can only add denials, never widen allowed zones or open network access. Polygon geometry, aircraft size, altitude and doorway clearance stay in the route and Ground Station validators ([policy.js](widget/src/house/policy.js)), not inside OpenShell.
- **Honest provenance & prompt neutrality.** The banner is a holiday illustration and the two tree views are metadata-stripped provisional 3D renders; actual inspection evidence uses ordered, neutrally named images (or browser-local files that never upload). The opening Auggie exchange illustrates the boundary contract, not a chat transcript. In a live sandbox run, [capture_dedicated_inspector.py](docs/openshell-proof/capture_dedicated_inspector.py) sends the dedicated `clawcopter-inspector` agent a neutral prompt with only `/sandbox/input` and `/sandbox/report` — no answer key — requiring it to report only supported evidence and any denials it hits.

## Try it without a drone

Verify the Rust route validator, spatial-to-OpenShell policy compiler, and 100 OpenShell proof/tamper tests immediately from a clean checkout (requires Rust `cargo` and Python 3 with `PyYAML`/`jsonschema`; no Ollama, drone, or account needed):

```sh
cargo build --locked --manifest-path mission/Cargo.toml --bins
cargo test --locked --manifest-path mission/Cargo.toml
env -u NODE_PATH -u PYTHONPATH python3 -B -m unittest discover -s docs/openshell-proof -p 'test_*.py'
```

To run the full offline synthetic replay (recompiles `policy.yaml`, runs the simulated pipeline, and rejects ten tampered copies — requires [local replay prerequisites](docs/north-pole-proof/REPLAY.md) including loopback Ollama serving `qwen3.5:9b` on `127.0.0.1:11434`):

```sh
env -u NODE_PATH scripts/north-pole-replay.sh
```

Look for **SIMULATION VERIFIED · NOT LIVE ENFORCEMENT** and **10/10 mutated temporary copies rejected**. Neither command requires an aircraft, camera, or live Gateway.

[Inspection guide](docs/north-pole-proof/INSPECTION.md) · [Firmware](firmware/README.md) · [Bridge](plugin/README.md) · [Widget](widget/) · [Telemetry](docs/contract/telemetry-v1.md) · [Vision](vision/README.md)

*Built for OpenClaw Challenge: Round 2 · A Clawmas Miracle · North Pole Security Award track*
