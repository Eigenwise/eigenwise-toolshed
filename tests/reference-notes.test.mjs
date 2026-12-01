import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { listPlugins, readJson, repositoryRoot } from "../scripts/repository.mjs";

// The docs build refuses to run when a script and its line in the reference notes disagree, and the docs build is
// not part of the repository check: a release once merged with the site's build red for two scripts nobody had described.
const notes = readJson(join(repositoryRoot, "docs", "scripts", "reference-notes.json"));

const commandLineScriptsOf = (pluginFolder) => {
  const scriptsFolder = join(pluginFolder, "scripts");
  if (!existsSync(scriptsFolder)) return [];
  return readdirSync(scriptsFolder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.includes(".test."))
    .filter((entry) => /process\.argv/.test(readFileSync(join(scriptsFolder, entry.name), "utf8")))
    .map((entry) => `scripts/${entry.name}`)
    .sort();
};

describe("the reference notes describe every command line script", () => {
  for (const plugin of listPlugins()) {
    it(`${plugin.name}: scripts on disk and scripts described are the same set`, () => {
      const described = (notes.scripts[plugin.name] ?? []).map((script) => script.file).sort();
      assert.deepEqual(described, commandLineScriptsOf(plugin.directory));
    });
  }
});
