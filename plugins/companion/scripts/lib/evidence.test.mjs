// The evidence the other plugins leave, read from sample folders, and the view drawn from it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { textOf } from "../../web/dom.js";
import { deliverySection, evidenceSection } from "../../web/views/evidence.js";
import { deliveryFactsOf, gitRunnerIn } from "./delivery-facts.mjs";
import { ledgerNameOf } from "./plugin-availability.mjs";
import { readProject } from "./project-reading.mjs";
import { buildWorkspace } from "./view-model.mjs";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const made = [];
const noGit = () => () => undefined;

function sampleFolder() {
  const root = mkdtempSync(join(tmpdir(), "companion-evidence-"));
  made.push(root);
  const project = join(root, "shop");
  mkdirSync(project, { recursive: true });
  return { project, config: join(root, "config") };
}

const write = (path, text) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};

const proposal = (id, status) => `---\nid: ${id}\nkind: rule\ntarget: .claude/rules/a.md\nstatus: ${status}\ncreated: 2026-12-01\n---\nA body that is not read.\n`;

const projectOf = ({ project, config }) => buildWorkspace([readProject(project, { listWorktrees: () => "", configDirectory: config, git: noGit })], NOW).projects[0];

after(() => made.forEach((root) => rmSync(root, { recursive: true, force: true })));

describe("a project with only Quartermaster data", () => {
  const sample = sampleFolder();
  write(join(sample.project, ".claude", "quartermaster", "proposals", "P-0001.md"), proposal("P-0001", "applied"));
  write(join(sample.project, ".claude", "quartermaster", "proposals", "P-0002.md"), proposal("P-0002", "proposed"));
  write(join(sample.project, ".claude", "quartermaster", "proposals", "P-0003.md"), proposal("P-0003", "proposed"));
  write(join(sample.project, ".claude", "quartermaster", "private", "round-open.json"), JSON.stringify({ version: 1, id: "R-1", started: "2026-12-09", stage: "deciding", findings: [{ title: "SECRET-INSIGHT", answer: "yes", words: "SECRET-WORDS" }, { title: "x" }] }));
  const project = projectOf(sample);
  const drawn = textOf(evidenceSection(project, project.generatedAt ?? "2026-12-10T12:00:00.000Z"));

  it("shows its proposals by status and the open round", () => {
    assert.deepEqual(project.quartermaster.byStatus, { applied: 1, proposed: 2 });
    assert.ok(drawn.includes("proposed: 2"));
    assert.ok(drawn.includes("A round is open at deciding: 1 of 2 findings answered."));
  });

  it("never carries the private insight or the person's words", () => {
    assert.equal(JSON.stringify(project).includes("SECRET"), false);
  });

  it("says in one sentence each why the other plugins show nothing", () => {
    assert.equal(project.usage, undefined);
    assert.equal(project.rules, undefined);
    assert.ok(drawn.includes("Observability (usage): not installed"));
    assert.ok(drawn.includes("Live rules (project rules): not installed"));
  });
});

describe("a project with no plugin data", () => {
  const project = projectOf(sampleFolder());
  const drawn = textOf(evidenceSection(project, "2026-12-10T12:00:00.000Z"));

  it("has no evidence fields and no panel, only one sentence per plugin", () => {
    assert.deepEqual([project.quartermaster, project.usage, project.rules], [undefined, undefined, undefined]);
    assert.equal(drawn.includes("setup proposals): not installed"), true);
    assert.equal((drawn.match(/not installed/g) ?? []).length, 4);
  });
});

describe("a ledger with two sessions", () => {
  const sample = sampleFolder();
  const folder = join(sample.config, "observability", "ledger");
  const row = (session, at, model) => JSON.stringify({ v: 1, at, session, model, name: "PROMPT-WORDS-HERE", tools: { Bash: { calls: 1 } } });
  const name = ledgerNameOf(sample.project);
  write(join(folder, `${name}.s-aaaa1111.jsonl`), [row("s-aaaa1111", "2026-12-09T08:00:00Z", "model-small"), row("s-aaaa1111", "2026-12-09T09:00:00Z", "model-large")].join("\n"));
  write(join(folder, `${name}.s-bbbb2222.jsonl`), row("s-bbbb2222", "2026-12-10T11:00:00Z", "model-small"));
  write(join(folder, "other-ffffff.s-cccc3333.jsonl"), row("s-cccc3333", "2026-12-10T11:30:00Z", "model-other"));
  const project = projectOf(sample);
  const drawn = textOf(evidenceSection(project, "2026-12-10T12:00:00.000Z"));

  it("reads each session's last turn and the model that ran, newest first, only for this project", () => {
    assert.deepEqual(project.usage.sessions, [
      { session: "s-bbbb2222", lastTurnAt: "2026-12-10T11:00:00Z", model: "model-small", turns: 1 },
      { session: "s-aaaa1111", lastTurnAt: "2026-12-09T09:00:00Z", model: "model-large", turns: 2 },
    ]);
    assert.ok(drawn.includes("model model-large"));
  });

  it("carries no prompt text", () => {
    assert.equal(JSON.stringify(project).includes("PROMPT-WORDS"), false);
    assert.equal(drawn.includes("PROMPT-WORDS"), false);
  });
});

describe("data without the plugin switched on", () => {
  it("reads rules as earlier data when the plugin is not enabled here", () => {
    const sample = sampleFolder();
    write(join(sample.project, ".claude", "rules", "api.md"), "---\npaths: [src/**]\n---\nx\n");
    write(join(sample.project, ".claude", "rules", "codebase-map.md"), "map");
    write(join(sample.project, ".claude", "prompt-rules", "tone.md"), "---\nprompt: [hi]\n---\ny\n");
    const project = projectOf(sample);
    assert.deepEqual(project.rules, { pathRules: ["api"], promptRules: ["tone"] });
    assert.equal(project.plugins.liveRules.hasData, true);
    assert.equal(project.plugins.liveRules.enabledHere, false);
    assert.ok(textOf(evidenceSection(project, "2026-12-10T12:00:00.000Z")).includes("not installed, only earlier data is here"));
  });
});

describe("delivery facts", () => {
  const git = (folder) => (args) => {
    const result = spawnSync("git", args, { cwd: folder, encoding: "utf8" });
    assert.equal(result.error, undefined, args.join(" "));
    return result;
  };

  it("reads a branch merged but in no tag as committed, merged, not released", () => {
    const { project } = sampleFolder();
    const run = git(project);
    run(["init", "-q", "-b", "main"]);
    run(["config", "user.email", "t@example.test"]);
    run(["config", "user.name", "t"]);
    run(["commit", "-q", "--allow-empty", "-m", "first"]);
    run(["checkout", "-q", "-b", "feature/x"]);
    run(["commit", "-q", "--allow-empty", "-m", "work"]);
    run(["checkout", "-q", "main"]);
    run(["merge", "-q", "--no-ff", "feature/x", "-m", "merge"]);
    run(["checkout", "-q", "-b", "feature/open"]);
    run(["commit", "-q", "--allow-empty", "-m", "open work"]);
    run(["checkout", "-q", "main"]);
    assert.deepEqual(deliveryFactsOf("feature/x", gitRunnerIn(project)), { committed: "yes", merged: "yes", released: "no" });
    assert.deepEqual(deliveryFactsOf("feature/open", gitRunnerIn(project)), { committed: "yes", merged: "no", released: "no" });
    run(["tag", "v1"]);
    assert.equal(deliveryFactsOf("feature/x", gitRunnerIn(project)).released, "yes");
    assert.deepEqual(deliveryFactsOf("feature/gone", gitRunnerIn(project)), { committed: "unknown", merged: "unknown", released: "unknown" });
    const level = { committed: "unknown", merged: "unknown", released: "unknown", level: true };
    run(["branch", "fresh-task"]);
    assert.deepEqual(deliveryFactsOf("fresh-task", gitRunnerIn(project)), level);
    run(["branch", "cut-earlier", "HEAD~1"]);
    run(["commit", "-q", "--allow-empty", "-m", "another task lands"]);
    assert.deepEqual(deliveryFactsOf("cut-earlier", gitRunnerIn(project)), level, "a branch with nothing of its own that the default branch has passed");
    assert.deepEqual(deliveryFactsOf("fresh-task", gitRunnerIn(project)), level);
    assert.equal(deliveryFactsOf("feature/x", gitRunnerIn(project)).merged, "yes", "a tip that came in through a merge is still merged");
    assert.equal(deliveryFactsOf("feature/open", gitRunnerIn(project)).merged, "no");
  });

  it("reads all three as unknown with git unavailable, and draws them so", () => {
    const facts = deliveryFactsOf("feature/x", () => undefined);
    assert.deepEqual(facts, { committed: "unknown", merged: "unknown", released: "unknown" });
    const drawn = textOf(deliverySection({ delivery: facts }));
    assert.equal((drawn.match(/not known/g) ?? []).length, 3);
    assert.ok(drawn.includes("Tagged"), "a tag is said as a tag");
    assert.equal(drawn.includes("Released"), false, "no release is claimed from a tag");
  });

  it("draws nothing for a ticket with no branch", () => {
    assert.equal(deliverySection({}), null);
  });
});
