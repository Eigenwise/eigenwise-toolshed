import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { runInspectFacts } from "./inspect-facts.mjs";
import { projectFolderFacts } from "./project-folder.mjs";
import { routingFacts } from "./routing-facts.mjs";

describe("the routing facts name what is set and where, and nothing else", () => {
  let scratch;
  let project;
  let configDirectory;

  before(() => {
    scratch = mkdtempSync(join(tmpdir(), "quartermaster-routing-"));
    project = join(scratch, "project");
    configDirectory = join(scratch, "made-up-config");
    mkdirSync(join(project, ".claude"), { recursive: true });
    mkdirSync(configDirectory, { recursive: true });
    writeFileSync(join(configDirectory, "settings.json"), JSON.stringify({ env: { CLAUDE_CODE_EFFORT_LEVEL: "high", OTHER: "x" }, availableModels: ["sonnet", "opus"] }));
    writeFileSync(join(project, ".claude", "settings.local.json"), JSON.stringify({ env: { UNRELATED: "1" } }));
  });

  after(() => rmSync(scratch, { recursive: true, force: true }));

  test("it reads the settings of the config folder CLAUDE_CONFIG_DIR names, not the home folder", async () => {
    const environment = { CLAUDE_CONFIG_DIR: configDirectory, CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "haiku" };
    const [json] = await runInspectFacts(["routing", "--project", project], environment, project);
    const facts = JSON.parse(json);

    assert.deepEqual(facts.processEnvironment, { CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "haiku" });
    assert.deepEqual(facts.settingsFiles, [
      { source: "user settings", file: join(configDirectory, "settings.json"), CLAUDE_CODE_EFFORT_LEVEL: "high", availableModels: ["sonnet", "opus"] },
    ]);
  });

  test("a settings file with none of the three and a missing file are left out", () => {
    const facts = routingFacts({ environment: {}, configDirectory: undefined, project, readSettings: () => ({ env: { UNRELATED: "1" } }) });

    assert.deepEqual(facts, { processEnvironment: {}, settingsFiles: [] });
  });

  test("a long list of models is cut and each value is clipped", () => {
    const models = Array.from({ length: 50 }, (_, index) => `model-${index}`.padEnd(200, "x"));
    const facts = routingFacts({ environment: {}, configDirectory: "/config", project, readSettings: (file) => (file === join("/config", "settings.json") ? { availableModels: models } : {}) });

    assert.equal(facts.settingsFiles[0].availableModels.length, 20);
    assert.equal(facts.settingsFiles[0].availableModels[0].length, 80);
  });
});

describe("the project folder listing is bounded and says what outfit needs", () => {
  test("it lists a project's root, its .claude folder, its manifests and whether it is a repository", () => {
    const scratch = mkdtempSync(join(tmpdir(), "quartermaster-folder-"));
    try {
      mkdirSync(join(scratch, ".git"));
      mkdirSync(join(scratch, ".claude", "rules"), { recursive: true });
      writeFileSync(join(scratch, "package.json"), "{}");
      writeFileSync(join(scratch, "CLAUDE.md"), "");
      const facts = projectFolderFacts(scratch);

      assert.equal(facts.isGitRepository, true);
      assert.equal(facts.isEmpty, false);
      assert.deepEqual(facts.manifests, ["package.json"]);
      assert.deepEqual(facts.instructionFiles, ["CLAUDE.md"]);
      assert.deepEqual(facts.claudeFolder, ["rules"]);
      assert.equal(facts.hasBoard, false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("an empty folder says so and a missing one does not throw", () => {
    const scratch = mkdtempSync(join(tmpdir(), "quartermaster-empty-"));
    try {
      assert.equal(projectFolderFacts(scratch).isEmpty, true);
      assert.equal(projectFolderFacts(join(scratch, "missing")).isEmpty, true);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("a crowded root is cut at a hundred entries and says how many it left out", () => {
    const scratch = mkdtempSync(join(tmpdir(), "quartermaster-crowded-"));
    try {
      for (let index = 0; index < 130; index += 1) writeFileSync(join(scratch, `file-${index}`), "");
      const facts = projectFolderFacts(scratch);

      assert.equal(facts.rootEntries.length, 100);
      assert.equal(facts.rootEntriesLeftOut, 30);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
