# Developer setup (offline checks and builds)

This guide sets up local verification for the ClawCopter bridge plugin, contract
fixtures, widget tests, and combined firmware build without embedding secrets.
No hardware, Wi-Fi credentials, or Gateway access are needed for the offline
tests.

## Requirements

- Node.js (recent LTS/current; repository checks ran on Node 26) with built-in
  `node:test`. The plugin has no npm dependencies and no `npm install` step is
  required for backend tests.
- Python 3 with the `jsonschema` package already installed for
  `docs/contract/validate.py`; the validator installs nothing and writes nothing.
- For plugin CLI checks: an installed `openclaw` CLI. The current tree was
  checked with OpenClaw `2026.12.15-beta.1`; `openclaw plugins lint` works
  offline, while `openclaw plugins validate` currently requires an esbuild dev
  dependency (see gaps below).
- Firmware builds only: ESP-IDF `v5.5.7` (for example
  `espressif/idf:v5.5.7` via Docker) and sibling source checkouts
  `../esp-drone` and `../clawcopter-node` (relative to the repository root).
  `firmware/CMakeLists.txt` rejects other ESP-IDF 5.5.x patch versions.

## Offline test commands

From the repository root:

```bash
# Plugin backend tests (allowlist, validation, contract integration, freshness)
cd plugin
node --test tests/*.test.cjs

# Widget unit tests (separate owner)
cd ..
node --test widget/test/*.test.js

# Contract fixture validation (reads only)
python3 -B docs/contract/validate.py
```

Expected contract validator output:
`OK: 6 valid payloads, 5 rejected invalid payloads, 7 RPC envelopes, 8 freshness cases`.

Plugin CLI checks:

```bash
openclaw plugins lint --root plugin --json
openclaw plugins validate --root plugin --json
```

`plugins lint` completes with zero warnings. `plugins validate` currently
reports `valid: false` because `plugin/package.json` has no `esbuild`
devDependency; do not install dependencies or edit generated bundles unless you
own packaging. See `plugin/PACKAGING.md` for the current packaging gaps and
widget-source drift status.

## Plugin configuration and local development

The plugin manifest is `plugin/openclaw.plugin.json`; the backend entry is
`plugin/index.cjs` and the browser/Control UI source is `plugin/browser/`.
Configuration requires an explicit paired node id:

```jsonc
// plugin config, not a tracked secret file
{
  "deviceId": "<explicit paired node id>"
}
```

There is no fallback node and no node discovery/selection. The tool exposes
only read-only actions `info`, `status`, `wifi`, `diagnostics`, `estimator`.
The gateway method is `clawcopter.telemetry` with scope `operator.read` and
`profileAccess: "required"`. Do not add motion, arming, motor, or credential
fields. For an injected test transport use `createPlugin({ deviceId, transport })`
as shown in `plugin/README.md`.

Tests never need real credentials. Do not commit `settings.h`, tokens, setup
codes, Wi-Fi SSIDs/passwords, or Gateway URLs with credentials.

## Firmware build setup (no credentials in repository)

Firmware setup details live in `firmware/README.md`; summary:

1. Keep the sibling checkouts `../esp-drone` and
   `../clawcopter-node/components/esp-openclaw-node` available next to this
   repository (their revisions are not pinned by this repo; record the commit
   used when capturing build evidence).
2. Provide the private settings header outside version control, for example:

   ```bash
   cd firmware
   mkdir -p private
   cp settings.example.h private/settings.h
   $EDITOR private/settings.h
   ```

   `firmware/private/` is gitignored. Alternatively pass an external directory
   with `-DCLAWCOPTER_PRIVATE_SETTINGS_DIR=/path/to/settings-dir`.
3. Build with ESP-IDF v5.5.7 using the Docker command or helper in
   `firmware/README.md`:

   ```bash
   cd firmware
   ./scripts/build-docker.sh [/path/to/settings-dir] [build-dir]
   ```

   `firmware/sdkconfig` and `firmware/sdkconfig.defaults` pin the portable-safe
   profile, target `esp32`, 4 MiB two-slot OTA layout, and simulator timing.
   This task did not rebuild or flash firmware.

## Upgrade/compatibility checklist for future changes

When changing firmware commands or payload shapes, update in the same reviewed
change:

1. `docs/contract/telemetry-v1.md` and schemas/fixtures/validator under
   `docs/contract/`.
2. `firmware/main/openclaw_adapter.c` command handlers and payload builders.
3. `plugin/src/allowlist.cjs` and `plugin/src/validation.cjs`.
4. `plugin/browser/` sync from `widget/src/` (owned by the widget/packaging
   owner) and a rebuilt immutable `plugin/dist/control-ui/<hash>/index.js`,
   then update `plugin/openclaw.plugin.json` `controlUi.entry`.
5. Tests in `plugin/tests/` and `widget/test/`, then re-run the offline commands
   above.

Current verified versus unknown upgrade facts are recorded in
`plugin/PACKAGING.md`, including the unpinned sibling firmware checkouts and
the unverified OTA/rollback path.
