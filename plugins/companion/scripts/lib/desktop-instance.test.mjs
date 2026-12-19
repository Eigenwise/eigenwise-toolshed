import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";
import { startCompanion } from "../companion.mjs";
import { copyOfOrchard, readingOptionsFor } from "../fixtures/fixture-boards.mjs";
import { answersAsInstance, spawnNode, waitFor, within } from "../fixtures/spawned-process.mjs";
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

  it("is a read-only viewer for a start that needs answers: it is found for a read-only start only, and a writable one beside it is found for both", async () => {
    const folder = freshFolder();
    writeInstance(folder, instanceRecordOf({ port: 4820, instanceId: "viewer", roots: ["/a"], kind: "terminal", readOnly: true }));
    assert.equal((await findInstanceFor(folder, ["/a"], ALWAYS_LIVE))?.instanceId, "viewer");
    assert.equal((await findInstanceFor(folder, ["/a"], ALWAYS_LIVE, { needsAnswers: false }))?.instanceId, "viewer");
    assert.equal(await findInstanceFor(folder, ["/a"], ALWAYS_LIVE, { needsAnswers: true }), undefined);
    writeInstance(folder, instanceRecordOf({ port: 4821, instanceId: "writer", roots: ["/a"], kind: "terminal", readOnly: false }));
    assert.equal((await findInstanceFor(folder, ["/a"], ALWAYS_LIVE, { needsAnswers: true }))?.instanceId, "writer");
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
  it("is on file while it runs, answers GET /api/instance with its id and the pages open on it, and is gone after closing", async () => {
    const copy = copyOfOrchard();
    const folder = freshFolder();
    const running = await startCompanion({ roots: [copy.folder], port: 0, readOnly: true, readingOptions: readingOptionsFor(copy.folder), instanceFolder: folder });
    try {
      const answer = await fetch(`http://127.0.0.1:${running.port}/api/instance`);
      assert.deepEqual(await answer.json(), { instanceId: running.instanceId, pagesOpen: 0 });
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
  // Every child a test starts is stopped by its process id and proven gone, whatever the test did, and its folder removed.
  const children = [];
  const copies = [];

  after(async () => {
    for (const child of children.splice(0)) await child.stop();
    for (const copy of copies.splice(0)) copy.remove();
  });

  function startPlain(copy, ownTemporary) {
    const environment = { ...process.env, TEMP: ownTemporary, TMP: ownTemporary, TMPDIR: ownTemporary };
    const second = spawnNode([COMPANION, "--root", copy.folder, "--port", "0"], environment);
    children.push(second);
    return second;
  }

  const freshProject = () => {
    const copy = copyOfOrchard();
    copies.push(copy);
    return { copy, ownTemporary: mkdtempSync(join(temporary, "temp-")) };
  };

  it("prints the running address and starts no second server, when the first takes answers", async () => {
    const { copy, ownTemporary } = freshProject();
    const first = await startCompanion({ roots: [copy.folder], port: 0, readingOptions: readingOptionsFor(copy.folder), instanceFolder: instanceFolderIn(ownTemporary) });
    try {
      const second = startPlain(copy, ownTemporary);
      const code = await within(20000, "the second start to print the running address and exit", second.exited);
      assert.equal(code, 0, second.printed.out + second.printed.err);
      assert.match(second.printed.out, /already running from a terminal/);
      assert.deepEqual(second.printed.out.match(/http:\/\/127\.0\.0\.1:\d+\//g), [`http://127.0.0.1:${first.port}/`]);
      assert.equal(instanceFilesIn(instanceFolderIn(ownTemporary)).length, 1);
    } finally {
      await first.close();
    }
  });

  it("starts its own server on another port beside a read-only viewer, and leaves the viewer running", async () => {
    const { copy, ownTemporary } = freshProject();
    const viewer = await startCompanion({ roots: [copy.folder], port: 0, readOnly: true, readingOptions: readingOptionsFor(copy.folder), instanceFolder: instanceFolderIn(ownTemporary) });
    try {
      const second = startPlain(copy, ownTemporary);
      const writer = await waitFor(
        "a second instance file whose port answers as itself",
        async () => {
          const record = instanceFilesIn(instanceFolderIn(ownTemporary)).map((file) => file.record).find((each) => each?.instanceId !== viewer.instanceId);
          return record !== undefined && (await answersAsInstance(record.port, record.instanceId)) ? record : undefined;
        },
        { child: second },
      );
      assert.equal(writer.readOnly, false);
      assert.notEqual(writer.port, viewer.port);
      assert.equal(await answersAsInstance(viewer.port, viewer.instanceId), true, "the viewer still answers");
      assert.match(second.printed.out, /An answer sent from the page is queued/);
      await second.stop();
      assert.equal(await answersAsInstance(writer.port, writer.instanceId), false, "nothing the test started is left");
    } finally {
      await viewer.close();
    }
  });
});
