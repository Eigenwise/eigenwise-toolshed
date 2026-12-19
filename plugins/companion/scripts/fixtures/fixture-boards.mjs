// Sample boards for the tests, and what the tests need around them. Synthetic names only.
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURES_FOLDER = dirname(fileURLToPath(import.meta.url));
export const ORCHARD = join(FIXTURES_FOLDER, "orchard");
export const NO_BOARD = join(FIXTURES_FOLDER, "no-board");
const NO_CONFIG = join(FIXTURES_FOLDER, "no-config-here");

/** What `git worktree list --porcelain` prints for a main checkout with one linked worktree on feature/receipts-a. */
export function worktreeListFor(mainCheckout) {
  return [
    `worktree ${mainCheckout}`,
    "HEAD 1111111111111111111111111111111111111111",
    "branch refs/heads/main",
    "",
    `worktree ${join(dirname(mainCheckout), "orchard-receipts-a")}`,
    "HEAD 2222222222222222222222222222222222222222",
    "branch refs/heads/feature/receipts-a",
    "",
  ].join("\n");
}

/** Reading options that run no git and read no config folder of this machine. */
export function readingOptionsFor(mainCheckout) {
  const listWorktrees = (projectFolder) => (projectFolder === mainCheckout ? worktreeListFor(mainCheckout) : "");
  return { listWorktrees, configDirectory: NO_CONFIG, git: () => () => undefined };
}

function filesUnder(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(folder, entry.name)) : [join(folder, entry.name)],
  );
}

/** Every file under a folder with a hash of its bytes, to show a run changed none of them. */
export function snapshotOf(folder) {
  return Object.fromEntries(filesUnder(folder).map((path) => [relative(folder, path), createHash("sha256").update(readFileSync(path)).digest("hex")]));
}

/** A copy of the orchard project in a fresh folder outside the repository, for a test that changes a file. */
export function copyOfOrchard() {
  const folder = join(mkdtempSync(join(tmpdir(), "companion-")), "orchard");
  cpSync(ORCHARD, folder, { recursive: true });
  return { folder, remove: () => rmSync(dirname(folder), { recursive: true, force: true }) };
}
