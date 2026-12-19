// The screens, drawn as markup from the view model of three disposable sample projects and read back as a person would:
// a feature's header and its tabs, its board, a project's features, an opened task and a decision.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { UNASSIGNED, boardColumns, defaultParent, offBoard } from "../web/board.js";
import { textOf, toHtml } from "../web/dom.js";
import { blankDraft, draftKey, refusalOfMovedSend, sendBodyOf, withPick } from "../web/drafts.js";
import { findPlan, findTicket, projectKeyOf } from "../web/model.js";
import { countsInWords, parentName, parentSummaries, splitTitle, ticketName } from "../web/parents.js";
import { readLastProject, readPlace, rememberLastProject, rememberPlace } from "../web/places.js";
import { boardScreen } from "../web/views/board.js";
import { featureHead, featureTabs } from "../web/views/feature.js";
import { projectOverview } from "../web/views/overview.js";
import { parseRoute, routeHref } from "../web/views/parts.js";
import { aboutView, planView } from "../web/views/plan.js";
import { ticketDetail } from "../web/views/ticket-detail.js";
import { memoryStorage } from "./fixtures/fake-document.mjs";
import { lookAlikeProjects } from "./fixtures/look-alike-projects.mjs";
import { readProject } from "./lib/project-reading.mjs";
import { buildWorkspace } from "./lib/view-model.mjs";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const NO_GIT = { listWorktrees: () => "", configDirectory: "no-config-here", git: () => () => undefined };
const actions = { pick() {}, write() {}, writeNote() {}, sayYes() {}, send() {}, withdraw() {}, rebase() {}, back() {}, goTo() {}, selectProject() {}, expandLane() {}, filterParents() {}, copy() {} };
/** A board's own ids, as the sample gives them: tickets, stories and proposals. */
const INTERNAL_ID = /\b(HD|LN|MS)-S?\d+\b|\bP-\d\b/;

/** @param {unknown} tree */
const html = (tree) => [tree].flat(Infinity).filter(Boolean).map(toHtml).join("");
/** @param {unknown} tree */
const text = (tree) => [tree].flat(Infinity).filter(Boolean).map(textOf).join(" ");
/** The text a person reads before opening anything: everything but what sits inside a closed fold. @param {string} markup */
const unfoldedText = (markup) => markup.replace(/<details[^>]*>([\s\S]*?)<\/details>/g, (_whole, inner) => inner.split("</summary>")[0]).replace(/<[^>]+>/g, " ");
/** The ticket ids a drawing links to. @param {string} markup */
const linkedTickets = (markup) => [...new Set([...markup.matchAll(/href="#\/p\d\/ticket\/([^"]+)"/g)].map((match) => match[1]))].sort();

let sample;
let workspace;
let harbor;
let lantern;
let meadow;

before(() => {
  sample = lookAlikeProjects();
  workspace = buildWorkspace([sample.harbor, sample.lantern, sample.meadow].map((folder) => readProject(folder, NO_GIT)), NOW);
  [harbor, lantern, meadow] = workspace.projects;
});

after(() => sample.remove());

const now = () => workspace.generatedAt;
const board = (project, parentId) => boardScreen(workspace, project, { now: now(), parentId, expanded: {} }, actions);
const overview = (project, filter = "") => projectOverview(workspace, project, { now: now(), filter }, actions);

/** A feature's one header, as the page draws it above each of its screens. */
const head = (project, parentId, current = "breakdown", draftKept = false) => featureHead({ project, parentId, isNameShared: false, tabs: featureTabs(project, parentId), current, draftKept, openTab() {} });

describe("a feature's header", () => {
  it("says the project and the name once, its state and how far its tasks are, then its tabs as links with the open one marked", () => {
    const drawn = html(head(harbor, "HD-S1"));
    const shown = unfoldedText(drawn);
    for (const words of ["harbor-desk", "Offline drafts: the web app", "ACME-12", "Waiting for you", "of 3 tasks done", "Question · 1", "Plan", "Work breakdown · 3"]) assert.ok(shown.includes(words), words);
    assert.equal(shown.split("Offline drafts: the web app").length - 1, 1, "the name once");
    assert.match(drawn, /<a class="feature-tab" href="#\/p1\/board\/HD-S1" aria-current="page">Work breakdown · 3<\/a>/);
    assert.match(drawn, /<a class="feature-tab" href="#\/p1\/plan\/HD-S1">Question · 1<\/a>/);
    assert.match(drawn, /<span class="progress" aria-hidden="true">/);
  });

  it("offers no Question tab where nothing is asked and no Plan tab for tasks with no feature, and draws no steps without tasks", () => {
    assert.deepEqual(featureTabs(harbor, "HD-S3").map((tab) => tab.label), ["Plan", "Work breakdown · 3"]);
    assert.deepEqual(featureTabs(lantern, UNASSIGNED).map((tab) => tab.label), ["Work breakdown · 3"]);
    const empty = { ...harbor, plans: harbor.plans.map((plan) => ({ ...plan, tickets: [] })), tickets: [] };
    assert.equal(html(head(empty, "HD-S3")).includes('class="progress"'), false);
    assert.ok(html(head(harbor, "HD-S2", "question", true)).includes("Unsent draft kept"));
  });

  it("asks from a task's own page when a task holds the feature's question", () => {
    assert.deepEqual(featureTabs(meadow, "MS-S1").map((tab) => [tab.label, tab.href]).slice(0, 1), [["Question · 1", routeHref(meadow.id, "ticket", "MS-1")]]);
    const page = text(ticketDetail(meadow, findTicket(meadow, "MS-1"), now(), actions));
    assert.ok(page.includes("Asked of you Keep a half-written message for a day or a week?") || page.includes("Asked of youKeep a half-written message for a day or a week?"), page);
    assert.ok(page.includes("This page cannot send an answer to a task's question. Answer it in your own words in the session that has this task, naming it by its id, MS-1."), page);
  });
});

describe("a feature's board", () => {
  it("shows its agent tasks under its header, with no board id before anything opens and no line repeating where it is", () => {
    const drawn = html(board(harbor, "HD-S3"));
    const shown = unfoldedText(drawn);
    assert.ok(shown.includes("Agent tasks"));
    assert.equal(INTERNAL_ID.test(shown), false, shown);
    assert.equal(/where-line|Feature \/ Ticket/.test(drawn), false);
  });

  it("counts and draws only that feature's tasks, never a look-alike's of the same title", () => {
    assert.deepEqual(linkedTickets(html(board(harbor, "HD-S1"))), ["HD-1", "HD-2", "HD-3"].sort());
    assert.deepEqual(linkedTickets(html(board(harbor, "HD-S2"))), ["HD-4", "HD-5", "HD-6"].sort());
    assert.equal(countsInWords(boardColumns(harbor, "HD-S1")), "1 waiting on another task · 1 being built · 1 built, awaiting one combined review");
  });

  it("sums the tasks whose review waits for the whole feature in one line that opens in place, never as in review", () => {
    const drawn = html(board(harbor, "HD-S3"));
    assert.ok(drawn.includes("2 built, awaiting one combined review"));
    assert.match(drawn, /<details class="combined">/);
    assert.equal(/in review|being reviewed<\/span> <span class="count">[1-9]/i.test(drawn), false);
  });

  it("puts a task waiting on the person in Needs you, never in Being built", () => {
    const columns = boardColumns(meadow, "MS-S1");
    assert.deepEqual(columns.find((column) => column.key === "yours")?.tickets.map((ticket) => ticket.id), ["MS-1"]);
    assert.equal(columns.find((column) => column.key === "doing")?.tickets.length, 0);
    assert.ok(text(board(meadow, "MS-S1")).includes("Keep a half-written message for a day or a week?"));
  });

  it("names what a waiting task waits on by its title, and a task being built names no blocker", () => {
    const drawn = html(board(harbor, "HD-S1"));
    const waiting = drawn.split('data-lane="waiting"')[1].split('<section class="lane"')[0];
    assert.ok(waiting.includes(">Save the draft locally</a>"), waiting);
    const building = drawn.split('data-lane="doing"')[1].split('<section class="lane"')[0];
    assert.equal(building.includes("waits on"), false);
  });

  it("draws an empty lane as its name and a count, not an empty column", () => {
    const drawn = html(board(harbor, "HD-S3"));
    assert.match(drawn, /<ul class="empty-lanes"[^>]*>.*Being built <span class="count">0<\/span>/);
    assert.equal(drawn.includes('data-lane="doing"'), false);
  });

  it("says inside a feature only what is true of it: another feature's decision is a quiet count, no name, no action", () => {
    const shown = text(board(harbor, "HD-S3"));
    assert.ok(shown.includes("Nothing in this feature needs you. 2 decisions waiting in other features"), shown);
    assert.equal(shown.includes("Where do drafts wait"), false);
  });

  it("asks this feature's own decision with its substance, under its feature", () => {
    const shown = text(board(harbor, "HD-S2"));
    assert.ok(shown.includes("Where do drafts wait while offline?"));
    assert.ok(html(board(harbor, "HD-S2")).includes(`href="${routeHref(harbor.id, "plan", "HD-S2")}"`));
  });

  it("never draws a Quartermaster proposal inside a feature or counts it there", () => {
    assert.equal(text(board(harbor, "HD-S1")).includes("Save the draft locally for"), false);
    assert.equal(html(board(meadow, "MS-S1")).includes("improvement"), false);
  });

  it("with no feature chosen, lands on the one being built", () => {
    assert.equal(defaultParent(harbor), "HD-S1");
    assert.equal(defaultParent(lantern), UNASSIGNED);
  });
});

describe("a project's features", () => {
  it("lists each feature on one line by its name, with its tasks counted in words and a mark when it needs the person", () => {
    const drawn = text(overview(harbor));
    assert.ok(drawn.includes("Offline drafts: the phone app"));
    assert.ok(drawn.includes("Needs you: 1 question"));
    assert.ok(drawn.includes("2 built, awaiting one combined review"));
    assert.ok(drawn.includes("Tasks with no feature"));
    assert.equal(html(overview(harbor)).includes('role="tab"'), false);
  });

  it("keeps look-alike features apart by their whole titles, and shows a tracker key only where one is on file", () => {
    const names = parentSummaries(harbor).open.map((parent) => [parent.name, parent.reference]);
    assert.deepEqual(names.slice(0, 3).sort(), [
      ["Offline drafts: the browser extension", undefined],
      ["Offline drafts: the phone app", undefined],
      ["Offline drafts: the web app", "ACME-12"],
    ]);
    assert.deepEqual(splitTitle("Contact form"), { name: "Contact form" });
    assert.equal(findPlan(harbor, "HD-S2")?.reference, undefined, "no key is invented");
  });

  it("with only unassigned tasks, keeps them findable on one line", () => {
    assert.deepEqual(parentSummaries(lantern).open.map((parent) => parent.id), [UNASSIGNED]);
    assert.ok(text(overview(lantern)).includes("1 proposed · 1 ready to start · 1 being built"));
  });

  it("narrows a long list by typing, with no row of tabs", () => {
    const many = structuredClone(harbor);
    for (let index = 10; index < 22; index += 1) many.plans.push({ ...structuredClone(findPlan(harbor, "HD-S3")), id: `HD-S${index}`, title: `Feature number ${index}`, name: `Feature number ${index}`, tickets: [] });
    assert.match(html(overview(many)), /type="search"/);
    assert.equal(text(overview(many, "number 21")).includes("Feature number 20"), false);
  });
});

describe("project-wide improvements", () => {
  it("sit in their own group in their project, at summary level until opened", () => {
    const drawn = html(overview(harbor));
    assert.ok(drawn.includes("Project-wide improvements in harbor-desk"));
    assert.ok(text(overview(harbor)).includes("script for Save the draft locally"));
    assert.ok(text(overview(harbor)).includes("proposed · 2026-12-11"));
  });

  it("with the same id in two projects, each shows only under its own project with its own status", () => {
    assert.ok(text(overview(meadow)).includes("applied · 2026-12-11"));
    assert.equal(text(overview(meadow)).includes("proposed · 2026-12-11"), false);
    assert.equal(text(overview(harbor)).includes("applied"), false);
    assert.ok(text(overview(meadow)).includes("Proposal P-1 in meadow-site"));
  });

  it("links a task only when the proposal's own evidence names it, never from a title that looks like one", () => {
    assert.ok(text(overview(meadow)).includes("About the task Save the draft locally"));
    assert.equal(text(overview(harbor)).includes("About the task"), false);
  });
});

describe("an opened task and an opened decision", () => {
  it("a task leads with its own name under its feature's header, and keeps its ids in the details with a copy press", () => {
    const drawn = html(ticketDetail(harbor, findTicket(harbor, "HD-5"), now(), actions));
    const shown = unfoldedText(drawn);
    assert.match(drawn, /<h2 id="task-title" class="task-title" tabindex="-1">Sync the draft when back online<\/h2>/);
    assert.equal(/where-line/.test(drawn), false);
    assert.ok(shown.includes("Waits on"));
    assert.equal(INTERNAL_ID.test(shown), false, shown);
    assert.match(drawn, /<code class="copyable">HD-5<\/code> <button type="button" class="copy" aria-label="Copy HD-5">Copy<\/button>/);
    assert.ok(drawn.includes("<code>ready</code>"), "the raw status is one press away");
  });

  it("a decision shows its question, its choices with what each gets and costs side by side, and the answer beside them", () => {
    const plan = findPlan(harbor, "HD-S2");
    const drawn = html(planView(harbor, plan, {}, actions));
    assert.ok(drawn.includes("Where do drafts wait while offline?"));
    assert.match(drawn, /<th scope="row">Gets<\/th><td><span class="not-stated">Not stated<\/span><\/td><td>drafts sync sooner/);
    assert.match(drawn, /<th scope="row">Costs<\/th><td><span class="not-stated">Not stated<\/span><\/td><td>one more day of work/);
    assert.match(drawn, /<div class="answer-side">/);
    assert.equal((drawn.match(/<details/g) ?? []).length, 1, "only Discuss folds; no stack of sections");
    assert.equal(drawn.includes("Question 1 of 1"), false, "a single question is not counted");
  });

  it("says in what Submit answer sends which feature of which project it is for", () => {
    const plan = findPlan(harbor, "HD-S2");
    const draft = withPick(blankDraft(plan, "send-1"), plan.questions[0], "A", "send-2");
    const preview = text(planView(harbor, plan, { draft }, actions));
    assert.ok(preview.includes("What Submit answer sendsFor Offline drafts: the phone app in harbor-desk:1. A. Keep it as it is"), preview);
  });

  it("the reading of a feature is its own calm view", () => {
    const shown = text(aboutView(harbor, findPlan(harbor, "HD-S1"), actions));
    for (const words of ["In short", "Steps · 3 agent tasks", "Whose it is"]) assert.ok(shown.includes(words), words);
  });
});

describe("read-only and writable", () => {
  /** The words of every press that leads to a decision's form. @param {unknown} tree */
  const leadsToForm = (tree) => [...html(tree).matchAll(/<a [^>]*href="#\/p\d\/plan\/[^"]+"[^>]*>([^<]*)<\/a>/g)].map((match) => match[1]);
  const readOnlyOverview = (project) => projectOverview(workspace, project, { now: now(), filter: "", readOnly: true }, actions);
  const readOnlyBoard = (project, parentId) => boardScreen(workspace, project, { now: now(), parentId, expanded: {}, readOnly: true }, actions);

  it("read-only, no press that leads to a decision promises an answer, on the overview or a feature's board", () => {
    const leads = [...leadsToForm(readOnlyOverview(harbor)), ...leadsToForm(readOnlyBoard(harbor, "HD-S2"))];
    assert.deepEqual(leads, ["View the question", "View the question"]);
    const task = text(readOnlyOverview(meadow));
    assert.ok(task.includes("View the question"), "a task's question too");
    assert.equal(/\bAnswer\b/.test(task), false, task);
    assert.ok(leadsToForm(aboutView(harbor, findPlan(harbor, "HD-S1"), actions, true)).includes("View it"));
  });

  it("writable, the same presses offer answering", () => {
    assert.deepEqual(leadsToForm(overview(harbor)), ["Answer"]);
    assert.deepEqual(leadsToForm(board(harbor, "HD-S2")), ["Answer"]);
    assert.ok(leadsToForm(aboutView(harbor, findPlan(harbor, "HD-S1"), actions)).includes("Answer it"));
  });
});

describe("what is kept, and where", () => {
  it("gives each project a key that stays the same whatever order the folders come in", () => {
    const reversed = buildWorkspace([sample.meadow, sample.harbor, sample.lantern].map((folder) => readProject(folder, NO_GIT)), NOW);
    const keyOf = (all, name) => all.projects.find((project) => project.name === name)?.key;
    for (const name of ["harbor-desk", "lantern-notes", "meadow-site"]) assert.equal(keyOf(reversed, name), keyOf(workspace, name), name);
    assert.deepEqual([reversed.projects[0].id, reversed.projects[0].name], ["p1", "meadow-site"], "the id follows the order; the key does not");
    assert.equal(new Set(workspace.projects.map(projectKeyOf)).size, 3);
    assert.equal(workspace.projects.some((project) => projectKeyOf(project).includes("harbor")), false, "no path in a key");
  });

  it("keeps a draft under its project's key and its plan, never under a look-alike plan or another project", () => {
    const keys = [draftKey(projectKeyOf(harbor), "HD-S1"), draftKey(projectKeyOf(harbor), "HD-S2"), draftKey(projectKeyOf(meadow), "HD-S1")];
    assert.equal(new Set(keys).size, 3);
  });

  it("remembers the feature last chosen per project, and the project last open", () => {
    const storage = memoryStorage();
    rememberPlace(storage, projectKeyOf(harbor), { parentId: "HD-S2" });
    rememberPlace(storage, projectKeyOf(meadow), { parentId: "MS-S1" });
    rememberLastProject(storage, projectKeyOf(meadow));
    assert.deepEqual(readPlace(storage, projectKeyOf(harbor)), { parentId: "HD-S2" });
    assert.equal(readPlace(storage, projectKeyOf(lantern)), undefined);
    assert.equal(readLastProject(storage), projectKeyOf(meadow));
  });

  it("refuses a send when the project or the feature shown above Send is no longer the one open, and sends the key it was shown under", () => {
    const shown = { projectKey: projectKeyOf(harbor), planId: "HD-S1" };
    assert.equal(refusalOfMovedSend(shown, { projectKey: projectKeyOf(harbor), planId: "HD-S1" }), undefined);
    assert.match(refusalOfMovedSend(shown, { projectKey: projectKeyOf(meadow), planId: "HD-S1" }) ?? "", /project changed/);
    assert.match(refusalOfMovedSend(shown, { projectKey: projectKeyOf(harbor), planId: "HD-S2" }) ?? "", /feature on screen changed/);
    const plan = findPlan(harbor, "HD-S1");
    assert.equal(sendBodyOf(harbor.id, blankDraft(plan, "send-1"), projectKeyOf(harbor)).projectKey, projectKeyOf(harbor));
  });
});

describe("names and routes", () => {
  it("cuts a title to its name at a clear colon, and never rewrites it", () => {
    assert.deepEqual(splitTitle("Three levels that are always clear: project, parent, its agent tasks"), { name: "Three levels that are always clear", subtitle: "project, parent, its agent tasks" });
    assert.deepEqual(splitTitle("Layout: what is open"), { name: "Layout: what is open" });
    assert.ok(splitTitle("word ".repeat(40).trim()).name.endsWith("\u2026"));
    assert.equal(ticketName({ id: "HD-99", title: "" }), "HD-99", "an id leads only when there is no title");
    assert.equal(parentName(harbor, UNASSIGNED), "Tasks with no feature");
  });

  it("a route survives being written and read back, whatever the id holds", () => {
    const href = routeHref("p1", "ticket", "HD-1/../x?y#z");
    assert.deepEqual(parseRoute(href), { projectId: "p1", view: "ticket", id: "HD-1/../x?y#z" });
    assert.deepEqual(parseRoute("#/p2"), { projectId: "p2", view: "board", id: undefined });
    assert.deepEqual(parseRoute(routeHref("p2", "board", "HD-S2")), { projectId: "p2", view: "board", id: "HD-S2" });
    assert.deepEqual(parseRoute(routeHref("p2", "parents")), { projectId: "p2", view: "parents", id: undefined });
  });

  it("a title carrying markup is shown as its characters, never as an element", () => {
    const project = structuredClone(harbor);
    findTicket(project, "HD-1").title = '<script>alert("x")</script>';
    const drawn = html(board(project, "HD-S1"));
    assert.ok(drawn.includes("&lt;script&gt;"));
    assert.equal(drawn.includes("<script"), false);
  });
});

describe("tasks filed for a plan that still waits for its yes", () => {
  const projectWith = (state) => ({
    plans: [{ id: "GP-S1", state, tickets: [] }],
    tickets: [{ id: "GP-1", title: "Weigh each harvest", status: "ready", story: "GP-S1", owner: {} }],
    needsYou: [],
    ready: [],
    blocked: [],
  });
  const laneOf = (project) => boardColumns(project, "GP-S1").find((column) => column.tickets.length > 0)?.key;

  it("sit in the proposed lane, never among the tasks set aside or dropped", () => {
    const waiting = projectWith("awaits-yes");
    assert.equal(laneOf(waiting), "proposed");
    assert.deepEqual(offBoard(waiting, "GP-S1"), []);
  });

  it("keep their own lane once the plan has its yes", () => {
    assert.equal(laneOf(projectWith("in-flight")), undefined);
  });
});
