#!/usr/bin/env node
// Four disposable sample projects for the three levels, with made-up names only. harbor-desk has three parents whose
// tasks look alike (the same task titles under each) with a decision waiting in two of them, a tracker key on one and
// none on the others, and one task under no parent. lantern-notes has tasks under no parent only. meadow-site has one
// parent whose task shares a title with harbor-desk's. harbor-desk and meadow-site each hold a Quartermaster proposal
// with the same id. A fourth project, also named harbor-desk, sits in another folder with harbor-desk's phone app
// feature under the same id and title. Run it with a folder to write them there for a look in the browser; the tests write them to a
// temporary folder and remove it.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const story = ({ id, title, goal, question }) => `---
id: ${id}
title: "${title}"
created: 2026-12-10
updated: 2026-12-12
---

## In short
Goal: ${goal} Done you can check: the sample check passes.

## Decisions for you
${question ? `1. ${question}\n   Recommended: Keep it as it is\n   Option B: Change it now\n   Gets: drafts sync sooner\n   Costs: one more day of work\n` : ""}
## Decisions
`;

const ticket = ({ id, title, status, story: storyId, blockedBy = [], log = [], forYou = "" }) => `---
id: ${id}
title: "${title}"
status: ${status}
kind: build
mode: afk
category: implement
${storyId ? `story: ${storyId}\n` : ""}blockedBy: [${blockedBy.join(", ")}]
created: 2026-12-10
updated: 2026-12-12
---
${forYou ? `\n## For you\nQuestion: ${forYou}\n` : ""}
## What
The work of this sample task.

## Done when
- [ ] The sample check for this task passes.

## Log
- 2026-12-10T09:00Z created
${log.map((line) => `- ${line}`).join("\n")}
`;

const proposal = ({ id, kind, target, status, evidence }) => `---
id: ${id}
kind: ${kind}
target: ${target}
status: ${status}
created: 2026-12-11
evidence:
${evidence.map((line) => `  - ${line}`).join("\n")}
---

## Change
A sample change for ${target}.
`;

const SKIPPED = "2026-12-12T10:00Z note review skipped: reviewed with its story, not on its own";

/** The same task titles under each look-alike parent. */
function lookAlikeTasks(storyId, first, statuses) {
  const titles = ["Save the draft locally", "Sync the draft when back online", "Show an offline badge"];
  return titles.map((title, index) => {
    const id = `HD-${first + index}`;
    const status = statuses[index];
    const log = status === "review" ? [SKIPPED] : status === "doing" ? ["2026-12-12T11:00Z started worker"] : [];
    const blockedBy = index === 1 ? [`HD-${first}`] : [];
    return [`tickets/${id}.md`, ticket({ id, title, status, story: storyId, blockedBy, log })];
  });
}

const HARBOR = {
  "board.json": { version: 1, prefix: "HD", nextTicket: 11, nextStory: 4, settings: { worktrees: true } },
  "stories/HD-S1.md": story({ id: "HD-S1", title: "ACME-12: Offline drafts: the web app", goal: "drafts written in the web app survive a dropped network.", question: "Where do drafts wait while offline?" }),
  "stories/HD-S2.md": story({ id: "HD-S2", title: "Offline drafts: the phone app", goal: "drafts written on the phone survive a dropped network.", question: "Where do drafts wait while offline?" }),
  "stories/HD-S3.md": story({ id: "HD-S3", title: "Offline drafts: the browser extension", goal: "drafts written in the extension survive a dropped network." }),
  ...Object.fromEntries([
    ...lookAlikeTasks("HD-S1", 1, ["doing", "ready", "review"]),
    ...lookAlikeTasks("HD-S2", 4, ["ready", "ready", "inbox"]),
    ...lookAlikeTasks("HD-S3", 7, ["done", "review", "review"]),
  ]),
  "tickets/HD-10.md": ticket({ id: "HD-10", title: "Write the release note", status: "ready" }),
};

const LANTERN = {
  "board.json": { version: 1, prefix: "LN", nextTicket: 4, nextStory: 1, settings: { worktrees: true } },
  "tickets/LN-1.md": ticket({ id: "LN-1", title: "Import notes from a folder", status: "ready" }),
  "tickets/LN-2.md": ticket({ id: "LN-2", title: "Tag notes by colour", status: "doing", log: ["2026-12-12T09:30Z started worker"] }),
  "tickets/LN-3.md": ticket({ id: "LN-3", title: "Export notes as one file", status: "inbox" }),
};

const MEADOW = {
  "board.json": { version: 1, prefix: "MS", nextTicket: 2, nextStory: 2, settings: { worktrees: true } },
  "stories/MS-S1.md": story({ id: "MS-S1", title: "Contact form", goal: "a visitor can send a message from the site." }),
  "tickets/MS-1.md": ticket({ id: "MS-1", title: "Save the draft locally", status: "needs-you", story: "MS-S1", forYou: "Keep a half-written message for a day or a week?" }),
};

/** A second project of the same name in another folder, holding a feature with the same id, title and question. */
const TWIN = {
  "board.json": { version: 1, prefix: "HD", nextTicket: 7, nextStory: 3, settings: { worktrees: true } },
  "stories/HD-S2.md": story({ id: "HD-S2", title: "Offline drafts: the phone app", goal: "the second copy keeps its own drafts.", question: "Where do drafts wait while offline?" }),
  ...Object.fromEntries(lookAlikeTasks("HD-S2", 4, ["doing", "ready", "ready"])),
};

const PROPOSALS = {
  harbor: { "P-1.md": proposal({ id: "P-1", kind: "script", target: "Save the draft locally", status: "proposed", evidence: ["script:build-and-zip"] }) },
  lantern: {},
  meadow: { "P-1.md": proposal({ id: "P-1", kind: "fix", target: "the contact form check", status: "applied", evidence: ["fix:MS-1"] }) },
};

/** @param {string} folder @param {Record<string, unknown>} files @param {Record<string, string>} proposals */
function writeProject(folder, files, proposals) {
  for (const [name, content] of Object.entries(files)) {
    const path = join(folder, ".sidequest", name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
  }
  for (const [name, content] of Object.entries(proposals)) {
    const path = join(folder, ".claude", "quartermaster", "proposals", name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, content);
  }
}

/** Writes the three sample projects under a folder and returns where each is. @param {string} parent */
export function writeLookAlikeProjects(parent) {
  const folders = { harbor: join(parent, "harbor-desk"), lantern: join(parent, "lantern-notes"), meadow: join(parent, "meadow-site"), twin: join(parent, "elsewhere", "harbor-desk") };
  writeProject(folders.harbor, HARBOR, PROPOSALS.harbor);
  writeProject(folders.twin, TWIN, {});
  writeProject(folders.lantern, LANTERN, PROPOSALS.lantern);
  writeProject(folders.meadow, MEADOW, PROPOSALS.meadow);
  return folders;
}

/** The three sample projects in a fresh temporary folder, and a way to remove it. */
export function lookAlikeProjects() {
  const scratch = mkdtempSync(join(tmpdir(), "companion-look-alike-"));
  return { ...writeLookAlikeProjects(scratch), remove: () => rmSync(scratch, { recursive: true, force: true }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const target = process.argv[2];
  if (!target) {
    console.error("Usage: node plugins/companion/scripts/fixtures/look-alike-projects.mjs <empty folder outside any real project>");
    process.exitCode = 2;
  } else {
    const folders = writeLookAlikeProjects(resolve(target));
    console.log(Object.values(folders).join("\n"));
  }
}
