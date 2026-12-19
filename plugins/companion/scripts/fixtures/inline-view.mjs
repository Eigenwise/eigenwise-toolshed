// The inline view as an MCP host runs it: the assembled document's own script in a fake frame, with the test as its
// host passing every tool call on to a real MCP server over stdio. With a storage, the frame keeps what a browser keeps.
// A host that refuses messages answers each ui/message with an error, as a host that takes none from a view does.
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import vm from "node:vm";
import { APP_RESOURCE_URI, appScript } from "../lib/app-document.mjs";
import { elementsUnder, fakeWindow, textUnder } from "./fake-document.mjs";

const JSON_RPC = "2.0";

/** Waits for a condition the view reaches on its own. @param {() => boolean} isDone @param {string} what */
export async function until(isDone, what) {
  for (let tries = 0; tries < 400; tries += 1) {
    if (isDone()) return;
    await wait(25);
  }
  assert.fail(`waited for ${what}`);
}

/** The meta tags of the document the server hands the host, as the host would read them. */
export async function metasOfServedDocument(server) {
  const read = await server.request("resources/read", { uri: APP_RESOURCE_URI });
  const html = read.contents[0].text;
  return Object.fromEntries([...html.matchAll(/<meta name="(companion-[a-z-]+)" content="([^"]*)">/g)].map((match) => [match[1], match[2]]));
}

/** Whether a person sees an element: neither it nor anything around it is hidden. */
export function isShown(element) {
  for (let node = element; node?.getAttribute; node = node.parentNode) if (node.getAttribute("hidden") !== null) return false;
  return true;
}

/**
 * Opens the view in a fake frame, as the workspace tool's call with these arguments would.
 * @param {{ call: Function, request: Function }} server @param {{ toolArguments?: object, storage?: Storage, hash?: string, refusesMessages?: boolean | "error-result" }} [options]
 */
export async function openInlineView(server, { toolArguments = {}, storage, hash = "", refusesMessages = false } = {}) {
  const posted = [];
  let isInitialized = false;
  const frame = fakeWindow({ metas: await metasOfServedDocument(server), storage, hash, onPosted: (message) => hostReceives(message) });
  const reply = (id, result) => setImmediate(() => frame.deliver({ jsonrpc: JSON_RPC, id, result }));
  const refuse = (id) => setImmediate(() => frame.deliver({ jsonrpc: JSON_RPC, id, error: { code: -32601, message: "This host takes no messages from a view." } }));
  // A host takes the message, refuses it with an error, or answers with a result that says it failed.
  const messageAnswers = { false: (id) => reply(id, {}), true: refuse, "error-result": (id) => reply(id, { isError: true, content: [{ type: "text", text: "Not taken." }] }) };
  const HOST = {
    "ui/initialize": (message) => reply(message.id, { protocolVersion: "2026-01-26", hostInfo: { name: "sample-host", version: "1" }, hostCapabilities: {}, hostContext: { theme: "light" } }),
    "ui/notifications/initialized": () => {
      isInitialized = true;
    },
    "tools/call": async (message) => reply(message.id, await server.call(message.params.name, message.params.arguments)),
    "ui/message": (message) => messageAnswers[String(refusesMessages)](message.id),
  };
  function hostReceives(message) {
    posted.push(message);
    HOST[message.method]?.(message);
  }
  frame.window.fetch = () => Promise.reject(new Error("A host frame has no fetch to the companion."));
  vm.runInContext(appScript(), vm.createContext(frame.window));
  await until(() => isInitialized, "the view to finish ui/initialize");
  const opening = await server.call("workspace", toolArguments);
  frame.deliver({ jsonrpc: JSON_RPC, method: "ui/notifications/tool-input", params: { arguments: toolArguments } });
  frame.deliver({ jsonrpc: JSON_RPC, method: "ui/notifications/tool-result", params: opening });
  const elements = () => elementsUnder(frame.app);
  const view = {
    frame,
    posted,
    text: () => textUnder(frame.app),
    /** The text of the screen itself, inside the frame. */
    mainText: () => textUnder(elements().find((element) => element.tagName === "MAIN") ?? frame.app),
    heading: () => textUnder(elements().find((element) => element.tagName === "H1") ?? frame.app),
    find: (tag, test) => elements().find((element) => element.tagName === tag && test(element)),
    shownButton: (label) => elements().find((element) => element.tagName === "BUTTON" && textUnder(element) === label && isShown(element)),
    linkedTickets: () => [...new Set(elements().filter((element) => element.tagName === "A").map((element) => /\/ticket\/(.+)$/.exec(element.getAttribute("href") ?? "")?.[1]).filter(Boolean))].sort(),
    /** Goes to a place inside the view, as a pressed link does, and waits for it to draw. */
    async goTo(where, drawn) {
      frame.goTo(where);
      await until(() => view.text().includes(drawn), `${where} to show ${drawn}`);
    },
    /** The radio of a question's choice, by plan, question and letter. */
    choice: (planId, index, letter) => view.find("INPUT", (element) => element.getAttribute("name") === `${planId}-question-${index}` && element.value === letter),
    pick(planId, index, letter) {
      const radio = view.choice(planId, index, letter);
      assert.ok(radio && isShown(radio), `${planId} question ${index} ${letter} is shown`);
      radio.checked = true;
      radio.onchange({ target: radio });
    },
  };
  await until(() => elements().some((element) => element.tagName === "H1"), "the view to draw the workspace");
  return view;
}
