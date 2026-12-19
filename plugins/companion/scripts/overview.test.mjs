// The overview says only where you are needed: each project a panel with one row per open feature, each with one
// signal, a waiting row opening the question itself, a heading that counts the features waiting for you, and the same count in the inline view and the text summary. What
// does not count: an automatic retry, an agent's own review, work blocked by another task, a proposed task. A run
// that stopped with nothing asked reads stopped; a board that could not be read reads unavailable; an empty one says
// so; Quartermaster's proposals sit apart. Disposable sample projects and boards built in memory only.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { projectAttention, unreadFilesWords, workspaceAttention } from "../web/attention.js";
import { boardColumns } from "../web/board.js";
import { findTicket } from "../web/model.js";
import { countsInWords } from "../web/parents.js";
import { ticketDetail } from "../web/views/ticket-detail.js";
import { textOf, toHtml } from "../web/dom.js";
import { workspaceOverview } from "../web/views/workspace-overview.js";
import { elementsUnder, textUnder } from "./fixtures/fake-document.mjs";
import { ORCHARD, readingOptionsFor } from "./fixtures/fixture-boards.mjs";
import { openInlineView, until } from "./fixtures/inline-view.mjs";
import { lookAlikeProjects } from "./fixtures/look-alike-projects.mjs";
import { startMcpServer } from "./fixtures/mcp-client.mjs";
import { readProject } from "./lib/project-reading.mjs";
import { isStopped } from "./lib/stopped-work.mjs";
import { workspaceText } from "./lib/text-route.mjs";
import { buildWorkspace, projectOf } from "./lib/view-model.mjs";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const NO_GIT = { listWorktrees: () => "", configDirectory: "no-config-here", git: () => () => undefined };
const STYLES = readFileSync(new URL("../web/styles.css", import.meta.url), "utf8");

const ticket = (id, story, status, log = [], more = {}) => ({ id, title: `Task ${id}`, status, kind: "build", mode: "afk", category: "implement", story, blockedBy: [], log, forYou: "", doneWhen: "x", what: "", ...more });
const story = (id, title, questions = []) => ({ id, title, inShort: `Goal: ${title.toLowerCase()}.`, analysis: "", destination: "", questions, decisions: [], path: [], excerpts: [] });
const ASKED = [{ index: 1, topic: "Storage", question: "where do drafts wait?", recommended: ["On the device"], options: [{ label: "On the server" }] }];

const SPAWNED = "2026-12-12T09:00Z agent a1 implement spawned";
const STARTED = "2026-12-12T08:59Z started worker sonnet/medium";
const ERRORED = "2026-12-12T09:10Z returned implement run, on an error after 10m, agent a1";
const RESPAWNED = "2026-12-12T09:11Z agent a2 implement spawned";
const INTERRUPTED = "2026-12-12T09:20Z returned implement run, interrupted after 20m, agent a1";
const FOUND = "2026-12-12T10:00Z note review fail: one case is wrong";

/** A board with one feature for each case the count must get right, read through the view model as the server does. */
function casesProject(name = "cases", proposals = []) {
  const stories = [
    story("S-1", "Retried upload"), story("S-2", "Under an agent's review"), story("S-3", "Blocked by another task"),
    story("S-4", "Only a suggestion"), story("S-5", "Stopped mid-run"), story("S-6", "Asks a question", ASKED), story("S-7", "A task asks you"),
  ];
  const tickets = [
    ticket("T-1", "S-1", "doing", [STARTED, SPAWNED, ERRORED, RESPAWNED]),
    ticket("T-2", "S-1", "review", [STARTED, "2026-12-12T09:30Z finished review branch b commits 1", FOUND]),
    ticket("T-3", "S-2", "review", [STARTED, "2026-12-12T09:30Z finished review branch b commits 1"]),
    ticket("T-4", "S-3", "doing", [STARTED, SPAWNED]),
    ticket("T-5", "S-3", "ready", [], { blockedBy: ["T-4"] }),
    ticket("T-6", "S-4", "inbox"),
    ticket("T-7", "S-5", "doing", [STARTED, SPAWNED, INTERRUPTED]),
    ticket("T-8", "S-6", "needs-you", [], { forYou: "Question: keep the old one?" }),
    ticket("T-9", "S-7", "needs-you", [], { forYou: "Question: which colour?" }),
    ticket("T-10", "S-7", "doing", [STARTED, SPAWNED, INTERRUPTED]),
  ];
  const quartermaster = proposals.length === 0 ? {} : { quartermaster: { proposals, byStatus: {} } };
  return projectOf({ name, mainCheckout: `/${name}`, plugins: {}, worktrees: [], board: { found: true, config: { settings: {} }, tickets, stories }, ...quartermaster }, 0);
}

const signals = (attention) => Object.fromEntries(attention.features.map((feature) => [feature.id, feature.signal]));

describe("what counts as waiting for you", () => {
  const attention = projectAttention(casesProject());

  it("counts each feature with a decision or a review of yours pending once, however much waits in it", () => {
    assert.equal(attention.waiting, 2);
    assert.equal(signals(attention)["S-6"], "waits", "an open question and a task asking, one feature");
    assert.equal(signals(attention)["S-7"], "waits", "a task that asks wins over a stopped one beside it");
  });

  it("marks no feature for an automatic retry, an agent's own review, a blocked task or a suggestion", () => {
    assert.deepEqual([signals(attention)["S-1"], signals(attention)["S-2"], signals(attention)["S-3"], signals(attention)["S-4"]], ["quiet", "quiet", "quiet", "quiet"]);
  });

  it("reads a feature whose run stopped with nothing asked as stopped, and does not count it", () => {
    assert.equal(signals(attention)["S-5"], "stopped");
    const drawn = textOf(workspaceOverview({ version: 1, generatedAt: "", projects: [casesProject()] }));
    assert.ok(drawn.includes("Stopped mid-runStopped"), drawn);
    assert.ok(drawn.includes("2 features wait for you"), drawn);
  });

  it("says a stopped task is stopped wherever its state shows, never being built, and asks nothing for it", () => {
    const project = casesProject();
    const lane = boardColumns(project, "S-5").find((column) => column.tickets.some((each) => each.id === "T-7"));
    assert.equal(lane?.key, "stopped");
    assert.equal(countsInWords(boardColumns(project, "S-5")), "1 stopped");
    const page = textOf(ticketDetail(project, findTicket(project, "T-7"), "2026-12-12T12:00:00Z", { back() {} }));
    assert.ok(page.includes("Stopped: its last run ended without finishing"), page);
    assert.equal(/Being built|Needs you/.test(page), false, page);
    const text = workspaceText({ version: 1, generatedAt: "", projects: [project] });
    assert.ok(text.includes("Stopped, nothing asked (2):"), text);
    assert.equal(/Running \(\d+\):\n(  .*\n)*  Task T-7/.test(text), false, text);
  });

  it("reads a run stopped only from the log: interrupted, on an error or a refusal, with nothing started since", () => {
    assert.equal(isStopped({ status: "doing", log: [SPAWNED, INTERRUPTED] }), true);
    assert.equal(isStopped({ status: "doing", log: [SPAWNED, "2026-12-12T09:10Z returned implement run, on a refusal after 1m, agent a1"] }), true);
    assert.equal(isStopped({ status: "doing", log: [SPAWNED, ERRORED, RESPAWNED] }), false, "a retry runs again");
    assert.equal(isStopped({ status: "doing", log: [SPAWNED, INTERRUPTED, "2026-12-12T09:30Z agent a1 implement resumed"] }), false, "resumed");
    assert.equal(isStopped({ status: "doing", log: [SPAWNED, "2026-12-12T09:10Z returned implement run after 10m, agent a1"] }), false, "back with an answer, not stopped");
    assert.equal(isStopped({ status: "doing", log: [STARTED] }), false, "nothing on file says it stopped");
    assert.equal(isStopped({ status: "review", log: [SPAWNED, INTERRUPTED] }), false);
  });

  it("keeps Quartermaster's proposals apart: one line in their project, never in the count", () => {
    const proposals = [{ id: "P-1", kind: "script", target: "Task T-1", status: "offered", created: "2026-12-11" }, { id: "P-2", kind: "fix", target: "the build", status: "applied", created: "2026-12-11" }];
    const project = casesProject("cases", proposals);
    assert.equal(projectAttention(project).waiting, 2);
    assert.equal(projectAttention(project).observations, 2);
    const drawn = toHtml(workspaceOverview({ version: 1, generatedAt: "", projects: [project] }));
    assert.equal((drawn.match(/Quartermaster: 2 proposals for this project/g) ?? []).length, 1, drawn);
    assert.match(drawn, /<h1[^>]*>2 features wait for you<\/h1>/);
  });
});

describe("boards with nothing to list", () => {
  let scratch;
  let projects;

  before(() => {
    scratch = mkdtempSync(join(tmpdir(), "companion-overview-"));
    const board = (name) => {
      mkdirSync(join(scratch, name, ".sidequest"), { recursive: true });
      writeFileSync(join(scratch, name, ".sidequest", "board.json"), `${JSON.stringify({ version: 1, prefix: "EB" })}\n`);
      return join(scratch, name);
    };
    const empty = board("empty-board");
    const unlisted = board("unlisted-board");
    writeFileSync(join(unlisted, ".sidequest", "tickets"), "a file where the tickets folder should be\n");
    const unread = board("unread-ticket");
    mkdirSync(join(unread, ".sidequest", "tickets", "UT-1.md"), { recursive: true });
    projects = buildWorkspace([empty, unlisted, unread].map((folder) => readProject(folder, NO_GIT)), NOW).projects;
  });

  after(() => rmSync(scratch, { recursive: true, force: true }));

  it("reads a board that could not be read as unavailable, never as quiet, and an empty one as having nothing on it", () => {
    const [empty, unlisted, unread] = projects.map(projectAttention);
    assert.deepEqual([empty.board, unlisted.board, unread.board], ["empty", "unavailable", "unavailable"]);
    const drawn = textOf(workspaceOverview({ version: 1, generatedAt: "", projects }));
    assert.ok(drawn.includes("empty-boardNothing open on its board."), drawn);
    assert.ok(drawn.includes("unlisted-boardUnavailable: the tickets folder could not be listed."), drawn);
    assert.ok(drawn.includes("unread-ticketUnavailable: tickets/UT-1.md could not be read."), drawn);
    assert.ok(drawn.includes("2 boards could not be read, so nothing in them is counted."), drawn);
  });

  it("says the same in the text summary", () => {
    const text = workspaceText({ version: 1, generatedAt: "", projects });
    assert.ok(text.startsWith("Nothing waits for you. 2 boards could not be read, so nothing in them is counted.\n"), text);
    assert.ok(text.includes("unlisted-board (p2)\nUnavailable: the tickets folder could not be listed."), text);
    assert.ok(text.includes("empty-board (p1)\nNo feature waits for you"), text);
  });
});

describe("the overview of three projects", () => {
  let sample;
  let workspace;

  before(() => {
    sample = lookAlikeProjects();
    workspace = buildWorkspace([sample.harbor, sample.lantern, sample.meadow].map((folder) => readProject(folder, NO_GIT)), NOW);
  });

  after(() => sample.remove());

  /** The rows of the drawn overview, by project, each as its text, its classes and every link inside it. */
  function rowsByProject() {
    const drawn = workspaceOverview(workspace);
    const sectionsIn = (tree) => (typeof tree === "string" ? [] : tree.tag === "section" ? [tree] : tree.children.flatMap(sectionsIn));
    const groups = sectionsIn(drawn);
    const linksIn = (tree) => (typeof tree === "string" ? [] : [...(tree.tag === "a" ? [String(tree.attributes.href)] : []), ...tree.children.flatMap(linksIn)]);
    const rowsIn = (tree) => (typeof tree === "string" ? [] : tree.tag === "li" ? [tree] : tree.children.flatMap(rowsIn));
    return Object.fromEntries(groups.map((group) => [textOf(group.children[0]), rowsIn(group).map((row) => ({ text: textOf(row), signal: String(row.attributes.class), links: linksIn(row) }))]));
  }

  it("draws each project as a panel with its drawing and name, one row per open feature, and on a row only the name and its signal", () => {
    const rows = rowsByProject();
    assert.deepEqual(Object.keys(rows), ["harbor-desk", "lantern-notes", "meadow-site"]);
    assert.deepEqual(rows["harbor-desk"].map((row) => row.text), [
      "Offline drafts: the web appWaiting for you", "Offline drafts: the browser extensionNo action needed", "Offline drafts: the phone appWaiting for you", "Tasks with no featureNo action needed",
    ], "in the order the project's own page lists them");
    assert.deepEqual(rows["lantern-notes"].map((row) => row.text), ["Tasks with no featureNo action needed"]);
    assert.deepEqual(rows["meadow-site"].map((row) => row.text), ["Contact formWaiting for you"]);
    const drawn = toHtml(workspaceOverview(workspace));
    assert.match(drawn, /<section class="project-group is-wide"[^>]*><h2 class="project-group-name"[^>]*><a href="#\/p1\/parents"><span class="icon-tile"><svg class="icon"[^>]*aria-hidden="true"/, "a panel with more than two rows spans the width");
    assert.match(drawn, /<section class="project-group"[^>]*aria-labelledby="project-group-p2"/);
  });

  it("puts no question, task count, agent state or shortcut on a row; a waiting row opens the question itself, any other the work breakdown", () => {
    for (const row of Object.values(rowsByProject()).flat()) {
      assert.doesNotMatch(row.text, /\?|\d|being built|review|ready|Answer|question/i, row.text);
      assert.equal(row.links.length, 1, row.text);
    }
    const linkOf = (project, index) => rowsByProject()[project][index].links[0];
    assert.deepEqual([linkOf("harbor-desk", 0), linkOf("harbor-desk", 1), linkOf("harbor-desk", 2), linkOf("meadow-site", 0)], ["#/p1/plan/HD-S1", "#/p1/board/HD-S3", "#/p1/plan/HD-S2", "#/p3/ticket/MS-1"]);
  });

  it("counts in the heading exactly the rows marked as waiting, and the text summary and the inline view give the same count", async () => {
    const drawn = toHtml(workspaceOverview(workspace));
    const marked = (drawn.match(/class="feature-row is-waits"/g) ?? []).length;
    assert.equal(marked, 3);
    assert.match(drawn, /<h1[^>]*>3 features wait for you<\/h1>/);
    assert.equal(workspaceAttention(workspace).waiting, marked);
    assert.ok(workspaceText(workspace).startsWith("3 features wait for you.\n\nharbor-desk (p1)\nWaiting for you: Offline drafts: the web app (HD-S1), Offline drafts: the phone app (HD-S2)\n"), workspaceText(workspace));
    const server = await startMcpServer([sample.harbor, sample.lantern, sample.meadow], { ui: true });
    try {
      const view = await openInlineView(server, { hash: "#/overview" });
      await until(() => view.heading() === "3 features wait for you", "the inline overview's heading");
      const counts = elementsUnder(view.frame.app).filter((element) => element.getAttribute("class") === "rail-count").map(textUnder);
      assert.deepEqual(counts, ["features waiting on you: 3", "features waiting on you: 2", "features waiting on you: 1"], "the rail counts the same features: all at Overview, then each project's");
    } finally {
      await server.stop();
    }
  });

  it("cuts a long feature name at a word, and lets it wrap without pushing the signal off a narrow screen", () => {
    const long = "A feature named at such length that it cannot sit on one line of a narrow phone screen";
    const project = { ...workspace.projects[2], plans: workspace.projects[2].plans.map((plan) => ({ ...plan, title: long, name: long })) };
    const row = toHtml(workspaceOverview({ ...workspace, projects: [project] }));
    assert.match(row, /<span class="feature-name">A feature named at such length that it cannot sit on one line of a narrow phone…<\/span>/, "cut at a word, as every name is");
    const rule = (selector) => STYLES.slice(STYLES.indexOf(`${selector} {`), STYLES.indexOf("}", STYLES.indexOf(`${selector} {`)));
    assert.match(rule(".feature-name"), /min-width: 0;.*overflow-wrap: anywhere;/);
    assert.match(rule(".feature-link"), /flex-wrap: wrap;/);
  });
});

describe("a board file cut off inside its own header", () => {
  it("is named in its project and in the text summary, and the rest of the board is still read", () => {
    const read = readProject(ORCHARD, readingOptionsFor(ORCHARD));
    assert.deepEqual(read.board.damagedFiles, ["tickets/OR-11.md"]);
    const project = projectOf(read, 0);
    assert.equal(project.boardFound, true);
    assert.deepEqual(project.boardUnreadFiles, ["tickets/OR-11.md"]);
    assert.equal(unreadFilesWords(project), "1 file on this board could not be read, so what it holds is not counted: tickets/OR-11.md.");
    assert.ok(workspaceText(buildWorkspace([read], Date.now())).includes("could not be read, so what it holds is not counted: tickets/OR-11.md."));
    assert.ok(textOf(workspaceOverview(buildWorkspace([read], Date.now()))).includes("1 file on this board could not be read, so what it holds is not counted: tickets/OR-11.md."));
  });
});
