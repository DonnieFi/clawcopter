# ClawCopter combined firmware

One ESP-IDF v5.5.7 image that runs:

- **ESP-Drone** (`../esp-drone`) in its portable-safe, no-radio profile: the real
  `crazyflie` modules, including `sensfusion6` and `commander`, with no
  stabilizer, motor outputs, or CRTP Wi-Fi transport.
- **esp-openclaw-node** (`../clawcopter-node/components/esp-openclaw-node`) as a
  standalone ESP-IDF component for Gateway pairing, commands, and diagnostics.
- A deterministic synthetic IMU feed that drives the upstream estimator at
  500 Hz. Nothing in this image drives a motor.

The optional local development LCD is implemented in `main/screen.c` and
`main/screen.h` and gated behind `CONFIG_CLAWCOPTER_SCREEN=y`. When enabled,
`main/CMakeLists.txt` compiles `main/screen.c` and `app_main.c` calls:

```c
void screen_start(void);
void screen_update(bool wifi, bool gateway, float yaw);
```

## Private settings

Wi-Fi and Gateway credentials are **not** stored in this repository. The build
requires an external `settings.h` directory:

```bash
mkdir -p private
cp settings.example.h private/settings.h
$EDITOR private/settings.h
```

`firmware/private/` is gitignored. The CMake variable
`CLAWCOPTER_PRIVATE_SETTINGS_DIR` selects another external directory when
needed. The file is included at compile time and values are never logged.

Supported Gateway auth, in precedence order:

1. `CLAWCOPTER_GATEWAY_SETUP_CODE`
2. `CLAWCOPTER_GATEWAY_DEVICE_TOKEN` + `CLAWCOPTER_GATEWAY_URI`
3. `CLAWCOPTER_GATEWAY_SHARED_TOKEN` + `CLAWCOPTER_GATEWAY_URI`
4. `CLAWCOPTER_GATEWAY_PASSWORD` + `CLAWCOPTER_GATEWAY_URI`
5. `CLAWCOPTER_GATEWAY_URI` with no auth secret

## Build with Docker (ESP-IDF v5.5.7)

From `firmware/`:

```bash
docker run --rm -v "$(cd ../.. && pwd)":/work -w "/work/$(basename "$(cd .. && pwd)")/firmware" \
  --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$HOME/.espressif":/tmp/espressif-cache \
  -e IDF_COMPONENT_CACHE_DIR=/tmp/espressif-cache/component-manager \
  espressif/idf:v5.5.7 \
  bash -lc 'idf.py set-target esp32 && idf.py build'
```

Or use the helper:

```bash
./scripts/build-docker.sh [/path/to/settings-dir] [build-dir]
```

The sibling checkouts `../../esp-drone` and `../../clawcopter-node` must exist
(the build uses them directly, not copies). `sdkconfig.defaults` pins the portable
safe profile, custom 4 MiB OTA partition table, and ESP-Drone timing defaults.

## Node capabilities and commands

Capabilities: `device`, `wifi`, `clawcopter`, `simulation`.

Commands:

- `device.info` — `{}` → standard device information.
- `device.status` — `{}` → standard device/network status and uptime.
- `wifi.status` — `{}` → link state, IPv4 settings, RSSI when available.
- `clawcopter.diagnostics` — `{}` → real diagnostics (Wi-Fi, Gateway, uptime,
  heap, RSSI, auth mode name) alongside clearly labelled simulator values.
- `clawcopter.estimator` — `{}` → real ESP-Drone `sensfusion6` Euler angles,
  synthetic input values, simulated altitude phase, and loop diagnostics.

No raw motor commands are registered. There is no stabilizer or motor call path
in the portable-safe profile.

## Simulation diagnostics

- Simulator runs at 500 Hz (`CONFIG_CLAWCOPTER_SIM_TASK_PRIORITY`, stack size in
  Kconfig).
- Synthetic input: level gravity `(0, 0, 1) g`, bounded ±25 deg/s yaw-rate
  sweep, zero roll/pitch rates.
- The real `sensfusion6UpdateQ()` integrates these samples; `clawcopter.estimator`
  reports the resulting yaw/roll/pitch and missed-deadline count.
- A zero/disable setpoint is fed to `commanderSetSetpoint()` to exercise the
  upstream commander module without a stabilizer.
- A deterministic 24 s altitude profile (ground → takeoff → hover → land) is
  labelled as simulated in telemetry. It does not represent measured flight.
- Boot log and periodic 5 s simulator log are safe to capture; credentials are
  never logged.
