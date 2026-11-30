import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";

import { findInstalledForAllProjects, findInstalledHere, foundLine, runFoundInstalled, undoCommand } from "./found-installed.mjs";

const TOOLSHED = "eigenwise-toolshed";

function writeFile(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

const installEntry = (scope, projectPath, version) => ({ scope, projectPath, installPath: "cache", version });

describe("a plugin of this version found already installed by hand", () => {
  let scratch;
  let configDirectory;
  let project;
  let environment;

  before(() => {
    scratch = mkdtempSync(join(tmpdir(), "quartermaster-found-"));
    project = join(scratch, "a project");
    configDirectory = join(scratch, "home", ".claude");
    environment = { CLAUDE_CONFIG_DIR: configDirectory };
    mkdirSync(project, { recursive: true });
    writeFile(
      join(configDirectory, "plugins", "installed_plugins.json"),
      JSON.stringify({
        version: 2,
        plugins: {
          [`sidequest@${TOOLSHED}`]: [installEntry("local", project, "7.0.0"), installEntry("local", join(scratch, "elsewhere"), "7.0.0")],
          [`live-rules@${TOOLSHED}`]: [installEntry("project", project, "3.0.0")],
          [`codebase-mapper@${TOOLSHED}`]: [installEntry("user", undefined, "3.0.0")],
          [`quality-gate@${TOOLSHED}`]: [installEntry("local", project, "1.5.1")],
          [`observability@${TOOLSHED}`]: [installEntry("user", undefined, "1.1.1")],
          [`quartermaster@${TOOLSHED}`]: [installEntry("local", project, "1.1.3")],
          "sidequest@toolshed-next": [installEntry("local", project, "0.42.4")],
        },
      }),
    );
    writeFile(
      join(project, ".claude", "quartermaster", "proposals", "P-0004.md"),
      "---\nid: P-0004\nkind: plugin\ntarget: live-rules@eigenwise-toolshed\nstatus: applied\nauthority: ask\nevidence: [x]\nexpect: y\nbaseline: 0\ncreated: 2026-11-01\n---\n\nbody\n",
    );
  });

  after(() => rmSync(scratch, { recursive: true, force: true }));

  test("names the installs of this version for this project, and leaves the older version, the earlier name and the rest", () => {
    const found = findInstalledHere(configDirectory, project).map((entry) => `${entry.name} ${entry.scope}`);
    assert.deepEqual(found.sort(), ["live-rules project", "sidequest local"]);
  });

  test("says how to undo each one", () => {
    const [sidequest] = findInstalledHere(configDirectory, project).filter((entry) => entry.name === "sidequest");
    assert.equal(undoCommand(sidequest), `claude plugin uninstall sidequest@${TOOLSHED} --scope local`);
    assert.equal(
      foundLine(sidequest),
      `sidequest@${TOOLSHED} is already installed here at local scope. Left alone, no record. Undo: claude plugin uninstall sidequest@${TOOLSHED} --scope local`,
    );
  });

  test("the removed --record flag is ignored: a plugin found already installed leaves no record even when an older outfit passes it", () => {
    const proposalsFolder = join(project, ".claude", "quartermaster", "proposals");
    const lines = runFoundInstalled(["--project", project, "--record"], environment, project);
    assert.equal(lines.length, 3);
    assert.match(lines[2], /^codebase-mapper@eigenwise-toolshed is installed for all projects \(user scope\)\. Left alone: its undo would remove it from every project$/);
    assert.deepEqual(readdirSync(proposalsFolder), ["P-0004.md"]);
    assert.equal(existsSync(join(project, ".claude", "quartermaster", "changes")), false);
  });

  test("a plugin installed for all projects is listed and never recorded", () => {
    assert.deepEqual(findInstalledForAllProjects(configDirectory).map((entry) => entry.name), ["codebase-mapper"]);
  });
});
