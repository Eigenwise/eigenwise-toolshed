// Answering a plan through the running companion, each time on a disposable copy of the sample board. The board's files
// must read byte for byte the same after every send: the companion writes only its own handoff folder.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { startCompanion } from "../companion.mjs";
import { createAnswerDesk } from "./answer-desk.mjs";
import { removeHandoff } from "./handoff-files.mjs";
import { copyOfOrchard, readingOptionsFor, snapshotOf } from "../fixtures/fixture-boards.mjs";

const CODE = /^[A-HJ-NP-Z2-9]{6}$/;

function ask(port, path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolveAnswer, reject) => {
    const sent = request({ host: "127.0.0.1", port, path, method, headers }, (response) => {
      let text = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => (text += chunk));
      response.on("end", () => resolveAnswer({ status: response.statusCode, headers: response.headers, body: text }));
    });
    sent.on("error", reject);
    sent.end(body);
  });
}

const jsonOf = (answer) => JSON.parse(answer.body);

async function started() {
  const copy = copyOfOrchard();
  const companion = await startCompanion({ roots: [copy.folder], port: 0, readingOptions: readingOptionsFor(copy.folder) });
  const page = await ask(companion.port, "/");
  const token = /<meta name="companion-token" content="([^"]+)">/.exec(page.body)[1];
  const board = join(copy.folder, ".sidequest");
  return {
    copy,
    companion,
    token,
    board,
    handoffFolder: join(copy.folder, ".claude", "companion", "handoffs"),
    boardBefore: snapshotOf(board),
    async stop() {
      await companion.close();
      copy.remove();
    },
  };
}

// An option given as undefined leaves that header out, so it is spread over the page's own values, never defaulted.
function post(run, path, body, options = {}) {
  const { token, origin, contentType } = { token: run.token, origin: `http://127.0.0.1:${run.companion.port}`, contentType: "application/json", ...options };
  const headers = { "Content-Type": contentType, ...(token === undefined ? {} : { "X-Companion-Token": token }), ...(origin === undefined ? {} : { Origin: origin }) };
  return ask(run.companion.port, path, { method: "POST", headers, body: JSON.stringify(body) });
}

async function planNow(run, id) {
  const workspace = jsonOf(await ask(run.companion.port, "/api/workspace"));
  return workspace.projects[0].plans.find((plan) => plan.id === id);
}

function filesIn(folder) {
  try {
    return readdirSync(folder).sort();
  } catch {
    return [];
  }
}

const sendTo = (plan, sendId, change = {}) => ({ project: "p1", plan: plan.id, round: plan.round, revision: plan.revision, sendId, ...change });

function editFile(path, from, to) {
  const text = readFileSync(path, "utf8");
  assert.ok(text.includes(from), `${path} holds ${from}`);
  writeFileSync(path, text.replace(from, to));
}

describe("sending an answer", () => {
  let run;
  let plan;
  let first;

  before(async () => {
    run = await started();
    plan = await planNow(run, "OR-S1");
  });

  after(() => run.stop());

  it("writes exactly one handoff, addressed with round, revision, pickup code and intended owner, and changes no board file", async () => {
    const answer = await post(run, "/api/answers", sendTo(plan, "send-first-0001", { answers: [{ index: 1, letter: "A" }, { index: 2, words: "Guests wait for a later plan" }] }));
    assert.equal(answer.status, 201, answer.body);
    first = jsonOf(answer).handoff;
    assert.match(first.pickupCode, CODE);
    assert.deepEqual([first.planId, first.round, first.revision, first.state], ["OR-S1", plan.round, plan.revision, "queued"]);
    assert.deepEqual(first.intendedOwner, { known: false, basis: "unknown" });
    assert.deepEqual(first.answers, [
      { index: 1, question: "Saved card: is it used without asking?", pick: { letter: "A", label: "Yes, with a line saying which card" } },
      { index: 2, question: "Guest buyers keep the three screens?", words: "Guests wait for a later plan" },
    ]);
    assert.deepEqual(filesIn(run.handoffFolder), [".gitignore", `${first.pickupCode}.json`]);
    assert.equal(readFileSync(join(run.handoffFolder, ".gitignore"), "utf8"), "*\n");
    assert.deepEqual(snapshotOf(run.board), run.boardBefore);
  });

  it("returns the first handoff for the same send id and writes nothing new", async () => {
    const again = await post(run, "/api/answers", sendTo(plan, "send-first-0001", { answers: [{ index: 1, letter: "B" }] }));
    assert.equal(again.status, 200);
    assert.deepEqual([jsonOf(again).outcome, jsonOf(again).handoff.pickupCode], ["existing", first.pickupCode]);
    assert.deepEqual(filesIn(run.handoffFolder), [".gitignore", `${first.pickupCode}.json`]);
  });

  it("refuses a different answer to the same round while the first is queued, naming its code, and takes it after a withdraw", async () => {
    const different = sendTo(plan, "send-second-0002", { answers: [{ index: 1, letter: "B" }] });
    const refused = await post(run, "/api/answers", different);
    assert.equal(refused.status, 409);
    assert.equal(jsonOf(refused).reason, "round-has-answer");
    assert.equal(jsonOf(refused).pickupCode, first.pickupCode);
    assert.ok(jsonOf(refused).message.includes(first.pickupCode));
    assert.deepEqual(filesIn(run.handoffFolder), [".gitignore", `${first.pickupCode}.json`]);

    const withdrawn = await post(run, "/api/answers/withdraw", { project: "p1", pickupCode: first.pickupCode });
    assert.equal(withdrawn.status, 200, withdrawn.body);
    assert.deepEqual(filesIn(run.handoffFolder), [".gitignore"]);

    const accepted = await post(run, "/api/answers", different);
    assert.equal(accepted.status, 201, accepted.body);
    assert.deepEqual(jsonOf(accepted).handoff.answers[0].pick, { letter: "B", label: "Ask every time" });
    assert.deepEqual(snapshotOf(run.board), run.boardBefore);
  });

  it("refuses an answer no question offers, and a send with nothing in it", async () => {
    const unoffered = await post(run, "/api/answers", sendTo(plan, "send-third-0003", { answers: [{ index: 1, letter: "F" }] }));
    assert.deepEqual([unoffered.status, jsonOf(unoffered).reason], [400, "not-an-answer"]);
    const empty = await post(run, "/api/answers", sendTo(plan, "send-third-0004", { answers: [] }));
    assert.deepEqual([empty.status, jsonOf(empty).reason], [400, "not-an-answer"]);
  });
});

describe("a send made at an old revision", () => {
  let run;

  before(async () => {
    run = await started();
  });

  after(() => run.stop());

  it("is refused as scope moved when a proposed ticket's text changed under the same questions", async () => {
    const plan = await planNow(run, "OR-S4");
    editFile(join(run.board, "tickets", "OR-8.md"), "The work of OR-8.", "The work of OR-8, now with refunds.");
    const moved = await planNow(run, "OR-S4");
    assert.deepEqual([moved.round === plan.round, moved.revision === plan.revision], [true, false]);
    const refused = await post(run, "/api/answers", sendTo(plan, "send-yes-0001", { yes: true }));
    assert.equal(refused.status, 409);
    assert.equal(jsonOf(refused).reason, "scope-moved");
    assert.match(jsonOf(refused).message, /questions of OR-S4 are the same, but what the plan would start changed/);
    assert.match(jsonOf(refused).message, /your draft is kept/);
    assert.deepEqual(filesIn(run.handoffFolder), []);
  });

  it("is refused as questions moved when a question changed", async () => {
    const plan = await planNow(run, "OR-S1");
    editFile(join(run.board, "stories", "OR-S1.md"), "is it used without asking?", "is it used at all?");
    const refused = await post(run, "/api/answers", sendTo(plan, "send-moved-0001", { answers: [{ index: 1, letter: "A" }] }));
    assert.equal(refused.status, 409);
    assert.equal(jsonOf(refused).reason, "questions-moved");
    assert.deepEqual(filesIn(run.handoffFolder), []);
  });
});

describe("who may send", () => {
  let run;
  let plan;

  before(async () => {
    run = await started();
    plan = await planNow(run, "OR-S1");
  });

  after(() => run.stop());

  it("refuses a POST without the page's key, with another key, from another origin or with no origin", async () => {
    const body = sendTo(plan, "send-guest-0001", { answers: [{ index: 1, letter: "A" }] });
    const tries = [{ token: undefined }, { token: "not-the-key" }, { origin: "http://evil.example" }, { origin: `http://localhost:${run.companion.port}` }, { origin: undefined }];
    for (const options of tries) {
      const answer = await post(run, "/api/answers", body, options);
      assert.equal(answer.status, 403, JSON.stringify(options));
      assert.deepEqual(Object.keys(answer.headers).filter((name) => name.startsWith("access-control-")), []);
    }
    const plainText = await post(run, "/api/answers", body, { contentType: "text/plain" });
    assert.equal(plainText.status, 415);
    assert.deepEqual(filesIn(run.handoffFolder), []);
    assert.deepEqual(snapshotOf(run.board), run.boardBefore);
  });

  it("names projects by id only", async () => {
    const answer = await post(run, "/api/answers", { ...sendTo(plan, "send-path-0001", { answers: [{ index: 1, letter: "A" }] }), project: run.copy.folder });
    assert.equal(answer.status, 404);
    assert.deepEqual(filesIn(run.handoffFolder), []);
  });
});

describe("the state of a queued answer, read from the board", () => {
  let run;
  let code;
  let events;
  const storyFile = () => join(run.board, "stories", "OR-S1.md");
  const D1 = "- D-1: Which buyers? Answer: Returning buyers only. Decided by: default on 2026-12-01";

  function listen(port) {
    const heard = { text: "", stop: () => {} };
    return new Promise((resolveOpened) => {
      const sent = request({ host: "127.0.0.1", port, path: "/api/events" }, (response) => {
        response.setEncoding("utf8");
        response.on("data", (chunk) => (heard.text += chunk));
        resolveOpened(heard);
      });
      sent.on("error", () => {});
      heard.stop = () => sent.destroy();
      sent.end();
    });
  }

  const changesHeard = () => (events.text.match(/event: changed/g) ?? []).length;

  async function nextChange() {
    const count = changesHeard();
    for (let tries = 0; tries < 40 && changesHeard() === count; tries += 1) await wait(50);
    assert.ok(changesHeard() > count, "the companion said the board changed");
  }

  async function stateAfter(change) {
    const heard = nextChange();
    change();
    await heard;
    const plan = await planNow(run, "OR-S1");
    return plan.handoffs.find((handoff) => handoff.pickupCode === code);
  }

  before(async () => {
    run = await started();
    const plan = await planNow(run, "OR-S1");
    code = jsonOf(await post(run, "/api/answers", sendTo(plan, "send-state-0001", { answers: [{ index: 1, letter: "A" }] }))).handoff.pickupCode;
    events = await listen(run.companion.port);
    await wait(100);
  });

  // A setup that failed half way has no stream to stop; the server still has to close or the run never ends.
  after(async () => {
    events?.stop();
    await run?.stop();
  });

  it("stays queued when an unrelated decision is recorded", async () => {
    const handoff = await stateAfter(() => editFile(storyFile(), D1, `${D1}\n- D-2: Which currency? Answer: Euro only. Decided by: human on 2026-12-17`));
    assert.equal(handoff.state, "queued");
  });

  it("reads recorded once the story records the same answer, without the page asking twice", async () => {
    const recorded = "- D-3: Saved card: is it used without asking? Answer: Yes, with a line saying which card. Decided by: human on 2026-12-17";
    const handoff = await stateAfter(() => editFile(storyFile(), D1, `${D1}\n${recorded}`));
    assert.equal(handoff.state, "recorded");
  });

  it("reads answered differently elsewhere when the story records another answer, and carries both", async () => {
    const handoff = await stateAfter(() => editFile(storyFile(), "Answer: Yes, with a line saying which card.", "Answer: Ask every time."));
    assert.equal(handoff.state, "answered-differently");
    assert.deepEqual(handoff.recorded, [{ question: "Saved card: is it used without asking?", answer: "Ask every time." }]);
    assert.deepEqual(handoff.answers[0].pick, { letter: "A", label: "Yes, with a line saying which card" });
  });
});

describe("a take that finds its handoff withdrawn", () => {
  let run;

  before(async () => {
    run = await started();
  });

  after(() => run.stop());

  it("removes its own receipt and refuses, saying it was withdrawn", async () => {
    const plan = await planNow(run, "OR-S1");
    const code = jsonOf(await post(run, "/api/answers", sendTo(plan, "send-take-0001", { answers: [{ index: 1, letter: "A" }] }))).handoff.pickupCode;
    // The clock is read after the take is decided and before its receipt is written: a withdraw lands there.
    const desk = createAnswerDesk({ roots: [run.copy.folder], readingOptions: readingOptionsFor(run.copy.folder), now: () => {
      removeHandoff(run.handoffFolder, code);
      return Date.now();
    } });
    const refused = desk.take({ code, project: "p1" });
    assert.deepEqual([refused.status, refused.body.reason], [409, "withdrawn"]);
    assert.deepEqual(filesIn(run.handoffFolder), [".gitignore"]);
  });
});
