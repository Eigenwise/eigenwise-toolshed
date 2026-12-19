import assert from "node:assert/strict";
import { appendFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { startCompanion } from "../companion.mjs";
import { FIXTURES_FOLDER, NO_BOARD, ORCHARD, copyOfOrchard, readingOptionsFor, snapshotOf } from "../fixtures/fixture-boards.mjs";
import { routeOf } from "./server.mjs";

const fixturesBefore = snapshotOf(FIXTURES_FOLDER);
let running;

function ask(port, path, { method = "GET", headers = {} } = {}) {
  return new Promise((resolveAnswer, reject) => {
    const sent = request({ host: "127.0.0.1", port, path, method, headers }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => (body += chunk));
      response.on("end", () => resolveAnswer({ status: response.statusCode, headers: response.headers, body }));
    });
    sent.on("error", reject);
    sent.end();
  });
}

const corsHeadersOf = (answer) => Object.keys(answer.headers).filter((name) => name.startsWith("access-control-"));

before(async () => {
  running = await startCompanion({ roots: [ORCHARD, NO_BOARD], port: 0, readingOptions: readingOptionsFor(ORCHARD) });
});

after(async () => {
  await running.close();
  assert.deepEqual(snapshotOf(FIXTURES_FOLDER), fixturesBefore, "a sample board file changed during the run");
});

describe("the loopback server", () => {
  it("serves the view model of every project it was given", async () => {
    const answer = await ask(running.port, "/api/workspace");
    assert.equal(answer.status, 200);
    assert.match(answer.headers["content-type"], /^application\/json/);
    assert.deepEqual(JSON.parse(answer.body).projects.map((project) => project.id), ["p1", "p2"]);
  });

  it("gives its address on the loopback interface", () => {
    assert.match(running.address, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  });

  it("serves a page at the root", async () => {
    const answer = await ask(running.port, "/");
    assert.equal(answer.status, 200);
    assert.match(answer.headers["content-type"], /^text\/html/);
    assert.ok(answer.headers["content-security-policy"]);
  });

  it("refuses a request whose Host is not its own address and port", async () => {
    for (const host of ["evil.example", `evil.example:${running.port}`, `localhost:${running.port}`, "127.0.0.1"]) {
      const answer = await ask(running.port, "/api/workspace", { headers: { Host: host } });
      assert.equal(answer.status, 403, host);
      assert.equal(answer.body.includes("OR-1"), false);
    }
  });

  it("answers 405 to any method but GET, on any path", async () => {
    for (const [method, path] of [["POST", "/api/workspace"], ["POST", "/"], ["POST", "/nowhere"], ["PUT", "/api/events"], ["DELETE", "/assets/app.js"]]) {
      const answer = await ask(running.port, path, { method });
      assert.equal(answer.status, 405, `${method} ${path}`);
      assert.equal(answer.headers.allow, "GET");
    }
  });

  it("refuses a path outside the assets folder", async () => {
    const paths = ["/assets/../scripts/companion.mjs", "/assets/%2e%2e/scripts/companion.mjs", "/assets/..%2fscripts%2fcompanion.mjs", "/assets/.hidden.css", "/scripts/companion.mjs", "/assets/x/../../package.json", "/api/workspace/../../README.md"];
    for (const path of paths) {
      const answer = await ask(running.port, path);
      assert.equal(answer.status, 404, path);
    }
  });

  it("never sends a CORS header, also when another origin asks", async () => {
    for (const path of ["/", "/api/workspace", "/nowhere"]) {
      const answer = await ask(running.port, path, { headers: { Origin: "http://evil.example" } });
      assert.deepEqual(corsHeadersOf(answer), [], path);
    }
  });
});

describe("routing", () => {
  const expectedHost = "127.0.0.1:4747";
  const routeFor = (method, url, host = expectedHost) => routeOf({ method, url, headers: { host } }, expectedHost).kind;

  it("names the page, the view model, the events and a plain asset", () => {
    assert.deepEqual([routeFor("GET", "/"), routeFor("GET", "/api/workspace"), routeFor("GET", "/api/events?x=1")], ["page", "workspace", "events"]);
    assert.deepEqual(routeOf({ method: "GET", url: "/assets/views/plan.js", headers: { host: expectedHost } }, expectedHost), { kind: "asset", name: "views/plan.js" });
  });

  it("serves no asset of a kind it does not know", () => {
    assert.equal(routeFor("GET", "/assets/run.sh"), "not-found");
  });

  it("refuses the method before anything else, then the Host", () => {
    assert.equal(routeFor("POST", "/", "evil.example"), "method-not-allowed");
    assert.equal(routeFor("GET", "/", "evil.example"), "wrong-host");
  });
});

describe("events", () => {
  let copy;
  let companion;

  before(async () => {
    copy = copyOfOrchard();
    companion = await startCompanion({ roots: [copy.folder], port: 0, readingOptions: readingOptionsFor(copy.folder) });
  });

  after(async () => {
    await companion.close();
    copy.remove();
  });

  function listen(port) {
    const heard = { text: "", stop: () => {} };
    const opened = new Promise((resolveOpened) => {
      const sent = request({ host: "127.0.0.1", port, path: "/api/events" }, (response) => {
        response.setEncoding("utf8");
        response.on("data", (chunk) => (heard.text += chunk));
        resolveOpened();
      });
      sent.on("error", () => {});
      heard.stop = () => sent.destroy();
      sent.end();
    });
    return opened.then(() => heard);
  }

  it("refuses the change stream to a page of another origin, and counts only its own pages", async () => {
    const pagesOpen = async () => (await (await fetch(`http://127.0.0.1:${companion.port}/api/instance`)).json()).pagesOpen;
    const before = await pagesOpen();
    const foreign = await fetch(`http://127.0.0.1:${companion.port}/api/events`, { headers: { Origin: "http://evil.example" }, signal: AbortSignal.timeout(5000) });
    assert.equal(foreign.status, 403);
    assert.equal(await pagesOpen(), before);
    const own = await fetch(`http://127.0.0.1:${companion.port}/api/events`, { headers: { Origin: `http://127.0.0.1:${companion.port}` }, signal: AbortSignal.timeout(5000) });
    assert.equal(own.status, 200);
    assert.equal(await pagesOpen(), before + 1);
    await own.body.cancel();
  });

  it("sends one changed event, naming the project, when a ticket file changes", async () => {
    const heard = await listen(companion.port);
    await wait(100);
    appendFileSync(join(copy.folder, ".sidequest", "tickets", "OR-6.md"), "- 2026-12-07T11:00Z note a person edited this\n");
    await wait(900);
    heard.stop();
    const events = heard.text.split("\n\n").filter((block) => block.startsWith("event: changed"));
    assert.deepEqual(events, ['event: changed\ndata: {"project":"p1"}']);
  });

  it("stays quiet when only a working file beside the board changes", async () => {
    const heard = await listen(companion.port);
    await wait(100);
    writeFileSync(join(copy.folder, ".sidequest", "notes.txt"), "not a board file\n");
    await wait(600);
    heard.stop();
    assert.equal(heard.text.includes("event: changed"), false);
  });
});
