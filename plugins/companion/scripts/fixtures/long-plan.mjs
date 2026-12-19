#!/usr/bin/env node
// A disposable sample project with made-up names only, for reading a plan progressively and its work breakdown.
// quince-yard has one feature whose plan has every section and is long: a title of 150 characters, an analysis of
// several thousand words with its options, approach and a code block, and an excerpt with a line 200 characters
// wide. Its four tasks are done with a passing check and review, being built with a failing check, waiting on two
// others by name, and ready with nothing recorded. A second feature has only its short version. Run it with a folder
// to write it there for a look in the browser; the tests write it to a temporary folder and remove it.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Exactly 150 characters. */
export const LONG_TITLE = "Weigh every crate at the gate and print one label per crate, so the yard always knows what left, what came back and what is still out on the road, now";
/** A line of code exactly 200 characters wide. */
export const WIDE_LINE = `const label = printLabel({ crate: crate.id, grams: reading.grams, gate: gate.name, printedAt: clock.now(), copies: settings.copiesPerCrate, layout: "one-line" }); // ${"x".repeat(34)}`;

const SENTENCES = [
  "The gate scale already reports a weight for every crate that passes, but nothing keeps it once the crate is through.",
  "A driver who asks what left the yard gets an answer from memory, and the shops count again when the crates arrive.",
  "Printing the weight on the crate itself means the number travels with the thing it describes, and no list has to be matched.",
  "The printer at the gate is idle most of the day, so one more label per crate costs paper and a second at most.",
  "Crates that come back empty are weighed too, which tells the yard how much was sold without anyone counting by hand.",
];

/** About three thousand words of plain analysis, in short paragraphs. */
function longAnalysis() {
  const paragraphs = Array.from({ length: 30 }, (_unused, index) => `Part ${index + 1}. ${SENTENCES.join(" ")} ${SENTENCES.slice(0, 3).join(" ")}`);
  return [
    ...paragraphs,
    "### Options",
    "A. Weigh at the gate and print there. One place, one scale, one printer.",
    "B. Weigh in the packing shed. Earlier, but crates are moved again after.",
    "### Engineering choices",
    "- Reuse the scale reader in `src/scale.js` for the weight; nothing new reads the scale.",
    "- The label layout lives in one place, `src/label.js`.",
    "```",
    WIDE_LINE,
    "```",
  ].join("\n\n");
}

const DECISIONS = [
  "- D-1: Units on the label? Answer: Kilograms with one decimal. Decided by: human on 2026-12-01",
  "- D-2: One label or two? Answer: One per crate. Decided by: default on 2026-12-01",
  "- D-3: Where it prints? Answer: At the gate. Decided by: human on 2026-12-01",
  "- D-4: What when the printer is out of paper? Answer: The weight is kept and printed later. Decided by: default on 2026-12-01",
  "- D-5: Empty crates too? Answer: Yes, they are weighed on the way back. Decided by: human on 2026-12-02",
  "- D-6: Who sees the day's weights? Answer: Anyone at the yard. Decided by: default on 2026-12-02",
  "- D-7: How long are weights kept? Answer: A year. Decided by: default on 2026-12-02",
];

const FULL_PLAN = `---
id: QY-S1
title: "${LONG_TITLE}"
created: 2026-12-01
updated: 2026-12-12
---

## Destination
Every crate that leaves the yard carries its weight on a printed label.

Proof: weigh three sample crates at the gate and read the three labels against the scale.

## In short
Goal: crates are weighed once, at the gate. Done you can check: a sample crate prints its own weight.

Weakest assumption: the gate scale reports grams, not pounds.

## Analysis
${longAnalysis()}

## Path
1. Gate scale (src/scale.js:20) reads the weight
2. Label printer (src/label.js:8) prints it

## Excerpts
src/label.js:8
\`\`\`
${WIDE_LINE}
\`\`\`

## Decisions for you
1. Paper: which label size?
   Recommended: The small one
   Option B: The wide one
   Gets: room for a barcode
   Costs: a new roll for every printer

## Decisions
${DECISIONS.join("\n")}

## Out of scope
Weighing what comes back from the shops by hand.
`;

const SHORT_PLAN = `---
id: QY-S2
title: Count empty crates
created: 2026-12-01
updated: 2026-12-12
---

## In short
Goal: the yard knows how many empty crates it holds.
`;

const ticket = ({ id, title, status, story = "QY-S1", branch, blockedBy = [], what, log }) => `---
id: ${id}
title: "${title}"
status: ${status}
kind: build
mode: afk
category: implement
story: ${story}
${branch ? `branch: ${branch}\n` : ""}blockedBy: [${blockedBy.join(", ")}]
created: 2026-12-10
updated: 2026-12-12
---

## What
${what}

## Done when
- [ ] The sample check for this task passes.

## Log
- 2026-12-10T09:00Z created
${log.map((line) => `- ${line}`).join("\n")}
`;

const FILES = {
  "board.json": { version: 1, prefix: "QY", nextTicket: 5, nextStory: 3, settings: { worktrees: true } },
  "stories/QY-S1.md": FULL_PLAN,
  "stories/QY-S2.md": SHORT_PLAN,
  "tickets/QY-1.md": ticket({
    id: "QY-1", title: "Read the gate scale", status: "done", branch: "feature/gate-scale", what: "The gate keeps each crate's weight as the scale reports it.",
    log: ["2026-12-11T09:00Z started worker", "2026-12-11T10:00Z checked: `node --test scale.test.mjs`, 12 passed, exit 0", "2026-12-11T10:05Z finished", "2026-12-11T11:00Z note review pass: the weights match the three sample crates"],
  }),
  "tickets/QY-2.md": ticket({
    id: "QY-2", title: "Print one label per crate", status: "doing", branch: "feature/crate-labels", blockedBy: ["QY-1"], what: "Each crate gets one label with its weight in kilograms.",
    log: ["2026-12-12T09:00Z started worker", "2026-12-12T10:30Z checked: `node --test label.test.mjs`, 1 failed, exit 1"],
  }),
  "tickets/QY-3.md": ticket({
    id: "QY-3", title: "Show the day's weights", status: "ready", blockedBy: ["QY-2", "QY-4"], what: "The yard sees every weight of the day on one page.", log: [],
  }),
  "tickets/QY-4.md": ticket({
    id: "QY-4", title: "Keep a copy of each label", status: "ready", what: "A label that could not print is kept and printed later.", log: [],
  }),
};

/** Writes the sample project under a folder and returns where it is. @param {string} parent */
export function writeLongPlanProject(parent) {
  const folder = join(parent, "quince-yard");
  for (const [name, content] of Object.entries(FILES)) {
    const path = join(folder, ".sidequest", name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
  }
  return folder;
}

/** The sample project in a fresh temporary folder, and a way to remove it. */
export function longPlanProject() {
  const scratch = mkdtempSync(join(tmpdir(), "companion-long-plan-"));
  return { folder: writeLongPlanProject(scratch), remove: () => rmSync(scratch, { recursive: true, force: true }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const target = process.argv[2];
  if (!target) {
    console.error("Usage: node plugins/companion/scripts/fixtures/long-plan.mjs <empty folder outside any real project>");
    process.exitCode = 2;
  } else {
    console.log(writeLongPlanProject(resolve(target)));
  }
}
