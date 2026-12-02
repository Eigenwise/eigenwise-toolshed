import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { SHOW_IN_HINT, showInHint } from "../hooks/show-in-hint.mjs";
import { blockFrom } from "./round-page-block.mjs";
import { LARGEST_PAGE_BYTES, escapeHtml, problemsOfRound, renderRoundPage } from "./round-page-render.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "round-page.mjs");
const HOSTILE = `</script><img src=x onerror=alert(1)> "quoted" 'single' & <b>`;

const round = (overrides = {}) => ({
  kind: "round",
  title: "What would make this easier",
  intro: "Three findings from the last month.",
  items: [
    {
      title: "Run the build in one step",
      why: "You typed the same three commands in 9 sessions.",
      evidence: ["npm run build typed by hand", "npm run check typed by hand"],
      lands: "package.json, one script",
      text: "npm pkg set scripts.verify=\"npm run build && npm run check\"",
      basis: "attested",
      research: "unresearched",
      recommended: "yes",
    },
    { title: "Retire an unused skill", why: "Nobody ran it.", basis: "inferred", recommended: "no" },
    { title: "A rule for the docs folder", recommended: "never this kind" },
  ],
  ...overrides,
});

const review = () => ({
  kind: "review",
  items: [
    { id: "C-0003", title: "A script for the build", counted: "Typed by hand 14 times before, 2 after.", recommended: "keep" },
    { id: "C-0004", title: "A rule nobody worked under", counted: "Never exercised in 5 sessions.", recommended: "roll back" },
  ],
});

test("every text from the data is escaped, in every place it lands", () => {
  const item = { title: HOSTILE, why: HOSTILE, evidence: [HOSTILE], lands: HOSTILE, text: HOSTILE, counted: HOSTILE, id: "x<y" };
  const page = renderRoundPage({ kind: "round", title: HOSTILE, intro: HOSTILE, items: [item] }, "2026-12-01");

  assert.equal(page.includes("<img"), false);
  assert.equal(page.includes("<b>"), false);
  assert.equal(page.match(/<\/script>/g).length, 1);
  assert.ok(page.includes(escapeHtml(HOSTILE)));
  assert.ok(page.includes('data-id="x&lt;y"'));
});

test("a page says nothing in the radio buttons is picked, and marks one recommended per item that has one", () => {
  const page = renderRoundPage(round(), "2026-12-01");

  assert.equal(/\schecked/.test(page), false);
  assert.equal(page.match(/<input type="radio"/g).length, 9);
  assert.equal(page.match(/ data-recommended/g).length, 3);
  assert.equal(page.match(/<textarea/g).length, 3 + 1 + 1);
  assert.ok(page.includes("never this kind"));
  assert.ok(renderRoundPage(review(), "2026-12-01").includes('value="roll back" data-recommended'));
});

test("the block is one line of picks, then a line per remark, then the also line", () => {
  const items = [
    { id: "1", pick: "yes", words: "" },
    { id: "2", pick: "no", words: "this one\n  runs weekly" },
    { id: "3", pick: "", words: "" },
  ];

  assert.equal(
    blockFrom({ plural: "findings", noun: "finding", items, also: "  and the docs\nfolder " }),
    "findings: 1 yes, 2 no, 3 not answered\nOn finding 2: this one runs weekly\nAlso: and the docs folder",
  );
  assert.equal(blockFrom({ plural: "changes", noun: "change", items: [{ id: "C-0003", pick: "roll back", words: "" }], also: "" }), "changes: C-0003 roll back");
});

test("the page builds that same block in the browser, keeps it for a reload and takes all recommended", () => {
  const page = renderRoundPage(round(), "2026-12-01");
  const script = page.match(/<script>([\s\S]*)<\/script>/)[1];
  const world = pageWorld(3);
  vm.runInNewContext(script, world.globals);

  assert.equal(world.block.value, "findings: 1 not answered, 2 not answered, 3 not answered");
  world.click("recommended");
  world.items[1].textarea.value = "weekly job";
  world.fire("answers", "input");
  assert.equal(world.block.value, "findings: 1 yes, 2 no, 3 never this kind\nOn finding 2: weekly job");

  const reloaded = pageWorld(3, world.storage);
  vm.runInNewContext(script, reloaded.globals);
  assert.equal(reloaded.block.value, world.block.value);
  assert.equal(reloaded.items[1].textarea.value, "weekly job");
});

test("a page with no storage still works", () => {
  const script = renderRoundPage(round(), "2026-12-01").match(/<script>([\s\S]*)<\/script>/)[1];
  const world = pageWorld(3, undefined, true);
  vm.runInNewContext(script, world.globals);

  assert.equal(world.block.value, "findings: 1 not answered, 2 not answered, 3 not answered");
});

test("the page reaches nothing outside itself and stays under the size bound", () => {
  const page = renderRoundPage(round(), "2026-12-01");

  assert.equal(/https?:|\/\/[a-z]|<link|@import|url\(|<img|<iframe|src=|href=|fetch\(|XMLHttpRequest|WebSocket|sendBeacon/i.test(page), false);
  assert.ok(Buffer.byteLength(page) < LARGEST_PAGE_BYTES);
  assert.ok(Buffer.byteLength(page) < 60 * 1024);
  const heavy = round({ items: Array.from({ length: 40 }, (_, index) => ({ title: `Finding ${index}`, why: "x".repeat(10000) })) });
  assert.throws(() => renderRoundPage(heavy, "2026-12-01"), /over the 300 KB limit/);
});

test("data that cannot make a page is refused with the reason", () => {
  assert.deepEqual(problemsOfRound({ kind: "other", items: [] }), ["kind must be round or review"]);
  assert.deepEqual(problemsOfRound({ kind: "round", items: [] }), ["items must list at least one finding or change"]);
  assert.deepEqual(problemsOfRound({ kind: "round", items: [{ why: "no title" }] }), ["items[0] needs a title"]);
  assert.deepEqual(problemsOfRound({ kind: "round", items: [{ title: "a", recommended: "keep" }] }), ["items[0].recommended must be one of yes, no, never this kind"]);
  assert.deepEqual(problemsOfRound({ kind: "review", items: [{ title: "a", id: "C-1" }, { title: "b", id: "C-1" }] }), ["two items have the same id"]);
  assert.throws(() => renderRoundPage({ kind: "round", items: [] }, "2026-12-01"), /cannot make a page/);
});

test("the script writes the page under the private records folder, keeps it out of git and prints only its path", () => {
  const project = mkdtempSync(path.join(tmpdir(), "round-page-"));
  try {
    const dataFile = path.join(project, ".claude", "quartermaster", "private", "round-data.json");
    mkdirSync(path.dirname(dataFile), { recursive: true });
    writeFileSync(dataFile, JSON.stringify(round()));
    const run = spawnSync(process.execPath, [SCRIPT, project], { encoding: "utf8" });

    assert.equal(run.status, 0, run.stderr);
    const printed = run.stdout.trim();
    assert.equal(path.dirname(printed), path.join(project, ".claude", "quartermaster", "private"));
    assert.match(path.basename(printed), /^round-\d{4}-\d{2}-\d{2}\.html$/);
    assert.ok(readFileSync(printed, "utf8").startsWith("<!doctype html>"));
    assert.ok(readFileSync(path.join(path.dirname(printed), ".gitignore"), "utf8").includes("*"));
    assert.ok(existsSync(path.join(project, ".claude", "quartermaster", ".gitignore")));
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("the script fails with the reason and writes nothing when the data is wrong", () => {
  const project = mkdtempSync(path.join(tmpdir(), "round-page-"));
  try {
    const dataFile = path.join(project, "data.json");
    writeFileSync(dataFile, JSON.stringify({ kind: "round", items: [] }));
    const run = spawnSync(process.execPath, [SCRIPT, project, dataFile], { encoding: "utf8" });

    assert.equal(run.status, 2);
    assert.match(run.stderr, /items must list at least one/);
    assert.equal(run.stdout, "");
    assert.equal(existsSync(path.join(project, ".claude")), false);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

// Radios of one name: checking one clears the others, as a browser does.
function groupOfRadios(recommendedValue) {
  const radios = ["yes", "no", "never this kind"].map((value) => ({ value, hasRecommended: value === recommendedValue, isChecked: false }));
  for (const radio of radios) {
    Object.defineProperty(radio, "checked", {
      get: () => radio.isChecked,
      set: (isChecked) => {
        if (isChecked) radios.forEach((other) => { other.isChecked = false; });
        radio.isChecked = isChecked;
      },
    });
  }
  return radios;
}

// Just enough of a browser for the page's own script: radios, textareas, a form and local storage.
function pageWorld(itemCount, storage = new Map(), isStorageBroken = false) {
  const listeners = new Map();
  const listen = (id) => (event, handler) => listeners.set(`${id}:${event}`, handler);
  const recommendedValues = ["yes", "no", "never this kind"];
  const items = Array.from({ length: itemCount }, (_, index) => {
    const radios = groupOfRadios(recommendedValues[index % recommendedValues.length]);
    const textarea = { value: "" };
    const queries = {
      textarea,
      "input[type=radio]:checked": null,
      "input[data-recommended]": radios.find((radio) => radio.hasRecommended),
    };
    const element = {
      dataset: { id: String(index + 1), hash: `hash-${index + 1}` },
      querySelector: (selector) => (selector.includes(":checked") ? (radios.find((radio) => radio.checked) ?? null) : queries[selector]),
      querySelectorAll: () => radios,
    };
    return { element, radios, textarea };
  });
  const block = { value: "", select() {} };
  const elements = {
    also: { value: "" },
    block,
    status: { textContent: "" },
    answers: { addEventListener: listen("answers") },
    copy: { addEventListener: listen("copy") },
    recommended: { addEventListener: listen("recommended") },
  };
  const document = {
    body: { dataset: { key: "round-test", plural: "findings", noun: "finding" } },
    querySelectorAll: () => items.map((item) => item.element),
    getElementById: (id) => elements[id],
    execCommand: () => true,
  };
  const localStorage = isStorageBroken
    ? { getItem: () => { throw new Error("no storage"); }, setItem: () => { throw new Error("no storage"); } }
    : { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  const globals = { document, localStorage, navigator: {}, Array, JSON, Promise };
  return {
    globals,
    block,
    items,
    storage,
    fire: (id, event) => listeners.get(`${id}:${event}`)(),
    click: (id) => listeners.get(`${id}:click`)(),
  };
}

test("the helper that escapes handles every character that can break out of text or an attribute", () => {
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
});

test("the page says once where it is shown and that it can be changed, in the words every place uses", () => {
  const page = renderRoundPage(round(), "2026-12-01");
  const asArtifact = renderRoundPage(round({ place: "artifact" }), "2026-12-01");

  assert.equal(page.split(escapeHtml(SHOW_IN_HINT.page)).length, 2);
  assert.equal(asArtifact.split(escapeHtml(SHOW_IN_HINT.artifact)).length, 2);
  assert.equal(asArtifact.includes(escapeHtml(SHOW_IN_HINT.page)), false);
  assert.ok(renderRoundPage(review(), "2026-12-01").includes(escapeHtml(SHOW_IN_HINT.page)));
  assert.deepEqual(problemsOfRound(round({ place: "chat" })), ["data.place must be one of page, artifact"]);
});

test("a page made where no pane can be drawn does not offer one, and a page made without saying keeps the line as it was", () => {
  const noPane = renderRoundPage(round({ canDrawPane: false }), "2026-12-01");

  assert.equal(noPane.includes("use the pane"), false);
  assert.ok(noPane.includes(escapeHtml(showInHint("page", false))));
  assert.ok(renderRoundPage(round({ canDrawPane: true }), "2026-12-01").includes(escapeHtml(showInHint("page"))));
  assert.ok(renderRoundPage(round(), "2026-12-01").includes("use the pane"));
  assert.equal(renderRoundPage(round({ place: "artifact", canDrawPane: false }), "2026-12-01").includes("use the pane"), false);
  assert.deepEqual(problemsOfRound(round({ canDrawPane: "no" })), ["data.canDrawPane must be true or false"]);
});

test("the page's key names the project, so two projects never share what was typed", () => {
  const keyOf = (page) => /data-key="([^"]+)"/.exec(page)[1];
  const inProjectA = renderRoundPage(round(), "2026-12-01", path.join(tmpdir(), "round-project-a"));
  const inProjectB = renderRoundPage(round(), "2026-12-01", path.join(tmpdir(), "round-project-b"));

  assert.notEqual(keyOf(inProjectA), keyOf(inProjectB));
  assert.equal(keyOf(inProjectA), keyOf(renderRoundPage(round(), "2026-12-01", path.join(tmpdir(), "round-project-a"))));
});

test("every item carries a hash of what it says, and one pick kept for another item is not put back", () => {
  const page = renderRoundPage(round(), "2026-12-01");
  const hashes = [...page.matchAll(/data-hash="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(hashes).size, 3);

  const script = page.match(/<script>([\s\S]*)<\/script>/)[1];
  const stale = new Map([["quartermaster-round:round-test", JSON.stringify({ items: [{ id: "1", hash: "an-earlier-item", pick: "yes", words: "kept for another item" }], also: "kept", alsoFor: "another-round" })]]);
  const world = pageWorld(3, stale);
  vm.runInNewContext(script, world.globals);

  assert.equal(world.items[0].textarea.value, "");
  assert.equal(world.items[0].radios.some((radio) => radio.checked), false);
  assert.equal(world.globals.document.getElementById("also").value, "");

  const matching = new Map([["quartermaster-round:round-test", JSON.stringify({ items: [{ id: "1", hash: "hash-1", pick: "yes", words: "mine" }], also: "also mine", alsoFor: "round-test" })]]);
  const restored = pageWorld(3, matching);
  vm.runInNewContext(script, restored.globals);
  assert.equal(restored.items[0].textarea.value, "mine");
  assert.equal(restored.globals.document.getElementById("also").value, "also mine");
});
