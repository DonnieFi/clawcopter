// Native, offline recorded-video player for the ClawCopter dashboard widget.
// Local MP4 files only: every playback URL is a short-lived object URL created
// from a File chosen in the browser. Nothing is uploaded, fetched or autoplayed.

const ROOT_STYLE =
  "display:grid;gap:10px;max-width:100%;min-width:0;color:inherit;font:inherit;line-height:1.4";

const HEADER_STYLE =
  "display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px";

const BADGE_STYLE =
  "padding:4px 8px;border:1px dashed #b45309;border-radius:999px;background:#fffbeb;color:#78350f;font-size:0.78rem;font-weight:700";

const PICKER_ROW_STYLE =
  "display:flex;flex-wrap:wrap;align-items:center;gap:8px";

const PICKER_BUTTON_STYLE =
  "padding:8px 12px;border:1px solid #0f766e;border-radius:8px;background:#0f766e;color:#ffffff;font:inherit;font-weight:700;cursor:pointer";

const HINT_STYLE = "color:var(--cc-muted, #4b5563);font-size:0.85rem;";

const VIDEO_STYLE =
  "display:block;width:100%;max-width:100%;height:auto;max-height:70vh;background:#000000;border-radius:8px";

const CLIP_GROUP_STYLE =
  "display:flex;flex-wrap:wrap;gap:8px";

const CLIP_BUTTON_STYLE =
  "flex:1 1 140px;min-width:0;max-width:100%;padding:8px 10px;border:1px solid #d1d5db;border-radius:8px;background:#f3f4f6;color:#111827;font:inherit;text-align:left;cursor:pointer;overflow-wrap:anywhere";

const CLIP_BUTTON_SELECTED_STYLE =
  "background:#ccfbf1;border-color:#0f766e;font-weight:700";

const STATUS_STYLE = "color:var(--cc-muted, #4b5563);font-size:0.85rem;min-height:1.2em;";

function removeAttr(node, name) {
  if (typeof node.removeAttribute === "function") node.removeAttribute(name);
  else node.attributes?.delete(name);
}

function element(doc, tag, style, text) {
  const node = doc.createElement(tag);
  if (style) node.setAttribute("style", style);
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isLocalMp4(file) {
  if (!file) return false;
  const name = typeof file.name === "string" ? file.name : "";
  const type = typeof file.type === "string" ? file.type.toLowerCase() : "";
  return type === "video/mp4" || /\.mp4$/i.test(name);
}

export function mountRecorded(container) {
  if (!container) throw new TypeError("mountRecorded requires a container element");
  const doc = container.ownerDocument ?? globalThis.document;
  if (!doc) throw new TypeError("mountRecorded requires a document");
  const URLImpl = doc.defaultView?.URL ?? globalThis.URL;

  const root = element(doc, "section", ROOT_STYLE);
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", "Recorded flight video");
  root.setAttribute("data-recorded-player", "local");

  const header = element(doc, "div", HEADER_STYLE);
  const badge = element(doc, "span", BADGE_STYLE, "Recorded locally · not live");
  const hint = element(doc, "span", HINT_STYLE, "Local MP4 files stay on this device.");
  header.append(badge, hint);

  const pickerRow = element(doc, "div", PICKER_ROW_STYLE);
  const pickerButton = element(doc, "button", PICKER_BUTTON_STYLE, "Choose local MP4 clips");
  pickerButton.setAttribute("type", "button");
  const input = element(doc, "input");
  input.setAttribute("type", "file");
  input.setAttribute("accept", "video/mp4,.mp4");
  input.setAttribute("multiple", "");
  input.setAttribute("aria-label", "Choose local MP4 recordings");
  input.setAttribute("style", "display:none");
  input.multiple = true;
  pickerRow.append(pickerButton, input);

  const video = element(doc, "video", VIDEO_STYLE);
  video.setAttribute("controls", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("preload", "metadata");
  video.setAttribute("aria-label", "Recorded video player");
  video.controls = true;
  video.autoplay = false;
  video.playsInline = true;
  video.preload = "metadata";

  const clipGroup = element(doc, "div", CLIP_GROUP_STYLE);
  clipGroup.setAttribute("role", "group");
  clipGroup.setAttribute("aria-label", "Local clips");

  const status = element(doc, "div", STATUS_STYLE);
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  root.append(header, pickerRow, video, clipGroup, status);

  const state = {
    clips: [],
    buttons: [],
    selected: -1,
    cleaned: false,
  };

  function revokeAll(clips) {
    for (const clip of clips) URLImpl.revokeObjectURL(clip.url);
  }

  function setStatus(message) {
    status.textContent = message;
  }

  function updateButtons() {
    state.buttons.forEach((button, index) => {
      const selected = index === state.selected;
      button.setAttribute("aria-pressed", selected ? "true" : "false");
      if (selected) button.setAttribute("aria-current", "true");
      else removeAttr(button, "aria-current");
      button.setAttribute("style", selected
        ? `${CLIP_BUTTON_STYLE};${CLIP_BUTTON_SELECTED_STYLE}`
        : CLIP_BUTTON_STYLE);
    });
  }

  function selectClip(index) {
    if (state.cleaned) return;
    const clip = state.clips[index];
    if (!clip) return;
    if (state.selected >= 0 && state.selected !== index && typeof video.pause === "function") video.pause();
    state.selected = index;
    video.setAttribute("src", clip.url);
    video.setAttribute("aria-label", `Recorded video player: ${clip.name}`);
    video.load?.();
    updateButtons();
    const size = formatSize(clip.size);
    setStatus(`Selected ${clip.name}${size ? ` (${size})` : ""}. Press play when ready.`);
  }

  function renderClips() {
    clipGroup.replaceChildren();
    state.buttons = [];
    for (const [index, clip] of state.clips.entries()) {
      const button = element(doc, "button", CLIP_BUTTON_STYLE);
      button.setAttribute("type", "button");
      button.setAttribute("aria-label", `Play clip ${clip.name}`);
      const size = formatSize(clip.size);
      button.textContent = size ? `${clip.name} · ${size}` : clip.name;
      button.addEventListener("click", () => selectClip(index));
      state.buttons.push(button);
      clipGroup.append(button);
    }
    if (state.clips.length === 0) {
      const empty = element(doc, "span", HINT_STYLE, "No local clips selected.");
      clipGroup.append(empty);
    }
  }

  function handleFiles(fileList) {
    if (state.cleaned) return;
    const files = Array.from(fileList ?? []);
    if (files.length === 0) return;
    const accepted = files.filter(isLocalMp4);
    const skipped = files.length - accepted.length;
    if (accepted.length === 0) {
      setStatus("No MP4 clips selected. Other file types were ignored.");
      return;
    }
    if (typeof URLImpl?.createObjectURL !== "function" || typeof URLImpl?.revokeObjectURL !== "function") {
      setStatus("This browser cannot create local playback URLs. No files were loaded.");
      return;
    }

    const nextClips = [];
    try {
      for (const [index, file] of accepted.entries()) {
        const url = URLImpl.createObjectURL(file);
        if (typeof url !== "string" || !url) throw new Error("Missing object URL");
        nextClips.push({
          name: file.name || `Clip ${index + 1}.mp4`,
          size: file.size,
          url,
        });
      }
    } catch {
      revokeAll(nextClips);
      setStatus("Could not prepare one of the selected clips. Existing clips were kept.");
      return;
    }

    revokeAll(state.clips);
    state.clips = nextClips;
    renderClips();
    selectClip(0);
    if (skipped > 0) {
      setStatus(`Loaded ${accepted.length} local MP4 clip${accepted.length === 1 ? "" : "s"}; ignored ${skipped} non-MP4 file${skipped === 1 ? "" : "s"}.`);
    }
  }

  function openPicker() {
    if (state.cleaned) return;
    input.click();
  }

  const onChange = () => {
    handleFiles(input.files);
    input.value = "";
  };

  function onError() {
    if (video.getAttribute("src")) setStatus("Cannot play this recording. Choose a supported MP4 clip.");
  }
  video.addEventListener("error", onError);
  pickerButton.addEventListener("click", openPicker);
  input.addEventListener("change", onChange);

  renderClips();
  container.replaceChildren(root);

  return function cleanup() {
    if (state.cleaned) return;
    state.cleaned = true;
    pickerButton.removeEventListener("click", openPicker);
    input.removeEventListener("change", onChange);
    video.removeEventListener("error", onError);
    revokeAll(state.clips);
    state.clips = [];
    state.buttons = [];
    state.selected = -1;
    video.pause?.();
    removeAttr(video, "src");
    video.load?.();
    clipGroup.replaceChildren();
    root.remove();
  };
}
