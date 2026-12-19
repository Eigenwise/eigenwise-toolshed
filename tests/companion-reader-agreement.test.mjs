import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "node:test";
import { repositoryRoot } from "../scripts/repository.mjs";

// The companion reads the board's files with its own reader, since plugins share files and never code. Both readers are
// held to the same sample board here. Node reads Sidequest's hooks by stripping their types; the hooks import their
// siblings without an extension, which the bundler resolves and node does not.
registerHooks({
  resolve(specifier, context, nextResolve) {
    const isSiblingOfAHooksFile = /^\.\.?\//.test(specifier) && !/\.[a-z]+$/i.test(specifier) && String(context.parentURL).endsWith(".ts");
    return nextResolve(isSiblingOfAHooksFile ? `${specifier}.ts` : specifier, context);
  },
});

const pluginFile = (...parts) => pathToFileURL(join(repositoryRoot, "plugins", ...parts)).href;
const boardFolder = join(repositoryRoot, "plugins", "companion", "scripts", "fixtures", "orchard", ".sidequest");

// Only a file named after its own id is a ticket or a plan, so only those are compared.
const ownFilesIn = (folder) => readdirSync(join(boardFolder, folder)).filter((name) => /^[A-Z]+-S?\d+\.md$/.test(name) && !name.startsWith("OR-11"));
const textOf = (folder, name) => readFileSync(join(boardFolder, folder, name), "utf8");

const TICKET_FIELDS = ["id", "title", "status", "kind", "mode", "story", "branch", "startedBy", "blockedBy", "doneWhen", "log", "answerSent"];
const STORY_FIELDS = ["id", "title", "awaitsYes", "agreedOn", "destination", "inShort", "analysis", "excerpts"];

const fieldsOf = (record, names) => Object.fromEntries(names.map((name) => [name, record[name]]));

const withoutEmpty = (option) => Object.fromEntries(Object.entries(option).filter(([, value]) => value !== ""));

const questionAsWritten = (question) => (question.topic === undefined ? question.question : `${question.topic}: ${question.question}`);

describe("the companion reads a board as Sidequest does", () => {
  it("reads every ticket's fields, check and log the same", async () => {
    const sidequest = await import(pluginFile("sidequest", "hooks", "tickets.ts"));
    const companion = await import(pluginFile("companion", "scripts", "lib", "board-records.mjs"));
    for (const name of ownFilesIn("tickets")) {
      const text = textOf("tickets", name);
      assert.deepEqual(fieldsOf(companion.readTicket(text), TICKET_FIELDS), fieldsOf(sidequest.parseTicket(text), TICKET_FIELDS), name);
    }
  });

  it("reads every plan's sections, decisions and open questions the same", async () => {
    const sidequest = await import(pluginFile("sidequest", "hooks", "tickets.ts"));
    const questions = await import(pluginFile("sidequest", "hooks", "decisions-for-you.ts"));
    const companion = await import(pluginFile("companion", "scripts", "lib", "board-records.mjs"));
    const sidequestQuestion = (question) => ({
      question: question.question,
      recommended: questions.recommendedParts(question),
      options: questions.otherOptionsOf(question).map(withoutEmpty),
    });
    const companionQuestion = (question) => ({ question: questionAsWritten(question), recommended: question.recommended, options: question.options });
    const decided = ({ question, answer, decidedBy }) => ({ question, answer, decidedBy });
    for (const name of ownFilesIn("stories")) {
      const theirs = sidequest.parseStory(textOf("stories", name));
      const ours = companion.readStory(textOf("stories", name));
      assert.deepEqual(fieldsOf(ours, STORY_FIELDS), fieldsOf(theirs, STORY_FIELDS), name);
      assert.deepEqual(ours.decisions, sidequest.decisionsRead(theirs.decisions).map(decided), name);
      assert.deepEqual(ours.questions.map(companionQuestion), theirs.questions.map(sidequestQuestion), name);
    }
  });
});

describe("the companion says what can start as the board's own frontier does", () => {
  const ticket = (id, status, blockedBy, log) => ({ id, title: id, status, kind: "feature", mode: "afk", category: "build", blockedBy, log, forYou: "", doneWhen: "x" });
  const CHECKOUT_START = "2026-12-17T10:00Z started worker in this checkout, where builds run not asked yet";
  const FELL_BACK_START = "2026-12-17T10:00Z started worker in the main checkout, no worktree could be made under the linked .claude/worktrees: link leads nowhere";
  const MADE_START = "2026-12-17T10:00Z started worker worktree made by Sidequest at /work/sidequest-t-1-abc123 on branch worktree-sidequest-t-1-abc123";
  const OWN_START = "2026-12-17T10:00Z started worker in its own worktree";
  const PLAIN_START = "2026-12-17T10:00Z started worker";
  const PASS = "2026-12-17T10:05Z note review pass";
  const cases = [
    ["the setting unset, a start that says builds ran in this checkout", undefined, CHECKOUT_START],
    ["the setting unset, a start that fell back to the main checkout", undefined, FELL_BACK_START],
    ["the setting unset, a start that made a worktree", undefined, MADE_START],
    ["the setting unset, a start in its own worktree", undefined, OWN_START],
    ["the setting unset, a plain start", undefined, PLAIN_START],
    ["worktrees false, a start that made a worktree", false, MADE_START],
    ["worktrees false, a plain start", false, PLAIN_START],
    ["worktrees true, a start that says builds ran in this checkout", true, CHECKOUT_START],
    ["worktrees true, a plain start", true, PLAIN_START],
  ];

  async function readyFrom(tickets, worktrees) {
    const sidequest = await import(pluginFile("sidequest", "hooks", "frontier.ts"));
    const companion = await import(pluginFile("companion", "scripts", "lib", "view-model.mjs"));
    const settings = worktrees === undefined ? {} : { worktrees };
    const project = companion.projectOf({ name: "x", mainCheckout: "/x", plugins: {}, worktrees: [], board: { found: true, config: { settings }, tickets, stories: [] } }, 0);
    return { theirs: sidequest.frontierOf(tickets, worktrees).map((one) => one.id), ours: project.ready.map((item) => item.id) };
  }

  for (const [label, worktrees, start] of cases) {
    it(`lists the same ready tickets with ${label}`, async () => {
      const { theirs, ours } = await readyFrom([ticket("T-1", "review", [], [start, PASS]), ticket("T-2", "ready", ["T-1"], [])], worktrees);
      assert.deepEqual(ours, theirs);
    });
  }

  it("lists the setting-unset checkout case as ready, as the board does", async () => {
    const { ours } = await readyFrom([ticket("T-1", "review", [], [CHECKOUT_START, PASS]), ticket("T-2", "ready", ["T-1"], [])], undefined);
    assert.deepEqual(ours, ["T-2"]);
  });

  it("lists the same ready tickets when a blocker is not on the board", async () => {
    for (const worktrees of [undefined, false, true]) {
      const { theirs, ours } = await readyFrom([ticket("T-2", "ready", ["T-9"], [])], worktrees);
      assert.deepEqual(ours, theirs);
      assert.deepEqual(ours, []);
    }
  });
});
