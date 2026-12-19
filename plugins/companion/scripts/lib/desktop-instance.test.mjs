import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";
import { startCompanion } from "../companion.mjs";
import { copyOfOrchard, readingOptionsFor } from "../fixtures/fixture-boards.mjs";
import {
  findInstanceFor,
  findInstanceOnPort,
  instanceFilesIn,
  instanceRecordOf,
  isProcessAlive,
  removeInstance,
  sameRoots,
  writeInstance,
} from "./desktop-instance.mjs";

const COMPANION = fileURLToPath(new URL("../companion.mjs", import.meta.url));
const temporary = mkdtempSync(join(tmpdir(), "companion-instances-"));
const instanceFolderIn = (temporaryFolder) => join(temporaryFolder, "toolshed-companion", "instances");
let folderCount = 0;
const freshFolder = () => join(temporary, `instances-${(folderCount += 1)}`);

after(() => rmSync(temporary, { recursive: true, force: true }));

const ALWAYS_LIVE = { isProcessAlive: () => true, answersAs: async () => true };

describe("an instance file", () => {
  it("is written with the process, port, id and folders, and removed only by its own instance", () => {
    const folder = freshFolder();
    const record = instanceRecordOf({ port: 4800, instanceId: "first", roots: ["/a"], kind: "desktop", readOnly: false });
    writeInstance(folder, record);
    writeInstance(folder, { ...record, instanceId: "second" });
    assert.deepEqual(JSON.parse(readFileSync(join(folder, "first.json"), "utf8")), record);
    assert.equal(record.pid, process.pid);
    removeInstance(folder, "first");
    assert.deepEqual(instanceFilesIn(folder).map((file) => file.record?.instanceId), ["second"]);
  });

  it("is stale when its process is gone or its port answers with another id, and a stale file is removed", async () => {
    const folder = freshFolder();
    const base = instanceRecordOf({ port: 4800, instanceId: "gone", roots: ["/a"], kind: "terminal", readOnly: false });
    writeInstance(folder, base);
    writeInstance(folder, { ...base, instanceId: "other-answer", port: 4801 });
    writeInstance(folder, { ...base, instanceId: "live", port: 4802 });
    writeFileSync(join(folder, "broken.json"), "{");
    const checks = { isProcessAlive: () => true, answersAs: async (port, id) => port !== 4800 && id === "live" };
    const live = await findInstanceFor(folder, ["/a"], checks);
    assert.equal(live?.instanceId, "live");
    assert.deepEqual(instanceFilesIn(folder).map((file) => file.record?.instanceId), ["live"]);
  });

  it("whose process is gone is stale before its port is even asked", async () => {
    const folder = freshFolder();
    writeInstance(folder, instanceRecordOf({ port: 4800, instanceId: "dead", roots: ["/a"], kind: "terminal", readOnly: false }));
    let asked = false;
    const checks = { isProcessAlive: () => false, answersAs: async () => (asked = true) };
    assert.equal(await findInstanceFor(folder, ["/a"], checks), undefined);
    assert.equal(asked, false);
    assert.deepEqual(instanceFilesIn(folder), []);
  });

  it("is found for the same folders in any order, and by its port", async () => {
    const folder = freshFolder();
    writeInstance(folder, instanceRecordOf({ port: 4810, instanceId: "pair", roots: ["/a", "/b"], kind: "desktop", readOnly: false }));
    assert.equal((await findInstanceFor(folder, ["/b", "/a"], ALWAYS_LIVE))?.instanceId, "pair");
    assert.equal(await findInstanceFor(folder, ["/a"], ALWAYS_LIVE), undefined);
    assert.equal((await findInstanceOnPort(folder, 4810, ALWAYS_LIVE))?.instanceId, "pair");
    assert.equal(await findInstanceOnPort(folder, 4811, ALWAYS_LIVE), undefined);
  });

  it("compares folders as the system does", () => {
    assert.equal(sameRoots(["C:\\Work\\A"], ["c:\\work\\a"], "win32"), true);
    assert.equal(sameRoots(["/work/A"], ["/work/a"], "linux"), false);
  });

  it("tells a running process from one that is not", () => {
    assert.equal(isProcessAlive(process.pid), true);
    assert.equal(isProcessAlive(2 ** 22 + 12345), false);
  });
});

describe("a running companion's instance", () => {
  it("is on file while it runs, answers GET /api/instance with its id, and is gone after closing", async () => {
    const copy = copyOfOrchard();
    const folder = freshFolder();
    const running = await startCompanion({ roots: [copy.folder], port: 0, readOnly: true, readingOptions: readingOptionsFor(copy.folder), instanceFolder: folder });
    try {
      const answer = await fetch(`http://127.0.0.1:${running.port}/api/instance`);
      assert.deepEqual(await answer.json(), { instanceId: running.instanceId });
      assert.equal(answer.headers.get("access-control-allow-origin"), null);
      const found = await findInstanceFor(folder, [copy.folder]);
      assert.equal(found?.port, running.port);
      assert.equal(found?.readOnly, true);
    } finally {
      await running.close();
      copy.remove();
    }
    assert.deepEqual(instanceFilesIn(folder), []);
  });

  it("refuses GET /api/instance under another Host, like every route", async () => {
    const copy = copyOfOrchard();
    const running = await startCompanion({ roots: [copy.folder], port: 0, readOnly: true, readingOptions: readingOptionsFor(copy.folder) });
    try {
      const { request } = await import("node:http");
      const status = await new Promise((resolveStatus, reject) => {
        const sent = request({ host: "127.0.0.1", port: running.port, path: "/api/instance", headers: { Host: `localhost:${running.port}` } }, (response) => {
          response.resume();
          resolveStatus(response.statusCode);
        });
        sent.on("error", reject);
        sent.end();
      });
      assert.equal(status, 403);
    } finally {
      await running.close();
      copy.remove();
    }
  });

  it("keeps a port it was told not to move from, and fails plainly when that port is taken", async () => {
    const copy = copyOfOrchard();
    const first = await startCompanion({ roots: [copy.folder], port: 0, readOnly: true, readingOptions: readingOptionsFor(copy.folder) });
    try {
      await assert.rejects(
        startCompanion({ roots: [copy.folder], port: first.port, portMovesOn: false, readOnly: true, readingOptions: readingOptionsFor(copy.folder) }),
        (error) => error.code === "EADDRINUSE",
      );
    } finally {
      await first.close();
      copy.remove();
    }
  });
});

describe("a second plain start for the same folders", () => {
  it("prints the running address and starts no second server", async () => {
    const copy = copyOfOrchard();
    const ownTemporary = mkdtempSync(join(temporary, "temp-"));
    const first = await startCompanion({ roots: [copy.folder], port: 0, readOnly: true, readingOptions: readingOptionsFor(copy.folder), instanceFolder: instanceFolderIn(ownTemporary) });
    try {
      const environment = { ...process.env, TEMP: ownTemporary, TMP: ownTemporary, TMPDIR: ownTemporary };
      const second = spawn(process.execPath, [COMPANION, "--root", copy.folder, "--port", "0"], { stdio: ["ignore", "pipe", "pipe"], env: environment });
      let output = "";
      second.stdout.setEncoding("utf8").on("data", (text) => (output += text));
      const [code] = await new Promise((resolveExit) => second.once("exit", (...exit) => resolveExit(exit)));
      assert.equal(code, 0, output);
      assert.match(output, /already running from a terminal/);
      assert.deepEqual(output.match(/http:\/\/127\.0\.0\.1:\d+\//g), [`http://127.0.0.1:${first.port}/`]);
      assert.equal(instanceFilesIn(instanceFolderIn(ownTemporary)).length, 1);
    } finally {
      await first.close();
      copy.remove();
    }
  });
});
