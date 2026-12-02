// What a session worked in, read from what it did rather than from the project's files: the kinds of file it edited, the
// packages its edits import, the manifests it touched and the checks it ran. A reader names a framework struggle from this.
import path from 'node:path';
import { bump } from './mine-session.mjs';

const READ_LIMIT = 20000;
const FILE_KIND_LIMIT = 8;
const PACKAGE_LIMIT = 10;
const CHECK_LIMIT = 6;
const MANIFEST = /^(?:package\.json|pyproject\.toml|requirements[\w-]*\.txt|setup\.py|Pipfile|composer\.json|Cargo\.toml|go\.mod|Gemfile|pom\.xml|build\.gradle(?:\.kts)?|[\w.-]+\.csproj|deno\.json|pubspec\.yaml|mix\.exs)$/;
const MODULE_IMPORTS = /(?:\bfrom\s+|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"\s]+)['"]/g;
const PYTHON_IMPORTS = /^\s*(?:from|import)\s+([A-Za-z_][\w]*)/gm;
const PACKAGE_NAME = /^(?:@[\w.-]+\/)?[\w][\w.-]*$/;
const PYTHON_FILE = /\.pyi?$/i;

export function createStack() {
  return { fileKinds: new Map(), packages: new Map(), manifests: new Set(), checks: new Map() };
}

function fileKindOf(filePath) {
  const name = path.basename(String(filePath).replace(/\\/g, '/'));
  const extension = path.extname(name).toLowerCase();
  return extension || name;
}

// `@scope/name/sub` and `name/sub` are the packages `@scope/name` and `name`; a relative path or an alias (`$lib`, `#x`, `~/x`) is none.
function packageOf(specifier) {
  const segments = specifier.split('/');
  const name = specifier.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0];
  return PACKAGE_NAME.test(name) ? name : null;
}

function importedPackages(filePath, text) {
  const pattern = PYTHON_FILE.test(String(filePath)) ? PYTHON_IMPORTS : MODULE_IMPORTS;
  return [...String(text ?? '').slice(0, READ_LIMIT).matchAll(pattern)].map((match) => packageOf(match[1])).filter(Boolean);
}

export function noteTouchedFile(stack, filePath) {
  const name = path.basename(String(filePath ?? '').replace(/\\/g, '/'));
  if (MANIFEST.test(name)) stack.manifests.add(name);
}

export function noteEditedFile(stack, filePath, writtenText) {
  bump(stack.fileKinds, fileKindOf(filePath));
  for (const name of new Set(importedPackages(filePath, writtenText))) bump(stack.packages, name);
}

export function noteCheck(stack, checkName) {
  bump(stack.checks, checkName);
}

function addCounts(into, from) {
  for (const [name, count] of from) into.set(name, (into.get(name) ?? 0) + count);
}

export function mergeStacks(into, from) {
  addCounts(into.fileKinds, from.fileKinds);
  addCounts(into.packages, from.packages);
  addCounts(into.checks, from.checks);
  for (const name of from.manifests) into.manifests.add(name);
}

function mostCounted(counts, limit, clip) {
  const ranked = [...counts].sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0])).slice(0, limit);
  return Object.fromEntries(ranked.map(([name, count]) => [clip(name), count]));
}

/** The stack as a trail prints it; `clip` masks and cuts every name. */
export function stackSummary(stack, clip) {
  return {
    fileKinds: mostCounted(stack.fileKinds, FILE_KIND_LIMIT, clip),
    packages: mostCounted(stack.packages, PACKAGE_LIMIT, clip),
    manifests: [...stack.manifests].sort().map(clip),
    checks: mostCounted(stack.checks, CHECK_LIMIT, clip),
  };
}
