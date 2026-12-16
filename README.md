# ClawCopter

**Give your AI wings.**

![Donnie at an OpenClaw console on the dock as a lobster in aviator goggles rides a quadcopter](assets/clawcopter-hero-v1.png)

ClawCopter runs [Espressif ESP-Drone](https://github.com/espressif/esp-drone) attitude estimation and an [OpenClaw node](https://github.com/openclaw/esp-openclaw-node) on **one ESP32**. You can test the connection from silicon to dashboard without an airframe.

**Bench prototype · Read-only bridge · No motor outputs**

## What runs where

- **On the ESP32:** Synthetic sensor samples feed the ESP-Drone estimator. An optional 320 × 240 LCD draws a quadcopter that rotates with estimated yaw.
- **On the Gateway:** A plugin reads telemetry from one configured node. Wi-Fi signal and uptime come from real hardware. Altitude and attitude describe the simulation.
- **In OpenClaw:** The Ground Station widget separates device health from simulated motion and flags stale readings.

The combined image has booted on a 4 MB classic ESP32 and reconnected to a real Gateway. Standard device telemetry was verified through the plugin; simulation results were verified over serial. End-to-end simulator telemetry in the dashboard and physical flight remain unverified.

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
