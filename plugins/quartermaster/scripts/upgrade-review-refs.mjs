#!/usr/bin/env node
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { OLDER_REVIEW_REF_NAMESPACES } from "./upgrade-findings.mjs";
import { gitLines, runGit } from "./upgrade-worktrees.mjs";

const refsIn = (project, extra) => gitLines(project, ["for-each-ref", "--format=%(refname)", ...extra, ...OLDER_REVIEW_REF_NAMESPACES]);

export function deleteMergedReviewRefs(project) {
  const total = refsIn(project, []).length;
  const merged = refsIn(project, ["--merged", "HEAD"]);
  const input = merged.map((name) => `delete ${name}\n`).join("");
  const result = merged.length === 0 ? { exitCode: 0 } : runGit(project, ["update-ref", "--stdin"], input);
  return { total, deleted: result.exitCode === 0 ? merged.length : 0, failed: result.exitCode !== 0 };
}

export function describeDeletion({ total, deleted, failed }) {
  if (failed) return "git refused the deletion: no review ref was removed";
  return `${deleted} of ${total} review refs deleted (merged into the checked-out branch); ${total - deleted} unmerged kept`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(describeDeletion(deleteMergedReviewRefs(resolve(process.argv[2] ?? process.cwd()))));
}
