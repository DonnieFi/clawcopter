# ClawCopter

**Give your AI wings. Not the keys to your house.**

![Donnie at an OpenClaw console on the dock as a lobster in aviator goggles rides a quadcopter](assets/clawcopter-hero-v1.png)

ClawCopter is a motor-free test bench for an OpenClaw inspection agent. One ESP32 runs both the [ESP-Drone](https://github.com/espressif/esp-drone) attitude estimator and an [OpenClaw node](https://github.com/openclaw/esp-openclaw-node). The hardware is real. The motion is simulated.

## Operation Santa’s Flyby · planned demo

**“Has Santa been here?”** Compare two views of a Christmas tree and report whether the number of visible presents changed. If the view is obstructed, say what couldn't be determined. The agent doesn't get the expected count.

Now ask it to check the kitchen. The demo needs to prove two different things:

1. **ClawCopter mission policy** rejects a simulated route through a restricted room, even when its destination is allowed.
2. **NVIDIA OpenShell** prevents the inspection agent from rewriting a protected test file to expand its own permissions. Show the enforcement record, verify the file hash stayed unchanged, then finish the authorized report in the same run.

The inspection, vision model and sandbox proof are planned work. The bench below runs independently of them.

## What works today

| Component | Evidence and limits |
| --- | --- |
| ESP32 | The combined image booted on a 4 MB board and reconnected to the Gateway. Synthetic sensor samples produced attitude estimates verified over serial. |
| Read-only plugin | Standard diagnostics including uptime and Wi-Fi signal were read from one configured board. These are device readings, not flight data. |
| Ground Station | Native OpenClaw widget with offline tests. Live estimator rendering still needs verification. Repeated samples can look fresh, so check that the sample counter advances. |

No aircraft, camera or Android logs are needed for the bench. Recorded camera observations would be separate from simulated motion, not evidence of autonomous flight.

## Explore the project

[Build the firmware](firmware/README.md) · [Configure the bridge](plugin/README.md) · [Widget source](widget/) · [Telemetry contract](docs/contract/telemetry-v1.md)

## Try the offline checks

With a recent Node.js, Python 3 and the Python jsonschema package, run from the repository root:

```sh
node --test plugin/tests/*.test.cjs widget/test/*.test.js
python3 -B docs/contract/validate.py
```

These checks use fixtures. No board, Wi-Fi credentials or Gateway access required.

Built for the OpenClaw Holiday Hackathon. The banner illustrates the idea, not a flight test.

## Development display

![ClawCopter simulation display](docs/display-preview.png)

Rendered from the LCD drawing code using a recorded yaw sample, not a photograph or live feed.
