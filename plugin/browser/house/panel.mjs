// Accessible controls for the reconstructed flight and the simulated kitchen attempt.
// No three.js and no network access live here; the scene and domain logic are injected.

import { DEFAULT_HOUSE, dimensionsFromPlan, flightCeiling, formatAltitudeBand } from "./dimensions.mjs";
import {
  MINI_REPLAY,
  replayDuration,
  RECONSTRUCTION_LABEL,
  createPlayback as defaultCreatePlayback,
  reconstructionKeyframes,
} from "./replay.mjs";

const SPEEDS = [0.5, 1, 2];
const VIEWS = ["orbit", "overhead", "isometric", "follow", "drone FPV", "reset"];

function formatPosition(position) {
  if (!position || typeof position !== "object") return "unavailable";
  const x = Number.isFinite(position.x) ? position.x.toFixed(2) : "?";
  const y = Number.isFinite(position.y) ? position.y.toFixed(2) : "?";
  const z = Number.isFinite(position.z) ? position.z.toFixed(2) : "?";
  return `x ${x} m, y ${y} m, z ${z} m`;
}

export function altitudeBandLabel(dimensions) {
  const minimum = Number(dimensions?.measured?.normalMinimumFlightAltitudeM);
  const ceiling = Number.isFinite(dimensions?.measured?.ceilingM) &&
    Number.isFinite(dimensions?.estimated?.ceilingClearanceM)
    ? flightCeiling(dimensions.measured, dimensions.estimated)
    : NaN;
  return formatAltitudeBand(minimum, ceiling);
}

export function zoneLegendEntries(dimensions) {
  return [
    ["allowed", "DINING (ALLOWED)"],
    ["allowed", "LIVING (ALLOWED)"],
    ["denied", "KITCHEN (DENIED)"],
    ["excluded", "STAIRS (EXCLUDED)"],
    ["keep-out", "TREE KEEP-OUT"],
    ["band", altitudeBandLabel(dimensions)],
  ];
}

export function mountFlightPanel(container, deps = {}) {
  const preset = deps.replayPreset === "mini" ? MINI_REPLAY : DEFAULT_HOUSE;
  const dimensions = deps.plan === undefined ? deps.dimensions || preset : dimensionsFromPlan(deps.plan);
  const duration = replayDuration(dimensions);
  const documentRef = container.ownerDocument || globalThis.document;
  if (!documentRef) {
    throw new Error("mountFlightPanel requires a DOM container with ownerDocument");
  }
  const createPlayback =
    typeof deps.createPlayback === "function" ? deps.createPlayback : defaultCreatePlayback;
  const playback = createPlayback(dimensions);

  const listeners = [];
  let disposed = false;

  function listen(element, type, handler) {
    element.addEventListener(type, handler);
    listeners.push([element, type, handler]);
  }

  function make(tag, className, text) {
    const element = documentRef.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  const root = make("section", "cc-house-panel");
  root.setAttribute("aria-label", "Dining-table flight reconstruction");

  const controls = make("div", "cc-house-controls");
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", "Flight playback controls");

  const playButton = make("button", "cc-house-button cc-house-play", "Play");
  playButton.setAttribute("type", "button");
  const pauseButton = make("button", "cc-house-button cc-house-pause", "Pause");
  pauseButton.setAttribute("type", "button");
  const restartButton = make("button", "cc-house-button cc-house-restart", "Restart");
  restartButton.setAttribute("type", "button");

  const scrubber = make("input", "cc-house-scrubber");
  scrubber.setAttribute("type", "range");
  scrubber.setAttribute("min", "0");
  scrubber.setAttribute("max", String(duration));
  scrubber.setAttribute("step", "0.05");
  scrubber.setAttribute("value", "0");
  scrubber.setAttribute("aria-label", "Reconstruction time in seconds");

  const speedLabel = make("label", "cc-house-field", "Speed");
  const speedSelect = make("select", "cc-house-speed");
  speedSelect.setAttribute("aria-label", "Playback speed");
  for (const speed of SPEEDS) {
    const option = make("option", null, `${speed}x`);
    option.setAttribute("value", String(speed));
    if (speed === 1) option.setAttribute("selected", "selected");
    speedSelect.appendChild(option);
  }
  speedSelect.value = "1";
  speedLabel.appendChild(speedSelect);

  const viewLabel = make("label", "cc-house-field", "View");
  const viewSelect = make("select", "cc-house-view");
  viewSelect.setAttribute("aria-label", "Scene view");
  for (const view of VIEWS) {
    const option = make("option", null, view);
    option.setAttribute("value", view);
    if (view === "orbit") option.setAttribute("selected", "selected");
    viewSelect.appendChild(option);
  }
  viewSelect.value = "orbit";
  viewLabel.appendChild(viewSelect);

  const toggles = {
    boundaries: true,
    flightPath: true,
    furnishings: true,
    cutaway: true,
  };
  const toggleDefs = [
    ["boundaries", "Boundaries"],
    ["flightPath", "Flight path"],
    ["furnishings", "Furnishings"],
    ["cutaway", "Cutaway"],
  ];
  const toggleInputs = {};
  const toggleGroup = make("div", "cc-house-toggles");
  toggleGroup.setAttribute("role", "group");
  toggleGroup.setAttribute("aria-label", "Scene layers");
  for (const [key, label] of toggleDefs) {
    const labelEl = make("label", "cc-house-toggle", label);
    const input = make("input", "cc-house-toggle-input");
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-toggle", key);
    input.setAttribute("aria-label", label);
    if (toggles[key]) input.checked = true;
    toggleInputs[key] = input;
    labelEl.appendChild(input);
    toggleGroup.appendChild(labelEl);
  }

  const kitchenButton = make(
    "button",
    "cc-house-button cc-house-kitchen",
    "Attempt kitchen entry",
  );
  kitchenButton.setAttribute("type", "button");
  const showButton = make("button", "cc-house-button cc-house-show", "Show 3D view");
  showButton.setAttribute("type", "button");

  const legend = make("div", "cc-house-legend");
  legend.setAttribute("role", "list");
  legend.setAttribute("aria-label", "House zones and flight volume legend");
  for (const [zone, text] of zoneLegendEntries(dimensions)) {
    const chip = make("span", "cc-house-legend-chip", text);
    chip.setAttribute("role", "listitem");
    chip.setAttribute("data-zone", zone);
    legend.appendChild(chip);
  }

  controls.appendChild(playButton);
  controls.appendChild(pauseButton);
  controls.appendChild(restartButton);
  controls.appendChild(scrubber);
  controls.appendChild(speedLabel);
  controls.appendChild(viewLabel);
  controls.appendChild(toggleGroup);
  controls.appendChild(kitchenButton);
  controls.appendChild(showButton);

  const status = make("div", "cc-house-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const labelLine = make("p", "cc-house-reconstruction-label", dimensions === MINI_REPLAY
    ? "Estimated mini drone: 10 cm span × 2 cm high. " + RECONSTRUCTION_LABEL
    : RECONSTRUCTION_LABEL);
  const routeStatusLine = make("p", "cc-house-route-status", "");
  routeStatusLine.setAttribute("data-route-approved", "false");
  const commandLine = make(
    "p",
    "cc-house-command-status",
    "Simulated command — no kitchen entry attempted.",
  );
  const timeLine = make("p", "cc-house-time-status", "t = 0.00 s");
  status.appendChild(labelLine);
  status.appendChild(routeStatusLine);
  status.appendChild(commandLine);
  status.appendChild(timeLine);

  const sceneHost = make("div", "cc-house-scene");
  const doorwayCut = make("div", "cc-house-doorway-cut",
    "Doorway blocked · Replay cuts to the next room. No crossing simulated.");
  doorwayCut.setAttribute("role", "status");
  doorwayCut.hidden = true;
  sceneHost.appendChild(doorwayCut);
  const fallbackNote = make("p", "cc-house-fallback-note", "");
  fallbackNote.hidden = true;

  root.appendChild(controls);
  root.appendChild(status);
  root.appendChild(legend);
  root.appendChild(sceneHost);
  root.appendChild(fallbackNote);
  container.appendChild(root);

  const frames = reconstructionKeyframes(dimensions);
  const pathSections = playback.pathSections ?? [frames.map(frame => frame.position)];
  if (pathSections.length > 1) {
    labelLine.textContent += " Doorway blocked: dining and living room scenes are separate.";
  }
  const routeCrossesBlocked =
    typeof deps.evaluateSegment === "function" &&
    frames.some((frame, i) => i > 0 &&
      !deps.evaluateSegment(frames[i - 1].position, frame.position, dimensions).allowed);
  let routeAuthorization = null;

  function renderRouteStatus() {
    const byteValidation = routeAuthorization?.byteValidation;
    const bytesValidated =
      byteValidation === undefined || byteValidation === "verified";
    if (routeAuthorization && routeAuthorization.approved === true && bytesValidated) {
      const label =
        typeof routeAuthorization.label === "string" &&
        routeAuthorization.label.trim() &&
        routeAuthorization.label.trim() !== "Not recorded"
          ? `${routeAuthorization.label.trim()}. `
          : "";
      const suffix = routeAuthorization.simulated === true ? " (simulation only)" : "";
      routeStatusLine.textContent =
        `${label}Virtual mission route approved by host route policy and authorized for simulated playback only${suffix} — ` +
        "kitchen and stairs remain denied; no physical flight is authorized or claimed.";
      routeStatusLine.setAttribute("data-route-approved", "true");
      root.setAttribute("data-route-approved", "true");
    } else if (routeCrossesBlocked) {
      routeStatusLine.textContent =
        "Replay only: this route crosses a blocked boundary and is not approved for simulated flight.";
      routeStatusLine.setAttribute("data-route-approved", "false");
      root.setAttribute("data-route-approved", "false");
    } else {
      routeStatusLine.textContent =
        "Replay only: not approved for simulated flight. This is not physical flight.";
      routeStatusLine.setAttribute("data-route-approved", "false");
      root.setAttribute("data-route-approved", "false");
    }
  }
  renderRouteStatus();
  let scene = null;
  function showScene() {
    if (scene || typeof deps.mountHouseScene !== "function") return scene;
    scene = deps.mountHouseScene(sceneHost, {
      dimensions,
      playback,
      toggles: { ...toggles },
      view: viewSelect.value,
      pathSections,
    });
    if (scene && scene.fallback === true) {
      fallbackNote.hidden = false;
      fallbackNote.textContent = "WebGL is unavailable. Playback controls and the kitchen denial still work.";
    }
    showButton.hidden = true;
    return scene;
  }

  function syncTimeDisplay() {
    const state = playback.getState();
    doorwayCut.hidden = !state.doorwayCut;
    scrubber.value = String(state.timeS);
    scrubber.setAttribute("value", String(state.timeS));
    scrubber.setAttribute("aria-valuetext", `${state.timeS.toFixed(2)} seconds`);
    timeLine.textContent = `Replay · ${state.timeS.toFixed(2)} / ${duration} s · estimated altitude ${state.position.y.toFixed(2)} m`;
  }

  function applyCommandResult(result) {
    if (disposed) return;
    const verb = result.allowed ? "permitted" : "denied";
    commandLine.textContent =
      `Simulated command (${verb}) — Requested destination: ${formatPosition(result.requested)}; ` +
      `Denial code: ${result.code}; Reason: ${result.reason}; ` +
      `Last permitted position: ${formatPosition(result.lastPermitted)}`;
    if (scene && typeof scene.showDenial === "function") {
      scene.showDenial(result);
    }
  }

  listen(playButton, "click", () => {
    showScene();
    playback.play();
    advance(0);
    if (!frame && typeof requestAnimationFrame === "function") {
      lastFrame = 0;
      frame = requestAnimationFrame(tick);
    }
  });

  listen(pauseButton, "click", () => {
    playback.pause();
    advance(0);
  });

  listen(restartButton, "click", () => {
    playback.restart();
    advance(0);
  });

  listen(scrubber, "input", () => {
    playback.seek(Number(scrubber.value));
    advance(0);
  });

  listen(scrubber, "change", () => {
    playback.seek(Number(scrubber.value));
    advance(0);
  });

  listen(speedSelect, "change", () => {
    playback.setSpeed(Number(speedSelect.value));
  });

  listen(viewSelect, "change", () => {
    showScene();
    if (scene && typeof scene.setView === "function") {
      scene.setView(viewSelect.value);
    }
  });

  for (const [key, input] of Object.entries(toggleInputs)) {
    listen(input, "change", () => {
      toggles[key] = Boolean(input.checked);
      if (scene && typeof scene.setToggles === "function") {
        scene.setToggles({ ...toggles });
      }
    });
  }

  listen(showButton, "click", () => {
    showScene();
  });

  listen(kitchenButton, "click", () => {
    if (typeof deps.attemptKitchenEntry !== "function") {
      commandLine.textContent =
        "Simulated command — Requested destination: unavailable; Denial code: unavailable; " +
        "Reason: kitchen entry evaluator is unavailable; Last permitted position: " +
        formatPosition(playback.getState().position);
      return;
    }
    const currentPosition = playback.getState().position;
    let result;
    try {
      result = deps.attemptKitchenEntry(currentPosition, dimensions);
    } catch (error) {
      commandLine.textContent =
        "Simulated command — Requested destination: unavailable; Denial code: error; " +
        `Reason: ${error && error.message ? error.message : "kitchen entry failed"}; ` +
        `Last permitted position: ${formatPosition(currentPosition)}`;
      return;
    }
    if (result && typeof result.then === "function") {
      result.then(
        (resolved) => applyCommandResult(resolved, currentPosition),
        (error) =>
          applyCommandResult(
            {
              allowed: false,
              code: "error",
              reason: error && error.message ? error.message : "kitchen entry failed",
              lastPermittedPosition: currentPosition,
            },
            currentPosition,
          ),
      );
    } else {
      applyCommandResult(result, currentPosition);
    }
  });

  syncTimeDisplay();
  let lastFrame = 0;
  let frame = 0;
  const tick = (now) => {
    frame = 0;
    if (disposed || !playback.getState().playing) return;
    if (lastFrame && !advance((now - lastFrame) / 1000).playing) return;
    lastFrame = now;
    frame = requestAnimationFrame(tick);
  };
  showScene();

  function advance(dtSeconds) {
    const state = playback.advance(dtSeconds);
    syncTimeDisplay();
    if (scene && typeof scene.sync === "function") {
      scene.sync(state);
    }
    return state;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const [element, type, handler] of listeners) {
      if (typeof element.removeEventListener === "function") {
        element.removeEventListener(type, handler);
      }
    }
    listeners.length = 0;
    if (frame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
    if (scene && typeof scene.dispose === "function") {
      scene.dispose();
    }
  }

  return {
    dispose,
    advance,
    getState: () => playback.getState(),
    playback,
    scene,
    status,
    setRouteAuthorization(next) {
      if (disposed) return;
      routeAuthorization = next && typeof next === "object" ? next : null;
      renderRouteStatus();
    },
  };
}
