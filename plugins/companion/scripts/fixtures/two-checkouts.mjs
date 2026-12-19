// A disposable sample project in a temporary folder: a real git repository with two linked worktrees, one per branch,
// and a board in the main checkout with two plans of the same title, one owned in each worktree, and a third plan with
// no owner on file. Synthetic names only. Every test that writes uses one of these, never a real board.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const NORTH_BRANCH = "feature/receipts-north";
export const SOUTH_BRANCH = "feature/receipts-south";

const gitEnvironment = { ...process.env, GIT_AUTHOR_NAME: "Sample", GIT_AUTHOR_EMAIL: "sample@example.com", GIT_COMMITTER_NAME: "Sample", GIT_COMMITTER_EMAIL: "sample@example.com" };

const git = (cwd, ...args) => execFileSync("git", args, { cwd, env: gitEnvironment, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const story = (id, title, question, recommended, other) => `---
id: ${id}
title: ${title}
created: 2026-12-10
updated: 2026-12-11
---

## Destination
${title} for the sample shop.

## In short
Goal: ${title.toLowerCase()} work for ${id}. Done you can check: the sample check passes.

## Decisions for you
1. ${question}
   Recommended: ${recommended}
   Option B: ${other}

## Decisions

## Out of scope
Nothing else.
`;

const ticket = (id, title, storyId, branch) => `---
id: ${id}
title: ${title}
status: ready
kind: build
mode: afk
category: implement
story: ${storyId}
branch: ${branch}
blockedBy: []
created: 2026-12-10
updated: 2026-12-11
---

## What
The work of ${id}.

## Done when
- [ ] The sample check for ${id} passes.

## Log
- 2026-12-11T09:00Z created
`;

const BOARD_FILES = {
  "board.json": `${JSON.stringify({ version: 1, prefix: "SH", nextTicket: 3, nextStory: 4, settings: { worktrees: true } }, null, 2)}\n`,
  "stories/SH-S1.md": story("SH-S1", "Receipt emails", "Plain text or HTML?", "Plain text first", "HTML from the start"),
  "stories/SH-S2.md": story("SH-S2", "Receipt emails", "Which storefront first?", "The north storefront", "Both at once"),
  "stories/SH-S3.md": story("SH-S3", "Gift cards", "Do gift cards expire?", "Never", "After a year"),
  "tickets/SH-1.md": ticket("SH-1", "Send north receipts", "SH-S1", NORTH_BRANCH),
  "tickets/SH-2.md": ticket("SH-2", "Send south receipts", "SH-S2", SOUTH_BRANCH),
};

function writeBoard(board) {
  for (const [name, text] of Object.entries(BOARD_FILES)) {
    mkdirSync(join(board, name, ".."), { recursive: true });
    writeFileSync(join(board, name), text);
  }
}

/** A fresh sample project: the main checkout, its two worktrees and its board, and a way to remove all of it. */
export function twoCheckoutProject() {
  const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), "companion-checkouts-")));
  const main = join(scratch, "shop");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  writeFileSync(join(main, ".gitignore"), ".sidequest/\n.claude/\n");
  git(main, "add", ".gitignore");
  git(main, "commit", "-q", "-m", "Start the sample shop");
  const north = join(scratch, "shop-north");
  const south = join(scratch, "shop-south");
  git(main, "worktree", "add", "-q", "-b", NORTH_BRANCH, north);
  git(main, "worktree", "add", "-q", "-b", SOUTH_BRANCH, south);
  const board = join(main, ".sidequest");
  writeBoard(board);
  return {
    main,
    north,
    south,
    board,
    handoffFolder: join(main, ".claude", "companion", "handoffs"),
    /** Changes one board file, as a session recording on the board would. */
    editBoard(name, from, to) {
      const path = join(board, name);
      writeFileSync(path, readFileSync(path, "utf8").replace(from, to));
    },
    remove: () => rmSync(scratch, { recursive: true, force: true }),
  };
}
