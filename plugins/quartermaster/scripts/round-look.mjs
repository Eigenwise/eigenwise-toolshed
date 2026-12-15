#!/usr/bin/env node
// The one look a round takes at a project's recent sessions. It reads them once, prints the mining aggregate the round
// works from and writes the summary the /quartermaster pane draws, both from that same reading. A second look at the
// same sessions reads none of them again. It makes no network call, and what it keeps stays in the private folder.
// Usage: node round-look.mjs [project path] [--days 30] [--sessions 40]
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { minedOnce } from './evidence-snapshot.mjs';
import { writeInsightsFrom } from './insights-summary.mjs';
import { parseArguments, renderWithinBudget } from './mine.mjs';
import { projectHomeOf } from './project-home-of.mjs';

/** `look` says which project was read, when its sessions were scanned and whether this call scanned them. */
export async function roundLook(projectPath, environment, nowMs, options = {}, scan = undefined) {
  const project = projectHomeOf(projectPath, environment);
  const { aggregate, made, reused } = await minedOnce(project, environment, nowMs, options, scan);
  writeInsightsFrom(aggregate, project, environment, Date.parse(made), options);
  return { ...aggregate, look: { project, made, reused } };
}

function isEntryPoint() {
  return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
}

if (isEntryPoint()) {
  try {
    const { projectPath, ...options } = parseArguments(process.argv.slice(2));
    process.stdout.write(`${renderWithinBudget(await roundLook(projectPath ?? process.cwd(), process.env, Date.now(), options))}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
