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

We tested two running inspector sandboxes directly. Each allowed the input read and a temporary report write. A kitchen read, an attempt to open the manifest for writing and an outbound connection each returned **permission denied**, and the manifest hashes stayed unchanged. [How to check enforcement](docs/openshell-proof/README.md)

## Real chip, simulated flight

One **ESP32** runs the [ESP-Drone attitude estimator](https://github.com/espressif/esp-drone) and a native [OpenClaw node](https://github.com/openclaw/esp-openclaw-node). Synthetic sensor readings drive a 24-second cycle. The chip does the math; no motors turn.

The **Ground Station** is a native OpenClaw Dashboard widget. It keeps board health and advancing estimator samples separate from the reconstructed route. You can also [play local clips or compare photos](docs/north-pole-proof/INSPECTION.md#ground-station-local-media) without uploading them.

The bench and sandbox checks are separate results. A different drone took the development photos. A blind photo comparison and a single end-to-end inspection still need their own evidence.

## Try it without a drone

With the [local replay prerequisites](docs/north-pole-proof/REPLAY.md) installed, run from the repository root:

```sh
env -u NODE_PATH scripts/north-pole-replay.sh
```

The replay checks the compiled policy and tries ten ways to tamper with a synthetic inspection. Look for **SIMULATION VERIFIED · NOT LIVE ENFORCEMENT**. It needs no aircraft, camera or live Gateway.

[Inspection guide](docs/north-pole-proof/INSPECTION.md) · [Firmware](firmware/README.md) · [Bridge](plugin/README.md) · [Widget](widget/) · [Telemetry](docs/contract/telemetry-v1.md) · [Vision](vision/README.md)

*Built for the OpenClaw Holiday Hackathon · A Clawmas Miracle · North Pole Security Award track*
