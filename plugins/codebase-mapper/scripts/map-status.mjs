#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const CARD_DIRECTORY = ".claude/rules/map";
export const INDEX_FILE = ".claude/rules/codebase-map.md";
export const CARD_BYTE_LIMIT = 2560;
export const CHECK_RECORD_FILE = ".claude/codebase-mapper/checked.json";
// Git takes no abbreviation of a commit id shorter than four characters, and a SHA-256 id has 64.
const COMMIT_ID_SHAPE = /^[0-9a-f]{4,64}$/i;
const BRACE_ALTERNATIVES = /\{([^{}]*,[^{}]*)\}/;
// Measured on Windows: 1024 pathspecs from one pattern still fit on a git command line and 2048 do not. A quarter of
// that leaves room for a card with several such patterns, and no real card comes near it.
const MOST_PATTERNS_FROM_ONE = 256;

function unquote(text) {
  return text.trim().replace(/^["']|["']$/g, "");
}

function frontmatterLines(text) {
  const match = text.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---/);
  return match ? match[1].split("\n") : [];
}

function readBlockList(lines) {
  const items = [];
  for (const line of lines) {
    const item = line.match(/^\s+-\s+(.+)$/);
    if (!item) break;
    items.push(unquote(item[1]));
  }
  return items;
}

function braceDepthChange(character) {
  if (character === "{") return 1;
  return character === "}" ? -1 : 0;
}

// A brace that is never closed, or closed and never opened, is a typing mistake: every comma splits then, so the
// mistake cannot swallow the pattern after it.
function splitAtCommasOutsideBraces(text) {
  const pieces = [""];
  let braceDepth = 0;
  for (const character of text) {
    braceDepth += braceDepthChange(character);
    if (character === "," && braceDepth === 0) pieces.push("");
    else pieces[pieces.length - 1] += character;
  }
  return braceDepth === 0 ? pieces : text.split(",");
}

function readInlineList(text) {
  return splitAtCommasOutsideBraces(text.replace(/^\[|\]$/g, "")).map(unquote).filter(Boolean);
}

function readPaths(lines) {
  const start = lines.findIndex((line) => line.startsWith("paths:"));
  if (start === -1) return [];
  const inline = lines[start].slice("paths:".length).trim();
  if (inline.startsWith("[")) return readInlineList(inline);
  if (inline) return [unquote(inline)];
  return readBlockList(lines.slice(start + 1));
}

function readVerifiedAt(lines) {
  const found = lines.map((line) => line.match(/^verified-at:\s*(\S+)/)).find(Boolean);
  return found ? unquote(found[1]) : null;
}

export function parseCard(text) {
  const lines = frontmatterLines(text);
  return { paths: readPaths(lines), verifiedAt: readVerifiedAt(lines) };
}

// Node's own limit is 1 MiB, and past it git's answer reads as no answer: a card over a large area named its paths
// as matching no file and its commits as uncountable (GH-912).
const GIT_OUTPUT_LIMIT_BYTES = 1024 * 1024 * 512;

function runGit(root, args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: GIT_OUTPUT_LIMIT_BYTES, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

// The host matches a card's paths from the folder that holds the card's .claude folder: a name with no slash
// matches at any depth, and a leading slash means that folder only. Git needs its own spelling of both.
export function cardPathspec(glob) {
  if (glob.startsWith("./")) return null;
  if (glob.startsWith("/")) return `:(glob)${glob.slice(1)}`;
  return glob.includes("/") ? `:(glob)${glob}` : `:(glob)**/${glob}`;
}

function expandFirstBraceGroup(glob) {
  const group = glob.match(BRACE_ALTERNATIVES);
  if (!group) return [glob];
  const before = glob.slice(0, group.index);
  const after = glob.slice(group.index + group[0].length);
  return group[1].split(",").map((alternative) => `${before}${alternative}${after}`);
}

// The host expands braces in a card's paths. A git pathspec reads them as plain characters, so each alternative
// becomes a pattern of its own. Braces with no comma inside stay as written. So does a pattern that would become
// more patterns than a git command line holds: this runs at every session start and must not hang there.
export function expandBraces(glob) {
  let patterns = [glob];
  while (patterns.some((pattern) => BRACE_ALTERNATIVES.test(pattern))) {
    patterns = [...new Set(patterns.flatMap(expandFirstBraceGroup))];
    if (patterns.length > MOST_PATTERNS_FROM_ONE) return [glob];
  }
  return patterns;
}

function cardPathspecs(glob) {
  return expandBraces(glob).map(cardPathspec).filter((pathspec) => pathspec !== null);
}

function classifyPatterns(paths) {
  return {
    loadable: paths.filter((glob) => cardPathspecs(glob).length > 0),
    neverLoaded: paths.filter((glob) => cardPathspecs(glob).length === 0),
  };
}

function matchesAnyFile(root, glob) {
  const output = runGit(root, ["ls-files", "--cached", "--others", "--exclude-standard", "--", ...cardPathspecs(glob)]);
  return Boolean(output && output.trim());
}

function isKnownCommit(root, sha) {
  return runGit(root, ["rev-parse", "--verify", "--quiet", `${sha}^{commit}`]) !== null;
}

function isAncestor(root, olderSha, newerSha) {
  return runGit(root, ["merge-base", "--is-ancestor", olderSha, newerSha]) !== null;
}

const STAMP_MISSING = "missing";
const STAMP_ON_THIS_HISTORY = "on this history";
const STAMP_ON_ANOTHER_HISTORY = "on another history";
const STAMP_NOT_HELD_HERE = "a commit id this repository does not hold";
const STAMP_NEVER_A_COMMIT = "never a commit";

// A commit id this repository does not hold can still be a real one: a branch commit that was squashed away never
// reaches a fresh clone. Anything else that git cannot resolve was never a commit.
function stampStanding(root, verifiedAt) {
  if (!verifiedAt) return STAMP_MISSING;
  if (isAncestor(root, verifiedAt, "HEAD")) return STAMP_ON_THIS_HISTORY;
  if (isKnownCommit(root, verifiedAt)) return STAMP_ON_ANOTHER_HISTORY;
  return COMMIT_ID_SHAPE.test(verifiedAt) ? STAMP_NOT_HELD_HERE : STAMP_NEVER_A_COMMIT;
}

function noPathsReason(neverLoaded) {
  return neverLoaded.length > 0 ? "only patterns the host never loads (a ./ pattern)" : "no paths";
}

const REASON_FOR_STAMP = {
  [STAMP_MISSING]: "no verified-at",
  [STAMP_NEVER_A_COMMIT]: "verified-at is not a commit id",
  [STAMP_NOT_HELD_HERE]: "verified-at is not a commit in this repository",
};

function uncountedReason(commits) {
  return commits === null ? "git could not count the commits" : null;
}

function staleReason({ paths, neverLoaded, standing, commits }) {
  if (paths.length === 0) return noPathsReason(neverLoaded);
  return REASON_FOR_STAMP[standing] ?? uncountedReason(commits);
}

function cardFilePath(fileName) {
  return `${CARD_DIRECTORY}/${fileName}`;
}

function commitList(root, args) {
  const output = runGit(root, args);
  return output === null ? [] : output.split("\n").filter(Boolean);
}

// --follow keeps a rename from looking like a new card: a rename adds no verified-at line, only the path changes.
// -G also matches the commit that removed the line, so this is only asked for a card that carries a stamp.
function stampCommit(root, fileName) {
  const args = ["log", "-1", "--follow", "--format=%H", "-G^verified-at:", "--", cardFilePath(fileName)];
  return commitList(root, args)[0] ?? null;
}

function commitsTouchingCardSince(root, fileName, sha) {
  return commitList(root, ["log", "--follow", "--format=%H", `${sha}..HEAD`, "--", cardFilePath(fileName)]);
}

// Seen in a repository where other people land most of the commits: nine commits in five days put five of five cards
// out of date, three of them only by dependency bumps, lockfiles and tests, which a card about the code is never wrong
// about. A built-in list by file name, with no setting. What it costs: a card that names library versions or a
// manifest's scripts, or that describes the test layout, can drift with nothing said.
const DEPENDENCY_FILE_NAMES = new Set([
  "package.json", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb", "deno.lock",
  "requirements.txt", "pyproject.toml", "Pipfile", "Pipfile.lock", "poetry.lock", "uv.lock",
  "Cargo.toml", "Cargo.lock", "go.mod", "go.sum", "Gemfile", "Gemfile.lock", "composer.json", "composer.lock",
  "pubspec.yaml", "pubspec.lock", "packages.lock.json", "gradle.lockfile", "Package.resolved", "Podfile.lock", "mix.lock",
]);
// A source folder that happens to be named test or spec reads as tests too, and a test helper outside these folders
// with none of these names counts as code.
const TEST_FOLDER_NAMES = new Set(["test", "tests", "__tests__", "__snapshots__", "spec", "testdata"]);
// Only code extensions: `openapi.spec.yaml` is a specification an area serves, not a test of it.
const TEST_FILE_NAME_SHAPES = [
  /[._](test|spec)\.(js|jsx|mjs|cjs|ts|tsx|mts|cts|py|rb|go|rs|php|ex|exs|dart)$/,
  /^test_.+\.py$/,
  /[a-z0-9](Tests?|Spec)\.(java|kt|scala|groovy|cs|swift)$/,
];

export function isDependencyOrTestFile(path) {
  const segments = path.split("/");
  const fileName = segments.pop();
  if (DEPENDENCY_FILE_NAMES.has(fileName)) return true;
  if (segments.some((segment) => TEST_FOLDER_NAMES.has(segment))) return true;
  return TEST_FILE_NAME_SHAPES.some((shape) => shape.test(fileName));
}

const COMMIT_START = "\u0001";

// With -z each commit reads as <id>\0\n<file>\0<file>\0, and a file name needs no unquoting.
function changedFilesByCommit(logOutput) {
  return logOutput
    .split(COMMIT_START)
    .filter(Boolean)
    .map((record) => {
      const [commit, ...files] = record.split("\0");
      return { commit, files: files.map((file) => file.replace(/^\n/, "")).filter(Boolean) };
    });
}

// One git call per card, as before: the log that lists the commits under the card's globs also names the files each
// one changed there. --no-renames names both sides of a move, so a move into or out of the area is seen.
function areaCommitsSince(root, sha, paths) {
  const args = ["log", "--no-merges", "--no-renames", "-z", "--name-only", `--format=${COMMIT_START}%H`, `${sha}..HEAD`, "--"];
  const output = runGit(root, [...args, ...paths.flatMap(cardPathspecs)]);
  return output === null ? null : changedFilesByCommit(output);
}

function changesWhatACardDescribes({ files }) {
  return files.some((file) => !isDependencyOrTestFile(file));
}

// A merge commit is not counted: it only joins commits that are counted on their own side.
// A commit that changed the card together with its area vouches for itself only. The stamp vouches for what came before it.
function countCommitsSince(root, fileName, sha, paths) {
  const areaCommits = areaCommitsSince(root, sha, paths);
  if (areaCommits === null) return null;
  const commitsWithCard = new Set(commitsTouchingCardSince(root, fileName, sha));
  return areaCommits.filter((entry) => !commitsWithCard.has(entry.commit) && changesWhatACardDescribes(entry)).length;
}

const STANDINGS_COUNTED_FROM_THE_CARD_COMMIT = [STAMP_ON_ANOTHER_HISTORY, STAMP_NOT_HELD_HERE];

// A stamp counts only when it is on this history, so two clones agree. A stamp that is a commit somewhere else is
// counted from the last commit that moved the stamp. A card with no stamp, or one that was never a commit, is not counted.
function countingBase(root, fileName, verifiedAt, standing) {
  if (standing === STAMP_ON_THIS_HISTORY) return { sha: verifiedAt, source: "verified-at" };
  if (!STANDINGS_COUNTED_FROM_THE_CARD_COMMIT.includes(standing)) return null;
  const stamped = stampCommit(root, fileName);
  return stamped ? { sha: stamped, source: "card-commit" } : null;
}

// Seen: a person asked three days running why his map was behind, and the only way to say "checked, still true" was a
// one-line pull request moving stamps on cards that were right. So a session that checked a card and changed nothing
// records the commit it checked up to on this machine, and the count starts from whichever is later in history.
// A recorded commit this history does not hold says nothing, and a stamp moved past it wins.
function isCommitId(value) {
  return typeof value === "string" && COMMIT_ID_SHAPE.test(value);
}

function laterOfStampAndCheck(root, base, checkedUpTo) {
  if (!base || !isCommitId(checkedUpTo)) return base;
  const isLaterOnThisHistory = isAncestor(root, base.sha, checkedUpTo) && isAncestor(root, checkedUpTo, "HEAD");
  return isLaterOnThisHistory ? { sha: checkedUpTo, source: "checked-here" } : base;
}

function countCardCommits(root, fileName, { verifiedAt, standing, checkedUpTo }, paths) {
  const stampBase = paths.length > 0 ? countingBase(root, fileName, verifiedAt, standing) : null;
  const base = laterOfStampAndCheck(root, stampBase, checkedUpTo);
  const commits = base ? countCommitsSince(root, fileName, base.sha, paths) : null;
  return { commits, countedFrom: commits === null ? null : base.source, since: commits > 0 ? base.sha : null };
}

// A long list of patterns would make a diff command no one reads: the session re-derives such a card instead.
const MOST_PATHSPECS_IN_A_DIFF_COMMAND = 12;

// Quoted for any shell: a pathspec carries parentheses and stars.
function diffCommands(since, paths) {
  const pathspecs = since ? paths.flatMap(cardPathspecs) : [];
  if (pathspecs.length === 0 || pathspecs.length > MOST_PATHSPECS_IN_A_DIFF_COMMAND) return { diffStatCommand: null, diffCommand: null };
  const range = `${since}..HEAD -- ${pathspecs.map((pathspec) => `"${pathspec}"`).join(" ")}`;
  return { diffStatCommand: `git diff --stat ${range}`, diffCommand: `git diff ${range}` };
}

// Seen: one card was over the limit in a checkout with Windows line endings and under it in another, so the size is
// counted on the text with every line ending made one character.
export function cardSize(text) {
  return Buffer.byteLength(text.replace(/\r\n/g, "\n"), "utf8");
}

export function assessCard(root, fileName, checks = readChecks(root)) {
  const text = readFileSync(join(root, CARD_DIRECTORY, fileName), "utf8");
  const { paths: declaredPaths, verifiedAt } = parseCard(text);
  const { loadable: paths, neverLoaded } = classifyPatterns(declaredPaths);
  const standing = stampStanding(root, verifiedAt);
  const checkedUpTo = Object.hasOwn(checks, fileName) ? checks[fileName] : null;
  const { commits, countedFrom, since } = countCardCommits(root, fileName, { verifiedAt, standing, checkedUpTo }, paths);
  return {
    card: fileName,
    status: commits === 0 ? "fresh" : "stale",
    commits,
    countedFrom,
    since,
    ...diffCommands(since, paths),
    reason: staleReason({ paths, neverLoaded, standing, commits }),
    emptyGlobs: paths.filter((glob) => !matchesAnyFile(root, glob)),
    neverLoaded,
    oversize: cardSize(text) > CARD_BYTE_LIMIT,
  };
}

/** What this machine recorded as checked and still true: card file name to the commit the check went up to. */
export function readChecks(root) {
  try {
    const record = JSON.parse(readFileSync(join(root, CHECK_RECORD_FILE), "utf8"));
    const checkedUpTo = record?.checkedUpTo;
    return typeof checkedUpTo === "object" && checkedUpTo !== null ? checkedUpTo : {};
  } catch {
    return {};
  }
}

export function listCardFiles(root) {
  const directory = join(root, CARD_DIRECTORY);
  if (!existsSync(directory)) return [];
  return readdirSync(directory).filter((name) => name.endsWith(".md")).sort();
}

function findingNotes({ unusable, withEmptyGlobs, withNeverLoaded, withOversize, indexMissing }) {
  const countedNotes = [
    [unusable, "cannot be checked (stamp or paths unusable)"],
    [withEmptyGlobs, "point at files that are gone"],
    [withNeverLoaded, "use a path pattern Claude Code never loads"],
    [withOversize, `over ${CARD_BYTE_LIMIT / 1024} KB`],
  ]
    .filter(([count]) => count > 0)
    .map(([count, finding]) => `${count} ${finding}`);
  const notes = indexMissing ? [...countedNotes, "the index codebase-map.md is missing"] : countedNotes;
  return notes.map((note) => `, ${note}`).join("");
}

export function formatLine({ total, changed, ...findings }) {
  if (total === 0) return "Codebase map: no areas yet.";
  const notes = findingNotes(findings);
  if (changed === 0 && notes === "") return "Codebase map: no area changed since its last check.";
  return `Codebase map: ${changed} of ${total} areas changed since their last check${notes}. /codebase-mapper:refresh checks them.`;
}

export function mapStatus(root) {
  const checks = readChecks(root);
  const cards = listCardFiles(root).map((fileName) => assessCard(root, fileName, checks));
  const changed = cards.filter((card) => card.commits > 0).length;
  const unusable = cards.filter((card) => card.status === "stale" && !(card.commits > 0)).length;
  const counts = {
    total: cards.length,
    changed,
    unusable,
    stale: changed + unusable,
    withEmptyGlobs: cards.filter((card) => card.emptyGlobs.length > 0).length,
    withNeverLoaded: cards.filter((card) => card.neverLoaded.length > 0).length,
    withOversize: cards.filter((card) => card.oversize).length,
    indexMissing: cards.length > 0 && !existsSync(join(root, INDEX_FILE)),
  };
  return { ...counts, line: formatLine(counts), cards };
}

export function repositoryRoot(startDirectory) {
  const topLevel = runGit(startDirectory, ["rev-parse", "--show-toplevel"]);
  return topLevel ? topLevel.trim() : startDirectory;
}

function nearestMapFolder(startDirectory, stopDirectory) {
  const stop = realpathSync.native(stopDirectory);
  let directory = startDirectory;
  while (!existsSync(join(directory, CARD_DIRECTORY))) {
    const parent = dirname(directory);
    if (parent === directory || realpathSync.native(directory) === stop) return null;
    directory = parent;
  }
  return directory;
}

// The host reads a card's paths from the folder that holds its .claude folder, which can sit below the git top level.
// Git runs from that folder too, so the pathspecs mean the same thing to both.
export function mapRoot(startDirectory) {
  if (!existsSync(startDirectory)) return startDirectory;
  const topLevel = repositoryRoot(startDirectory);
  return nearestMapFolder(resolve(startDirectory), topLevel) ?? topLevel;
}

function startDirectoryFrom(argv) {
  const flagIndex = argv.indexOf("--root");
  return flagIndex === -1 ? process.cwd() : (argv[flagIndex + 1] ?? process.cwd());
}

function main(argv) {
  const status = mapStatus(mapRoot(startDirectoryFrom(argv)));
  process.stdout.write(argv.includes("--line") ? `${status.line}\n` : `${JSON.stringify(status, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
