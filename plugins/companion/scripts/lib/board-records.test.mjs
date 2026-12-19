import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readStory, readTicket } from "./board-records.mjs";
import { parseFrontmatter } from "./frontmatter.mjs";
import { parseWorktreeList } from "./worktrees.mjs";

describe("frontmatter", () => {
  it("reads scalars, inline arrays, lists below a key and quoted values", () => {
    const text = '---\nid: OR-1\nblockedBy: [OR-2, "OR-3"]\ndecisions:\n  - D-1\n  - D-2\ntitle: "Say \\"hi\\""\nnote: \'it\'\'s\'\n---\nbody';
    assert.deepEqual(parseFrontmatter(text), {
      fields: { id: "OR-1", blockedBy: ["OR-2", "OR-3"], decisions: ["D-1", "D-2"], title: 'Say "hi"', note: "it's" },
      body: "body",
    });
  });

  it("skips a byte-order mark and reads Windows line ends", () => {
    assert.deepEqual(parseFrontmatter("\uFEFF---\r\nid: OR-1\r\n---\r\nbody").fields, { id: "OR-1" });
  });

  it("calls a block that never closes damaged and reads nothing from it", () => {
    assert.deepEqual(parseFrontmatter("---\nid: OR-1\n"), { fields: {}, body: "---\nid: OR-1\n", isDamaged: true });
  });

  it("keeps the last of a duplicated key", () => {
    assert.equal(parseFrontmatter("---\nstatus: ready\nstatus: done\n---\n").fields.status, "done");
  });
});

describe("a ticket file", () => {
  it("reads its fields, sections and log", () => {
    const ticket = readTicket("---\nid: OR-4\ntitle: Retry\nstatus: ready\nkind: build\nmode: afk\ncategory: implement\nbranch: b\nblockedBy: [OR-3]\n---\n\n## What\nRetries.\n\n## Done when\n- [ ] It retries.\n\n## Log\n- 2026-12-05T10:00Z created\n");
    assert.equal(ticket.branch, "b");
    assert.deepEqual(ticket.blockedBy, ["OR-3"]);
    assert.equal(ticket.doneWhen, "- [ ] It retries.");
    assert.deepEqual(ticket.log, ["2026-12-05T10:00Z created"]);
    assert.equal(ticket.story, undefined);
  });

  it("reads an answer pressed on the board from the last log line of a waiting ticket", () => {
    const ticket = readTicket("---\nid: OR-1\nstatus: needs-you\n---\n\n## Log\n- 2026-12-05T10:00Z answered by human in the board: A\n");
    assert.equal(ticket.answerSent, "A");
  });
});

describe("a plan file", () => {
  it("reads open questions with their recommended answer and options", () => {
    const story = readStory("---\nid: OR-S9\ntitle: T\n---\n\n## Decisions for you\n1. Scope: how wide?\n   Recommended: A. Narrow\n   Option B: B\n   Gets: Wide\n   Costs: Slow\n");
    assert.deepEqual(story.questions, [{ index: 1, topic: "Scope", question: "how wide?", recommended: ["Narrow"], options: [{ label: "Wide", costs: "Slow" }] }]);
  });

  it("reads decisions without the person's words and keeps an awaited yes", () => {
    const story = readStory('---\nid: OR-S9\ntitle: T\nawaitsYes: true\n---\n\n## Decisions\n- D-1: Q? Answer: Yes. Decided by: human on 2026-12-01. Their words: "yes"\n- not a decision\n');
    assert.deepEqual(story.decisions, [{ question: "Q?", answer: "Yes.", decidedBy: "human" }]);
    assert.equal(story.awaitsYes, true);
  });
});

describe("the worktree list", () => {
  it("reads each checkout's folder and branch, and a bare repository", () => {
    const porcelain = "worktree /repos/shop.git\nbare\n\nworktree /work/shop-a\nHEAD 1\nbranch refs/heads/feature/a\n\nworktree /work/shop-b\nHEAD 2\ndetached\n";
    assert.deepEqual(parseWorktreeList(porcelain), [
      { folder: "/repos/shop.git", bare: true },
      { folder: "/work/shop-a", branch: "feature/a" },
      { folder: "/work/shop-b" },
    ]);
  });
});
