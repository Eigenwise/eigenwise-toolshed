import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { FIXTURES_FOLDER, NO_BOARD, ORCHARD, readingOptionsFor, snapshotOf } from "../fixtures/fixture-boards.mjs";
import { readProject } from "./project-reading.mjs";
import { buildWorkspace } from "./view-model.mjs";

const NOW = Date.parse("2026-12-07T12:00:00Z");
const options = readingOptionsFor(ORCHARD);
const fixturesBefore = snapshotOf(FIXTURES_FOLDER);

let orchardRead;
let workspace;
let orchard;
let empty;

const idsOf = (items) => items.map((item) => item.id);
const planNamed = (id) => orchard.plans.find((plan) => plan.id === id);
const ticketNamed = (id) => orchard.tickets.find((ticket) => ticket.id === id);
const itemNamed = (items, id) => items.find((item) => item.id === id);

before(() => {
  orchardRead = readProject(ORCHARD, options);
  workspace = buildWorkspace([orchardRead, readProject(NO_BOARD, options)], NOW);
  [orchard, empty] = workspace.projects;
});

after(() => {
  assert.deepEqual(snapshotOf(FIXTURES_FOLDER), fixturesBefore, "a sample board file changed during the run");
});

describe("reading a board", () => {
  it("finds the board of the main checkout and reads every ticket named after its own id", () => {
    assert.equal(orchardRead.board.found, true);
    assert.deepEqual(idsOf(orchardRead.board.tickets).sort(), ["OR-1", "OR-2", "OR-3", "OR-4", "OR-5", "OR-6", "OR-7", "OR-8", "OR-9"]);
  });

  it("leaves out a copy under another name, a sync conflict and a file whose frontmatter never closes", () => {
    assert.deepEqual(idsOf(orchard.tickets), ["OR-1", "OR-2", "OR-3", "OR-4", "OR-5", "OR-6", "OR-7", "OR-8", "OR-9"]);
  });
});

describe("the workspace", () => {
  it("is versioned, stamped with the time given and names projects by id, never by path", () => {
    assert.equal(workspace.version, 1);
    assert.equal(workspace.generatedAt, "2026-12-07T12:00:00.000Z");
    assert.deepEqual(idsOf(workspace.projects), ["p1", "p2"]);
    assert.equal(JSON.stringify(workspace).includes(JSON.stringify(FIXTURES_FOLDER).slice(1, -1)), false);
  });

  it("takes the prefix from board.json", () => {
    assert.equal(orchard.prefix, "OR");
  });

  it("puts open questions, a plan waiting for a yes, a waiting ticket and a step whose turn came under needsYou", () => {
    assert.deepEqual(idsOf(orchard.needsYou), ["OR-S1", "OR-S4", "OR-S5", "OR-S6", "OR-1", "OR-7"]);
    assert.equal(itemNamed(orchard.needsYou, "OR-S1").why, "2 open questions");
    assert.equal(itemNamed(orchard.needsYou, "OR-1").why, "Which name goes on the receipt, the shop's or the storefront's?");
  });

  it("lists work being built or reviewed as running, the one that moved last first", () => {
    assert.deepEqual(idsOf(orchard.running), ["OR-5", "OR-3"]);
    assert.equal(itemNamed(orchard.running, "OR-5").why, "being reviewed");
  });

  it("lists only the frontier as ready, never a ticket of a plan still waiting for its yes", () => {
    assert.deepEqual(idsOf(orchard.ready), ["OR-6"]);
  });

  it("says what a blocked ticket waits on and that a missing blocker is not on the board", () => {
    assert.deepEqual(idsOf(orchard.blocked), ["OR-2", "OR-4"]);
    assert.equal(itemNamed(orchard.blocked, "OR-2").why, "waits on OR-99, which is not on the board");
    assert.equal(itemNamed(orchard.blocked, "OR-4").why, "waits on OR-3 (doing)");
    assert.deepEqual(ticketNamed("OR-2").blockedBy, [{ id: "OR-99", status: "not-on-board" }]);
  });

  it("names on a ticket only the blockers still in its way, and none on a ticket with nothing in its way", () => {
    assert.deepEqual(ticketNamed("OR-4").waitsOn, [{ id: "OR-3", status: "doing" }]);
    assert.deepEqual(ticketNamed("OR-2").waitsOn, [{ id: "OR-99", status: "not-on-board" }]);
    assert.equal(ticketNamed("OR-6").waitsOn, undefined);
  });

  it("counts a blocker that passed its review in the same checkout as met: the ticket is ready and names nothing", () => {
    const oneCheckout = structuredClone(orchardRead);
    oneCheckout.board.config.settings = { ...oneCheckout.board.config.settings, worktrees: false };
    const blocker = oneCheckout.board.tickets.find((ticket) => ticket.id === "OR-3");
    blocker.status = "review";
    blocker.log = ["2026-12-06T08:30Z started worker sonnet/medium.", "2026-12-06T09:00Z note review pass"];
    const project = buildWorkspace([oneCheckout], NOW).projects[0];
    assert.equal(idsOf(project.ready).includes("OR-4"), true);
    assert.equal(idsOf(project.blocked).includes("OR-4"), false);
    assert.equal(project.tickets.find((ticket) => ticket.id === "OR-4").waitsOn, undefined);
  });

  it("offers the most blocking thing as the next action, and names the plan being worked on", () => {
    assert.deepEqual(orchard.focus.nextAction, { kind: "answer-plan", id: "OR-S1", label: "Answer 2 open questions: Faster checkout (OR-S1)" });
    assert.equal(orchard.focus.objective, "Receipt emails");
  });

  it("lists recent changes from the log lines, newest first", () => {
    assert.deepEqual(orchard.recent[0], { at: "2026-12-06T09:15:00.000Z", id: "OR-5", text: 'finished done branch feature/receipts-b commits 2 checked "npm test exit 0"' });
  });
});

describe("ownership", () => {
  it("tells two plans with the same title apart by branch and checkout", () => {
    const first = planNamed("OR-S2");
    const second = planNamed("OR-S3");
    assert.equal(first.title, second.title);
    assert.deepEqual(first.owner, { known: true, branch: "feature/receipts-a", worktree: "orchard-receipts-a", basis: "observed", startedBy: "person", lastActivity: "2026-12-06T08:30:00.000Z" });
    assert.deepEqual(second.owner, { known: true, branch: "feature/receipts-b", basis: "inferred", startedBy: "person", lastActivity: "2026-12-06T09:15:00.000Z" });
  });

  it("reads a ticket with no branch as owner not recorded", () => {
    assert.equal(ticketNamed("OR-1").owner.known, false);
    assert.equal(ticketNamed("OR-1").owner.basis, "unknown");
    assert.equal(ticketNamed("OR-1").owner.branch, undefined);
  });

  it("says when the session started the work on its own", () => {
    assert.equal(ticketNamed("OR-6").owner.startedBy, "session");
  });

  it("carries delivery facts on a ticket with a branch, unknown when git cannot say, and none without a branch", () => {
    assert.deepEqual(ticketNamed("OR-5").delivery, { committed: "unknown", merged: "unknown", released: "unknown" });
    assert.equal(ticketNamed("OR-1").delivery, undefined);
  });

  it("reads a plan with no tickets as owner not recorded", () => {
    assert.deepEqual(planNamed("OR-S1").owner, { known: false, startedBy: "unknown", basis: "unknown" });
  });
});

describe("a plan", () => {
  it("carries its questions, what was decided, the path and the excerpts", () => {
    const plan = planNamed("OR-S1");
    assert.equal(plan.state, "questions");
    assert.deepEqual(plan.questions[0], {
      index: 1,
      topic: "Saved card",
      question: "is it used without asking?",
      recommended: ["Yes, with a line saying which card"],
      options: [{ label: "Ask every time", gets: "Nothing paid by surprise", costs: "The second screen stays" }],
    });
    assert.deepEqual(plan.questions[1].recommended, ["Yes, for now", "A later plan covers them"]);
    assert.deepEqual(plan.questions[1].options, [{ label: "a guest form on the one screen" }]);
    assert.deepEqual(plan.decided, [{ question: "Which buyers?", answer: "Returning buyers only.", decidedBy: "default" }]);
    assert.equal(plan.path.length, 2);
    assert.deepEqual(plan.excerpts, [{ file: "web/cart.js", firstLine: 12, lines: 'const next = () => go("address");' }]);
  });

  it("reads each state", () => {
    assert.deepEqual(orchard.plans.map((plan) => plan.state), ["questions", "in-flight", "in-flight", "awaits-yes", "questions", "questions"]);
  });

  it("carries no chain from a picture with Current and Proposed lines, which stay in its analysis as written", () => {
    const plan = planNamed("OR-S5");
    assert.equal(Object.hasOwn(plan, "lanes"), false);
    assert.ok(plan.analysis.includes("### Canvas\n- Current: Till -> Clerk types the amount -> Card reader\n- Proposed: Till -> Payment service -> Card reader"));
  });

  it("keeps its revision while nothing asked changes, and takes a new one when a question does", () => {
    const again = buildWorkspace([readProject(ORCHARD, options)], NOW).projects[0];
    assert.equal(again.plans[0].revision, planNamed("OR-S1").revision);
    const changed = structuredClone(orchardRead);
    changed.board.stories.find((story) => story.id === "OR-S1").questions[0].question = "is it used at all?";
    assert.notEqual(buildWorkspace([changed], NOW).projects[0].plans[0].revision, planNamed("OR-S1").revision);
  });

  it("no longer waits on the person once their answer was sent from the board", () => {
    const answered = structuredClone(orchardRead);
    answered.board.tickets.find((ticket) => ticket.id === "OR-1").answerSent = "the shop's";
    assert.equal(idsOf(buildWorkspace([answered], NOW).projects[0].needsYou).includes("OR-1"), false);
  });
});

describe("a project with no board", () => {
  it("says so and draws empty lists, with nothing to do next", () => {
    assert.equal(empty.boardFound, false);
    assert.equal(empty.name, "no-board");
    assert.deepEqual([empty.needsYou, empty.plans, empty.tickets], [[], [], []]);
    assert.deepEqual(empty.focus, { objective: null, nextAction: null });
    assert.equal(empty.plugins.sidequest.hasData, false);
    assert.equal(empty.plugins.sidequest.loaded, "unknown");
  });
});
