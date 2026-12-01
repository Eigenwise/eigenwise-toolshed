#!/usr/bin/env node
// Searches the plugins this machine already knows about: the catalog cache (with install counts) and the manifest of every
// marketplace added here. Reads local files only, makes no network call and writes nothing.
// Usage: node catalog.mjs --query "<generic capability words>" [--limit 8] [--project <folder>]
//        node catalog.mjs --installed [--project <folder>]
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readAvailablePlugins, readInstalledPlugins } from "./catalog-read.mjs";
import { DEFAULT_LIMIT, searchPlugins, termsOf } from "./catalog-search.mjs";
import { UsageError, parseFlags } from "./command-line.mjs";
import { configDirectoryOf } from "./config-directory.mjs";

const FLAGS = { valueFlags: ["--query", "--limit", "--project"], booleanFlags: ["--installed"] };

function pluginsDirectoryOf(environment) {
  const configDirectory = configDirectoryOf(environment, homedir());
  if (configDirectory === undefined) throw new UsageError("no Claude config folder found");
  return join(configDirectory, "plugins");
}

function limitOf(text) {
  if (text === undefined) return DEFAULT_LIMIT;
  const limit = Number(text);
  if (!Number.isInteger(limit) || limit < 1) throw new UsageError("--limit needs a whole number of 1 or more");
  return limit;
}

export function runCatalog(argv, environment = process.env) {
  const flags = parseFlags(argv, FLAGS);
  const pluginsDirectory = pluginsDirectoryOf(environment);
  const installed = readInstalledPlugins(pluginsDirectory, resolve(flags.project ?? process.cwd()));
  const installedHere = installed.filter((plugin) => plugin.appliesToProject);
  if (flags.installed) return { installed: installedHere };
  const terms = termsOf(flags.query);
  if (terms.length === 0) throw new UsageError("give --query with a few generic capability words, or --installed");
  const { plugins, marketplaceCount, leftOutForName } = readAvailablePlugins(pluginsDirectory);
  const installedIds = new Set(installedHere.map((plugin) => plugin.id));
  const results = searchPlugins({ plugins, installedIds, terms, limit: limitOf(flags.limit) });
  return { terms, searched: { marketplaces: marketplaceCount, plugins: plugins.length, leftOutForName }, results };
}

const isEntryPoint = () => Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntryPoint()) {
  try {
    process.stdout.write(`${JSON.stringify(runCatalog(process.argv.slice(2)))}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  }
}
