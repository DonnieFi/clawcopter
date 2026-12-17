# Embedding the widget in plugin `clawcopter`

This is guidance for review; nothing here was installed, built, or configured.

## 1. Keep plugin id and widget id aligned

- Plugin manifest `id`: `clawcopter`
- Browser entry default export `id`: `clawcopter`
- Registered widget `id`: `clawcopter-telemetry`

The browser entry is `src/control-ui.js` and currently has package metadata in
`package.json` under `openclaw.controlUi`. OpenClaw's native UI loader expects a
compiled JavaScript entry and optional CSS assets declared in the built manifest;
source paths are for authoring only.

## 2. Build the native Control UI bundle

Use the installed OpenClaw plugin build procedure for a native Control UI
entry, for example the same convention used by `extensions/workboard`:

```json
{
  "openclaw": {
    "extensions": ["./index.ts"],
    "controlUi": "./src/control-ui.js",
    "assetScripts": {
      "build": "cd <openclaw-checkout> && node --import ./scripts/tsx.mjs scripts/build-plugin-control-ui.mts <plugin-dir>",
      "copy": "cd <openclaw-checkout> && node --import ./scripts/tsx.mjs scripts/build-plugin-control-ui.mts <plugin-dir> --copy"
    }
  }
}
```

The build emits hashed files under `dist/control-ui/<content-hash>/` and a
generated manifest. The widget's CSS is injected from the browser entry, so no
separate stylesheet declaration is required for this source. If the host build
tooling requires a CSS asset, the styles can be moved to `src/control-ui.css`
without changing the DOM classes.

## 3. Manifest surface

The built `openclaw.plugin.json` should declare the widget capability and the
compiled Control UI entry, for example:

```json
{
  "id": "clawcopter",
  "name": "ClawCopter",
  "description": "Read-only ClawCopter simulator telemetry for the OpenClaw dashboard.",
  "uiCapabilities": ["widget"],
  "activation": { "onStartup": true },
  "configSchema": {
    "type": "object",
    "additionalProperties": false,
    "properties": {}
  },
  "controlUi": {
    "entry": "dist/control-ui/<content-hash>/index.js"
  }
}
```

Add `"styles": ["dist/control-ui/<content-hash>/index.css"]` only if the build
emits a stylesheet for the entry. The content hash and generated manifest are
produced by the build, not hand-written.

## 4. Backend contract

The dashboard widget only calls the Gateway method:

```json
{ "method": "clawcopter.telemetry", "params": {} }
```

In live mode it also polls the read-only trusted host delivery method:

```json
{ "method": "clawcopter.inspection", "params": {} }
```

The plugin registers both with `operator.read` access. `clawcopter.inspection`
returns the trusted host delivery envelope described in
`docs/north-pole-proof/CONTRACT.md`; `available: false` or `ok: false` is
rendered as unavailable inspection evidence. Fixture mode makes no request to
either method.

The host/bridge plugin must register `clawcopter.telemetry` and return:

```json
{
  "online": true,
  "info": {},
  "status": {},
  "wifi": {},
  "estimator": {},
  "diagnostics": {}
}
```

Each payload is the raw v1 object from `docs/contract/telemetry-v1.md` or
`null`. The bridge should preserve the contract's no-replay, no-queue, and
3000 ms request-deadline behavior. The widget itself enforces a local 3000 ms
deadline, polls every 1000 ms without overlap, and treats failure or `online:
false` as offline without fixture substitution.

The browser entry needs `operator.read` access through the host request policy.
It never requests write access and has no action verbs.

## 5. Packaging checks before install

1. Run `cd widget && node --test test/*.test.js` (offline).
2. Run the repository's Control UI build and confirm the manifest points to
   existing hashed `dist/control-ui/...` files.
3. Confirm the plugin id is `clawcopter` in both manifest and browser bundle.
4. Confirm `uiCapabilities` includes `widget`.
5. In a test Gateway, verify `host.request("clawcopter.telemetry", {})` is
   readable with the viewer's permissions and that fixture mode requires the
   explicit `fixture` widget prop.
6. Only after review, install/enable through the normal OpenClaw plugin flow.
   No install command is included here because this task forbids installs and
   config changes.
