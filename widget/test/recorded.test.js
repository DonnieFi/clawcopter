import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { mountRecorded } from "../src/recorded.js";
import {
  allText,
  createFakeDocument,
  FakeElement,
  findAll,
  textOf,
} from "./fake-dom.js";

function setupUrlStub() {
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  const created = [];
  const revoked = [];
  let nextId = 0;
  let failOn = -1;
  URL.createObjectURL = (file) => {
    if (failOn === nextId) {
      nextId += 1;
      throw new Error("stub failure");
    }
    const url = `blob:local-${++nextId}`;
    created.push({ file, url });
    return url;
  };
  URL.revokeObjectURL = (url) => {
    revoked.push(url);
  };
  return {
    created,
    revoked,
    setFailOn(index) {
      failOn = index;
    },
    restore() {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    },
  };
}

function makeHarness() {
  const doc = createFakeDocument();
  const container = new FakeElement(doc, "div");
  const urls = setupUrlStub();
  const cleanup = mountRecorded(container);
  const video = findAll(container, (node) => node.tagName === "VIDEO")[0];
  const input = findAll(container, (node) => node.tagName === "INPUT")[0];
  const picker = findAll(
    container,
    (node) => node.tagName === "BUTTON" && node.getAttribute("aria-label") === null && /Choose/.test(node.textContent),
  )[0];
  const clipButtons = () =>
    findAll(
      container,
      (node) => node.tagName === "BUTTON" && /^Play clip /.test(node.getAttribute("aria-label") ?? ""),
    );
  const select = (files) => {
    input.files = files;
    input.dispatch("change");
  };
  return { doc, container, urls, cleanup, video, input, picker, clipButtons, select };
}

const mp4 = (name, size = 2048) => ({ name, type: "video/mp4", size });
const file = (name, type) => ({ name, type, size: 100 });

test("mounts native controls, local-only labeling and responsive inline styles", () => {
  const h = makeHarness();
  try {
    const root = h.container.children[0];
    assert.equal(root.tagName, "SECTION");
    assert.equal(root.getAttribute("role"), "region");
    assert.match(root.getAttribute("style"), /max-width:100%/);
    assert.match(allText(root), /Recorded locally/);
    assert.match(allText(root), /stay on this device/);

    assert.ok(h.video);
    assert.equal(h.video.getAttribute("controls"), "");
    assert.equal(h.video.controls, true);
    assert.equal(h.video.autoplay, false);
    assert.equal(h.video.getAttribute("autoplay"), null);
    assert.equal(h.video.getAttribute("src"), null);
    assert.equal(h.video.getAttribute("preload"), "metadata");
    assert.match(h.video.getAttribute("style"), /width:100%/);
    assert.match(h.video.getAttribute("style"), /max-height:70vh/);

    assert.ok(h.input);
    assert.equal(h.input.getAttribute("type"), "file");
    assert.equal(h.input.getAttribute("accept"), "video/mp4,.mp4");
    assert.equal(h.input.getAttribute("multiple"), "");
    assert.equal(h.input.multiple, true);
    assert.match(allText(root), /No local clips selected/);
  } finally {
    h.cleanup();
    h.urls.restore();
  }
});

test("loads multiple local MP4s and switches clips accessibly without autoplay", () => {
  const h = makeHarness();
  try {
    let clicks = 0;
    h.input.click = () => {
      clicks += 1;
    };
    let pauses = 0;
    let loads = 0;
    h.video.pause = () => {
      pauses += 1;
    };
    h.video.load = () => {
      loads += 1;
    };

    h.picker.dispatch("click");
    assert.equal(clicks, 1);

    h.select([mp4("first.mp4", 1024), mp4("second.mp4", 3 * 1024 * 1024)]);
    assert.equal(h.urls.created.length, 2);
    assert.deepEqual(h.urls.revoked, []);
    assert.equal(h.video.getAttribute("src"), "blob:local-1");
    assert.equal(h.video.autoplay, false);

    const buttons = h.clipButtons();
    assert.equal(buttons.length, 2);
    assert.equal(buttons[0].getAttribute("type"), "button");
    assert.equal(buttons[0].getAttribute("aria-pressed"), "true");
    assert.equal(buttons[0].getAttribute("aria-current"), "true");
    assert.equal(buttons[1].getAttribute("aria-pressed"), "false");
    assert.equal(buttons[1].getAttribute("aria-current"), null);
    assert.match(textOf(buttons[0]), /first\.mp4/);
    assert.match(textOf(buttons[1]), /second\.mp4/);
    assert.match(buttons[0].getAttribute("style"), /flex:1 1 140px/);
    assert.match(buttons[0].getAttribute("style"), /overflow-wrap:anywhere/);
    assert.equal(h.video.getAttribute("aria-label"), "Recorded video player: first.mp4");

    buttons[1].dispatch("click");
    assert.equal(h.video.getAttribute("src"), "blob:local-2");
    assert.equal(h.video.autoplay, false);
    assert.equal(pauses, 1);
    assert.equal(loads, 2);
    const after = h.clipButtons();
    assert.equal(after[0].getAttribute("aria-pressed"), "false");
    assert.equal(after[1].getAttribute("aria-pressed"), "true");
    assert.equal(after[1].getAttribute("aria-current"), "true");
    assert.equal(h.video.getAttribute("aria-label"), "Recorded video player: second.mp4");
    assert.deepEqual(h.urls.revoked, []);
  } finally {
    h.cleanup();
    h.urls.restore();
  }
});

test("skips non-MP4 files and reports counts", () => {
  const h = makeHarness();
  try {
    h.select([mp4("one.MP4"), file("notes.txt", "text/plain"), { name: "clip.bin", type: "video/mp4", size: 5 }]);
    assert.equal(h.urls.created.length, 2);
    const status = findAll(h.container, (node) => node.getAttribute("role") === "status")[0];
    assert.match(textOf(status), /Loaded 2 local MP4 clips/);
    assert.match(textOf(status), /ignored 1 non-MP4 file/);
  } finally {
    h.cleanup();
    h.urls.restore();
  }
});

test("invalid selection keeps existing clips and creates no URLs", () => {
  const h = makeHarness();
  try {
    h.select([mp4("keep.mp4")]);
    h.select([file("photo.jpg", "image/jpeg")]);
    assert.equal(h.urls.created.length, 1);
    assert.equal(h.urls.revoked.length, 0);
    assert.equal(h.video.getAttribute("src"), "blob:local-1");
    const status = findAll(h.container, (node) => node.getAttribute("role") === "status")[0];
    assert.match(textOf(status), /No MP4 clips selected/);
  } finally {
    h.cleanup();
    h.urls.restore();
  }
});

test("new selection revokes previous object URLs and replaces clips", () => {
  const h = makeHarness();
  try {
    h.select([mp4("old-a.mp4"), mp4("old-b.mp4")]);
    assert.equal(h.video.getAttribute("src"), "blob:local-1");
    h.select([mp4("new.mp4")]);
    assert.deepEqual(h.urls.revoked, ["blob:local-1", "blob:local-2"]);
    assert.equal(h.video.getAttribute("src"), "blob:local-3");
    const buttons = h.clipButtons();
    assert.equal(buttons.length, 1);
    assert.match(textOf(buttons[0]), /new\.mp4/);
  } finally {
    h.cleanup();
    h.urls.restore();
  }
});

test("object URL creation failure revokes partial URLs and preserves current clips", () => {
  const h = makeHarness();
  try {
    h.select([mp4("good.mp4")]);
    assert.equal(h.urls.created.length, 1);
    h.urls.setFailOn(2);
    h.select([mp4("a.mp4"), mp4("b.mp4")]);
    assert.deepEqual(h.urls.revoked, ["blob:local-2"]);
    assert.equal(h.video.getAttribute("src"), "blob:local-1");
    assert.equal(h.clipButtons().length, 1);
  } finally {
    h.cleanup();
    h.urls.restore();
  }
});

test("cleanup revokes every URL, clears source, removes listeners and is idempotent", () => {
  const h = makeHarness();
  try {
    h.select([mp4("a.mp4"), mp4("b.mp4")]);
    let loadClears = 0;
    h.video.pause = () => {};
    h.video.load = () => {
      loadClears += 1;
    };
    const createdBefore = h.urls.created.length;
    h.cleanup();
    assert.equal(h.urls.revoked.length, 2);
    assert.equal(h.video.getAttribute("src"), null);
    assert.equal(h.container.children.length, 0);
    assert.equal(loadClears, 1);

    h.select([mp4("after.mp4")]);
    h.clipButtons()[0]?.dispatch("click");
    h.picker.dispatch("click");
    assert.equal(h.urls.created.length, createdBefore);
    assert.equal(h.urls.revoked.length, 2);

    h.cleanup();
    assert.equal(h.urls.revoked.length, 2);
  } finally {
    h.urls.restore();
  }
});

test("uses only object URLs and never requires network APIs", async () => {
  const source = await readFile(new URL("../src/recorded.js", import.meta.url), "utf8");
  assert.match(source, /createObjectURL/);
  assert.match(source, /revokeObjectURL/);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  assert.doesNotMatch(source, /XMLHttpRequest/);
  assert.doesNotMatch(source, /\bautoplay\s*=\s*true/);
  assert.doesNotMatch(source, /\.play\s*\(/);
  assert.doesNotMatch(source, /https?:\/\//);
  assert.doesNotMatch(source, /\.innerHTML\s*=/);
});
