import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";
import { DEFAULT_PORT, UsageProblem, optionsFrom, startCompanion } from "./companion.mjs";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NO_BOARD, ORCHARD, copyOfOrchard, readingOptionsFor, snapshotOf } from "./fixtures/fixture-boards.mjs";

const SCRIPT = fileURLToPath(new URL("./companion.mjs", import.meta.url));
const ADDRESS = /http:\/\/127\.0\.0\.1:\d+\/?/g;

describe("the command line", () => {
  it("takes one or more project folders and a port, with 4747 when none is given", () => {
    assert.deepEqual(optionsFrom(["--root", ORCHARD, "--root", NO_BOARD]), { roots: [ORCHARD, NO_BOARD], port: DEFAULT_PORT, readOnly: false, text: false });
    assert.equal(optionsFrom(["--root", ORCHARD, "--read-only"]).readOnly, true);
    assert.equal(optionsFrom(["--root", ORCHARD, "--port", "5000"]).port, 5000);
  });

  it("refuses no folder, a folder that is not there, a port that is not a number and an unknown option", () => {
    const refused = [[], ["--root", `${NO_BOARD}-missing`], ["--root", ORCHARD, "--port", "80a"], ["--root", ORCHARD, "--port", "70000"], ["--root", ORCHARD, "--host", "0.0.0.0"]];
    for (const args of refused) assert.throws(() => optionsFrom(args), UsageProblem, args.join(" "));
  });
});

describe("started read-only", () => {
  it("refuses an answer sent with the page's key and its own origin, and writes nothing in the project", async () => {
    const copy = copyOfOrchard();
    const instanceFolder = mkdtempSync(join(tmpdir(), "companion-instances-"));
    const before = snapshotOf(copy.folder);
    const running = await startCompanion({ roots: [copy.folder], port: 0, readOnly: true, readingOptions: readingOptionsFor(copy.folder), instanceFolder });
    try {
      const origin = `http://127.0.0.1:${running.port}`;
      const page = await (await fetch(`${origin}/`)).text();
      const key = /<meta name="companion-token" content="([^"]+)">/.exec(page)[1];
      const headers = { "Content-Type": "application/json", Origin: origin, "X-Companion-Token": key };
      const answer = await fetch(`${origin}/api/answers`, { method: "POST", headers, body: "{}" });
      assert.equal(answer.status, 405);
      assert.equal((await answer.json()).reason, "read-only");
      assert.equal(existsSync(join(copy.folder, ".claude", "companion", "handoffs")), false);
      assert.deepEqual(snapshotOf(copy.folder), before);
      assert.equal(readdirSync(instanceFolder).length, 1, "its one instance file is in the folder it was given");
    } finally {
      await running.close();
      rmSync(instanceFolder, { recursive: true, force: true });
      copy.remove();
    }
  });
});

describe("starting it", () => {
  const copy = copyOfOrchard();
  const temporaryFiles = mkdtempSync(join(tmpdir(), "companion-start-"));
  let child;

  // The copy goes once the process that watches it is gone, which Windows needs before it removes a watched folder.
  after(async () => {
    const exited = child.exitCode === null ? once(child, "exit") : Promise.resolve();
    child.kill();
    await exited;
    rmSync(temporaryFiles, { recursive: true, force: true });
    copy.remove();
  });

  function startedOutput() {
    child = spawn(process.execPath, [SCRIPT, "--root", copy.folder, "--port", "0"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TMPDIR: temporaryFiles, TMP: temporaryFiles, TEMP: temporaryFiles } });
    child.stdout.setEncoding("utf8");
    return new Promise((resolveOutput, reject) => {
      let output = "";
      child.stdout.on("data", (chunk) => {
        output += chunk;
        if (output.includes("Ctrl+C")) resolveOutput(output);
      });
      child.on("exit", (code) => reject(new Error(`exited with ${code} before it started: ${output}`)));
    });
  }

  it("prints one loopback address that serves the boards' view model", async () => {
    const output = await startedOutput();
    const addresses = output.match(ADDRESS);
    assert.equal(addresses.length, 1, output);
    const workspace = await (await fetch(new URL("/api/workspace", addresses[0]))).json();
    assert.equal(workspace.projects[0].boardFound, true);
    assert.equal(workspace.projects[0].name, "orchard");
    assert.equal(readdirSync(join(temporaryFiles, "toolshed-companion", "instances")).length, 1, "its instance file is in the temporary folder it was given");
  });
});
