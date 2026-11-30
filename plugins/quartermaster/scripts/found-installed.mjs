#!/usr/bin/env node
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { configDirectoryOf } from "./config-directory.mjs";
import { THIS_VERSION, TOOLSHED_MARKETPLACE, toolshedInstallsOf } from "./toolshed-installs.mjs";
import { isSamePath, readJsonOrEmpty } from "./upgrade-scan.mjs";

const SCOPES_WITH_A_PROJECT = ["project", "local"];

// The older version under the same name, and this version under its earlier name, are the upgrade's to move, not installs to name.
export function currentInstallEntries(record) {
  return toolshedInstallsOf(record).filter((entry) => entry.state === THIS_VERSION);
}

export function isInstalledHere(entry, project) {
  return SCOPES_WITH_A_PROJECT.includes(entry.scope) && typeof entry.projectPath === "string" && isSamePath(entry.projectPath, project);
}

const targetOf = (entry) => `${entry.name}@${TOOLSHED_MARKETPLACE}`;

export const undoCommand = (entry) => `claude plugin uninstall ${targetOf(entry)} --scope ${entry.scope}`;

export function findInstalledHere(configDirectory, project) {
  const record = readJsonOrEmpty(join(configDirectory, "plugins", "installed_plugins.json"));
  return currentInstallEntries(record).filter((entry) => isInstalledHere(entry, project));
}

export function findInstalledForAllProjects(configDirectory) {
  const record = readJsonOrEmpty(join(configDirectory, "plugins", "installed_plugins.json"));
  return currentInstallEntries(record).filter((entry) => entry.scope === "user");
}

export const forAllProjectsLine = (entry) => `${targetOf(entry)} is installed for all projects (user scope). Left alone: its undo would remove it from every project`;

// A plugin that was there before the run is not the run's to record: setup records only what it installs and writes.
export function foundLine(entry) {
  return `${targetOf(entry)} is already installed here at ${entry.scope} scope. Left alone, no record. Undo: ${undoCommand(entry)}`;
}

function valueAfter(commandLineArguments, flag) {
  const index = commandLineArguments.indexOf(flag);
  return index === -1 ? undefined : commandLineArguments[index + 1];
}

export function runFoundInstalled(commandLineArguments, environment, cwd) {
  const project = resolve(valueAfter(commandLineArguments, "--project") ?? cwd);
  const configDirectory = configDirectoryOf(environment, homedir());
  return [...findInstalledHere(configDirectory, project).map(foundLine), ...findInstalledForAllProjects(configDirectory).map(forAllProjectsLine)];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const lines = runFoundInstalled(process.argv.slice(2), process.env, process.cwd());
  if (lines.length > 0) console.log(lines.join("\n"));
}
