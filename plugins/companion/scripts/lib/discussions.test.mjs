// A discussion sent from the page through the running companion, on a disposable copy of the sample board: its own
// kind of handoff, bound to the project, the feature, what it is about, the revision and the owner, never an answer.
// The board's files read byte for byte the same after every send, and a handoff file written by 0.1.0 still reads.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { startCompanion } from "../companion.mjs";
import { copyOfOrchard, readingOptionsFor, snapshotOf } from "../fixtures/fixture-boards.mjs";
import { createAnswerDesk } from "./answer-desk.mjs";
import { decideDiscussion } from "./discussions.mjs";
import { handoffStateOf, isHandoff } from "./handoffs.mjs";
import { createCompanionTools } from "./mcp-tools.mjs";

function ask(port, path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolveAnswer, reject) => {
    const sent = request({ host: "127.0.0.1", port, path, method, headers }, (response) => {
      let text = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => (text += chunk));
      response.on("end", () => resolveAnswer({ status: response.statusCode, body: text }));
    });
    sent.on("error", reject);
    sent.end(body);
  });
}

const jsonOf = (answer) => JSON.parse(answer.body);

async function started() {
  const copy = copyOfOrchard();
  const companion = await startCompanion({ roots: [copy.folder], port: 0, readingOptions: readingOptionsFor(copy.folder) });
  const token = /<meta name="companion-token" content="([^"]+)">/.exec((await ask(companion.port, "/")).body)[1];
  const board = join(copy.folder, ".sidequest");
  return { copy, companion, token, board, boardBefore: snapshotOf(board), handoffFolder: join(copy.folder, ".claude", "companion", "handoffs"), stop: async () => { await companion.close(); copy.remove(); } };
}

function post(run, path, body) {
  const headers = { "Content-Type": "application/json", "X-Companion-Token": run.token, Origin: `http://127.0.0.1:${run.companion.port}` };
  return ask(run.companion.port, path, { method: "POST", headers, body: JSON.stringify(body) });
}

async function planNow(run, id) {
  return jsonOf(await ask(run.companion.port, "/api/workspace")).projects[0].plans.find((plan) => plan.id === id);
}

const filesIn = (folder) => {
  try {
    return readdirSync(folder).sort();
  } catch {
    return [];
  }
};

const discussionOf = (plan, sendId, change = {}) => ({ project: "p1", plan: plan.id, round: plan.round, revision: plan.revision, ownerShown: "not-recorded", sendId, about: { index: 1 }, words: "Could a saved card ask once a month instead?", ...change });

describe("a discussion sent from the page", () => {
  let run;
  let plan;
  let first;

  before(async () => {
    run = await started();
    plan = await planNow(run, "OR-S1");
  });

  after(() => run.stop());

  it("is stored as its own kind, bound to project, feature, question, revision and owner, and changes no board file", async () => {
    const sent = await post(run, "/api/discussions", discussionOf(plan, "discuss-0001"));
    assert.equal(sent.status, 201, sent.body);
    first = jsonOf(sent).handoff;
    const onDisk = JSON.parse(readFileSync(join(run.handoffFolder, `${first.pickupCode}.json`), "utf8"));
    assert.deepEqual(
      [onDisk.version, onDisk.kind, onDisk.projectId, onDisk.planId, onDisk.round, onDisk.revision, onDisk.words],
      [2, "discussion", "p1", "OR-S1", plan.round, plan.revision, "Could a saved card ask once a month instead?"],
    );
    assert.deepEqual(onDisk.about, { index: 1, question: "Saved card: is it used without asking?" });
    assert.deepEqual(onDisk.intendedOwner, { known: false, basis: "unknown" });
    assert.equal("answers" in onDisk, false, "it carries no answer at all");
    assert.deepEqual(snapshotOf(run.board), run.boardBefore);
  });

  it("leaves the question open: the plan still asks it, no answer is queued, and an answer can still be sent beside it", async () => {
    const now = await planNow(run, "OR-S1");
    assert.equal(now.state, "questions");
    assert.deepEqual(now.questions.map((question) => question.index), plan.questions.map((question) => question.index));
    assert.deepEqual(now.handoffs.map((handoff) => [handoff.kind, handoff.state]), [["discussion", "queued"]]);
    const answer = await post(run, "/api/answers", { project: "p1", plan: plan.id, round: plan.round, revision: plan.revision, sendId: "answer-0001", answers: [{ index: 1, letter: "A" }] });
    assert.equal(answer.status, 201, answer.body);
  });

  it("makes no second handoff on a second press of the same discussion", async () => {
    const before = filesIn(run.handoffFolder);
    const again = await post(run, "/api/discussions", discussionOf(plan, "discuss-0001"));
    assert.deepEqual([again.status, jsonOf(again).outcome, jsonOf(again).handoff.pickupCode], [200, "existing", first.pickupCode]);
    assert.deepEqual(filesIn(run.handoffFolder), before);
  });

  it("is about a part of the plan by its id, with the heading the companion gives it", async () => {
    const sent = await post(run, "/api/discussions", discussionOf(plan, "discuss-0002", { about: { section: "approach" }, words: "Why not ask the bank?" }));
    assert.equal(sent.status, 201, sent.body);
    assert.deepEqual(jsonOf(sent).handoff.about, { section: "approach", heading: "The approach and why" });
  });

  it("refuses a part the plan has no name for, a question that is not open, and empty words, and writes nothing", async () => {
    const before = filesIn(run.handoffFolder);
    for (const change of [{ about: { section: "../../etc" } }, { about: { index: 9 } }, { words: "   " }, { about: "anything" }]) {
      const refused = await post(run, "/api/discussions", discussionOf(plan, `discuss-bad-${Object.keys(change)[0]}-${String(change.about?.index ?? "")}`, change));
      assert.deepEqual([refused.status, jsonOf(refused).reason], [400, "not-a-discussion"], JSON.stringify(change));
    }
    assert.deepEqual(filesIn(run.handoffFolder), before);
  });

  it("refuses a changed revision and another checkout's plan in plain words, and writes nothing", async () => {
    const before = filesIn(run.handoffFolder);
    const moved = await post(run, "/api/discussions", discussionOf(plan, "discuss-0003", { revision: "an-older-revision" }));
    assert.deepEqual([moved.status, jsonOf(moved).reason], [409, "plan-moved"]);
    assert.match(jsonOf(moved).message, /changed since you wrote this\. Nothing was sent and your words are kept/);
    const owner = await post(run, "/api/discussions", discussionOf(plan, "discuss-0004", { ownerShown: "feature/other|orchard-other" }));
    assert.deepEqual([owner.status, jsonOf(owner).reason], [409, "owner-moved"]);
    assert.match(jsonOf(owner).message, /OR-S1 belongs to no recorded owner now, not the checkout shown when this was written\. Nothing was sent and your draft is kept/);
    const answer = await post(run, "/api/answers", { project: "p1", plan: plan.id, round: plan.round, revision: plan.revision, sendId: "answer-0002", ownerShown: "feature/other|", answers: [{ index: 2, letter: "A" }] });
    assert.deepEqual([answer.status, jsonOf(answer).reason], [409, "owner-moved"], "an answer is held to the owner it showed too");
    assert.deepEqual(filesIn(run.handoffFolder), before);
  });

  it("is taken by its code as a discussion: the words, what they are about, the question still open, nothing answered", () => {
    const tools = createCompanionTools({ roots: [run.copy.folder], readingOptions: readingOptionsFor(run.copy.folder) });
    const taken = tools.handlerOf("take_answer", false)({ code: first.pickupCode });
    assert.equal(taken.isError, undefined, taken.content[0].text);
    const text = taken.content[0].text;
    assert.match(text, new RegExp(`^Taken: ${first.pickupCode}, a discussion of `));
    assert.ok(text.includes("This is a discussion, not an answer: nothing was answered, and the question is still open."), text);
    assert.ok(text.includes('About: question 1, "Saved card: is it used without asking?"'), text);
    assert.ok(text.includes("In their words: Could a saved card ask once a month instead?"), text);
    assert.equal(/^Answers:/m.test(text), false);
    assert.deepEqual(snapshotOf(run.board), run.boardBefore);
  });
});

describe("a handoff file written by 0.1.0", () => {
  let run;

  before(async () => {
    run = await started();
  });

  after(() => run.stop());

  it("still reads as a queued answer and is taken the old way", async () => {
    const plan = await planNow(run, "OR-S1");
    const released = {
      version: 1,
      sendId: "0123456789abcdef0123456789abcdef",
      pickupCode: "K7Q4MP",
      projectId: "p1",
      planId: "OR-S1",
      round: plan.round,
      revision: plan.revision,
      intendedOwner: { known: false, basis: "unknown" },
      answers: [{ index: 1, question: "Saved card: is it used without asking?", pick: { letter: "A", label: "Yes, with a line saying which card" } }],
      note: "Thanks",
      createdAt: "2026-12-17T10:00:00.000Z",
    };
    assert.equal(isHandoff(released), true);
    const desk = createAnswerDesk({ roots: [run.copy.folder], readingOptions: readingOptionsFor(run.copy.folder) });
    // The folder is made by a send, as 0.1.0 made it; the file beside it is the released one, byte for byte as it wrote it.
    desk.discuss(discussionOf(plan, "discuss-folder-0001", { words: "Make the folder" }));
    writeFileSync(join(run.handoffFolder, "K7Q4MP.json"), `${JSON.stringify(released, null, 2)}\n`);
    const shown = (await planNow(run, "OR-S1")).handoffs.find((handoff) => handoff.pickupCode === "K7Q4MP");
    assert.deepEqual([shown.state, shown.kind], ["queued", undefined]);
    const taken = createCompanionTools({ roots: [run.copy.folder], readingOptions: readingOptionsFor(run.copy.folder) }).handlerOf("take_answer", false)({ code: "K7Q4MP" });
    assert.equal(taken.isError, undefined, taken.content[0].text);
    assert.ok(taken.content[0].text.includes("Answers:\n1. Saved card: is it used without asking?\n   Picked A: Yes, with a line saying which card\nAlso: Thanks"), taken.content[0].text);
  });
});

describe("the rules of a discussion", () => {
  const plan = {
    id: "OR-S1", state: "questions", round: "round-1", revision: "revision-1", answerSentFromBoard: true,
    owner: { known: true, branch: "feature/cards", worktree: "orchard-cards", basis: "observed" },
    questions: [{ index: 1, topic: "Saved card", question: "is it used without asking?", recommended: ["Yes"], options: [{ label: "Ask" }] }],
    decided: [{ question: "Saved card: is it used without asking?", answer: "Yes" }],
  };
  const context = (request) => ({ plan, projectId: "p1", request: { sendId: "discuss-rules-1", round: "round-1", revision: "revision-1", about: { index: 1 }, words: "Why?", ...request }, handoffs: [], now: 0, pickupCode: "K7Q4MP" });

  it("is addressed to the plan's owner as a checkout, and held to the owner the page showed", () => {
    const made = decideDiscussion(context({ ownerShown: "feature/cards|orchard-cards" }));
    assert.deepEqual(made.handoff.intendedOwner, { known: true, branch: "feature/cards", worktree: "orchard-cards", basis: "observed" });
    assert.equal(decideDiscussion(context({ ownerShown: "not-recorded" })).reason, "owner-moved");
  });

  it("is never read as recorded or answered, whatever the board decides: it is queued, picked up, or the plan moved", () => {
    const made = decideDiscussion(context({})).handoff;
    assert.equal(handoffStateOf(made, plan).state, "queued");
    assert.equal(handoffStateOf({ ...made, receipt: { takenAt: "2026-12-19T10:00:00.000Z" } }, plan).state, "taken");
    assert.equal(handoffStateOf(made, { ...plan, revision: "revision-2" }).state, "stale");
  });

  it("reads as a handoff only with every part of its kind, and never as an answer", () => {
    const made = decideDiscussion(context({})).handoff;
    assert.equal(isHandoff(made), true);
    assert.equal(isHandoff({ ...made, version: 1 }), false, "a discussion at the answers' version is not read");
    assert.equal(isHandoff({ ...made, about: { index: "1" } }), false);
    assert.equal(isHandoff({ ...made, words: undefined }), false);
  });
});
