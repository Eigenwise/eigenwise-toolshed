#!/usr/bin/env node
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const MOST_ENTRIES = 100;
const MANIFESTS = ["package.json", "pyproject.toml", "requirements.txt", "Cargo.toml", "go.mod", "pom.xml", "build.gradle", "Gemfile", "composer.json", "Makefile"];
const INSTRUCTION_FILES = ["CLAUDE.md", "AGENTS.md"];

function entriesOf(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true }).map((entry) => ({ name: entry.name, kind: entry.isDirectory() ? "folder" : "file" }));
  } catch {
    return [];
  }
}

const namesOf = (entries) => entries.map((entry) => entry.name);

export function projectFolderFacts(project) {
  const root = entriesOf(project);
  const names = namesOf(root);
  return {
    project,
    isEmpty: root.length === 0,
    isGitRepository: names.includes(".git"),
    manifests: MANIFESTS.filter((name) => names.includes(name)),
    instructionFiles: INSTRUCTION_FILES.filter((name) => names.includes(name)),
    hasBoard: names.includes(".sidequest"),
    claudeFolder: namesOf(entriesOf(join(project, ".claude"))).slice(0, MOST_ENTRIES),
    rootEntries: root.slice(0, MOST_ENTRIES),
    rootEntriesLeftOut: Math.max(0, root.length - MOST_ENTRIES),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(JSON.stringify(projectFolderFacts(resolve(process.argv[2] ?? process.cwd())), null, 2));
}
