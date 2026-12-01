import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { deleteMergedReviewRefs, describeDeletion } from "./upgrade-review-refs.mjs";

const git = (folder, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: folder, encoding: "utf8" }).trim();

test("only review refs the checked-out branch already has are deleted, from a plain call with the folder", () => {
  const folder = mkdtempSync(join(tmpdir(), "quartermaster-refs-"));
  try {
    git(folder, "init", "-q");
    git(folder, "commit", "-q", "--allow-empty", "-m", "first");
    git(folder, "update-ref", "refs/sidequest/merged", "HEAD");
    git(folder, "commit", "-q", "--allow-empty", "-m", "second");
    git(folder, "update-ref", "refs/sidequest-rounds/unmerged", "HEAD");
    git(folder, "reset", "-q", "--hard", "HEAD~1");

    const outcome = deleteMergedReviewRefs(folder);

    assert.deepEqual(outcome, { total: 2, deleted: 1, failed: false });
    assert.equal(git(folder, "for-each-ref", "--format=%(refname)", "refs/sidequest/", "refs/sidequest-rounds/"), "refs/sidequest-rounds/unmerged");
    assert.equal(describeDeletion(outcome), "1 of 2 review refs deleted (merged into the checked-out branch); 1 unmerged kept");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("a folder with no review refs deletes nothing and says so", () => {
  const folder = mkdtempSync(join(tmpdir(), "quartermaster-norefs-"));
  try {
    git(folder, "init", "-q");

    assert.equal(describeDeletion(deleteMergedReviewRefs(folder)), "0 of 0 review refs deleted (merged into the checked-out branch); 0 unmerged kept");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
