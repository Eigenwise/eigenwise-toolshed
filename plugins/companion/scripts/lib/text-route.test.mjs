import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { workspaceText } from "./text-route.mjs";
import { projectOf } from "./view-model.mjs";

const ticket = (id, status, log) => ({ id, title: `Ticket ${id}`, status, kind: "feature", mode: "afk", category: "build", story: "S-1", blockedBy: [], log, forYou: "", doneWhen: "x" });
const SKIPPED = "2026-12-17T10:05Z note review skipped: reviewed with its story";
const PASSED = "2026-12-17T10:05Z note review pass: read against its ticket";
const FOUND = "2026-12-17T10:06Z note review fail: one case is wrong";

function textOf(tickets, stories = [], mode = {}) {
  const read = { name: "shop", mainCheckout: "/shop", plugins: {}, worktrees: [], board: { found: true, config: { settings: {} }, tickets, stories } };
  const project = projectOf(read, 0);
  return workspaceText({ version: 1, generatedAt: "now", projects: [project] }, {}, mode).split("\n");
}

describe("the text answer for tickets reviewed with their feature", () => {
  const lines = textOf([ticket("T-1", "review", [SKIPPED]), ticket("T-2", "review", [SKIPPED]), ticket("T-3", "review", [SKIPPED]), ticket("T-4", "review", [])]);

  it("sums them in one line for the feature", () => {
    assert.deepEqual(lines.filter((line) => line.includes("awaiting one combined review")), ["  3 built, awaiting one combined review: S-1"]);
  });

  it("lists none of them as running, and still lists a ticket whose review has not ended", () => {
    const start = lines.findIndex((line) => line.startsWith("Running")) + 1;
    const running = lines.slice(start, lines.findIndex((line) => line === "Built:")).filter((line) => line.startsWith("  "));
    assert.equal(running.length, 1);
    assert.ok(running[0].includes("(T-4)") && running[0].includes("being reviewed"), running[0]);
  });
});

describe("the text answer for a review that has ended", () => {
  const lines = textOf([ticket("T-1", "review", [SKIPPED, FOUND]), ticket("T-2", "review", [PASSED]), ticket("T-3", "doing", [])]);

  it("lists neither the passed nor the failed one as running", () => {
    const running = lines.filter((line) => line.includes("being reviewed") || line.includes("being checked"));
    assert.deepEqual(running, []);
    assert.ok(lines.some((line) => line.startsWith("Running (1)")), lines.join("\n"));
  });

  it("says how each review ended, by what the log last said", () => {
    assert.ok(lines.includes("  1 built, the review found something to fix: S-1"), lines.join("\n"));
    assert.ok(lines.includes("  1 built, review passed: S-1"), lines.join("\n"));
  });
});

describe("the text answer for work rebuilt after a review found something", () => {
  const STARTED = "2026-12-17T09:00Z started worker sonnet/medium";
  const FINISHED = "2026-12-17T10:00Z finished done branch b commits 1";
  const rebuilt = ticket("T-1", "review", [STARTED, FINISHED, FOUND, "2026-12-17T11:00Z started worker sonnet/medium", "2026-12-17T12:00Z finished done branch b commits 2"]);
  const lines = textOf([rebuilt, ticket("T-2", "review", [STARTED, FINISHED, "2026-12-17T10:07Z note review skipped: small-edit"])]);

  it("reads the rebuilt one as being reviewed again, not as still needing the fix", () => {
    assert.ok(lines.some((line) => line.includes("(T-1)") && line.includes("being reviewed")), lines.join("\n"));
    assert.equal(lines.some((line) => line.includes("found something to fix")), false);
  });

  it("reads a review the board skipped as built, never as a review under way", () => {
    assert.ok(lines.includes("  1 built, review skipped: S-1"), lines.join("\n"));
    assert.equal(lines.some((line) => line.includes("(T-2)") && line.includes("being reviewed")), false);
  });
});

describe("the text answer when the next step belongs to another feature", () => {
  const story = (id, title, questions) => ({ id, title, awaitsYes: false, inShort: `Goal: ${title.toLowerCase()}.`, analysis: "", destination: "", questions, decisions: [], path: [], excerpts: [], log: [] });
  const asked = [{ index: 1, topic: "Layout", question: "what is open?", recommended: ["One order"], options: [{ label: "Everything open" }] }];
  const stories = [story("S-1", "Checkout rebuild", []), story("S-2", "Old side plan", asked)];
  const tickets = [ticket("T-1", "doing", [])];

  it("keeps it apart from the feature being worked on", () => {
    const lines = textOf(tickets, stories);
    const working = lines.findIndex((line) => line.startsWith("Working on:"));
    assert.equal(lines[working + 1], "Next in this feature: nothing needs you");
    assert.ok(lines[working + 2].startsWith("Elsewhere in shop: Answer"), lines[working + 2]);
    assert.ok(lines[working + 2].includes("Old side plan"), lines[working + 2]);
  });

  it("still names the built feature as the work in hand when nothing is running", () => {
    const lines = textOf([ticket("T-1", "review", [SKIPPED])], stories);
    assert.ok(lines.some((line) => line === "Working on: checkout rebuild."), lines.join("\n"));
    assert.ok(lines.some((line) => line.startsWith("Elsewhere in shop: Answer")), lines.join("\n"));
  });

  it("offers to view and never to answer when the companion is read-only", () => {
    const lines = textOf(tickets, stories, { readOnly: true });
    assert.ok(lines.some((line) => line.startsWith("Elsewhere in shop: View")), lines.join("\n"));
    assert.equal(lines.some((line) => /\bAnswer\b/.test(line)), false);
  });
});
