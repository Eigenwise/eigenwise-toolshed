// The three levels as a person walks them, in the page itself, over three disposable sample projects with look-alike
// features: switching feature and project and back, a draft that stays with its feature, an answer that lands where
// what Submit answer sends said, and the same folders given in another order. Never a real board.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { memoryStorage } from "./fixtures/fake-document.mjs";
import { openInlineView, until } from "./fixtures/inline-view.mjs";
import { lookAlikeProjects } from "./fixtures/look-alike-projects.mjs";
import { startMcpServer } from "./fixtures/mcp-client.mjs";

const WEB_APP = "Offline drafts: the web app";
const PHONE_APP = "Offline drafts: the phone app";

/** The answers queued in a project folder, as their files hold them. @param {string} folder */
function handoffsIn(folder) {
  const handoffs = join(folder, ".claude", "companion", "handoffs");
  return readdirSync(handoffs).filter((name) => /^[A-Z2-9]{6}\.json$/.test(name)).map((name) => JSON.parse(readFileSync(join(handoffs, name), "utf8")));
}

describe("the three levels, walked in the page", () => {
  let sample;
  let server;
  let reordered;
  const storage = memoryStorage();
  let view;

  before(async () => {
    sample = lookAlikeProjects();
    server = await startMcpServer([sample.harbor, sample.lantern, sample.meadow], { ui: true });
    view = await openInlineView(server, { storage });
  });

  after(async () => {
    await server?.stop();
    await reordered?.stop();
    sample.remove();
  });

  it("a first visit with no place kept lands on the overview, and a project's line opens the feature being built", async () => {
    await until(() => view.heading() === "3 features wait for you", "the overview");
    assert.equal(view.frame.window.location.hash, "#/overview");
    await view.goTo("#/p1", WEB_APP);
    assert.equal(view.heading(), `${WEB_APP} ACME-12`, "the name once, with its tracker key");
    assert.deepEqual(view.linkedTickets(), ["HD-1", "HD-2", "HD-3"]);
  });

  it("switching feature, then project, then back, selects the feature first chosen again, with only its own tasks", async () => {
    await view.goTo("#/p1/board/HD-S2", PHONE_APP);
    assert.deepEqual(view.linkedTickets(), ["HD-4", "HD-5", "HD-6"]);
    await view.goTo("#/p3", "Contact form");
    assert.equal(view.heading(), "Contact form");
    await view.goTo("#/p1", PHONE_APP);
    assert.equal(view.heading(), PHONE_APP);
    assert.deepEqual(view.linkedTickets(), ["HD-4", "HD-5", "HD-6"]);
  });

  it("keeps a draft under its feature, never under a look-alike feature or another project", async () => {
    await view.goTo("#/p1/plan/HD-S1", "Your answer");
    view.pick("HD-S1", 1, "A");
    await view.goTo("#/p1/plan/HD-S2", PHONE_APP);
    await until(() => view.choice("HD-S2", 1, "A"), "the phone app's question");
    assert.equal(view.choice("HD-S2", 1, "A").checked, false, "the look-alike feature shows no pick");
    view.pick("HD-S2", 1, "B");
    await view.goTo("#/p3", "Contact form");
    await view.goTo("#/p1/plan/HD-S1", WEB_APP);
    await until(() => view.choice("HD-S1", 1, "A")?.checked === true, "the web app's draft to be there again");
    assert.equal(view.choice("HD-S1", 1, "B").checked, false);
  });

  it("an answer sent after switching lands as a handoff naming the project and feature shown above Send", async () => {
    assert.ok(view.text().includes(`For ${WEB_APP} in harbor-desk:`), view.text());
    view.shownButton("Submit answer").onclick({});
    await until(() => /Queued, not yet picked up [A-Z2-9]{6}/.test(view.text()), "the answer to be queued");
    const [handoff] = handoffsIn(sample.harbor);
    assert.deepEqual([handoff.projectId, handoff.planId], ["p1", "HD-S1"]);
    assert.equal(handoffsIn(sample.harbor).length, 1, "the phone app's draft was not sent");
  });

  it("with the same folders in another order, a fresh visit returns to the project and feature last chosen, and each draft stays with its own project", async () => {
    reordered = await startMcpServer([sample.meadow, sample.lantern, sample.harbor], { ui: true });
    const again = await openInlineView(reordered, { storage });
    await until(() => again.heading().startsWith(WEB_APP), "the feature last chosen, in harbor-desk, now third");
    assert.ok(again.text().includes("harbor-desk"));
    await again.goTo("#/p3/plan/HD-S2", PHONE_APP);
    await until(() => again.choice("HD-S2", 1, "B")?.checked === true, "the phone app's draft, kept with harbor-desk");
    await again.goTo("#/p1", "Contact form");
    assert.equal(again.mainText().includes("Offline drafts"), false, "nothing of harbor-desk under the project now first");
  });

  it("refuses an answer whose project moved under the page, and queues nothing", async () => {
    const shownKey = (await server.call("workspace")).structuredContent.projects[0].key;
    const refused = await reordered.call("answer", { action: "send", project: "p1", projectKey: shownKey, plan: "MS-S1", round: "", revision: "", sendId: "a".repeat(32), answers: [] });
    assert.equal(refused.structuredContent.reason, "project-moved", refused.content[0].text);
    assert.equal(handoffsIn(sample.harbor).length, 1);
  });
});
