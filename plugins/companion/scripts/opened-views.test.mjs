// Which views are opened ones, and what an opened task says is next, read from the sample workspace.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { h, textOf } from "../web/dom.js";
import { isOpenedView } from "../web/views/parts.js";
import { ticketNextWords } from "../web/views/ticket-detail.js";

const workspace = JSON.parse(readFileSync(new URL("../web/fixtures/workspace.json", import.meta.url), "utf8"));
const [garden] = workspace.projects;

describe("opened views", () => {
  it("names the plan, its reading and a task as opened, and the board and the list of features as not", () => {
    assert.deepEqual(["board", "parents", "plan", "about", "ticket"].map(isOpenedView), [false, false, true, true, true]);
  });

  it("never calls a review that ended active, whichever way it ended", () => {
    const ended = { passed: "Built, and its review passed.", "found-problems": "Built. The review found something to fix.", skipped: "Built. The board skipped a review of its own for it." };
    const sample = garden.tickets[0];
    for (const [reviewEnded, words] of Object.entries(ended)) {
      const ticket = { ...sample, id: "X-1", status: "review", reviewedWithStory: undefined, reviewEnded, waitsOn: undefined };
      const project = { ...garden, needsYou: [], ready: [], blocked: [], tickets: [ticket] };
      assert.equal(textOf(h("p", null, ticketNextWords(project, ticket))), words);
    }
  });

  it("says something for every task of the sample workspace", () => {
    assert.ok(garden.tickets.length > 0);
    for (const ticket of garden.tickets) assert.ok(textOf(h("p", null, ticketNextWords(garden, ticket))).trim().length > 0, ticket.id);
  });
});
