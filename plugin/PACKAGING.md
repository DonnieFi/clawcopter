# Offline package layout

This directory is one installable OpenClaw native plugin package containing both
the read-only bridge backend and the native dashboard gallery widget.

## Package metadata

- `package.json`
  - `type: "module"` (browser bundle ESM; backend stays `index.cjs` CommonJS)
  - `openclaw.extensions: ["./index.cjs"]`
  - `openclaw.controlUi: "./browser/index.mjs"` (browser source)
- `openclaw.plugin.json`
  - `id: "clawcopter"`
  - `contracts.tools: ["clawcopter"]`
  - `uiCapabilities: ["widget"]`
  - `controlUi.entry` points at the immutable built asset
- `dist/control-ui/<sha256>/index.js` — generated, minified browser bundle.

## Backend and widget matching

- Widget id: `clawcopter-telemetry`
- Backend descriptor: `api.session.controls.registerControlUiDescriptor({ surface: "widget", id: "clawcopter-telemetry", label: "ClawCopter telemetry", requiredScopes: ["operator.read"] })`
- Live endpoint: `clawcopter.telemetry` registered with `{ scope: "operator.read", profileAccess: "required" }`.
- Browser bundle activates `host.ui.registerWidget({ id: "clawcopter-telemetry", ... })` and polls `host.request("clawcopter.telemetry", {})`.

## Source sync

`browser/*.mjs` is a straight copy of `widget/src/{control-ui,live,telemetry}.js`
with import extensions adjusted for an `.mjs` browser entry. The `widget/` tree
itself is read-only source and is not modified by packaging.

## Build and verification

The Control UI bundle was produced with the installed OpenClaw 2026.12.15-beta.1
`scripts/build-plugin-control-ui.mts` using the installed SDK's esbuild. The
generated declaration was copied into the root manifest. The temporary local
`node_modules/esbuild` link used only for offline verification was removed;
no packages were installed.

Verified:

- `openclaw plugins validate --root plugin --json` → `{ valid: true, pluginId: "clawcopter", errors: [] }`
- `openclaw plugins lint --root plugin --json` → complete, 0 warnings
- `node --test tests/*.test.cjs` → 37 passed

Gaps:

- `openclaw plugins validate` requires an esbuild package resolvable from this
  package when `package.json.openclaw.controlUi` is present. The shipped package
  includes prebuilt `dist/control-ui` assets, but a clean checkout without
  esbuild installed cannot re-run the build/validate check unless esbuild is
  installed as a dev dependency (not done here due to the no-install constraint).
- `openclaw plugins pack` was not run to avoid writes outside `plugin/`; the
  root manifest, package metadata, browser bundle and live endpoint wiring were
  checked offline by `tests/package.test.cjs` and `plugins validate`.
