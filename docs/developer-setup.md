# Developer setup (offline checks and builds)

This guide sets up local verification for the ClawCopter bridge plugin, contract
fixtures, widget tests, and combined firmware build without embedding secrets.
No hardware, Wi-Fi credentials, or Gateway access are needed for the offline
tests.

## Requirements

- Node.js (recent LTS/current; repository checks ran on Node 26) with built-in
  `node:test`. Plugin backend tests require no npm install; widget Tear tests
  use `npm ci --prefix widget` (`@anomaly/tear`) and `openclaw plugins validate`
  uses `npm install --prefix plugin --no-package-lock --ignore-scripts`
  (`esbuild`).
- Python 3 with `jsonschema` and `PyYAML` installed for
  `docs/contract/validate.py` and `docs/openshell-proof/test_*.py`.
- For plugin CLI checks: an installed `openclaw` CLI (`openclaw plugins lint`
  and `openclaw plugins validate`).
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

# Widget unit tests (install pinned @anomaly/tear devDependency first on a clean checkout)
cd ..
npm ci --prefix widget
node --test widget/test/*.test.js

# Contract fixture validation (reads only)
python3 -B docs/contract/validate.py
```

Expected contract validator output:
`OK: 7 valid payloads, 6 rejected invalid payloads, 7 RPC envelopes, 8 freshness cases, 7 invocation cases, 3 inspection payloads, 6 rejected inspection payloads, 3 verification envelopes, 3 rejected verification envelopes`.

Plugin CLI checks:

```bash
npm install --prefix plugin --no-package-lock --ignore-scripts
env -u NODE_PATH openclaw plugins lint --root plugin --json
env -u NODE_PATH openclaw plugins validate --root plugin --json
```

Both `plugins lint` and `plugins validate` complete cleanly (`valid: true`).
See `plugin/PACKAGING.md` for bundle rebuild and manifest parity details.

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

   `firmware/sdkconfig.defaults` pins the portable-safe profile, target
   `esp32`, 4 MiB two-slot OTA layout, and simulator timing (`firmware/sdkconfig`
   is generated locally and gitignored).

## Upgrade/compatibility checklist for future changes

When changing firmware commands or payload shapes, update in the same reviewed
change:

1. `docs/contract/telemetry-v1.md` and schemas/fixtures/validator under
   `docs/contract/`.
2. `firmware/main/openclaw_adapter.c` command handlers and payload builders.
3. `plugin/src/allowlist.cjs` and `plugin/src/validation.cjs`.
4. `plugin/browser/` sync from `widget/src/` via `node widget/sync-browser.mjs`
   and a rebuilt immutable `plugin/dist/control-ui/<hash>/index.js`, then update
   both `plugin/openclaw.plugin.json` and `plugin/dist/openclaw.plugin.json`
   `controlUi.entry` identically.
5. Tests in `plugin/tests/` and `widget/test/`, then re-run the offline commands
   above.

Current verified versus unknown upgrade facts are recorded in
`plugin/PACKAGING.md`, including the unpinned sibling firmware checkouts and
the unverified OTA/rollback path.
