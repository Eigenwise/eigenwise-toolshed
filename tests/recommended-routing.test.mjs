import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { repositoryRoot } from "../scripts/repository.mjs";

const setupSkill = readFileSync(join(repositoryRoot, "plugins/sidequest/skills/setup/SKILL.md"), "utf8");
const teamsPage = readFileSync(join(repositoryRoot, "docs/src/content/docs/guides/teams.mdx"), "utf8");

describe("a recommended routing table committed in a repository", () => {
  it("setup reads it whenever git tracks it, and says nothing of sharing without one", () => {
    assert.match(setupSkill, /\.claude\/sidequest-routing\.json/);
    assert.match(setupSkill, /whenever git tracks it/);
    assert.match(setupSkill, /No tracked file: say nothing of sharing/);
  });

  it("the copy is offered, and only a yes replaces what the table names", () => {
    assert.match(setupSkill, /"Copy the repository's recommended table"/);
    assert.match(setupSkill, /On a yes to the committed table, replace each tier and category it names, whole/);
    assert.match(setupSkill, /keep every other key, tier and category/);
    assert.match(setupSkill, /Copy nothing else/);
  });

  it("an unreadable or empty table is named and not offered", () => {
    assert.match(setupSkill, /Not valid JSON, or no `tiers` and no `categories`: name that in one line, offer nothing/);
  });

  it("setup never writes, commits or suggests the file, and the person's table has no override", () => {
    assert.match(setupSkill, /Never write, commit or suggest such a file/);
    assert.match(setupSkill, /with no override/);
  });

  it("the teams page says where it goes, what it holds and that a person puts it there by hand", () => {
    assert.match(teamsPage, /\.claude\/sidequest-routing\.json/);
    assert.match(teamsPage, /holds `tiers` and, if you want, `categories`/);
    assert.match(teamsPage, /puts the file there by hand/);
    assert.match(teamsPage, /there is no override layer/);
  });
});
