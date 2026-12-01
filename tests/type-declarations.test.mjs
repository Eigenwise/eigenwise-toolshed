import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { findExecutable, listPlugins, repositoryRoot, runChild } from "../scripts/repository.mjs";

// The plugins' tsconfig skips library checks, so a name the declaration file uses but never declares reads as an untyped
// value and passes. A comment that swallowed an export did exactly that.
const pluginsWithDeclarations = listPlugins().filter((plugin) => existsSync(join(plugin.directory, "types", "index.d.ts")));
const declarationOf = (plugin) => readFileSync(join(plugin.directory, "types", "index.d.ts"), "utf8");

describe("each plugin's declaration file", () => {
  it("has no line where a comment swallows an export", () => {
    for (const plugin of pluginsWithDeclarations) {
      const swallowed = declarationOf(plugin)
        .split(/\r?\n/)
        .filter((line) => /\/\/.*\bexport\s+(type|interface|const|declare)\b/.test(line));
      assert.deepEqual(swallowed, [], plugin.name);
    }
  });

  it("declares every plugin type it names, checked with library checks on", (context) => {
    const compiler = findExecutable("tsc");
    const hostTypes = join(repositoryRoot, ".types", "claude-code.d.ts");
    if (!compiler || !existsSync(hostTypes)) return context.skip("no tsc on the path, or the host types are not here");
    for (const plugin of pluginsWithDeclarations) {
      const result = runChild(compiler, ["-p", plugin.directory, "--noEmit", "--skipLibCheck", "false"]);
      const ownProblems = result.output.split(/\r?\n/).filter((line) => /types[\\/]index\.d\.ts\(/.test(line));
      assert.deepEqual(ownProblems, [], plugin.name);
    }
  });
});
