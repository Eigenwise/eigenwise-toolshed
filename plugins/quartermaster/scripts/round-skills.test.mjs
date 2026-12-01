import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SKILLS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "skills");
const read = (...parts) => readFileSync(path.join(SKILLS, ...parts), "utf8");

const PAGE_FILES = [
  ["resupply", "SKILL.md"],
  ["resupply", "references", "show-the-round.md"],
  ["review", "SKILL.md"],
  ["review", "references", "show-the-review.md"],
];

const withoutArtifactSection = (text) => text.replace(/^## artifact[\s\S]*?(?=^## )/m, "");

test("no skill text tells the session to publish the page, except where the person picked an artifact", () => {
  const offenders = PAGE_FILES.flatMap((parts) =>
    withoutArtifactSection(read(...parts))
      .split("\n")
      .filter((line) => /\b(publish|upload|share|host)\w*/i.test(line) && !/\b(never|not|nothing)\b/i.test(line))
      .map((line) => `${parts.join("/")}: ${line}`),
  );

  assert.deepEqual(offenders, []);
  assert.match(read("resupply", "references", "show-the-round.md"), /never publish, upload or share it/);
  assert.match(read("review", "references", "show-the-review.md"), /never publish, upload or share it/);
  for (const [skill, reference] of [["resupply", "show-the-round.md"], ["review", "show-the-review.md"]]) {
    const section = read(skill, "references", reference).match(/^## artifact[\s\S]*?(?=^## )/m)[0];
    assert.match(section, /Only on the person's own pick/);
    assert.match(section, /never by the plugin or its script|The plugin and its script never put anything online/);
    assert.match(section, /Without a publishing tool/);
  }
});

test("the skills name all four places and say where the one line comes from", () => {
  for (const [skill, reference] of [["resupply", "show-the-round.md"], ["review", "show-the-review.md"]]) {
    assert.match(read(skill, "references", reference), /`pane`, `page`, `artifact` and `chat`/);
    assert.match(read(skill, "references", reference), /the one line from `show-in`|say it once in the view/);
  }
});

test("both skills send the session to the one place that asks where, and the page command stays one plain call", () => {
  for (const [skill, reference] of [["resupply", "show-the-round.md"], ["review", "show-the-review.md"]]) {
    assert.match(read(skill, "SKILL.md"), /operation: show-in/);
    assert.match(read(skill, "SKILL.md"), new RegExp(`references/${reference}`));
    assert.match(read(skill, "references", reference), /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/round-page\.mjs" "\$\{CLAUDE_PROJECT_DIR\}"\n```/);
  }
});

test("the skills say how to read the pasted block back, line by line", () => {
  const round = read("resupply", "references", "show-the-round.md");
  const review = read("review", "references", "show-the-review.md");

  for (const text of ["Reading the pasted block back", "On finding 2:", "Also:", "findings: 1 yes", "decision: reject", "never-this-kind", "not answered"]) assert.ok(round.includes(text), text);
  for (const text of ["changes: C-0003 keep", "On change C-0004:", "Also:", "Your words:", "not answered"]) assert.ok(review.includes(text), text);
});

test("the round's page and the block it builds agree on the words the skills read", async () => {
  const { blockFrom } = await import("./round-page-block.mjs");
  const block = blockFrom({ plural: "findings", noun: "finding", items: [{ id: "1", pick: "never this kind", words: "" }], also: "" });

  assert.ok(read("resupply", "references", "show-the-round.md").includes("never this kind"));
  assert.equal(block, "findings: 1 never this kind");
});

test("both skills say a place is changed only when the person talks about where things are shown, and the question is never a stop of its own", () => {
  for (const [skill, reference] of [["resupply", "show-the-round.md"], ["review", "show-the-review.md"]]) {
    const text = read(skill, "references", reference);

    assert.match(text, /only when the person is talking about where things are shown, never because the word page or chat appears in a request about their own code/);
    assert.match(text, /never a stop of its own|never stops a review on its own/);
  }
  assert.match(read("resupply", "references", "show-the-round.md"), /An artifact they chose for Sidequest's plans is followed as a page, never as an artifact/);
});
