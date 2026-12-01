import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const RECORDS_FOLDER = ".claude/quartermaster";
export const PRIVATE_FOLDER = `${RECORDS_FOLDER}/private`;

export function writeInto(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

export function keepRecordsOutOfGit(project) {
  const path = join(project, RECORDS_FOLDER, ".gitignore");
  if (!existsSync(path)) writeInto(path, "# Quartermaster's records stay personal until a team chooses to share them.\n# Delete this file to commit them.\n*\n");
}

// The insights summary quotes prompts, session titles and goals, so it sits in a folder with its own ignore file: a team that
// deletes the records folder's ignore file to share its proposals does not publish what a person typed.
export function keepPrivateFolderOutOfGit(project) {
  const path = join(project, PRIVATE_FOLDER, ".gitignore");
  if (!existsSync(path)) writeInto(path, "# Quoted prompts, session titles and goals live here. This folder stays out of git even when the records folder is shared.\n*\n");

}
