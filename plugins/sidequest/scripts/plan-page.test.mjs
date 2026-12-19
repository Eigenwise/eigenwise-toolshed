import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import { blockFrom, escapeHtml, LARGEST_PAGE_BYTES, planPageData, renderPlanPage, runFromCommandLine, storageKeyFor } from "./plan-page.mjs";
import { whereShownLine } from "../hooks/where-shown-line.mjs";

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), "plan-page.mjs");

const STORY = `---
id: REPO-S3
title: "Retry failed uploads <b>now</b>"
created: 2026-12-01
updated: 2026-12-01
awaitsYes: true
---

## Destination
A failed upload is sent again up to 3 times, then the person is told.

## In short
Uploads fail on a flaky network & are lost. Retrying 3 times keeps 97 of 100.

## Analysis
What is asked: retry.

### Options
- A. Retry in \`uploadFile\`: 1 file changes. Costs 2 hours.
- B. A queue: 4 files change. Costs 2 days.

### Later
Nothing.

## Path
1. The upload is sent (src/upload.ts:12)
2. A failure is caught (src/upload.ts:40) [changed] the retry starts here
   from 1
   when the upload fails

## Decisions for you
1. How many retries <script>alert(1)</script>?
   Recommended: \`retries: 3\`
   Option B: Five
   Gets: fewer lost uploads.
   Costs: a failure shows 2 minutes later.
2. Where does it live?
   Recommended:
   - \`uploadWithRetry(file)\`
   - a policy beside the upload
   The other answer costs: A wrapper at every call site

## Decisions
- D-1: Which approach? Answer: A, retry in uploadFile Decided by: human on 2026-12-01. Their words: "A, keep it small"
- D-2: Log each retry? Answer: Yes, at debug level Decided by: default on 2026-12-01

## Out of scope
Downloads.
`;

const ticket = (id, title, extra = "") => `---
id: ${id}
title: ${title}
status: ready
kind: build
mode: afk
category: build
story: REPO-S3
blockedBy: [${extra}]
created: 2026-12-01
updated: 2026-12-01
---

## What
${title} in \`src/upload.ts\`.

## Done when
- [ ] a failed upload is sent again 3 times

## Log
`;

const TICKETS = [ticket("REPO-2", "Show the retry count", "REPO-1"), ticket("REPO-1", "Retry in uploadFile <i>today</i>"), ticket("REPO-9", "Other work").replace("story: REPO-S3", "story: REPO-S1")];

const page = () => renderPlanPage(planPageData(STORY, TICKETS));

// The plan's yes is offered only once no question is open on it.
const STORY_WITH_NOTHING_OPEN = STORY.replace(/## Decisions for you\n[\s\S]*?\n## Decisions\n/, "## Decisions\n");

describe("the plan page from a story", () => {
  test("carries every number and text of the story, escaped", () => {
    const html = page();
    for (const part of ["97 of 100", "up to 3 times", "src/upload.ts:12", "src/upload.ts:40", "2 hours", "2 days", "a failure shows 2 minutes later", "Log each retry?", "Yes, at debug level", "A wrapper at every call site", "Show the retry count", "Waits for REPO-1"]) {
      assert.ok(html.includes(part), part);
    }
    assert.ok(html.includes("Retry failed uploads &lt;b&gt;now&lt;/b&gt;"));
    assert.ok(html.includes("How many retries &lt;script&gt;alert(1)&lt;/script&gt;?"));
    assert.ok(html.includes("Retry in uploadFile &lt;i&gt;today&lt;/i&gt;"));
    assert.ok(html.includes("flaky network &amp; are lost"));
    assert.ok(!html.includes("<b>now</b>"));
    assert.ok(!html.includes("<script>alert(1)"));
    assert.ok(!html.includes("Other work"), "a ticket of another story stays off");
  });

  test("a stop keeps where it comes from and the outcome it is reached under, each in its own words", () => {
    assert.ok(page().includes("the retry starts here, from 1, when the upload fails"));
  });

  test("shows the proposed tickets in id order, and the plan's own yes once no question is open", () => {
    const html = page();
    assert.ok(html.indexOf("Retry in uploadFile") < html.indexOf("Show the retry count"));
    assert.ok(!html.includes("Yes, build it"));
    assert.ok(renderPlanPage(planPageData(STORY_WITH_NOTHING_OPEN, TICKETS)).includes("Yes, build it"));
  });

  test("gives every decision and ticket radio buttons with the recommended one marked and none picked, and a box for words", () => {
    const html = page();
    assert.equal((html.match(/type="radio"/g) ?? []).length, 2 + 2 + 2 + 2);
    assert.ok(!/ checked/.test(html));
    assert.equal((html.match(/class="recommended">recommended</g) ?? []).length, 2);
    assert.equal((html.match(/<textarea id="(decision|ticket)-/g) ?? []).length, 4);
    assert.match(html, /<textarea id="anything-else-[a-z0-9]+" name="anything-else-[a-z0-9]+" rows="2" data-anything-else>/);
    assert.ok(/<fieldset[^>]*><legend>/.test(html));
  });

  test("picks what the story says was picked, says it is their earlier pick, and nothing else", () => {
    const html = renderPlanPage(planPageData(STORY.replace("awaitsYes: true", "awaitsYes: true\ndecisionPicksSent: [B, none]"), TICKETS));
    assert.equal((html.match(/ checked/g) ?? []).length, 1);
    assert.ok(/value="B" checked/.test(html));
    assert.equal((html.match(/your earlier pick/g) ?? []).length, 1);
    assert.ok(!page().includes("your earlier pick"));
  });

  test("says where it is shown and what to type to change that, once", () => {
    const html = page();
    assert.equal(html.split(escapeHtml(whereShownLine("page"))).length - 1, 1);
    const artifact = renderPlanPage(planPageData(STORY, TICKETS), "artifact");
    assert.equal(artifact.split(escapeHtml(whereShownLine("artifact"))).length - 1, 1);
  });

  test("leaves the pane out of the line only when told the session draws none", () => {
    const withoutPane = renderPlanPage(planPageData(STORY, TICKETS), "page", process.cwd(), false);
    assert.ok(!withoutPane.includes("use the pane"));
    assert.equal(withoutPane.split(escapeHtml(whereShownLine("page", false))).length - 1, 1);
    assert.ok(renderPlanPage(planPageData(STORY, TICKETS), "page", process.cwd(), true).includes("use the pane"));
    assert.ok(page().includes("use the pane"));
  });

  test("reaches nothing outside itself", () => {
    const html = page();
    for (const reference of ["http", "<link", "src=", "url(", "@import", "fetch(", "XMLHttpRequest", "//cdn"]) {
      assert.ok(!html.includes(reference), reference);
    }
  });

  test("stays under the size bound, leaving the options out with a line when they are too long", () => {
    assert.ok(Buffer.byteLength(page()) < LARGEST_PAGE_BYTES);
    const longOptions = STORY.replace("- B. A queue", `- B. ${"A queue. ".repeat(40000)}`);
    const html = renderPlanPage(planPageData(longOptions, TICKETS));
    assert.ok(Buffer.byteLength(html) <= LARGEST_PAGE_BYTES);
    assert.ok(html.includes("The options are too long for this page."));
  });

  test("writes nothing when even without the options the page would pass the bound", () => {
    const hugeTicket = ticket("REPO-4", `Huge ${"word ".repeat(70000)}`);
    assert.throws(() => renderPlanPage(planPageData(STORY, [hugeTicket])), /past the 300 KB a page may take, so nothing was written/);
  });
});

describe("the block the page builds", () => {
  test("is empty while nothing is picked or typed", () => {
    assert.equal(blockFrom({ planYes: "", decisions: [{ number: "1", letter: "", words: "" }], tickets: [{ number: "1", choice: "", words: "" }], anythingElse: "" }), "");
  });

  test("answers decisions as a number and a letter, with the words on a prefixed line of their own", () => {
    const block = blockFrom({
      planYes: "",
      decisions: [
        { number: "1", letter: "A", words: "" },
        { number: "2", letter: "B", words: "but log\neach one" },
        { number: "3", letter: "", words: "ask the team first" },
        { number: "4", letter: "", words: "  " },
      ],
      tickets: [],
      anythingElse: "",
    });
    assert.equal(block, "1A\n2B\nOn decision 2: but log each one\nOn decision 3: ask the team first");
  });

  test("leads with yes at the playback, drops a ticket on a line of its own, and prefixes words on a ticket and remarks a line each", () => {
    const block = blockFrom({
      planYes: "yes",
      decisions: [],
      tickets: [
        { number: "1", choice: "build", words: "" },
        { number: "2", choice: "drop", words: "" },
        { number: "3", choice: "build", words: "name it retryCount" },
      ],
      anythingElse: "Keep it small.\n\nNo new dependency.",
    });
    assert.equal(block, "yes\ndrop 2\nOn ticket 3: name it retryCount\nAlso: Keep it small.\nAlso: No new dependency.");
  });

  test("never reads a remark as an answer, even one that says exactly yes, 1A or drop 2", () => {
    for (const remark of ["yes", "1A", "drop 2"]) {
      const block = blockFrom({ planYes: "", decisions: [], tickets: [{ number: "1", choice: "", words: remark }], anythingElse: remark });
      assert.equal(block, `On ticket 1: ${remark}\nAlso: ${remark}`);
      assert.deepEqual(block.split("\n").filter((line) => !/^(On [a-z]+ \d+|Also): /.test(line)), []);
    }
  });

  test("is the very function the page runs", () => {
    assert.ok(page().includes(blockFrom.toString()));
  });
});

describe("the command line", () => {
  const project = mkdtempSync(join(tmpdir(), "plan-page-"));
  after(() => rmSync(project, { recursive: true, force: true }));
  mkdirSync(join(project, ".sidequest", "stories"), { recursive: true });
  mkdirSync(join(project, ".sidequest", "tickets"), { recursive: true });
  writeFileSync(join(project, ".sidequest", "stories", "REPO-S3.md"), STORY);
  TICKETS.forEach((text, index) => writeFileSync(join(project, ".sidequest", "tickets", `REPO-${[2, 1, 9][index]}.md`), text));

  test("writes the page into the board's own folder, kept out of git, and prints its path", () => {
    const printed = execFileSync(process.execPath, [scriptPath, "REPO-S3", project], { encoding: "utf8" }).trim();
    assert.equal(printed, join(project, ".sidequest", "pages", "REPO-S3.html"));
    assert.ok(existsSync(printed));
    assert.equal(readFileSync(join(project, ".sidequest", "pages", ".gitignore"), "utf8"), "*\n");
  });

  test("--no-pane writes the page without the pane in its line, with the option in any place", () => {
    const printed = runFromCommandLine(["--no-pane", "REPO-S3", project]).text;
    assert.ok(!readFileSync(printed, "utf8").includes("use the pane"));
    runFromCommandLine(["REPO-S3", project, "--artifact"]);
    assert.ok(readFileSync(printed, "utf8").includes("use the pane"));
  });

  test("names the story it could not find and writes nothing", () => {
    const outcome = runFromCommandLine(["REPO-S8", project]);
    assert.equal(outcome.exitCode, 1);
    assert.match(outcome.text, /No story REPO-S8 at /);
    assert.ok(!existsSync(join(project, ".sidequest", "pages", "REPO-S8.html")));
  });

  test("says how it is used when no story is given", () => {
    assert.deepEqual(runFromCommandLine([]), { text: "Usage: node plan-page.mjs <story id> [project folder] [--artifact] [--no-pane]", exitCode: 2 });
  });
});

// Just enough of a browser for the page's own script: radios, textareas, one form and local storage.
function pageWorld(html, storage = new Map()) {
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  const radios = [...html.matchAll(/<input type="radio" id="[^"]*" name="([^"]*)" value="([^"]*)"( checked)?( data-never-kept)?>/g)].map((match) => ({
    name: match[1],
    value: match[2],
    checked: match[3] !== undefined,
    dataset: match[4] === undefined ? {} : { neverKept: "" },
  }));
  const textareas = [...html.matchAll(/<textarea id="[^"]*" name="([^"]*)"/g)].map((match) => ({ name: match[1], value: "" }));
  const form = {
    querySelectorAll: (selector) => ({ textarea: textareas, "input:checked": radios.filter((radio) => radio.checked), "input[type=radio]": radios })[selector] ?? [],
    querySelector: () => null,
    addEventListener() {},
  };
  const theme = { value: "system", addEventListener(event, callback) { this[event] = callback; } };
  const elements = { theme, plan: form, answer: { value: "" }, copy: { addEventListener() {} }, "copy-status": {} };
  const localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  const globals = { document: { documentElement: { dataset: {} }, getElementById: (id) => elements[id] }, localStorage, JSON, navigator: {} };
  vm.runInNewContext(script, globals);
  return { theme, appearance: globals.document.documentElement.dataset, radios, textareas, form, storage, flowSteps: globals.flowSteps, keepAnswers: (key) => globals.keepAnswers(key, form) };
}

describe("what the page keeps in the browser", () => {
  const projectA = join(tmpdir(), "plan-page-project-a");
  const projectB = join(tmpdir(), "plan-page-project-b");
  const pageIn = (folder, story = STORY, tickets = TICKETS) => renderPlanPage(planPageData(story, tickets), "page", folder);
  const keyIn = (html) => /startPage\("([^"]+)"\)/.exec(html)[1];
  const typed = (world) => world.textareas.map((field) => field.value).filter((value) => value !== "");

  test("the key names the project folder as well as the story", () => {
    assert.notEqual(keyIn(pageIn(projectA)), keyIn(pageIn(projectB)));
    assert.equal(keyIn(pageIn(projectA)), storageKeyFor(projectA, "REPO-S3"));
    assert.notEqual(storageKeyFor(projectA, "REPO-S3"), storageKeyFor(projectA, "REPO-S4"));
    assert.equal(keyIn(pageIn(projectA)), keyIn(pageIn(projectA)));
  });

  test("words typed for one project never appear on the other's page, and come back on its own", () => {
    const sharedStorage = new Map();
    const first = pageWorld(pageIn(projectA), sharedStorage);
    first.textareas.at(-1).value = "words for project A";
    first.keepAnswers(keyIn(pageIn(projectA)));

    assert.deepEqual(typed(pageWorld(pageIn(projectB), sharedStorage)), []);
    assert.deepEqual(typed(pageWorld(pageIn(projectA), sharedStorage)), ["words for project A"]);
  });

  test("the yes to a plan is never kept and never put back", () => {
    const html = pageIn(projectA, STORY_WITH_NOTHING_OPEN);
    const world = pageWorld(html);
    const planRadios = world.radios.filter((radio) => radio.name === "plan-yes");
    planRadios.find((radio) => radio.value === "yes").checked = true;
    world.keepAnswers(keyIn(html));
    assert.equal("plan-yes" in JSON.parse(world.storage.get(keyIn(html))), false);

    const seeded = new Map([[keyIn(html), JSON.stringify({ "plan-yes": "yes" })]]);
    assert.equal(pageWorld(html, seeded).radios.some((radio) => radio.name === "plan-yes" && radio.checked), false);
  });

  test("a pick kept for an earlier question never fills a changed one, nor a remark an earlier plan's", () => {
    const decisionName = (html) => /name="(decision-1-[a-z0-9]+)"/.exec(html)[1];
    const anythingElseName = (html) => /name="(anything-else-[a-z0-9]+)"/.exec(html)[1];
    const changedQuestion = STORY.replace("Option B: Five", "Option B: Four");
    const changedTickets = [...TICKETS, ticket("REPO-3", "A new ticket").replace("story: REPO-S1", "story: REPO-S3")];

    assert.notEqual(decisionName(pageIn(projectA)), decisionName(pageIn(projectA, changedQuestion)));
    assert.notEqual(anythingElseName(pageIn(projectA)), anythingElseName(pageIn(projectA, STORY, changedTickets)));

    const sharedStorage = new Map();
    const before = pageWorld(pageIn(projectA), sharedStorage);
    before.radios.find((radio) => radio.name === decisionName(pageIn(projectA)) && radio.value === "B").checked = true;
    before.keepAnswers(keyIn(pageIn(projectA)));
    const after = pageWorld(pageIn(projectA, changedQuestion), sharedStorage);
    assert.equal(after.radios.some((radio) => radio.checked), false);
  });
});

test("an optional comparison draws editable escaped flows, with corrections distinct from consent", () => {
  const canvas = "### Canvas\nCurrent: Source -> Cache\nProposed: Source -> Permission -> Cache\nRollback: switch off <script>\n\n";
  const data = planPageData(STORY.replace("### Options", canvas + "### Options"), TICKETS);
  const html = renderPlanPage(data);
  assert.match(html, /data-flow="Current"/);
  assert.match(html, /<li>Source<\/li><li>Permission<\/li><li>Cache<\/li>/);
  assert.match(html, /switch off &lt;script&gt;/);
  assert.doesNotMatch(page(), /data-flow="Current"/);
  const answers = { planYes: "yes", tickets: [], decisions: [], flows: [{ label: "Proposed", value: "Cache -> test\nyes" }] };
  assert.equal(blockFrom(answers), "Correction to Proposed flow: Cache -> test yes");
});

test("lanes written as list lines draw as boxes, with the lines beside them kept as a list", () => {
  const canvas = "### Canvas\n- Current: Viewer -> Membership check -> Photo\n- Proposed: Viewer -> Link check -> Photo\n- Example: a private window opens the album\n- Rollback: switch link access off\n\n";
  const html = renderPlanPage(planPageData(STORY.replace("### Options", canvas + "### Options"), TICKETS));

  assert.match(html, /<h2>Today and proposed<\/h2>/);
  assert.match(html, /<li>Viewer<\/li><li>Link check<\/li><li>Photo<\/li>/);
  assert.match(html, /<textarea[^>]*data-flow="Proposed"[^>]*>Viewer -&gt; Link check -&gt; Photo<\/textarea>/);
  assert.match(html, /<ul><li>Example: a private window opens the album<\/li><li>Rollback: switch link access off<\/li><\/ul>/);
  assert.match(html, /Your correction goes into the block at the bottom to paste back, and is never a yes\./);
});

test("a plan that records only the case as it runs today draws that one flow, with its other lines listed under it", () => {
  for (const lane of ["- Journey: Viewer -> Membership check -> Photo", "- Current: Viewer -> Membership check -> Photo"]) {
    const canvas = `### Canvas\n${lane}\n- Unknown: who checks the link (unresolved)\n- Example: a private window opens the album\n\n`;
    const html = renderPlanPage(planPageData(STORY.replace("### Options", canvas + "### Options"), TICKETS));

    assert.match(html, /<h2>The case as it runs<\/h2>/);
    assert.match(html, /<ol class="flow"><li>Viewer<\/li><li>Membership check<\/li><li>Photo<\/li><\/ol>/);
    assert.equal((html.match(/class="flow"/g) ?? []).length, 1);
    assert.doesNotMatch(html, /Today and proposed/);
    assert.match(html, /<ul><li>Unknown: who checks the link \(unresolved\)<\/li><li>Example: a private window opens the album<\/li><\/ul>/);
  }
});

test("the yes to build is not offered on the page while a question is open", () => {
  const html = renderPlanPage(planPageData(STORY, TICKETS));

  assert.doesNotMatch(html, /name="plan-yes"/);
  assert.match(html, /name="decision-1-/);
});

test("a picture of parts and relations with no lanes is listed a line a row, parts, relations, conflict and failure first, with no empty drawing", () => {
  const canvas = [
    "### Canvas",
    "- Example: a private window opens the album",
    "- Failure: a revoked link still served from a cache",
    "- Relations: viewer -> link check: the token, on each request; link check -> photo store: a yes or no",
    "- Unknown: which caches keep a copy <b>after</b> a revoke",
    "- Parts: viewer; link check, owns the tokens; photo store, owns the photos",
    "- Conflict: a revoke and an open of the same link at once",
    "",
    "",
  ].join("\n");
  const html = renderPlanPage(planPageData(STORY.replace("### Options", canvas + "### Options"), TICKETS));
  const rows = [...html.matchAll(/<li class="picture-line"><strong>(\w+)<\/strong>/g)].map((match) => match[1]);

  assert.deepEqual(rows, ["Parts", "Relations", "Conflict", "Failure", "Example", "Unknown"]);
  assert.match(html, /<strong>Relations<\/strong><ul><li>viewer -&gt; link check: the token, on each request<\/li><li>link check -&gt; photo store: a yes or no<\/li><\/ul>/);
  assert.match(html, /which caches keep a copy &lt;b&gt;after&lt;\/b&gt; a revoke/);
  assert.doesNotMatch(html, /data-flow=|class="flow"|class="comparison"|Today and proposed/);
  assert.match(html, /To correct a line, say so in Anything else\./);
});

test("the engineering choices get a section of their own, and none is drawn when the plan has none", () => {
  const choices = "### Engineering choices\n- Reuses `retry()` in `src/net.ts:12`: it already backs off.\n- The rule lives in `uploadFile`, nowhere else.\n\n";
  const html = renderPlanPage(planPageData(STORY.replace("### Options", choices + "### Options"), TICKETS));

  assert.match(html, /<h2>Engineering choices<\/h2><ul><li>Reuses <code>retry\(\)<\/code> in <code>src\/net\.ts:12<\/code>: it already backs off\.<\/li>/);
  assert.doesNotMatch(page(), /Engineering choices/);
});

test("what was taken by default shows beside an open question too, with how to change one", () => {
  const stillAsking = STORY.replace("awaitsYes: true\n", "");
  const data = planPageData(stillAsking, TICKETS);
  const html = renderPlanPage(data);

  assert.equal(data.proposed.length, 0);
  assert.ok(data.takenByDefault.length > 0);
  assert.match(html, /<h2>Taken by default<\/h2><p class="meta">Small choices that can be changed later\. To change one, say so in Anything else\.<\/p><ul>/);
});

test("an answer whose label is only its letter leads with what it gets, and one with no gets reads as a sentence and its cost", () => {
  const story = STORY.replace(/## Decisions for you[\s\S]*?(?=\n## )/, "## Decisions for you\n1. What should search match on?\n   Recommended: name text and every tag\n   Option B: B\n   Gets: tags only\n   Costs: no search by file name\n   Option C: richer queries\n   Costs: add has to store a date\n");
  const html = renderPlanPage(planPageData(story, TICKETS));

  assert.match(html, /tags only\. Costs: no search by file name\./);
  assert.doesNotMatch(html, /B: tags only/);
  assert.match(html, /richer queries\. Costs: add has to store a date\./);
  assert.doesNotMatch(html, /richer queries: Costs/);
});

test("a step opens the right words for editing even when two steps have the same label", () => {
  const { flowSteps } = pageWorld(page());
  const flow = "Read  -> Check → Read ->";
  const steps = flowSteps(flow);
  assert.deepEqual(Array.from(steps, (step) => step.text), ["Read", "Check", "Read", ""]);
  assert.equal(steps[2].start, flow.lastIndexOf("Read"));
  assert.equal(steps[3].start, flow.length);
});

test("appearance follows the system until changed and is separate from project answers", () => {
  const { theme, appearance, storage } = pageWorld(page());
  assert.equal(appearance.theme, "system");
  for (const value of ["dark", "light", "system"]) {
    theme.value = value;
    theme.change();
    assert.equal(appearance.theme, value);
    assert.equal(pageWorld(page(), storage).theme.value, value);
  }
  assert.deepEqual([...storage.keys()], ["sidequest-plan-theme"]);
});

test("the theme can change even if the browser blocks storage", () => {
  const blocked = () => { throw new Error("storage disabled"); };
  const { theme, appearance } = pageWorld(page(), { get: blocked, set: blocked });
  assert.equal(appearance.theme, "system");
  theme.value = "dark";
  theme.change();
  assert.equal(appearance.theme, "dark");
});
