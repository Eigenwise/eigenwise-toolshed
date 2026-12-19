// The frame every screen sits in, and the place it keeps: Overview and a named Back on every screen but the overview, in
// the page and in the inline view, and nothing else in the top line; a first visit with no place kept landing on the
// overview; a feature's tabs switching in place; Back and the browser's own Back returning to the same view; a feature
// found again as it was left, across projects; a read in the background that moves nothing, with two projects of the
// same name holding a feature of the same name; and the look, read from the stylesheet's own custom properties.
// Disposable sample projects only.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import vm from "node:vm";
import { toHtml } from "../web/dom.js";
import { buildWorkspace } from "./lib/view-model.mjs";
import { readProject } from "./lib/project-reading.mjs";
import { nameOfRoute, rail } from "../web/views/frame.js";
import { parseRoute, routeAbove } from "../web/views/parts.js";
import { readPlace, rememberPlace, startTrail, trailAfter, previousOf } from "../web/places.js";
import { elementsUnder, fakeWindow, memoryStorage, textUnder } from "./fixtures/fake-document.mjs";
import { openInlineView, until } from "./fixtures/inline-view.mjs";
import { lookAlikeProjects } from "./fixtures/look-alike-projects.mjs";
import { startMcpServer } from "./fixtures/mcp-client.mjs";
import { appScript } from "./lib/app-document.mjs";

const PHONE_APP = "Offline drafts: the phone app";
const NO_GIT = { listWorktrees: () => "", configDirectory: "no-config-here", git: () => () => undefined };
const STYLES = readFileSync(new URL("../web/styles.css", import.meta.url), "utf8");

/** What a person finds in the frame of whatever is drawn. */
function frameOf(app) {
  const elements = elementsUnder(app);
  const byClass = (name) => elements.filter((element) => (element.getAttribute("class") ?? "").split(" ").includes(name));
  return {
    first: elements[0],
    rail: byClass("rail")[0],
    topLine: byClass("top-line")[0],
    back: byClass("back")[0],
    // A project's line is read by its name: the count of features waiting beside it is its own part.
    railLinks: byClass("rail-item").map((element) => ({ text: textUnder(elementsUnder(element).find((part) => part.getAttribute("class") === "rail-name") ?? element), href: element.getAttribute("href"), current: element.getAttribute("aria-current") })),
    tabs: byClass("feature-tab").map((element) => ({ element, text: textUnder(element), href: element.getAttribute("href"), current: element.getAttribute("aria-current") })),
    taskTitle: elements.find((element) => element.getAttribute("id") === "task-title"),
  };
}

/** The served page, run in a fake window with no host: it reads the workspace over its own fetch and listens for changes. */
function openPage({ workspace, storage, hash = "", earlier = [] }) {
  let served = workspace;
  const sources = [];
  const frame = fakeWindow({ metas: { "companion-token": "sample", "companion-read-only": "" }, onPosted() {}, storage, hash, earlier });
  frame.window.fetch = async () => ({ ok: true, json: async () => structuredClone(served) });
  frame.window.EventSource = class {
    constructor() {
      this.listeners = {};
      sources.push(this);
    }
    addEventListener(type, listener) {
      this.listeners[type] = listener;
    }
    close() {}
  };
  vm.runInContext(appScript(), vm.createContext(frame.window));
  const elements = () => elementsUnder(frame.app);
  return {
    frame,
    heading: () => textUnder(elements().find((element) => element.tagName === "H1") ?? frame.app),
    task: () => textUnder(elements().find((element) => element.getAttribute("id") === "task-title") ?? { childNodes: [] }),
    /** The companion says something changed, and serves this workspace from now on. */
    changed(next) {
      served = next;
      sources[0].listeners.changed({ data: "p1" });
    },
    async goTo(where, drawn) {
      frame.goTo(where);
      await until(() => textUnder(frame.app).includes(drawn), `${where} to show ${drawn}`);
    },
  };
}

let sample;
let workspace;

before(() => {
  sample = lookAlikeProjects();
  workspace = buildWorkspace([sample.harbor, sample.lantern, sample.meadow, sample.twin].map((folder) => readProject(folder, NO_GIT)), Date.parse("2026-12-12T12:00:00Z"));
});

after(() => sample.remove());

const SCREENS = [
  ["#/overview", "Overview", undefined],
  ["#/p1/parents", "Offline drafts: the web app", "Back to Overview"],
  ["#/p1/board/HD-S2", PHONE_APP, "Back to Overview"],
  ["#/p1/plan/HD-S2", "Your answer", "Back to Overview"],
  ["#/p1/about/HD-S2", "Whose it is", "Back to Overview"],
  ["#/p1/ticket/HD-5", "Sync the draft when back online", `Back to ${PHONE_APP}`],
];

describe("the frame on every screen", () => {
  it("in the page: a skip link first, the rail with Companion and Overview, and a top line with only a named Back and Settings", async () => {
    const page = openPage({ workspace, storage: memoryStorage(), hash: "#/overview" });
    await until(() => page.heading() !== "", "the page to draw");
    for (const [hash, drawn] of SCREENS) {
      await page.goTo(hash, drawn);
      const frame = frameOf(page.frame.app);
      assert.equal(textUnder(frame.first), "Skip to the content", hash);
      assert.ok(frame.rail && frame.topLine, hash);
      assert.deepEqual(frame.railLinks.slice(0, 1).map((link) => [link.text, link.href]), [["Overview", "#/overview"]], hash);
      assert.ok(textUnder(frame.rail).startsWith("Companion"), hash);
      const settingsBody = elementsUnder(frame.topLine).find((element) => element.getAttribute("class") === "settings-body");
      const topLine = textUnder(frame.topLine).replace(textUnder(settingsBody), "");
      assert.equal(topLine, hash === "#/overview" ? "OverviewSettings" : `${textUnder(frame.back)}Settings`, `${hash}: ${topLine}`);
      if (hash === "#/overview") assert.equal(frame.back, undefined, "the overview offers no Back");
      else assert.match(textUnder(frame.back), /^Back to /, hash);
      assert.equal(elementsUnder(page.frame.app).some((element) => /\b(crumbs|where-line)\b/.test(element.getAttribute("class") ?? "")), false, hash);
    }
  });

  it("opens the overview at an address with no target and no place kept, and a kept place or an explicit target still wins", async () => {
    const fresh = openPage({ workspace, storage: memoryStorage() });
    await until(() => fresh.heading() === "4 features wait for you", "the overview");
    assert.equal(fresh.frame.window.location.hash, "#/overview");
    const kept = memoryStorage();
    const first = openPage({ workspace, storage: kept, hash: "#/p3" });
    await until(() => first.heading() === "Contact form", "meadow-site's feature");
    const again = openPage({ workspace, storage: kept });
    await until(() => again.heading() === "Contact form", "the project and view last open");
    const named = openPage({ workspace, storage: memoryStorage(), hash: "#/p1/about/HD-S2" });
    await until(() => named.heading() === PHONE_APP, "the explicit target");
  });

  it("switches a feature's tabs in place: links with the open one marked, focus kept on the tab bar, and Back leaving the feature", async () => {
    const page = openPage({ workspace, storage: memoryStorage(), hash: "#/overview" });
    await until(() => page.heading() === "4 features wait for you", "the overview");
    await page.goTo("#/p1/plan/HD-S2", "Your answer");
    const tabs = () => frameOf(page.frame.app).tabs;
    assert.deepEqual(tabs().map((tab) => [tab.text, tab.href, tab.current]), [["Question · 1", "#/p1/plan/HD-S2", "page"], ["Plan", "#/p1/about/HD-S2", null], ["Work breakdown · 3", "#/p1/board/HD-S2", null]]);
    let prevented = false;
    tabs()[1].element.onclick({ preventDefault: () => { prevented = true; } });
    await until(() => page.frame.window.location.hash === "#/p1/about/HD-S2", "the Plan tab");
    assert.ok(prevented);
    await until(() => textUnder(page.frame.app).includes("Whose it is"), "the plan's reading");
    assert.equal(page.frame.window.document.activeElement, tabs()[1].element, "focus on the tab now open");
    assert.equal(tabs()[1].current, "page");
    assert.equal(textUnder(frameOf(page.frame.app).back), "Back to Overview", "a tab is no step of its own");
    page.frame.window.history.back();
    await until(() => page.heading() === "4 features wait for you", "Back leaves the feature");
  });

  it("in the inline view the same frame, and with no history Back still goes one level up, named", async () => {
    const server = await startMcpServer([sample.harbor, sample.meadow], { ui: true });
    try {
      for (const [hash, drawn, back] of SCREENS) {
        const view = await openInlineView(server, { hash });
        await until(() => view.text().includes(drawn), `${hash} to show ${drawn}`);
        const frame = frameOf(view.frame.app);
        assert.ok(frame.rail && frame.topLine, hash);
        assert.equal(frame.back && textUnder(frame.back), back, hash);
      }
      const view = await openInlineView(server, { toolArguments: { id: "HD-5" } });
      await until(() => textUnder(frameOf(view.frame.app).taskTitle ?? view.frame.app) === "Sync the draft when back online", "the task the view was opened on");
      assert.equal(view.heading(), PHONE_APP, "under its feature's header");
      frameOf(view.frame.app).back.onclick({});
      await until(() => view.frame.window.location.hash === "#/p1/board/HD-S2", "one level up, the task's feature");
    } finally {
      await server.stop();
    }
  });

  it("names each place for the Back that leads to it, and one level up from each: a task to its feature, the rest to the overview", () => {
    const at = (hash) => parseRoute(hash);
    assert.equal(nameOfRoute(workspace, at("#/p1/ticket/HD-5"), "HD-S2"), "Sync the draft when back online");
    assert.equal(nameOfRoute(workspace, at("#/p4/board/HD-S2"), "HD-S2"), "Offline drafts", "alone in its project, the feature goes by its short name");
    const hashes = ["#/p1/ticket/HD-5", "#/p1/board/HD-S2", "#/p1/plan/HD-S2", "#/p1/about/HD-S2", "#/p1/parents", "#/overview"];
    assert.deepEqual(hashes.map((hash) => routeAbove(at(hash), "HD-S2")), ["#/p1/board/HD-S2", "#/overview", "#/overview", "#/overview", "#/overview", undefined]);
  });

  it("lists each project by name only, tells two of the same name apart, and leaves a place for a waiting count", () => {
    const drawn = toHtml(rail({ isOverview: false, projects: workspace.projects.map((project, index) => ({ project, href: `#/${project.id}`, isCurrent: index === 0, waiting: index === 2 ? 3 : undefined })) }));
    assert.equal((drawn.match(/class="rail-id"/g) ?? []).length, 2, "both harbor-desk lines carry their id");
    assert.match(drawn, /meadow-site<\/span><span class="rail-count"><span class="visually-hidden">features waiting on you: <\/span>3<\/span>/);
    assert.equal((drawn.match(/class="rail-count"/g) ?? []).length, 1);
    assert.match(drawn, /Work starts in your own agent chat\. The companion follows\./);
    assert.equal(/sample/i.test(drawn), false);
    const unread = toHtml(rail({ isOverview: false, projects: [{ project: workspace.projects[1], href: "#/p2", isCurrent: false, unavailable: true }] }));
    assert.match(unread, /<span class="rail-state">unavailable<\/span>/, "a board that could not be read says so, never quiet");
  });
});

describe("Back and the place it keeps", () => {
  it("Back and the browser's own Back return to the same view", async () => {
    const page = openPage({ workspace, storage: memoryStorage(), hash: "#/p1/board/HD-S2" });
    await until(() => page.heading().startsWith(PHONE_APP), "the phone app's board");
    await page.goTo("#/p1/ticket/HD-5", "Sync the draft when back online");
    assert.equal(textUnder(frameOf(page.frame.app).back), `Back to ${PHONE_APP}`);
    page.frame.window.history.back();
    await until(() => page.frame.window.location.hash === "#/p1/board/HD-S2" && page.task() === "", "the browser's Back to the board");
    page.frame.window.history.forward();
    await until(() => page.task() === "Sync the draft when back online", "Forward to the task");
    frameOf(page.frame.app).back.onclick({});
    await until(() => page.frame.window.location.hash === "#/p1/board/HD-S2" && page.task() === "", "the page's Back to the board");
    assert.equal(textUnder(frameOf(page.frame.app).back), "Back to Overview", "with nothing before it, one level up");
  });

  it("from a feature to another project and back, the feature returns with its scroll, its open sections and its unsent words", async () => {
    const server = await startMcpServer([sample.harbor, sample.lantern, sample.meadow], { ui: true });
    try {
      const view = await openInlineView(server, { storage: memoryStorage(), hash: "#/p1/board/HD-S1" });
      await until(() => view.text().includes("built, awaiting one combined review"), "the web app's board");
      const combined = view.find("DETAILS", (element) => element.getAttribute("class") === "combined");
      combined.setAttribute("open", "");
      view.frame.window.scrollY = 300;
      const railTo = (name) => frameOf(view.frame.app).railLinks.find((link) => link.text === name).href;
      await view.goTo(railTo("meadow-site"), "Contact form");
      assert.equal(railTo("harbor-desk"), "#/p1/board/HD-S1", "the project's line leads to the view last open in it");
      await view.goTo(railTo("harbor-desk"), "combined review");
      assert.equal(view.frame.window.scrollY, 300);
      assert.equal(view.find("DETAILS", (element) => element.getAttribute("class") === "combined").getAttribute("open"), "");

      await view.goTo("#/p1/plan/HD-S2", "Your answer");
      const words = view.find("TEXTAREA", () => true);
      words.value = "Keep them on the phone until it is back online";
      words.oninput({ target: words });
      await until(() => view.text().includes("What Submit answer sends"), "what would be sent, once there is something");
      assert.ok(view.text().includes("Unsent draft kept"), "the header says a draft is kept");
      view.frame.window.scrollY = 420;
      await view.goTo(railTo("lantern-notes"), "Tasks with no feature");
      assert.ok(view.text().includes(`Draft kept for ${PHONE_APP}.`), "said quietly");
      await view.goTo(railTo("harbor-desk"), "Your answer");
      assert.equal(view.frame.window.location.hash, "#/p1/plan/HD-S2");
      assert.equal(view.frame.window.scrollY, 420);
      assert.equal(view.frame.window.document.activeElement?.getAttribute("id"), "work-title", "focus on the screen's title after a move the person made");
      assert.equal(view.find("TEXTAREA", () => true).value, "Keep them on the phone until it is back online");
    } finally {
      await server.stop();
    }
  });

  it("after a reload, Back names the place it goes to: the browser's Back, then the page's own, agree", async () => {
    const marked = (hashes) => hashes.map((each, index) => ({ hash: each, state: { companionIndex: index } }));
    const page = openPage({ workspace, storage: memoryStorage(), hash: "#/p1/ticket/HD-4", earlier: marked(["#/overview", "#/p1/board/HD-S2", "#/p1/ticket/HD-5"]) });
    await until(() => page.task() === "Save the draft locally", "the second task, reloaded");
    assert.equal(textUnder(frameOf(page.frame.app).back), `Back to ${PHONE_APP}`, "nothing before it is known, so one level up");
    page.frame.window.history.back();
    await until(() => page.task() === "Sync the draft when back online", "the browser's Back to the first task");
    const named = textUnder(frameOf(page.frame.app).back);
    frameOf(page.frame.app).back.onclick({});
    await until(() => page.task() === "", "the page's Back");
    assert.equal(page.frame.window.location.hash, "#/p1/board/HD-S2");
    assert.equal(named, `Back to ${PHONE_APP}`, "the Back named the place it went to");
    page.frame.window.history.back();
    await until(() => page.task() === "Sync the draft when back online", "the browser's Back to the task the board was left from");
    assert.equal(textUnder(frameOf(page.frame.app).back), `Back to ${PHONE_APP}`);
  });

  it("on a move ahead puts focus on the new screen's title, and only a step back puts back the link that had it", async () => {
    const page = openPage({ workspace, storage: memoryStorage(), hash: "#/overview" });
    await until(() => page.heading() === "4 features wait for you", "the overview");
    const focusedId = () => page.frame.window.document.activeElement?.getAttribute("id");
    await page.goTo("#/p1/board/HD-S3", "the browser extension");
    assert.equal(focusedId(), "work-title", "a row of the overview opens on the feature's title");
    await page.goTo("#/p3", "Contact form");
    assert.equal(focusedId(), "work-title", "a project's line opens on its screen's title");
    page.frame.window.history.back();
    await until(() => page.frame.window.location.hash === "#/p1/board/HD-S3", "back on the feature");
    const projectLink = elementsUnder(page.frame.app).find((element) => element.getAttribute("href") === "#/p1/parents");
    projectLink.focus();
    await page.goTo("#/p1/parents", "Project-wide improvements");
    assert.equal(focusedId(), "work-title");
    page.frame.window.history.back();
    await until(() => page.frame.window.location.hash === "#/p1/board/HD-S3", "a step back");
    assert.equal(page.frame.window.document.activeElement?.getAttribute("href"), "#/p1/parents", "back on the link that was pressed");
  });

  it("keeps a place written by an older page readable, and steps back and forward along the trail", () => {
    const storage = memoryStorage();
    storage.setItem("companion:place:k", JSON.stringify({ parentId: "HD-S2" }));
    assert.deepEqual(readPlace(storage, "k"), { parentId: "HD-S2" });
    rememberPlace(storage, "k", { parentId: "HD-S2", view: "plan", id: "HD-S2" });
    assert.deepEqual(readPlace(storage, "k"), { parentId: "HD-S2", view: "plan", id: "HD-S2" });
    let trail = trailAfter(trailAfter(startTrail("#/a"), "#/b"), "#/c");
    trail = trailAfter(trail, "#/b", 1);
    assert.equal(previousOf(trail), "#/a");
    assert.deepEqual(trailAfter(trail, "#/d").entries, ["#/a", "#/b", "#/d"], "a new step drops what lay ahead");
    const reloaded = startTrail("#/c", 2);
    assert.equal(previousOf(reloaded), undefined, "after a reload the entries before are not known");
    assert.deepEqual(trailAfter(reloaded, "#/b", 1), { entries: ["", "#/b", "#/c"], position: 1 }, "a step back learns the entry it lands on");
  });
});

describe("a read in the background", () => {
  it("leaves the route, the focus, the scroll and the draft alone, follows the project by its key, and never shows its same-name twin", async () => {
    const first = await startMcpServer([sample.harbor, sample.lantern, sample.meadow, sample.twin], { ui: true });
    const reordered = await startMcpServer([sample.twin, sample.meadow, sample.harbor, sample.lantern], { ui: true });
    try {
      const view = await openInlineView(first, { storage: memoryStorage(), hash: "#/p1/plan/HD-S2" });
      await until(() => view.text().includes("Your answer"), "harbor-desk's phone app question");
      const words = view.find("TEXTAREA", () => true);
      words.value = "Only in the first harbor-desk";
      words.oninput({ target: words });
      words.focus();
      view.frame.window.scrollY = 250;
      const document = view.frame.window.document;
      const [focusMoves, scrollMoves] = [document.focusMoves, view.frame.window.scrollMoves];
      view.frame.deliver({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: await reordered.call("workspace", {}) });
      await until(() => view.frame.window.location.hash === "#/p3/plan/HD-S2", "the route to follow harbor-desk to its new id");
      await until(() => frameOf(view.frame.app).railLinks[1].href !== "#/p1/plan/HD-S2", "the rail to draw the new order");
      assert.equal(document.activeElement, words, "the same field keeps focus");
      assert.equal(words.value, "Only in the first harbor-desk");
      assert.deepEqual([document.focusMoves, view.frame.window.scrollMoves, view.frame.window.scrollY], [focusMoves, scrollMoves, 250]);
      assert.equal(frameOf(view.frame.app).railLinks.find((link) => link.current === "true").href, "#/p3/plan/HD-S2");
      await view.goTo("#/p1/plan/HD-S2", "Your answer");
      assert.equal(view.find("TEXTAREA", () => true)?.value ?? "", "", "the twin's feature of the same name shows none of it");
      await view.goTo("#/p3/plan/HD-S2", "Your answer");
      assert.equal(view.find("TEXTAREA", () => true).value, "Only in the first harbor-desk");
    } finally {
      await first.stop();
      await reordered.stop();
    }
  });

  it("in the page too: a change the companion announces redraws in place and moves nothing", async () => {
    const page = openPage({ workspace, storage: memoryStorage(), hash: "#/p1/board/HD-S2" });
    await until(() => page.heading().startsWith(PHONE_APP), "the board");
    const reordered = { ...workspace, projects: [...workspace.projects].reverse().map((project, index) => ({ ...project, id: `p${index + 1}` })) };
    const { window } = page.frame;
    const [focusMoves, scrollMoves] = [window.document.focusMoves, window.scrollMoves];
    page.changed(reordered);
    await until(() => window.location.hash === "#/p4/board/HD-S2", "the route to follow harbor-desk by its key");
    assert.ok(page.heading().startsWith(PHONE_APP));
    assert.deepEqual([window.document.focusMoves, window.scrollMoves], [focusMoves, scrollMoves]);
  });
});

/** The custom properties of one rule of the stylesheet, by its selector. @param {string} selector */
function propertiesOf(selector) {
  const start = STYLES.indexOf(`${selector} {`);
  const body = STYLES.slice(start, STYLES.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/g)].map((match) => [match[1], match[2]]));
}

/** @param {string} hex */
function luminance(hex) {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** @param {string} one @param {string} other */
function contrast(one, other) {
  const [light, dark] = [luminance(one), luminance(other)].sort((left, right) => right - left);
  return (light + 0.05) / (dark + 0.05);
}

// The open rail item, a state chip and No action needed on a panel are text on grounds of their own. The open rail
// item's fill is quiet on purpose: its weight and aria-current say which one is open, so the fill is held to no ratio.
const TEXT_PAIRS = [["ink", "paper"], ["ink", "surface"], ["ink", "rail"], ["ink", "fill"], ["ink", "accent-tint"], ["ink", "rail-active"], ["ink", "chip"], ["ink-muted", "paper"], ["ink-muted", "surface"], ["ink-muted", "rail"], ["ink-muted", "fill"], ["accent", "paper"], ["accent", "surface"], ["on-accent", "accent"], ["on-accent", "accent-strong"], ["good", "good-tint"], ["paper", "ink"]];
const CONTROL_PAIRS = [["control-edge", "surface"], ["control-edge", "paper"], ["control-edge", "rail"], ["accent", "paper"], ["accent", "rail"], ["accent", "fill"]];

describe("the look", () => {
  const light = propertiesOf(":root");
  const dark = propertiesOf(':root[data-theme="dark"]');

  it("meets 4.5 to 1 for text and 3 to 1 for control edges and the focus ring, in light and in dark", () => {
    for (const [name, look] of [["light", light], ["dark", dark]]) {
      for (const [text, ground] of TEXT_PAIRS) assert.ok(contrast(look[text], look[ground]) >= 4.5, `${name} ${text} on ${ground}: ${contrast(look[text], look[ground]).toFixed(2)}`);
      for (const [edge, ground] of CONTROL_PAIRS) assert.ok(contrast(look[edge], look[ground]) >= 3, `${name} ${edge} on ${ground}: ${contrast(look[edge], look[ground]).toFixed(2)}`);
    }
  });

  it("is the agreed light palette, and the system's dark is the same as the chosen dark", () => {
    assert.deepEqual([light.paper, light.rail, light["rail-active"], light.surface, light.ink, light["ink-muted"], light.line, light.fill, light.chip, light.accent, light["accent-strong"], light["accent-tint"], light.good, light["good-tint"]],
      ["#f7f4ed", "#efeae0", "#ddd6c7", "#ffffff", "#1c1a24", "#5d5969", "#e2dccf", "#eee9dd", "#ebe5d8", "#3b3a8f", "#2f2e78", "#ecebf8", "#23683c", "#e3f1e7"]);
    assert.deepEqual(propertiesOf(':root:not([data-theme="light"])'), dark);
  });

  it("is squared and flat: no corner radius and no shadow but zero and none, and a focus ring that is a solid outline", () => {
    const radii = [...STYLES.matchAll(/border-radius:\s*([^;}]+)/g)].map((match) => match[1].trim());
    const shadows = [...STYLES.matchAll(/box-shadow:\s*([^;}]+)/g)].map((match) => match[1].trim());
    assert.deepEqual([...new Set(radii)], ["0"]);
    assert.deepEqual([...new Set(shadows)], ["none"]);
    assert.match(STYLES, /:focus-visible \{ outline: 2px solid var\(--accent\)/);
  });

  it("is one face for everything, titles included, with no other font shipped, and no stripe on a rail item or a row", () => {
    // Code keeps its fixed-width face; every word a person reads is in the one sans face.
    assert.deepEqual([...new Set([...STYLES.matchAll(/font-family:\s*([^;}]+)/g)].map((match) => match[1].trim()))], ['"Karla"', "var(--sans)", "var(--mono)"]);
    assert.equal(/serif\)|Newsreader|--serif/.test(STYLES.replace(/sans-serif/g, "")), false);
    assert.deepEqual(readdirSync(new URL("../web/fonts/", import.meta.url)).sort(), ["Karla-OFL.txt", "Karla-latin-wght.woff2"]);
    assert.equal(/border-(left|top)-width|border-left:\s*[2-9]px/.test(STYLES), false);
    assert.match(STYLES, /\.rail-item\[aria-current\] \{ background: var\(--rail-active\); font-weight: 700; \}/);
  });
});
