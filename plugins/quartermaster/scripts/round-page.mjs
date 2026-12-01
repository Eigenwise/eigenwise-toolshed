#!/usr/bin/env node
// Writes one self-contained page for a round or a review, under the private records folder of the project, and prints its path.
// The page is a file on this machine. Nothing here sends it anywhere: the person opens it and pastes their answers back.
// Usage: node round-page.mjs <project path> [data file]   (data file defaults to <project>/.claude/quartermaster/private/round-data.json)
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PRIVATE_FOLDER, keepPrivateFolderOutOfGit, keepRecordsOutOfGit, writeInto } from "./records-folder.mjs";
import { renderRoundPage } from "./round-page-render.mjs";

export const ROUND_DATA_FILE = `${PRIVATE_FOLDER}/round-data.json`;

export const pageFileName = (kind, date) => `${kind}-${date}.html`;

function readData(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`cannot read the round's data from ${file}: ${error.message}`);
  }
}

/** Writes the page and returns its absolute path. */
export function writeRoundPage(projectPath, dataFile, date) {
  const data = readData(dataFile);
  const page = renderRoundPage(data, date, projectPath);
  keepRecordsOutOfGit(projectPath);
  keepPrivateFolderOutOfGit(projectPath);
  const file = path.join(projectPath, PRIVATE_FOLDER, pageFileName(data.kind, date));
  writeInto(file, page);
  return file;
}

function isRunDirectly() {
  return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
}

if (isRunDirectly()) {
  try {
    const project = path.resolve(process.argv[2] ?? process.cwd());
    const dataFile = path.resolve(process.argv[3] ?? path.join(project, ROUND_DATA_FILE));
    process.stdout.write(`${writeRoundPage(project, dataFile, new Date().toISOString().slice(0, 10))}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
