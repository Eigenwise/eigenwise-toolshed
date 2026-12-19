// A feature's plan read in order, and its work breakdown, drawn from a disposable sample project and read back as a
// person would: what matters first, the rest folded under headings that open in place, nothing drawn for a section the
// plan does not have, long text and wide code that keep the page from scrolling sideways, and each task with what it
// is for, where it stands, what it waits on and its proof, the log one press deeper. Then the same in the inline view.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { textOf, toHtml, h } from "../web/dom.js";
import { findPlan } from "../web/model.js";
import { sectionNames } from "../web/places.js";
import { planReading, pathStopOf, piecesOf, subsectionsOf } from "../web/plan-reading.js";
import { NO_PROOF, checkResult, latestProof, scopeOf } from "../web/proof.js";
import { boardScreen } from "../web/views/board.js";
import { aboutView } from "../web/views/plan.js";
import { elementsUnder, textUnder } from "./fixtures/fake-document.mjs";
import { openInlineView, until } from "./fixtures/inline-view.mjs";
import { LONG_TITLE, WIDE_LINE, longPlanProject } from "./fixtures/long-plan.mjs";
import { startMcpServer } from "./fixtures/mcp-client.mjs";
import { readProject } from "./lib/project-reading.mjs";
import { buildWorkspace } from "./lib/view-model.mjs";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const NO_GIT = { listWorktrees: () => "", configDirectory: "no-config-here", git: () => () => undefined };
const STYLES = readFileSync(new URL("../web/styles.css", import.meta.url), "utf8");
const actions = { pick() {}, write() {}, writeNote() {}, sayYes() {}, send() {}, withdraw() {}, rebase() {}, back() {}, goTo() {}, selectProject() {}, expandLane() {}, copy() {} };
const FIRST_HEADINGS = ["What it ends in", "Still open", "Settled", "How it will be checked"];
const FOLDED = ["rationale", "alternatives", "steps", "evidence", "left-out", "decisions", "whose"];

/** @param {unknown} tree */
const html = (tree) => [tree].flat(Infinity).filter(Boolean).map(toHtml).join("");
/** The text a person reads before opening anything: everything but what sits inside a closed fold. @param {string} markup */
const unfoldedText = (markup) => markup.replace(/<details[^>]*>([\s\S]*?)<\/details>/g, (_whole, inner) => inner.split("</summary>")[0]).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** The class of each fold a plan's page draws. @param {string} markup */
const foldsOf = (markup) => [...markup.matchAll(/<details class="plan-fold is-([a-z-]+)"( open)?/g)].map((match) => ({ key: match[1], isOpen: Boolean(match[2]) }));
/** The words of each card in a lane. @param {string} markup @param {string} lane */
const laneOf = (markup, lane) => markup.split(`data-lane="${lane}"`)[1]?.split('<section class="lane"')[0] ?? "";

let sample;
let workspace;
let quince;

before(() => {
  sample = longPlanProject();
  workspace = buildWorkspace([readProject(sample.folder, NO_GIT)], NOW);
  [quince] = workspace.projects;
});

after(() => sample.remove());

const reading = (id, extra = {}) => aboutView(quince, findPlan(quince, id), { ...actions, ...extra });
const breakdown = () => boardScreen(workspace, quince, { now: workspace.generatedAt, parentId: "QY-S1", expanded: {} }, actions);

describe("a plan read in order", () => {
  it("shows what it ends in, what is still open, what is settled and how it is checked first, in that order", () => {
    const drawn = html(reading("QY-S1"));
    const shown = unfoldedText(drawn);
    for (const words of [...FIRST_HEADINGS, "Every crate that leaves the yard carries its weight", "Paper", "which label size?", "Kilograms with one decimal", "weigh three sample crates at the gate"]) assert.ok(shown.includes(words), words);
    const places = FIRST_HEADINGS.map((words) => shown.indexOf(words));
    assert.deepEqual([...places].sort((left, right) => left - right), places, "in that order");
    assert.ok(drawn.indexOf("How it will be checked") < drawn.indexOf('<details class="plan-fold'), "before anything folded");
  });

  it("folds every other section under its own heading, closed, opened in place", () => {
    const drawn = html(reading("QY-S1"));
    assert.deepEqual(foldsOf(drawn), FOLDED.map((key) => ({ key, isOpen: false })));
    for (const words of ["Rationale and approach", "Alternatives considered", "Steps", "Code and evidence", "Left out", "Every decision", "Whose it is"]) assert.ok(unfoldedText(drawn).includes(words), words);
    for (const words of ["Part 1.", "Weigh in the packing shed", "Weighing what comes back", "Decided by a person", "src/label.js"]) assert.equal(unfoldedText(drawn).includes(words), false, words);
    const names = sectionNames([...drawn.matchAll(/<details class="([^"]+)"/g)].map((match) => match[1]));
    assert.equal(new Set(names).size, names.length, "each fold has a name of its own, so the page opens the same ones again");
  });

  it("keeps the rationale, alternatives, steps, code with file and line, what is left out and who made each decision", () => {
    const shown = textOf(reading("QY-S1"));
    for (const words of ["Weakest assumption", "Engineering choices", "Weigh at the gate and print there", "Read the gate scale", "src/scale.js:20", "src/label.js, from line 8", "Weighing what comes back from the shops by hand", "Decided by a person", "Taken by default"]) assert.ok(shown.includes(words), words);
    assert.ok(unfoldedText(html(reading("QY-S1"))).includes("2 more decisions under Every decision"), "the settled list stays short and points to the rest");
  });

  it("draws no heading for a section the plan does not have", () => {
    const drawn = html(reading("QY-S2"));
    for (const words of [...FIRST_HEADINGS, "Alternatives considered", "Steps", "Code and evidence", "Left out", "Every decision"]) assert.equal(drawn.includes(`>${words}<`), false, words);
    assert.deepEqual(foldsOf(drawn).map((fold) => fold.key), ["rationale", "whose"]);
  });

  it("keeps a code line 200 wide whole, in its own box that scrolls, and lets long text and a 150-character title wrap", () => {
    assert.equal(LONG_TITLE.length, 150);
    assert.equal(WIDE_LINE.length, 200);
    const drawn = html(reading("QY-S1"));
    const boxes = [...drawn.matchAll(/<pre class="code">([^<]*)<\/pre>/g)].map((match) => match[1].replaceAll("&quot;", '"'));
    assert.ok(boxes.length >= 2 && boxes.every((box) => box === WIDE_LINE), "the excerpt and the analysis' code keep their line");
    assert.ok(textOf(reading("QY-S1")).includes(LONG_TITLE));
    const words = textOf(reading("QY-S1")).split(/\s+/).length;
    assert.ok(words > 3000, `${words} words`);
    const rule = (selector) => STYLES.split(`${selector} {`)[1]?.split("}")[0] ?? "";
    assert.match(rule(".plan-reading pre.code"), /overflow-x: auto;[\s\S]*white-space: pre;|white-space: pre;[\s\S]*overflow-x: auto;/);
    assert.match(rule(".plan-reading pre.code"), /max-width: 100%/);
    assert.match(rule(".plan-reading"), /grid-template-columns: minmax\(0, 1fr\)/);
    assert.match(STYLES, /\.plan-reading \.paragraphs p, [^{]*\{ overflow-wrap: anywhere; \}/);
  });

  it("leaves a place beside each section's heading for a control, and draws none when none is given", () => {
    const asked = [];
    const sectionControl = (plan, key) => {
      asked.push(key);
      return h("button", { type: "button", class: "discuss" }, `Discuss ${key}`);
    };
    const drawn = html(reading("QY-S1", { sectionControl }));
    assert.deepEqual(asked, ["outcome", "open", "settled", "proof", "whole", ...FOLDED]);
    assert.match(drawn, /<div class="plan-section-head"><h2 class="plan-section-title" id="plan-outcome">What it ends in<\/h2><div class="plan-section-control"><button type="button" class="discuss">Discuss outcome<\/button><\/div><\/div>/);
    assert.equal(html(reading("QY-S1")).includes("plan-section-control"), false);
  });

  it("reads each part from the plan's own headings and labels, never reworded", () => {
    assert.deepEqual(subsectionsOf("Lead.\n### Options\nA. One.\n### Proof\nRun it."), [{ heading: undefined, text: "Lead." }, { heading: "Options", text: "A. One." }, { heading: "Proof", text: "Run it." }]);
    assert.deepEqual(piecesOf("Before.\n```\n  kept   as is\n```\nAfter."), [{ kind: "prose", text: "Before." }, { kind: "code", lines: "  kept   as is" }, { kind: "prose", text: "After." }]);
    assert.deepEqual(pathStopOf("Gate scale (src/scale.js:20) reads the weight"), { text: "Gate scale", place: "src/scale.js:20", after: "reads the weight" });
    const plan = { inShort: "Goal: one press. Done you can check: the sample order goes through.", analysis: "", decided: [], questions: [], tickets: [] };
    assert.deepEqual(planReading(plan).proof, [{ text: "the sample order goes through." }], "the example of done in the short version, when nothing else names a proof");
    assert.deepEqual(planReading({ ...plan, inShort: "Goal: one press." }).proof, []);
  });
});

describe("the work breakdown of one feature", () => {
  it("shows each task with what it is for, its state, what it waits on by name and its proof, the log one step deeper", () => {
    const drawn = html(breakdown());
    const done = laneOf(drawn, "done");
    for (const words of ["Read the gate scale", "The gate keeps each crate", "Latest check:</span> passed, exit 0", '<code class="inline-code">node --test scale.test.mjs</code>', "Latest review:</span> passed", "From its log", "on the branch feature/gate-scale"]) assert.ok(done.includes(words), words);
    const doing = laneOf(drawn, "doing");
    for (const words of ["Being built", "Latest check:</span> failed, exit 1", "Has it: branch feature/crate-labels"]) assert.ok(doing.includes(words), words);
    const waiting = laneOf(drawn, "waiting");
    for (const words of ["Waiting on another task", "waits on", ">Print one label per crate</a>", ">Keep a copy of each label</a>"]) assert.ok(waiting.includes(words), words);
    assert.ok(laneOf(drawn, "ready").includes(NO_PROOF), "a task with no check says none was recorded");
  });

  it("names a proof's source and scope, and shows no log before the proof", () => {
    const drawn = html(breakdown());
    const shown = unfoldedText(drawn);
    assert.ok(shown.includes("From its log"));
    assert.equal(shown.includes("started worker"), false, "the log is folded");
    const card = laneOf(drawn, "done");
    assert.ok(card.indexOf("card-proof") < card.indexOf('<details class="card-log">'), "proof first, the log after it");
    assert.match(card, /<summary>Its log, 5 lines<\/summary>/);
  });

  it("takes a check's result only from its words, and the scope from the task's branch", () => {
    assert.equal(checkResult("`npm test`, exit code 0"), "passed, exit 0");
    assert.equal(checkResult("`npm test`, exit 2"), "failed, exit 2");
    assert.equal(checkResult("ran the sample by hand"), "result as recorded");
    assert.equal(scopeOf({ branch: "feature/x" }), "on the branch feature/x");
    assert.equal(scopeOf({}), "on this task, with no branch on file");
    assert.deepEqual(latestProof({ evidence: [] }), []);
    const proofs = latestProof({ evidence: [{ at: "2026-12-02T00:00Z", kind: "review-found-problems", text: "a label is cut" }, { at: "2026-12-01T00:00Z", kind: "check", text: "exit 0" }] });
    assert.deepEqual(proofs.map((proof) => [proof.label, proof.result]), [["Latest check", "passed, exit 0"], ["Latest review", "found something to fix"]]);
  });
});

describe("the plan and the work breakdown in the inline view", () => {
  let server;

  before(async () => {
    server = await startMcpServer([sample.folder], { ui: true, readOnly: true });
  });

  after(async () => {
    await server.stop();
  });

  const foldClasses = (view) => elementsUnder(view.frame.app).filter((element) => element.tagName === "DETAILS" && (element.getAttribute("class") ?? "").startsWith("plan-fold")).map((element) => element.getAttribute("class"));

  it("reads the plan the same: what matters first, the same folds, closed", async () => {
    const view = await openInlineView(server, { hash: "#/p1/about/QY-S1" });
    await until(() => view.text().includes("How it will be checked"), "the plan's reading");
    const headings = elementsUnder(view.frame.app).filter((element) => element.tagName === "H2" && element.getAttribute("class") === "plan-section-title").map(textUnder);
    assert.deepEqual(headings, [...FIRST_HEADINGS, "Rationale and approach", "Alternatives considered", "Steps", "Code and evidence", "Left out", "Every decision", "Whose it is"]);
    assert.deepEqual(foldClasses(view), FOLDED.map((key) => `plan-fold is-${key}`));
    assert.ok(view.text().includes(WIDE_LINE));
  });

  it("reads the work breakdown the same: proof per task, none recorded said so, the log folded", async () => {
    const view = await openInlineView(server, { hash: "#/p1/board/QY-S1" });
    await until(() => view.text().includes("Latest check"), "the work breakdown");
    for (const words of ["Latest check: passed, exit 0", "Latest check: failed, exit 1", "Latest review: passed", NO_PROOF, "on the branch feature/gate-scale"]) assert.ok(view.text().includes(words), words);
    assert.ok(elementsUnder(view.frame.app).some((element) => element.tagName === "DETAILS" && element.getAttribute("class") === "card-log"));
  });
});
