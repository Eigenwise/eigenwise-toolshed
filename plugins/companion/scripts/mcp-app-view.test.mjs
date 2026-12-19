// The inline view as an MCP host runs it: the assembled document's own script, in a frame with no storage and no fetch,
// talking only to its parent. The test plays the host and passes every tool call on to the real MCP server over stdio,
// on a disposable sample project. A Send never says anything to the conversation; only a separate press does, and only
// when the answer tool said this companion runs in the checkout the answer is addressed to, or no owner is on file.
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { after, before, describe, it } from "node:test";
import vm from "node:vm";
import { elementsUnder, fakeWindow, textUnder } from "./fixtures/fake-document.mjs";
import { copyOfOrchard } from "./fixtures/fixture-boards.mjs";
import { openInlineView } from "./fixtures/inline-view.mjs";
import { startMcpServer } from "./fixtures/mcp-client.mjs";
import { twoCheckoutProject } from "./fixtures/two-checkouts.mjs";
import { APP_RESOURCE_URI, appScript } from "./lib/app-document.mjs";

const JSON_RPC = "2.0";

async function until(isDone, what) {
  for (let tries = 0; tries < 400; tries += 1) {
    if (isDone()) return;
    await wait(25);
  }
  assert.fail(`waited for ${what}`);
}

/** The meta tags of the document the server hands the host, as the host would read them. */
async function metasOfServedDocument(server) {
  const read = await server.request("resources/read", { uri: APP_RESOURCE_URI });
  const html = read.contents[0].text;
  return Object.fromEntries([...html.matchAll(/<meta name="(companion-[a-z-]+)" content="([^"]*)">/g)].map((match) => [match[1], match[2]]));
}

/** Whether a person sees an element: neither it nor anything around it is hidden. */
function isShown(element) {
  for (let node = element; node; node = node.parentNode) if (node.getAttribute?.("hidden") !== null && node.getAttribute) return false;
  return true;
}

/** Opens the view in a fake frame, with the test as its host, as the workspace tool's call with these arguments would. */
async function openView(server, toolArguments = {}) {
  const posted = [];
  let fetchCalls = 0;
  let isInitialized = false;
  const frame = fakeWindow({ metas: await metasOfServedDocument(server), onPosted: (message) => hostReceives(message) });
  const reply = (id, result) => setImmediate(() => frame.deliver({ jsonrpc: JSON_RPC, id, result }));
  const HOST = {
    "ui/initialize": (message) => reply(message.id, { protocolVersion: "2026-01-26", hostInfo: { name: "sample-host", version: "1" }, hostCapabilities: {}, hostContext: { theme: "dark" } }),
    "ui/notifications/initialized": () => {
      isInitialized = true;
    },
    "tools/call": async (message) => reply(message.id, await server.call(message.params.name, message.params.arguments)),
    "ui/message": (message) => reply(message.id, {}),
  };
  function hostReceives(message) {
    posted.push(message);
    HOST[message.method]?.(message);
  }
  frame.window.fetch = () => {
    fetchCalls += 1;
    return Promise.reject(new Error("A host frame has no fetch to the companion."));
  };
  vm.runInContext(appScript(), vm.createContext(frame.window));
  await until(() => isInitialized, "the view to finish ui/initialize");
  const opening = await server.call("workspace", toolArguments);
  frame.deliver({ jsonrpc: JSON_RPC, method: "ui/notifications/tool-input", params: { arguments: toolArguments } });
  frame.deliver({ jsonrpc: JSON_RPC, method: "ui/notifications/tool-result", params: opening });
  const view = {
    frame,
    posted,
    fetchCalls: () => fetchCalls,
    text: () => textUnder(frame.app),
    sent: (method) => posted.filter((message) => message.method === method),
    find: (tag, test) => elementsUnder(frame.app).find((element) => element.tagName === tag && test(element)),
    button: (label) => view.find("BUTTON", (element) => textUnder(element) === label),
    shownButton: (label) => view.find("BUTTON", (element) => textUnder(element) === label && isShown(element)),
  };
  await until(() => view.text().includes("shop"), "the view to draw the workspace");
  return view;
}

/** Picks the first answer to a plan's first question, steps on to the last step and presses Send, as a person would. */
async function answerAndSend(view, planId) {
  const radio = view.find("INPUT", (element) => element.getAttribute("name") === `${planId}-question-1` && element.value === "A");
  assert.ok(radio && isShown(radio), `the first answer of ${planId} is drawn and shown`);
  radio.checked = true;
  radio.onchange({ target: radio });
  const send = view.shownButton("Submit answer");
  assert.ok(send && send.getAttribute("disabled") === null, "Submit answer is shown beside the question and can be pressed");
  assert.match(view.text(), /What Submit answer sendsFor Receipt emails in shop:|What Submit answer sendsFor Gift cards in shop:/, "the project and the feature are named in what is sent");
  send.onclick({});
  await until(() => /Queued, not yet picked up [A-Z2-9]{6}/.test(view.text()), "the answer to be queued");
  const code = /Queued, not yet picked up ([A-Z2-9]{6})/.exec(view.text())[1];
  await until(() => view.sent("tools/call").some((message) => message.params.name === "workspace"), "the view to read the workspace again");
  await wait(100);
  return code;
}

describe("the inline view in an MCP host", () => {
  let project;
  let server;

  before(async () => {
    project = twoCheckoutProject();
    server = await startMcpServer([project.north], { ui: true, cwd: project.north });
  });

  after(async () => {
    await server.stop();
    project.remove();
  });

  it("draws from the tool-result message alone, with the page's fetch never called", async () => {
    const view = await openView(server);
    assert.ok(view.text().includes("Gift cards"));
    assert.ok(view.text().includes("Receipt emails"));
    const links = view.frame.app && [...elementsUnder(view.frame.app)].filter((element) => element.tagName === "A").map((element) => textUnder(element));
    // It opens on the overview. Only the two features that share a name are told apart by their id; every other name
    // stands alone.
    assert.ok(links.includes("Gift cardsWaiting for you"), links.join(" | "));
    assert.deepEqual(links.filter((text) => /SH-S?\d/.test(text)).sort(), ["Receipt emails SH-S1Waiting for you", "Receipt emails SH-S2Waiting for you"]);
    assert.equal(view.fetchCalls(), 0);
    assert.deepEqual(view.sent("tools/call"), [], "nothing was asked of the host before the view drew");
    assert.equal(view.frame.window.document.documentElement.getAttribute("data-theme"), "dark");
    assert.ok(view.sent("ui/notifications/size-changed").length > 0);
  });

  it("with the owner not recorded, a Send says nothing to the conversation; a separate press then asks it to take that one code", async () => {
    const view = await openView(server, { id: "SH-S3" });
    const code = await answerAndSend(view, "SH-S3");
    assert.deepEqual(view.sent("ui/message"), []);
    assert.ok(view.text().includes(`Under code ${code} in shop/.claude/companion/handoffs/${code}.json.`), view.text());
    const press = view.button("Take it in this conversation");
    assert.ok(press, "the separate press is offered");
    press.onclick({});
    await until(() => view.sent("ui/message").length === 1, "the press to ask the conversation");
    assert.deepEqual(view.sent("ui/message")[0].params, { role: "user", content: [{ type: "text", text: `Take the companion answer ${code}.` }] });
    assert.ok(view.text().includes(`Passed to this conversation as "Take the companion answer ${code}.". It shows as picked up once a session takes it.`));
    assert.equal(view.fetchCalls(), 0);
  });

  it("with the server in another checkout than the owner's, a Send says nothing to the conversation and offers no press", async () => {
    const view = await openView(server, { id: "SH-S2" });
    const code = await answerAndSend(view, "SH-S2");
    assert.deepEqual(view.sent("ui/message"), []);
    assert.equal(view.button("Take it in this conversation"), undefined);
    assert.ok(view.text().includes(`Under code ${code} in shop/.claude/companion/handoffs/${code}.json.`), view.text());
    assert.ok(view.text().includes(`Take the companion answer ${code}.`));
    assert.ok(view.text().includes("worktree shop-south"), "the queued answer says the checkout it is addressed to");
    assert.equal(view.fetchCalls(), 0);
  });

  it("in the checkout the answer is addressed to, still sends nothing on Send, and offers the press", async () => {
    const view = await openView(server, { id: "SH-S1" });
    await answerAndSend(view, "SH-S1");
    assert.deepEqual(view.sent("ui/message"), []);
    assert.ok(view.button("Take it in this conversation"));
  });
});

describe("a plan's picture and previews in the inline view", () => {
  let orchard;
  let server;

  before(async () => {
    orchard = copyOfOrchard();
    server = await startMcpServer([orchard.folder], { ui: true, readOnly: true });
  });

  after(async () => {
    await server.stop();
    orchard.remove();
  });

  const classesUnder = (view) => elementsUnder(view.frame.app).map((element) => element.getAttribute("class") ?? "");
  const figuresOf = (view) => elementsUnder(view.frame.app).filter((element) => element.getAttribute("role") === "img");

  it("shows no chain for a plan whose picture has Current and Proposed lines, and its saved step strips draw no box", async () => {
    const view = await openInlineView(server, { toolArguments: { id: "OR-S5" } });
    await until(() => view.text().includes("How should the amount reach the card reader?"), "the plan's question");
    assert.equal(classesUnder(view).some((name) => /\b(lanes?|sketch|choice-picture)\b/.test(name)), false);
    assert.deepEqual(figuresOf(view), []);
    for (const words of ["Proposed, provisional", "Clerk types the amount", "Cable driver", "\u2192"]) assert.equal(view.text().includes(words), false, words);
    assert.ok(view.text().includes("Straight from the till") && view.text().includes("Nothing new to run, but each till needs its own driver."));
  });

  it("shows each choice's ranked preview of the same items, the winner first with its reason", async () => {
    const view = await openInlineView(server, { toolArguments: { id: "OR-S6" } });
    await until(() => view.text().includes("Which product should top the restock list?"), "the plan's question");
    assert.deepEqual(figuresOf(view).map((figure) => figure.getAttribute("aria-label")), [
      "A preview: Apples first, Sells 40 a day, the fastest; then Pears (25 a day), Plums (12 a day), Cherries (6 a day).",
      "A preview: Cherries first, Only 3 left, the fewest; then Plums (8 left), Apples (20 left), Pears (35 left).",
    ]);
  });
});

describe("the inline view from a read-only MCP server", () => {
  let project;
  let server;

  before(async () => {
    project = twoCheckoutProject();
    server = await startMcpServer([project.north], { ui: true, readOnly: true, cwd: project.north });
  });

  after(async () => {
    await server.stop();
    project.remove();
  });

  it("is marked read-only in the document it serves, and offers no Send at any step", async () => {
    assert.equal((await metasOfServedDocument(server))["companion-read-only"], "yes");
    const overview = await openView(server);
    const word = elementsUnder(overview.frame.app).find((element) => element.getAttribute("class") === "read-only-word");
    assert.equal(word && textUnder(word), "read-only", "one quiet word says the mode");
    const leads = elementsUnder(overview.frame.app).filter((element) => element.tagName === "A" && /\/plan\//.test(element.getAttribute("href") ?? "")).map((element) => textUnder(element));
    assert.ok(leads.length > 0, "the waiting rows lead to their questions");
    assert.equal(leads.some((text) => /answer/i.test(text)), false, "no press promises an answer");
    const view = await openView(server, { id: "SH-S3" });
    assert.equal(view.shownButton("Submit answer"), undefined);
    assert.equal(view.button("Submit answer"), undefined);
    assert.ok(view.text().includes("started read-only, so it takes no answers"));
  });
});
