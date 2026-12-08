import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { repositoryRoot } from "../scripts/repository.mjs";

// The only words of a conversation that may reach a web search are on this list, so the list itself is what keeps a
// client, product or person's name on the machine: plain lowercase common words, and no name of anything.
const listPath = join(repositoryRoot, "plugins", "quartermaster", "data", "capability-words.txt");
const words = readFileSync(listPath, "utf8").split(/\r?\n/).filter((line) => line !== "");

const NAMES_OF_THINGS = ["github", "gitlab", "slack", "jira", "notion", "react", "vue", "angular", "node", "npm", "docker", "kubernetes", "aws", "azure", "google", "claude", "anthropic", "openai", "stripe", "python", "java", "linux", "windows", "git", "jenkins", "vercel"];

describe("the shipped capability words", () => {
  it("is one plain lowercase word a line, each once, and a couple of thousand at most", () => {
    assert.ok(words.length > 100 && words.length <= 2000, `${words.length} words`);
    assert.deepEqual(words.filter((word) => !/^[a-z]{2,20}$/.test(word)), []);
    assert.equal(new Set(words).size, words.length);
  });

  it("names no product, company, platform or library", () => {
    assert.deepEqual(words.filter((word) => NAMES_OF_THINGS.includes(word)), []);
  });
});
