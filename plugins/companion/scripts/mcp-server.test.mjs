// The MCP server driven over stdio, as a host drives it, on disposable sample projects: a real git repository with two
// worktrees in a temporary folder. The board's files read byte for byte the same after everything the server does.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { startCompanion } from "./companion.mjs";
import { snapshotOf } from "./fixtures/fixture-boards.mjs";
import { startMcpServer } from "./fixtures/mcp-client.mjs";
import { NORTH_BRANCH, SOUTH_BRANCH, twoCheckoutProject } from "./fixtures/two-checkouts.mjs";

const COMPANION = fileURLToPath(new URL("./companion.mjs", import.meta.url));
const RESOURCE = "ui://toolshed-companion/workspace.html";

function filesIn(folder) {
  try {
    return readdirSync(folder).sort();
  } catch {
    return [];
  }
}

const planIn = (workspace, id) => workspace.projects[0].plans.find((plan) => plan.id === id);

async function planNow(server, id) {
  return planIn((await server.call("workspace")).structuredContent, id);
}

const sendFor = (plan, sendId, change = {}) => ({ action: "send", project: "p1", plan: plan.id, round: plan.round, revision: plan.revision, sendId, ...change });

async function queue(server, id, sendId, letter = "A") {
  const plan = await planNow(server, id);
  const result = await server.call("answer", sendFor(plan, sendId, { answers: [{ index: 1, letter }] }));
  assert.equal(result.isError, undefined, result.content[0].text);
  return result;
}

const handoffState = (plan, code) => plan.handoffs.find((handoff) => handoff.pickupCode === code)?.state;

describe("a host that draws MCP Apps", () => {
  let project;
  let server;

  before(async () => {
    project = twoCheckoutProject();
    server = await startMcpServer([project.main], { ui: true });
  });

  after(async () => {
    await server.stop();
    project.remove();
  });

  it("gets the workspace tool with the view's address, and the answer tool for the view only", async () => {
    const { tools } = await server.request("tools/list");
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
    assert.deepEqual(Object.keys(byName).sort(), ["answer", "take_answer", "workspace"]);
    assert.equal(byName.workspace._meta.ui.resourceUri, RESOURCE);
    assert.deepEqual(byName.answer._meta.ui.visibility, ["app"]);
    assert.equal(byName.take_answer._meta, undefined);
  });

  it("reads one self-contained text/html;profile=mcp-app document that reaches no outside origin", async () => {
    const { resources } = await server.request("resources/list");
    assert.deepEqual(resources.map((resource) => [resource.uri, resource.mimeType]), [[RESOURCE, "text/html;profile=mcp-app"]]);
    const [content] = (await server.request("resources/read", { uri: RESOURCE })).contents;
    assert.equal(content.mimeType, "text/html;profile=mcp-app");
    // The SVG namespace is the name a drawing element is made under, never an address the view fetches.
    const page = content.text.replaceAll('"http://www.w3.org/2000/svg"', '""');
    assert.match(page, /^<!DOCTYPE html>/);
    assert.ok(page.includes('<meta name="companion-host" content="mcp-app">'));
    for (const outside of [/https?:\/\//i, /\bsrc\s*=/i, /<link\b/i, /@import/i, /^\s*import\s/m, /import\.meta/, /@font-face/i]) {
      assert.doesNotMatch(page, outside);
    }
    const styles = /<style>([\s\S]*)<\/style>/.exec(page)[1];
    assert.doesNotMatch(styles, /url\(/i, "no font or image to fetch");
  });
});

describe("a host that draws nothing", () => {
  let project;
  let server;

  before(async () => {
    project = twoCheckoutProject();
    server = await startMcpServer([project.main]);
  });

  after(async () => {
    await server.stop();
    project.remove();
  });

  it("gets the same workspace tool with no view, and no answer tool or view to read", async () => {
    const { tools } = await server.request("tools/list");
    assert.deepEqual(tools.map((tool) => [tool.name, tool._meta]), [["workspace", undefined], ["take_answer", undefined]]);
    assert.deepEqual((await server.request("resources/list")).resources, []);
    const unread = await server.exchange("resources/read", { uri: RESOURCE });
    assert.ok(unread.error);
    const answered = await server.exchange("tools/call", { name: "answer", arguments: {} });
    assert.ok(answered.error, "the view's own tool is not there without a view");
  });

  it("answers in text: what waits on the person, and for which branch", async () => {
    const result = await server.call("workspace");
    const text = result.content[0].text;
    assert.match(text, /^3 features wait for you\.\n\nshop \(p1\)/);
    assert.match(text, /Waits on you \(3\):/);
    assert.ok(text.includes(`Receipt emails (SH-S1): 1 open question · branch ${NORTH_BRANCH}, worktree shop-north (observed)`), text);
    assert.ok(text.includes(`Receipt emails (SH-S2): 1 open question · branch ${SOUTH_BRANCH}, worktree shop-south (observed)`), text);
    assert.ok(text.includes("Gift cards (SH-S3): 1 open question · owner not recorded"), text);
    assert.equal(result.structuredContent.version, 1);
    assert.ok(text.split("\n").length < 40, "under a screen");
  });

  it("shows one plan by id, its question lettered as the page letters it", async () => {
    const text = (await server.call("workspace", { id: "SH-S3" })).content[0].text;
    assert.ok(text.includes("1. Do gift cards expire?"), text);
    assert.ok(text.includes("A. Never (recommended)"), text);
    assert.ok(text.includes("B. After a year"), text);
    assert.ok(text.includes("Owner: not recorded."), text);
  });
});

describe("two servers on one board, in two worktrees", () => {
  let project;
  let north;
  let south;
  let boardBefore;
  let northCode;
  let southCode;

  before(async () => {
    project = twoCheckoutProject();
    boardBefore = snapshotOf(project.board);
    north = await startMcpServer([project.north], { ui: true, cwd: project.north });
    south = await startMcpServer([project.south], { ui: true, cwd: project.south });
  });

  after(async () => {
    await north.stop();
    await south.stop();
    project.remove();
  });

  it("queues each of two same-titled plans as its own handoff, addressed to its own checkout", async () => {
    const first = await queue(north, "SH-S1", "send-north-0001");
    const second = await queue(north, "SH-S2", "send-south-0001");
    northCode = first.structuredContent.handoff.pickupCode;
    southCode = second.structuredContent.handoff.pickupCode;
    assert.notEqual(northCode, southCode);
    assert.deepEqual(first.structuredContent.handoff.intendedOwner, { known: true, branch: NORTH_BRANCH, worktree: "shop-north", basis: "observed" });
    assert.deepEqual(second.structuredContent.handoff.intendedOwner, { known: true, branch: SOUTH_BRANCH, worktree: "shop-south", basis: "observed" });
    assert.equal(first.structuredContent.place.offerHere, true);
    assert.equal(second.structuredContent.place.offerHere, false);
    assert.ok(second.content[0].text.includes(`Queued under ${southCode} in shop/.claude/companion/handoffs/${southCode}.json`), second.content[0].text);
    assert.deepEqual(filesIn(project.handoffFolder), [".gitignore", `${northCode}.json`, `${southCode}.json`].sort());
  });

  it("lists queued answers by code in the text and takes none of them", async () => {
    const text = (await south.call("workspace")).content[0].text;
    assert.ok(text.includes(`${northCode} answers Receipt emails (SH-S1, queued, not yet picked up)`), text);
    assert.ok(text.includes(`Say: Take the companion answer ${southCode}.`), text);
    assert.ok(!filesIn(project.handoffFolder).some((name) => name.endsWith(".taken.json")));
  });

  it("refuses, from the second worktree, an answer addressed to the first, naming both branches", async () => {
    const refused = await south.call("take_answer", { code: northCode });
    assert.equal(refused.isError, true);
    assert.equal(refused.structuredContent.reason, "other-checkout");
    const message = refused.content[0].text;
    assert.ok(message.includes(`branch ${NORTH_BRANCH}, worktree shop-north`), message);
    assert.ok(message.includes(`branch ${SOUTH_BRANCH}, worktree shop-south`), message);
    assert.ok(!filesIn(project.handoffFolder).includes(`${northCode}.taken.json`));
  });

  it("is taken by the first exactly once, with a receipt naming its checkout and the answers in text and data", async () => {
    const taken = await north.call("take_answer", { code: northCode });
    assert.equal(taken.isError, undefined, taken.content[0].text);
    const text = taken.content[0].text;
    assert.ok(text.startsWith(`Taken: ${northCode}, the answer to Receipt emails (SH-S1) in shop (p1).`), text);
    assert.ok(text.includes("1. Plain text or HTML?\n   Picked A: Plain text first"), text);
    assert.ok(text.includes("Record these on the board yourself"), text);
    assert.deepEqual([taken.structuredContent.handoff.receipt.byBranch, taken.structuredContent.handoff.receipt.byWorktree], [NORTH_BRANCH, "shop-north"]);
    assert.ok(filesIn(project.handoffFolder).includes(`${northCode}.taken.json`));

    for (const again of [north, south]) {
      const refused = await again.call("take_answer", { code: northCode });
      assert.equal(refused.structuredContent.reason, "already-taken");
      assert.ok(refused.content[0].text.includes(`already taken at ${taken.structuredContent.handoff.receipt.takenAt} from the checkout on branch ${NORTH_BRANCH}, worktree shop-north`), refused.content[0].text);
    }
  });

  it("leaves the other same-titled plan's answer queued", async () => {
    const workspace = (await north.call("workspace")).structuredContent;
    assert.equal(handoffState(planIn(workspace, "SH-S1"), northCode), "taken");
    assert.equal(handoffState(planIn(workspace, "SH-S2"), southCode), "queued");
    const taken = await south.call("take_answer", { code: southCode });
    assert.equal(taken.isError, undefined, taken.content[0].text);
  });

  it("has no call that takes more than one, or one by project or plan alone", async () => {
    const { tools } = await north.request("tools/list");
    const take = tools.find((tool) => tool.name === "take_answer");
    assert.deepEqual(take.inputSchema.required, ["code"]);
    assert.equal(take.inputSchema.properties.code.type, "string");
    assert.equal(take.inputSchema.additionalProperties, false);
    assert.deepEqual(tools.filter((tool) => /take/i.test(tool.name)).map((tool) => tool.name), ["take_answer"]);
    for (const args of [{ code: [northCode, southCode] }, { code: `${northCode},${southCode}` }, { project: "p1" }, { code: "*" }]) {
      const refused = await north.call("take_answer", args);
      assert.equal(refused.isError, true, JSON.stringify(args));
      assert.equal(refused.structuredContent.reason, "not-a-code", JSON.stringify(args));
    }
  });

  it("left every board file byte for byte as it was", () => {
    assert.deepEqual(snapshotOf(project.board), boardBefore);
  });
});

describe("a second, different answer to one round", () => {
  let project;
  let server;
  let companion;

  before(async () => {
    project = twoCheckoutProject();
    server = await startMcpServer([project.main], { ui: true });
    companion = await startCompanion({ roots: [project.main], port: 0 });
  });

  after(async () => {
    await server.stop();
    await companion.close();
    project.remove();
  });

  it("is refused over the tool exactly as over HTTP", async () => {
    const first = await queue(server, "SH-S3", "send-first-0001", "A");
    const code = first.structuredContent.handoff.pickupCode;
    const plan = await planNow(server, "SH-S3");
    const overTool = await server.call("answer", sendFor(plan, "send-other-0002", { answers: [{ index: 1, letter: "B" }] }));

    const origin = `http://127.0.0.1:${companion.port}`;
    const page = await (await fetch(`${origin}/`)).text();
    const token = /<meta name="companion-token" content="([^"]+)">/.exec(page)[1];
    const { action: _action, ...body } = sendFor(plan, "send-other-0003", { answers: [{ index: 1, letter: "B" }] });
    const overHttp = await fetch(`${origin}/api/answers`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin, "X-Companion-Token": token }, body: JSON.stringify(body) });
    const httpBody = await overHttp.json();

    assert.equal(overTool.isError, true);
    assert.equal(overHttp.status, 409);
    assert.deepEqual(
      { reason: overTool.structuredContent.reason, message: overTool.structuredContent.message, pickupCode: overTool.structuredContent.pickupCode },
      { reason: httpBody.reason, message: httpBody.message, pickupCode: httpBody.pickupCode },
    );
    assert.equal(overTool.structuredContent.reason, "round-has-answer");
    assert.equal(overTool.structuredContent.pickupCode, code);
    assert.deepEqual(filesIn(project.handoffFolder), [".gitignore", `${code}.json`]);
  });
});

describe("an answer queued at an old revision", () => {
  let project;
  let server;

  before(async () => {
    project = twoCheckoutProject();
    server = await startMcpServer([project.main], { ui: true });
  });

  after(async () => {
    await server.stop();
    project.remove();
  });

  it("is refused at take when the questions moved", async () => {
    const code = (await queue(server, "SH-S3", "send-gift-0001")).structuredContent.handoff.pickupCode;
    project.editBoard("stories/SH-S3.md", "Do gift cards expire?", "Do gift cards ever expire?");
    const refused = await server.call("take_answer", { code });
    assert.equal(refused.structuredContent.reason, "questions-moved");
    assert.ok(!filesIn(project.handoffFolder).includes(`${code}.taken.json`));
  });

  it("is refused at take when only the scope moved under the same questions", async () => {
    const code = (await queue(server, "SH-S1", "send-north-0001")).structuredContent.handoff.pickupCode;
    project.editBoard("tickets/SH-1.md", "The work of SH-1.", "The work of SH-1, now with refunds.");
    const moved = await planNow(server, "SH-S1");
    assert.equal(handoffState(moved, code), "stale");
    const refused = await server.call("take_answer", { code });
    assert.equal(refused.structuredContent.reason, "scope-moved");
    assert.match(refused.content[0].text, /questions of SH-S1 are the same, but what the plan would start changed/);
  });
});

describe("with the owner not recorded", () => {
  let project;
  let server;

  before(async () => {
    project = twoCheckoutProject();
    server = await startMcpServer([project.south], { ui: true });
  });

  after(async () => {
    await server.stop();
    project.remove();
  });

  it("says where it is queued and under which code, and may be taken from any checkout by that code, with a receipt that says so", async () => {
    const queued = await queue(server, "SH-S3", "send-gift-0001");
    const code = queued.structuredContent.handoff.pickupCode;
    assert.ok(queued.content[0].text.includes(`Queued under ${code} in shop/.claude/companion/handoffs/${code}.json, for owner not recorded.`), queued.content[0].text);
    assert.ok(queued.content[0].text.includes(`Take the companion answer ${code}.`));
    const taken = await server.call("take_answer", { code });
    assert.equal(taken.structuredContent.handoff.receipt.ownerNotRecorded, true);
    assert.match(taken.content[0].text, /Its owner was not recorded, so it was taken here by its code\./);
  });
});

describe("started read-only", () => {
  it("answers the workspace but takes no answer and writes nothing", async () => {
    const project = twoCheckoutProject();
    const before = snapshotOf(project.board);
    const server = await startMcpServer([project.main], { ui: true, readOnly: true });
    try {
      const plan = await planNow(server, "SH-S3");
      const answered = await server.call("answer", sendFor(plan, "send-read-only-01", { answers: [{ index: 1, letter: "A" }] }));
      const taken = await server.call("take_answer", { code: "ABCDEF" });
      assert.deepEqual([answered.structuredContent.reason, taken.structuredContent.reason], ["read-only", "read-only"]);
      const text = (await server.call("workspace")).content[0].text;
      assert.match(text, /^3 features wait for you\.\n\nshop \(p1\), read-only\n/);
      assert.ok(text.includes("Next: View 1 open question: Receipt emails (SH-S1)"), text);
      assert.equal(/Next: Answer/.test(text), false);
      assert.equal(existsSync(join(project.main, ".claude")), false);
      assert.deepEqual(snapshotOf(project.board), before);
    } finally {
      await server.stop();
      project.remove();
    }
  });
});

describe("--text", () => {
  it("prints the same summary in a terminal and starts nothing", () => {
    const project = twoCheckoutProject();
    try {
      const ran = spawnSync(process.execPath, [COMPANION, "--text", "--root", project.main], { encoding: "utf8", timeout: 30000 });
      assert.equal(ran.status, 0, ran.stderr);
      assert.match(ran.stdout, /^3 features wait for you\.\n\nshop \(p1\)\n/);
      assert.ok(ran.stdout.includes(`Receipt emails (SH-S1): 1 open question · branch ${NORTH_BRANCH}, worktree shop-north (observed)`), ran.stdout);
      assert.doesNotMatch(ran.stdout, /http:\/\//);
      assert.equal(existsSync(join(project.main, ".claude")), false);
    } finally {
      project.remove();
    }
  });
});

describe("the page of a companion started beside the MCP server", () => {
  let project;
  let server;
  let companion;
  let stream;

  before(async () => {
    project = twoCheckoutProject();
    server = await startMcpServer([project.main], { ui: true });
    companion = await startCompanion({ roots: [project.main], port: 0 });
    const events = await fetch(`http://127.0.0.1:${companion.port}/api/events`);
    stream = { reader: events.body.getReader(), heard: "" };
  });

  after(async () => {
    await stream.reader.cancel();
    await server.stop();
    await companion.close();
    project.remove();
  });

  async function nextChange() {
    const decoder = new TextDecoder();
    while (!stream.heard.includes("event: changed")) {
      const { value, done } = await stream.reader.read();
      if (done) assert.fail("the stream ended before a change was heard");
      stream.heard += decoder.decode(value);
    }
    stream.heard = "";
  }

  it("hears an answer queued and taken by another process, from a handoff folder made after it started", { timeout: 20000 }, async () => {
    const queuedHeard = nextChange();
    const code = (await queue(server, "SH-S3", "send-gift-0001")).structuredContent.handoff.pickupCode;
    await queuedHeard;
    const takenHeard = nextChange();
    await server.call("take_answer", { code });
    await takenHeard;
    const workspace = await (await fetch(`http://127.0.0.1:${companion.port}/api/workspace`)).json();
    assert.equal(handoffState(planIn(workspace, "SH-S3"), code), "taken");
  });
});

describe("two takes of one handoff at the same moment", () => {
  let project;
  let first;
  let second;

  before(async () => {
    project = twoCheckoutProject();
    first = await startMcpServer([project.north], { ui: true, cwd: project.north });
    second = await startMcpServer([project.north], { ui: true, cwd: project.north });
  });

  after(async () => {
    await first.stop();
    await second.stop();
    project.remove();
  });

  it("succeeds once and refuses the other, leaving one receipt", async () => {
    const code = (await queue(first, "SH-S1", "send-race-0001")).structuredContent.handoff.pickupCode;
    const answers = await Promise.all([first.call("take_answer", { code }), second.call("take_answer", { code })]);
    assert.equal(answers.filter((answer) => answer.isError === undefined).length, 1, JSON.stringify(answers.map((answer) => answer.content[0].text)));
    const refused = answers.find((answer) => answer.isError === true);
    assert.equal(refused.structuredContent.reason, "already-taken");
    assert.equal(filesIn(project.handoffFolder).filter((name) => name.endsWith(".taken.json")).length, 1);
  });
});
