import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";
import { startCompanion } from "../companion.mjs";
import { runToExit, spawnNode, waitFor, within } from "../fixtures/spawned-process.mjs";
import { copyOfOrchard, readingOptionsFor } from "../fixtures/fixture-boards.mjs";
import { twoCheckoutProject } from "../fixtures/two-checkouts.mjs";
import { instanceFilesIn, instanceRecordOf, writeInstance } from "./desktop-instance.mjs";
import { openForPlanning, openerFor, standingFor, statusOf } from "./opening.mjs";
import { keepClosed, openAtPlanning, switchFileOf, switchStateOf } from "./planning-switch.mjs";
import { comparablePath, openCommandOf, planningWords, quoted, reasonNotToOpen, temporaryFolderOf } from "./standing.mjs";

const COMPANION = fileURLToPath(new URL("../companion.mjs", import.meta.url));
const temporary = mkdtempSync(join(tmpdir(), "companion-opening-"));
let count = 0;
const freshTemporary = () => mkdtempSync(join(temporary, `t${(count += 1)}-`));
const instanceFolderIn = (temporaryFolder) => join(temporaryFolder, "toolshed-companion", "instances");
const WITH_DISPLAY = { DISPLAY: ":0" };

after(() => rmSync(temporary, { recursive: true, force: true }));

// Every command line run here ends by itself or fails the test after a minute, naming what it ran.
function run(args, temporaryFolder, extra = {}) {
  const environment = { ...process.env, TEMP: temporaryFolder, TMP: temporaryFolder, TMPDIR: temporaryFolder, ...extra };
  return runToExit([COMPANION, ...args], environment);
}

async function withCompanion(roots, { temporaryFolder, readOnly = false, kind = "terminal", readingOptions = readingOptionsFor(roots[0]) }, use) {
  const running = await startCompanion({ roots, port: 0, readOnly, kind, readingOptions, instanceFolder: instanceFolderIn(temporaryFolder) });
  try {
    return await use(running);
  } finally {
    await running.close();
  }
}

// A page waiting on the change stream, as a browser tab or the desktop window holds it.
async function pageOn(running) {
  const leaving = new AbortController();
  const answer = await within(5000, "the change stream to answer", fetch(`http://127.0.0.1:${running.port}/api/events`, { signal: leaving.signal }));
  const reader = answer.body.getReader();
  await within(5000, "the change stream's first line", reader.read());
  return () => {
    leaving.abort();
    return reader.cancel().catch(() => {});
  };
}

describe("--status", () => {
  it("with no companion prints running false as one JSON line and exits 1", async () => {
    const copy = copyOfOrchard();
    try {
      const { code, output } = await run(["--status", "--root", copy.folder], freshTemporary());
      assert.equal(code, 1, output);
      assert.equal(output.trim().split("\n").length, 1);
      assert.equal(JSON.parse(output).running, false);
    } finally {
      copy.remove();
    }
  });

  it("with a live companion over the folder prints running, the address, the kind, read-only and the pages open, and exits 0", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    try {
      await withCompanion([copy.folder], { temporaryFolder, readOnly: true }, async (running) => {
        const before = await run(["--status", "--root", copy.folder], temporaryFolder);
        assert.equal(before.code, 0, before.output);
        assert.deepEqual(JSON.parse(before.output), {
          running: true, project: copy.folder, address: `http://127.0.0.1:${running.port}/`, kind: "terminal", readOnly: true, pagesOpen: 0, pid: process.pid, openAtPlanning: "unset",
        });
        const leave = await pageOn(running);
        const withPage = await run(["--status", "--root", copy.folder], temporaryFolder);
        await leave();
        assert.equal(JSON.parse(withPage.output).pagesOpen, 1, "a page waiting on the stream is counted, not the server");
      });
    } finally {
      copy.remove();
    }
  });
});

describe("whether a companion serves this project", () => {
  it("reads a companion over another folder as not running for this one, and one over several folders, this one among them, as running", async () => {
    const [mine, other] = [copyOfOrchard(), copyOfOrchard()];
    const temporaryFolder = freshTemporary();
    const settings = { instanceFolder: instanceFolderIn(temporaryFolder), readingOptions: {} };
    try {
      await withCompanion([other.folder], { temporaryFolder }, async () => assert.equal((await standingFor(mine.folder, settings)).running, false));
      await withCompanion([other.folder, mine.folder], { temporaryFolder }, async () => {
        const standing = await standingFor(mine.folder, settings);
        assert.equal(standing.running, true);
        assert.equal(standing.projectId, "p2");
      });
    } finally {
      mine.remove();
      other.remove();
    }
  });

  it("reads a linked worktree as its main checkout, either way round", async () => {
    const project = twoCheckoutProject();
    const temporaryFolder = freshTemporary();
    const settings = { instanceFolder: instanceFolderIn(temporaryFolder) };
    try {
      await withCompanion([project.main], { temporaryFolder, readingOptions: {} }, async () => assert.equal((await standingFor(project.north, settings)).running, true));
      await withCompanion([project.south], { temporaryFolder, readingOptions: {} }, async () => {
        const standing = await standingFor(project.main, settings);
        assert.equal(standing.running, true);
        assert.equal(comparablePath(standing.project, process.platform === "win32"), comparablePath(project.main, process.platform === "win32"));
      });
    } finally {
      project.remove();
    }
  });

  it("reads a stale file, a dead process or a port that answers as something else, as not running, and removes nothing", async () => {
    const copy = copyOfOrchard();
    const folder = instanceFolderIn(freshTemporary());
    const stranger = createServer((_request, response) => response.end(JSON.stringify({ instanceId: "someone-else" })));
    await new Promise((resolveListening) => stranger.listen(0, "127.0.0.1", resolveListening));
    try {
      const base = instanceRecordOf({ port: stranger.address().port, instanceId: "answered-as-another", roots: [copy.folder], kind: "terminal", readOnly: false });
      writeInstance(folder, base);
      writeInstance(folder, { ...base, instanceId: "dead", pid: 2 ** 22 + 12345 });
      assert.equal((await standingFor(copy.folder, { instanceFolder: folder, readingOptions: {} })).running, false);
      assert.equal(instanceFilesIn(folder).length, 2);
    } finally {
      await new Promise((resolveClosed) => stranger.close(resolveClosed));
      copy.remove();
    }
  });
});

/** An opening with every launch and start recorded, and a started server closed at the end. */
function openingIn(copy, temporaryFolder) {
  const launched = [];
  const started = [];
  const settings = {
    root: copy.folder, planId: "OR-S1", port: 0, instanceFolder: instanceFolderIn(temporaryFolder), environment: WITH_DISPLAY, readingOptions: readingOptionsFor(copy.folder),
    launch: (opener) => launched.push(opener),
    startServer: async ({ root, readOnly }) => {
      started.push(await startCompanion({ roots: [root], port: 0, readOnly, readingOptions: readingOptionsFor(copy.folder), instanceFolder: instanceFolderIn(temporaryFolder) }));
      return { pid: process.pid, exitCode: () => undefined };
    },
  };
  return { launched, started, settings, close: () => Promise.all(started.map((running) => running.close())) };
}

describe("opening at a plan", () => {
  it("with nothing running starts one server for the project, opens the plan's page once on its own address, and run again starts and opens nothing", async () => {
    const copy = copyOfOrchard();
    const opening = openingIn(copy, freshTemporary());
    try {
      const first = await openForPlanning(opening.settings);
      const port = opening.started[0].port;
      const page = `http://127.0.0.1:${port}/#/p1/plan/OR-S1`;
      assert.equal(first.exitCode, 0, first.text);
      assert.match(first.text, /^Started the companion for this project/);
      assert.match(first.text, /open the companion at planning/);
      assert.match(first.text, /--open-at-planning/);
      assert.equal(first.text.split("\n").length, 1);
      assert.deepEqual(opening.launched, [openerFor(process.platform, page)]);
      const again = await openForPlanning(opening.settings);
      assert.equal(opening.started.length, 1, "no second server");
      assert.equal(opening.launched.length, 1, "nothing opened again");
      assert.match(again.text, /opened once already/);
    } finally {
      await opening.close();
      copy.remove();
    }
  });

  it("with a live companion and a page up names its address and opens nothing", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    const opening = openingIn(copy, temporaryFolder);
    try {
      await withCompanion([copy.folder], { temporaryFolder }, async (running) => {
        const leave = await pageOn(running);
        const said = await openForPlanning(opening.settings);
        await leave();
        assert.match(said.text, new RegExp(`already open for this project at http://127\\.0\\.0\\.1:${running.port}/#/p1/plan/OR-S1`));
      });
      assert.deepEqual([opening.launched, opening.started], [[], []]);
    } finally {
      copy.remove();
    }
  });

  it("with a live companion and no page opens the plan's page there, once", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    const opening = openingIn(copy, temporaryFolder);
    try {
      await withCompanion([copy.folder], { temporaryFolder }, async (running) => {
        const said = await openForPlanning(opening.settings);
        await openForPlanning(opening.settings);
        assert.match(said.text, /^Opened the page of the companion already running/);
        assert.deepEqual(opening.launched, [openerFor(process.platform, `http://127.0.0.1:${running.port}/#/p1/plan/OR-S1`)]);
      });
      assert.equal(opening.started.length, 0);
    } finally {
      copy.remove();
    }
  });

  it("with the desktop window up reports it and starts and opens nothing", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    const opening = openingIn(copy, temporaryFolder);
    try {
      const desktop = await withCompanion([copy.folder], { temporaryFolder, kind: "desktop" }, () => openForPlanning(opening.settings));
      assert.match(desktop.text, /already open for this project/);
      assert.deepEqual([opening.launched, opening.started], [[], []]);
    } finally {
      copy.remove();
    }
  });

  it("with only a read-only viewer over the project starts one writable companion beside it, opens that once, leaves the viewer alone, and run again starts and opens nothing", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    const opening = openingIn(copy, temporaryFolder);
    try {
      await withCompanion([copy.folder], { temporaryFolder, readOnly: true }, async (viewer) => {
        const first = await openForPlanning(opening.settings);
        assert.equal(first.exitCode, 0, first.text);
        assert.equal(opening.started.length, 1);
        assert.equal(opening.started[0].readOnly, false);
        assert.notEqual(opening.started[0].port, viewer.port);
        assert.deepEqual(opening.launched, [openerFor(process.platform, `http://127.0.0.1:${opening.started[0].port}/#/p1/plan/OR-S1`)]);
        const again = await openForPlanning(opening.settings);
        assert.equal(opening.started.length, 1, "no third server");
        assert.equal(opening.launched.length, 1, "nothing opened again");
        assert.match(again.text, /opened once already/);
        assert.equal((await fetch(`http://127.0.0.1:${viewer.port}/api/instance`)).ok, true, "the viewer still answers");
      });
    } finally {
      await opening.close();
      copy.remove();
    }
  });

  it("asked for read-only, reuses a read-only viewer: nothing is started", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    const opening = openingIn(copy, temporaryFolder);
    try {
      await withCompanion([copy.folder], { temporaryFolder, readOnly: true }, async (viewer) => {
        await openForPlanning({ ...opening.settings, readOnly: true });
        assert.deepEqual(opening.launched, [openerFor(process.platform, `http://127.0.0.1:${viewer.port}/#/p1/plan/OR-S1`)]);
      });
      assert.equal(opening.started.length, 0);
    } finally {
      copy.remove();
    }
  });

  it("with a writable companion and a read-only viewer both over the project, uses the writable one whichever started first", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    const opening = openingIn(copy, temporaryFolder);
    try {
      await withCompanion([copy.folder], { temporaryFolder, readOnly: true }, () =>
        withCompanion([copy.folder], { temporaryFolder }, async (writer) => {
          const standing = await standingFor(copy.folder, opening.settings);
          assert.equal(standing.readOnly, false);
          assert.equal(standing.port, writer.port);
          await openForPlanning(opening.settings);
          assert.deepEqual(opening.launched, [openerFor(process.platform, `http://127.0.0.1:${writer.port}/#/p1/plan/OR-S1`)]);
        }),
      );
      assert.equal(opening.started.length, 0);
    } finally {
      copy.remove();
    }
  });

  it("starts and opens whatever the project's switch says, because the person asked", async () => {
    for (const keep of [keepClosed, openAtPlanning]) {
      const copy = copyOfOrchard();
      const opening = openingIn(copy, freshTemporary());
      try {
        keep(copy.folder);
        const said = await openForPlanning(opening.settings);
        assert.match(said.text, /^Started the companion for this project/);
        assert.equal(opening.launched.length, 1);
      } finally {
        await opening.close();
        copy.remove();
      }
    }
  });

  it("after starting or opening, says how to switch it off when the switch is on and how to have it open at planning otherwise", async () => {
    const [unset, on] = [copyOfOrchard(), copyOfOrchard()];
    const [unsetOpening, onOpening] = [openingIn(unset, freshTemporary()), openingIn(on, freshTemporary())];
    try {
      openAtPlanning(on.folder);
      assert.match((await openForPlanning(unsetOpening.settings)).text, /say "open the companion at planning" .*--open-at-planning/);
      assert.match((await openForPlanning(onOpening.settings)).text, /say "keep the companion closed" .*--keep-closed/);
    } finally {
      await Promise.all([unsetOpening.close(), onOpening.close()]);
      unset.remove();
      on.remove();
    }
  });

  it("on CI, over SSH or with no display starts and opens nothing and says so in one line", async () => {
    const copy = copyOfOrchard();
    const opening = openingIn(copy, freshTemporary());
    try {
      for (const [environment, platform] of [[{ CI: "true" }, process.platform], [{ SSH_CONNECTION: "10.0.0.1 1 10.0.0.2 22" }, process.platform], [{}, "linux"]]) {
        const said = await openForPlanning({ ...opening.settings, environment, platform });
        assert.match(said.text, /^Nothing started or opened: /);
        assert.equal(said.text.split("\n").length, 1);
      }
      assert.deepEqual([opening.launched, opening.started], [[], []]);
    } finally {
      copy.remove();
    }
  });

  it("says plainly when a started server does not answer in time, and opens nothing", async () => {
    const copy = copyOfOrchard();
    const opening = openingIn(copy, freshTemporary());
    try {
      const said = await openForPlanning({ ...opening.settings, startServer: () => ({ pid: 4242, exitCode: () => undefined }), waitMilliseconds: 300 });
      assert.equal(said.exitCode, 1);
      assert.match(said.text, /process 4242\), but it did not answer within 0\.3 seconds; nothing opened/);
      assert.deepEqual(opening.launched, []);
    } finally {
      copy.remove();
    }
  });

  it("says at once, with its exit code, when the server it started ends before it answers, and opens nothing", async () => {
    const copy = copyOfOrchard();
    const opening = openingIn(copy, freshTemporary());
    try {
      const began = Date.now();
      const said = await openForPlanning({ ...opening.settings, startServer: () => ({ pid: 4243, exitCode: () => 3 }), waitMilliseconds: 20000 });
      assert.ok(Date.now() - began < 5000, "does not wait out the time allowed");
      assert.equal(said.exitCode, 1);
      assert.match(said.text, /process 4243, exit code 3\); nothing opened/);
      assert.deepEqual(opening.launched, []);
    } finally {
      copy.remove();
    }
  });

  it("two starts at the same moment start one server and open one page, and only the one that started it names its process", async () => {
    const copy = copyOfOrchard();
    const opening = openingIn(copy, freshTemporary());
    try {
      const [first, second] = await Promise.all([openForPlanning(opening.settings), openForPlanning(opening.settings)]);
      assert.equal(opening.started.length, 1, "one server");
      assert.equal(opening.launched.length, 1, "one page");
      const texts = [first.text, second.text];
      assert.equal(texts.filter((text) => /^Started the companion/.test(text)).length, 1);
      assert.equal(texts.filter((text) => /opened once already/.test(text)).length, 1);
    } finally {
      await opening.close();
      copy.remove();
    }
  });

  it("takes over a start lock whose process is gone, and says plainly when a live one holds it past the wait", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    const opening = openingIn(copy, temporaryFolder);
    try {
      const lock = join(temporaryFolder, "toolshed-companion", `start-${createHash("sha1").update((await standingFor(copy.folder, opening.settings)).project).digest("hex").slice(0, 16)}.lock`);
      mkdirSync(dirname(lock), { recursive: true });
      writeFileSync(lock, String(2 ** 22 + 54321));
      assert.match((await openForPlanning(opening.settings)).text, /^Started the companion/);
      assert.equal(existsSync(lock), false, "released");
      writeFileSync(lock, String(process.pid));
      const held = await openForPlanning({ ...opening.settings, waitMilliseconds: 200 });
      assert.equal(held.exitCode, 1);
      assert.match(held.text, /^Another start for this project is still under way/);
      assert.equal(opening.started.length, 1);
    } finally {
      await opening.close();
      copy.remove();
    }
  });

  it("removes the markers of instances that are gone when it runs, and keeps the live one's", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    const opening = openingIn(copy, temporaryFolder);
    try {
      const markers = join(temporaryFolder, "toolshed-companion", "opened");
      mkdirSync(markers, { recursive: true });
      writeFileSync(join(markers, "gone-instance.OR-S1"), "");
      await openForPlanning(opening.settings);
      assert.equal(existsSync(join(markers, "gone-instance.OR-S1")), false);
      assert.deepEqual(readdirSync(markers), [`${opening.started[0].instanceId}.OR-S1`]);
    } finally {
      await opening.close();
      copy.remove();
    }
  });

  it("reads a companion that does not count its pages as older: pagesOpen unknown, never reused, and a current one is started beside it", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    const opening = openingIn(copy, temporaryFolder);
    const older = createServer((_request, response) => response.end(JSON.stringify({ instanceId: "released-0-1-0" })));
    await new Promise((resolveListening) => older.listen(0, "127.0.0.1", resolveListening));
    try {
      writeInstance(instanceFolderIn(temporaryFolder), instanceRecordOf({ port: older.address().port, instanceId: "released-0-1-0", roots: [copy.folder], kind: "terminal", readOnly: false }));
      const standing = await standingFor(copy.folder, opening.settings);
      assert.equal(standing.running, true);
      assert.equal(standing.pagesOpen, null);
      assert.equal(JSON.parse(statusOf(standing).text).pagesOpen, null);
      const first = await openForPlanning(opening.settings);
      assert.match(first.text, /^Started the companion/);
      assert.equal(opening.started.length, 1);
      assert.equal(opening.launched.length, 1);
      assert.equal(JSON.stringify(opening.launched[0]).includes(`:${older.address().port}/`), false, "the page opens on the current companion");
      assert.equal((await standingFor(copy.folder, opening.settings)).port, opening.started[0].port, "the current one is the one found now");
    } finally {
      await opening.close();
      await new Promise((resolveClosed) => older.close(resolveClosed));
      copy.remove();
    }
  });

  it("the server the start command starts serves beside an older companion over the same folder, where a plain second start stops at it", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    const environment = { ...process.env, TEMP: temporaryFolder, TMP: temporaryFolder, TMPDIR: temporaryFolder };
    const older = createServer((_request, response) => response.end(JSON.stringify({ instanceId: "released-0-1-0" })));
    await new Promise((resolveListening) => older.listen(0, "127.0.0.1", resolveListening));
    writeInstance(instanceFolderIn(temporaryFolder), instanceRecordOf({ port: older.address().port, instanceId: "released-0-1-0", roots: [copy.folder], kind: "terminal", readOnly: false }));
    const beside = spawnNode([COMPANION, "--root", copy.folder, "--port", "0", "--started-by-open"], environment);
    try {
      const plain = await run(["--root", copy.folder, "--port", "0"], temporaryFolder);
      assert.equal(plain.code, 0, plain.output);
      assert.match(plain.output, /already running/);
      await waitFor("the server started beside the older companion to say its address", () => /Open http:\/\/127\.0\.0\.1:\d+\//.test(beside.printed.out), { child: beside });
      assert.equal(/already running/.test(beside.printed.out), false, beside.printed.out);
    } finally {
      await beside.stop();
      await new Promise((resolveClosed) => older.close(resolveClosed));
      copy.remove();
    }
  });

  it("from the command line on CI launches nothing and prints one line", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    try {
      const { code, output } = await run(["--open", "--plan", "OR-S1", "--root", copy.folder], temporaryFolder, { CI: "true" });
      assert.equal(code, 0, output);
      assert.match(output, /^Nothing started or opened: this is an automated or remote host/);
      assert.equal(existsSync(join(temporaryFolder, "toolshed-companion")), false);
    } finally {
      copy.remove();
    }
  });

  it("opens only the companion's own loopback address, with the system's opener and the address as one argument", () => {
    const address = "http://127.0.0.1:4901/#/p1/plan/OR-S1";
    assert.deepEqual(openerFor("win32", address), { command: "rundll32.exe", args: ["url.dll,FileProtocolHandler", address] });
    assert.deepEqual(openerFor("darwin", address), { command: "open", args: [address] });
    assert.deepEqual(openerFor("linux", address), { command: "xdg-open", args: [address] });
  });

  it("refuses a plan id that is not a board id before anything runs", async () => {
    const copy = copyOfOrchard();
    try {
      const { code, output } = await run(["--open", "--plan", "x;rm", "--root", copy.folder], freshTemporary(), { CI: "true" });
      assert.equal(code, 2, output);
      assert.match(output, /--plan takes a board id/);
    } finally {
      copy.remove();
    }
  });
});

describe("the switch", () => {
  it("--open-at-planning writes openAtPlanning true and --keep-closed writes false, in a folder kept out of git, and --status prints on, off or unset", async () => {
    const copy = copyOfOrchard();
    const temporaryFolder = freshTemporary();
    const stateOf = async () => (await standingFor(copy.folder, { instanceFolder: instanceFolderIn(temporaryFolder), readingOptions: {} })).openAtPlanning;
    const printedState = async () => JSON.parse((await run(["--status", "--root", copy.folder], temporaryFolder)).output).openAtPlanning;
    try {
      assert.equal(await stateOf(), "unset");
      assert.equal(await printedState(), "unset");
      const on = await run(["--open-at-planning", "--root", copy.folder], temporaryFolder);
      assert.equal(on.code, 0, on.output);
      assert.deepEqual(JSON.parse(readFileSync(switchFileOf(copy.folder), "utf8")), { openAtPlanning: true });
      assert.equal(readFileSync(join(copy.folder, ".claude", "companion", ".gitignore"), "utf8"), "*\n");
      assert.equal(await printedState(), "on");
      const off = await run(["--keep-closed", "--root", copy.folder], temporaryFolder);
      assert.equal(off.code, 0, off.output);
      assert.deepEqual(JSON.parse(readFileSync(switchFileOf(copy.folder), "utf8")), { openAtPlanning: false });
      assert.equal(await printedState(), "off");
      assert.equal(await stateOf(), "off");
    } finally {
      copy.remove();
    }
  });

  it("reads a file with no key, a key that is not true or false, or a file that is not an object, as unset, and keeps any other key when it writes", () => {
    const copy = copyOfOrchard();
    try {
      keepClosed(copy.folder);
      for (const text of ["{}", '{ "openAtPlanning": "yes" }', "[]", "{"]) {
        writeFileSync(switchFileOf(copy.folder), text);
        assert.equal(switchStateOf(copy.folder), "unset", text);
      }
      writeFileSync(switchFileOf(copy.folder), JSON.stringify({ openAtPlanning: false, note: "kept" }));
      openAtPlanning(copy.folder);
      assert.deepEqual(JSON.parse(readFileSync(switchFileOf(copy.folder), "utf8")), { openAtPlanning: true, note: "kept" });
      assert.deepEqual(readdirSync(join(copy.folder, ".claude", "companion")).sort(), [".gitignore", "presentations", "settings.json"]);
    } finally {
      copy.remove();
    }
  });
});

describe("the words and the command", () => {
  it("names one command, its paths quoted for bash and PowerShell alike", () => {
    assert.equal(openCommandOf("C:\\Plugins\\companion", "C:/Work/garden", "GP-S1"), "node 'C:/Plugins/companion/scripts/companion.mjs' --root 'C:/Work/garden' --open --plan GP-S1");
    assert.equal(quoted("/home/garden"), "'/home/garden'");
  });

  it("names no command for a folder whose name no shell quoting holds in both, and says so", () => {
    for (const name of ["o'neil", "back`tick", "dollar$HOME", "curly\u2019quote", "line\nbreak"]) {
      const command = openCommandOf("/plugins/companion", `/work/${name}`, "GP-S1");
      if (/['\u2019\n]/.test(name)) assert.equal(command, undefined, name);
      else assert.match(command, /^node '/, name);
    }
    const line = planningWords({ switchState: "on", openCommand: undefined, planId: "GP-S1" });
    assert.match(line, /cannot be passed safely/);
    assert.doesNotMatch(line, /node '/);
  });

  it("finds the temporary folder from the same variables Node's own does", () => {
    assert.equal(temporaryFolderOf(process.env, process.platform === "win32"), comparablePath(tmpdir(), false));
  });

  it("says why nothing may open: a remote session, an automated host, no display", () => {
    assert.match(reasonNotToOpen({ variables: {}, needsDisplay: false, isRemote: true }), /not run on the person's machine/);
    assert.match(reasonNotToOpen({ variables: { GITHUB_ACTIONS: "true" }, needsDisplay: false }), /automated/);
    assert.match(reasonNotToOpen({ variables: {}, needsDisplay: true }), /no display/);
    assert.equal(reasonNotToOpen({ variables: { WAYLAND_DISPLAY: "wayland-0" }, needsDisplay: true }), undefined);
  });
});
