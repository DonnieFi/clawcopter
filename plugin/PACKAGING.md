# Offline package layout and reproducibility

This directory is one installable OpenClaw native plugin package containing both
the read-only bridge backend and the native dashboard gallery widget.

## Package metadata

- `package.json`
  - `type: "module"` (browser bundle ESM; backend stays `index.cjs` CommonJS)
  - `openclaw.extensions: ["./index.cjs"]`
  - `openclaw.controlUi: "./browser/index.mjs"` (browser source)
  - `private: true`; no runtime npm dependencies are required by the backend,
    opt-in adapter or tests. `devDependencies.esbuild` is pinned to `0.28.2` so
    the Control UI bundle can be rebuilt with the installed OpenClaw tooling,
    and `devDependencies.typescript` is pinned to `7.1.0-dev.20261028.1` for the
    strict adapter check/build (`typecheck`, `build:adapter` scripts).
- `openclaw.plugin.json`
  - `id: "clawcopter"`, `version: "0.1.0-dev.1"`
  - `contracts.tools: ["clawcopter"]`
  - `uiCapabilities: ["widget"]`
  - `configSchema.required: ["deviceId"]`; optional opt-in `adapter`
    (`javascript` default or `typescript`), `workerPath`, `workerTimeoutMs` and
    optional `inspectionDeliveryDir` (explicit host directory for read-only
    `clawcopter.inspection` delivery; no fallback directory or bundled fixture)
    keep the JavaScript bridge default
  - `controlUi.entry` points at the immutable built asset
    `dist/control-ui/c79476957f59eb0211c30f5e306416a6d20cad138492c8fbdb438a897ef6feac/index.js`.
- `dist/control-ui/<hash>/index.js` — generated, minified browser bundle.
- `adapter/src/*.cts` — strict TypeScript opt-in adapter source; `tsconfig.json`
  checks and builds it.
- `dist/adapter/index.cjs` (+ `adapter.cjs`, `worker-client.cjs`) — committed
  generated JS entrypoint loaded only when `pluginConfig.adapter ===
  "typescript"`; the default JS path never requires it.

## Backend and widget matching

- Widget id: `clawcopter-telemetry`
- Backend descriptor: `api.session.controls.registerControlUiDescriptor({ surface: "widget", id: "clawcopter-telemetry", label: "ClawCopter telemetry", requiredScopes: ["operator.read"] })`
- Live endpoint: `clawcopter.telemetry` registered with `{ scope: "operator.read", profileAccess: "required" }`.
- Inspection endpoint: `clawcopter.inspection` registered read-only with
  `{ scope: "operator.read", profileAccess: "required" }`, accepts only `{}`,
  validates fixed `inspection-widget.json` / `inspection-verification.json`
  files from `pluginConfig.inspectionDeliveryDir`, and never invokes a node.
- Browser bundle activates `host.ui.registerWidget({ id: "clawcopter-telemetry", ... })` and polls `host.request("clawcopter.telemetry", {})`.

`tests/package.test.cjs` and `tests/widget-parity.test.cjs` check that the
manifest entry exists, names the widget/endpoint strings, and that
`plugin/browser/*.mjs` matches `widget/src/*.js` with import extensions changed.

## Source sync and current-tree verification

Prerequisite for validation in a clean checkout: install the plugin's pinned
devDependencies without running lifecycle scripts before invoking the OpenClaw
validator, because `openclaw plugins validate --root plugin --json` resolves the
plugin's esbuild prerequisite from `plugin/node_modules`:

```bash
npm install --prefix plugin --no-package-lock --ignore-scripts
openclaw plugins validate --root plugin --json
```

Run `node widget/sync-browser.mjs` from the repository root, then
`node widget/sync-browser.mjs --check` to check every approved browser module.
The ES module package keeps the player as `browser/recorded.js`; the other
sources use `.mjs` with local imports adjusted by the sync script. The current bundle was
rebuilt from that synced source and is the only generation committed under
`dist/control-ui/`.

Verified in the current tree:

- `openclaw plugins lint --root plugin --json` → `complete: true`,
  `scannedPackages: 1`, `scannedFiles: 28`, `warnings: []`.
- `openclaw plugins validate --root plugin --json` → `valid: true`,
  `pluginId: "clawcopter"`, `errors: []`.
- Backend/package checks in `tests/package.test.cjs` pass: manifest metadata,
  tool/endpoint/service wiring, bundle strings, FPV instrument presence, source
  parity, and browser bundle import.
- `node --test tests/*.test.cjs` validates the bridge contract (see README).
- `tests/inspection-delivery.test.cjs` covers registration/permissions/read-only,
  not-configured, valid simulated delivery, missing/stale/expired evidence,
  runId/route/manifest/errno/evidence-kind mismatches, swapped observation
  digests and resources, finding edits, fixture upgrades, symlink/path/size
  rejection, no fallback, and captured standalone envelope compatibility.
- `cd widget && node --test test/*.test.js` validates the widget source model.
- `python3 -B docs/contract/validate.py` →
  `OK: telemetry, RPC, freshness, invocation and inspection fixtures`.
- The Control UI bundle was rebuilt twice from the synced browser source; both
  builds produced the same generation directory
  `dist/control-ui/c79476957f59eb0211c30f5e306416a6d20cad138492c8fbdb438a897ef6feac/`
  and identical `index.js` bytes. The older generation directory was retired;
  only the manifest-referenced generation remains.

## Exact reproducibility gaps (current tree)

1. **Clean rebuild requires installing devDependencies:** the plugin checkout
   has no committed `node_modules`. A clean rebuild needs `npm install` (or an
   equivalent esbuild `0.28.2` install) before running the installed OpenClaw
   `2026.12.15-beta.1` `scripts/build-plugin-control-ui.mts` tooling.
2. **Activation is separate:** archive inspection and package validation do not
   install the plugin or grant new node commands on a running Gateway.
3. **Hash directory meaning:** the directory name is the build tool's output id,
   not the file's sha256 (computed sha256 differs). Reproducibility must be
   checked by rebuilding and comparing the build tool output, not by hashing
   `index.js`.
4. **Adapter rebuild requires a TypeScript compiler:** `dist/adapter/*.cjs` is
   committed and tests do not require `node_modules`, but a clean rebuild of
   the opt-in adapter needs the pinned `typescript` devDependency (the installed
   OpenClaw toolchain supplied the compiler for this tree). The Rust
   `telemetry-worker` binary is not packaged in `plugin/`; it is built separately
   from `mission/` and configured explicitly via `workerPath`.

## Upgrade compatibility notes

Verified by source/test inspection in this tree:

- Firmware registers exactly the five v1 commands consumed by the plugin
  (`device.info`, `device.status`, `wifi.status`, `clawcopter.diagnostics`,
  `clawcopter.estimator`) and advertises no motion/motor command; the plugin
  allowlist has exactly the same five commands.
- Schema strings `clawcopter.diagnostics.v1` and `clawcopter.estimator.v1`
  match the firmware builders, schemas, and fixtures.
- Firmware pins ESP-IDF `v5.5.7` (CMake fatal version check and
  `dependencies.lock`); managed components are locked in
  `firmware/dependencies.lock` (cjson `1.7.19~2`, cmake_utilities `1.4.1`,
  esp-now `2.5.4`, esp_websocket_client `1.8.0`, libsodium `1.0.22~1`).
- `firmware/partitions.csv` defines two app slots (`ota_0`, `ota_1`, each
  `0x1E0000`) plus `otadata` on 4 MiB flash.
- The plugin enforces the v1 bridge obligations: 3000ms request deadline,
  2000ms freshness TTL, 1000ms polling, no retry/replay, schema rejection with
  `UNSUPPORTED_SCHEMA`, malformed payload rejection, and duplicate/late result
  suppression. Simulation freshness is tracked from simulator counter
  advancement separately from command receipt freshness, so repeated equal
  samples leave simulated flight stale while board health can stay live.

Not verified / unknown:

- No firmware rebuild, flash, hardware serial test, or OTA/rollback test was
  performed here; image sizes and slot margins are unverified.
- Compatibility with older/newer firmware images was not exercised on a board or
  simulator. v1 has no firmware-version/capability handshake beyond schema
  strings; an unknown payload schema is rejected as `UNSUPPORTED_SCHEMA`, and
  unknown fields inside a v1 schema are ignored.
- The sibling checkouts `../esp-drone` and `../clawcopter-node` are referenced
  by path in `firmware/CMakeLists.txt`; their git revisions are not pinned by a
  submodule or lock in this repository, so a clean build depends on the correct
  external checkouts and component cache/registry access.
- Plugin compatibility with OpenClaw versions other than the installed
  `2026.12.15-beta.1` API surface was not tested.
