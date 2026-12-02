#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { switchEntriesOf } from "./agent-teams-switch.mjs";
import { configDirectoryOf } from "./config-directory.mjs";
import { loadWithoutDatabaseModuleWarning } from "./database-module-warning.mjs";
import { isWiredToTheGateway, showsTheGateway } from "./gateway-wiring.mjs";
import {
  COMMITTED_SETTINGS,
  GATEWAY_PLUGIN,
  LOCAL_SETTINGS,
  OLDER_BOARD_FOLDER,
  OLDER_REVIEW_REF_NAMESPACES,
  USER_SCOPE,
  classifyHome,
  classifyProject,
  olderNamesIn,
  olderPluginsStillOn,
  pluginNamesInSettings,
  projectsStillOnOlderVersion,
  userScopeWaitLine,
} from "./upgrade-findings.mjs";
import {
  EARLIER_NAME,
  EARLIER_NAME_OF_THIS_VERSION,
  OLDER,
  OLDER_ONLY_PLUGINS,
  TOOLSHED_MARKETPLACE,
  installWords,
  isOlderVersionOfThisVersionsPlugin,
  moveCommands,
  toolshedInstallsOf,
  updateCommands,
} from "./toolshed-installs.mjs";
import { QUIET_DAYS, lastUseOf, lastUseWords, olderProjectCountLine, orderedByLastUse, recentUseCount } from "./upgrade-last-use.mjs";
import { readKeptAnswers } from "./upgrade-kept.mjs";
import { canonicalPath, comparablePath, gitLines, judgeOlderWorktreeFolders, readAgentBranches, readLinkedWorktrees, runGit } from "./upgrade-worktrees.mjs";

export { USER_SCOPE, runGit };

export function readJsonOrEmpty(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return parsed !== null && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function readTextOrEmpty(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

function entriesOf(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

export const isSamePath = (first, second) => comparablePath(canonicalPath(first)) === comparablePath(canonicalPath(second));

// The older board keyed every project by this slug, in its database and under its worktree root.
export function olderBoardSlug(projectPath) {
  const base =
    basename(resolve(projectPath)).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "project";
  return `${base}-${createHash("sha1").update(comparablePath(projectPath)).digest("hex").slice(0, 8)}`;
}

export const hostProjectSlug = (projectPath) => resolve(projectPath).replace(/[^a-zA-Z0-9]/g, "-");

const isTracked = (project, path) => gitLines(project, ["ls-files", "--", path]).length > 0;

const isIgnored = (project, path) => runGit(project, ["check-ignore", "-q", "--", path]).exitCode === 0;

function excludeFileOf(project) {
  const common = gitLines(project, ["rev-parse", "--git-common-dir"])[0];
  return common === undefined ? undefined : join(resolve(project, common), "info", "exclude");
}

const OLDER_EXCLUDE_LINES = [".claude/live-rules/", ".claude/live-rules.md", ".claude/quality-gate/"];

function staleExcludeLines(project) {
  const excludeFile = excludeFileOf(project);
  const lines = excludeFile === undefined ? [] : readTextOrEmpty(excludeFile).split(/\r?\n/).map((line) => line.trim());
  return OLDER_EXCLUDE_LINES.filter((line) => lines.includes(line) && !existsSync(join(project, line)));
}

function readReviewRefs(project) {
  const listOf = (extra) => gitLines(project, ["for-each-ref", "--format=%(refname)", ...extra, ...OLDER_REVIEW_REF_NAMESPACES]);
  return { total: listOf([]).length, merged: listOf(["--merged", "HEAD"]).length };
}

const NO_REPOSITORY = {
  isRepository: false,
  isSettingsCommitted: false,
  isLocalSettingsTracked: false,
  authorCount: 0,
  linkedWorktrees: [],
  agentBranches: { merged: 0, unmerged: 0 },
  reviewRefs: { total: 0, merged: 0 },
  isBoardKeptOutOfGit: true,
  staleExcludeLines: [],
};

function readGitFacts(project) {
  if (runGit(project, ["rev-parse", "--git-dir"]).exitCode !== 0) return NO_REPOSITORY;
  const linkedWorktrees = readLinkedWorktrees(project);
  return {
    isRepository: true,
    isSettingsCommitted: isTracked(project, COMMITTED_SETTINGS),
    isLocalSettingsTracked: isTracked(project, LOCAL_SETTINGS),
    authorCount: new Set(gitLines(project, ["log", "--format=%ae"])).size,
    linkedWorktrees,
    agentBranches: readAgentBranches(project, linkedWorktrees),
    reviewRefs: readReviewRefs(project),
    isBoardKeptOutOfGit: isTracked(project, ".sidequest") || isIgnored(project, ".sidequest/board.json"),
    staleExcludeLines: staleExcludeLines(project),
  };
}

const isConvertedRule = (entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== "codebase-map.md";

const linesOfText = (path) => readTextOrEmpty(path).split("\n").length - 1;

function linesUnder(folder) {
  return entriesOf(folder).reduce((total, entry) => {
    const path = join(folder, entry.name);
    return total + (entry.isDirectory() ? linesUnder(path) : linesOfText(path));
  }, 0);
}

// Only file checks, so it stays cheap across every installed project.
function readSourcePaths(project) {
  const has = (path) => existsSync(join(project, path));
  return {
    convertedRules: entriesOf(join(project, ".claude", "rules")).some(isConvertedRule),
    rulesFolder: has(".claude/live-rules"),
    rulesPage: has(".claude/live-rules.md"),
    olderMap: has(".claude/.codebase-info"),
    currentMap: has(".claude/rules/codebase-map.md"),
  };
}

function readPathFacts(project) {
  const has = (path) => existsSync(join(project, path));
  return {
    ...readSourcePaths(project),
    olderMapLines: linesUnder(join(project, ".claude", ".codebase-info")),
    qualityGateRecords: has(".claude/quality-gate/receipts") || has(".claude/quality-gate/crap.json"),
    boardFolder: has(".sidequest"),
  };
}

function readTrackedFacts(project, isRepository) {
  if (!isRepository) return { rulesFolder: false, rulesPage: false, olderMap: false, qualityGateRecords: false };
  return {
    rulesFolder: isTracked(project, ".claude/live-rules"),
    rulesPage: isTracked(project, ".claude/live-rules.md"),
    olderMap: isTracked(project, ".claude/.codebase-info"),
    qualityGateRecords: isTracked(project, ".claude/quality-gate"),
  };
}

const INSTRUCTION_FILES = ["CLAUDE.md", "AGENTS.md", ".claude/CLAUDE.md"];

function readInstructionFiles(project, isRepository) {
  return INSTRUCTION_FILES.map((path) => ({ path, names: olderNamesIn(readTextOrEmpty(join(project, path))) }))
    .filter((file) => file.names.length > 0)
    .map((file) => ({ ...file, isTracked: isRepository && isTracked(project, file.path) }));
}

function readMemoryNotes(configDirectory, project) {
  const folder = join(configDirectory, "projects", hostProjectSlug(project), "memory");
  return entriesOf(folder)
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => join(folder, entry.name))
    .filter((path) => olderNamesIn(readTextOrEmpty(path)).length > 0);
}

function readOlderWorktreeFolder(configDirectory, project, linkedWorktrees) {
  const path = join(configDirectory, "sidequest", "worktrees", olderBoardSlug(project));
  return { path, folders: judgeOlderWorktreeFolders(project, path, linkedWorktrees) };
}

const recordOrEmpty = (value) => (value !== null && typeof value === "object" ? value : {});

const currentBoardCategories = (project) => Object.keys(recordOrEmpty(readJsonOrEmpty(join(project, ".sidequest", "board.json")).categories));

const currentBoardTiers = (project) => recordOrEmpty(readJsonOrEmpty(join(project, ".sidequest", "board.json")).tiers);

const currentBoardWorktrees = (project) => recordOrEmpty(readJsonOrEmpty(join(project, ".sidequest", "board.json")).settings).worktrees;

function queryOrEmpty(database, sql, ...parameters) {
  try {
    return database.prepare(sql).all(...parameters);
  } catch {
    return [];
  }
}

function parseJsonOrEmpty(text) {
  try {
    return JSON.parse(String(text)) ?? {};
  } catch {
    return {};
  }
}

const fallbackOf = (fallback) => (fallback?.model === undefined ? undefined : { model: fallback.model, effort: fallback.effort });

function routeOf(row) {
  const data = parseJsonOrEmpty(row.data);
  const route = data.route ?? {};
  return { category: row.category_id, model: route.model ?? "?", effort: route.effort ?? "?", fallback: fallbackOf(data.fallback) };
}

function readProfile(database, slug) {
  const assigned = queryOrEmpty(
    database,
    "SELECT p.id, p.name, p.source FROM project_routing_profiles a JOIN routing_profiles p ON p.id = a.profile_id WHERE a.project = ?",
    slug,
  )[0];
  if (assigned === undefined) return undefined;
  const rows = queryOrEmpty(database, "SELECT category_id, data FROM routing_profile_entries WHERE profile_id = ? ORDER BY position, category_id", assigned.id);
  return { name: assigned.name, source: assigned.source, routes: rows.map(routeOf) };
}

function readOpenTickets(database, slug) {
  const rows = queryOrEmpty(
    database,
    "SELECT status, COUNT(*) AS count FROM tickets WHERE project = ? AND status != 'done' AND COALESCE(archived, 0) = 0 GROUP BY status",
    slug,
  );
  return Object.fromEntries(rows.map((row) => [String(row.status), Number(row.count)]));
}

function listOpenTickets(database, slug) {
  const rows = queryOrEmpty(
    database,
    "SELECT ref, status, data FROM tickets WHERE project = ? AND status != 'done' AND COALESCE(archived, 0) = 0 ORDER BY ord, ref",
    slug,
  );
  return rows.map((row) => ({ ref: String(row.ref ?? ""), status: String(row.status), title: String(parseJsonOrEmpty(row.data).title ?? "") }));
}

function readWorktreeIsolation(database, slug) {
  const row = queryOrEmpty(database, "SELECT data FROM projects WHERE slug = ?", slug)[0];
  return row === undefined ? undefined : parseJsonOrEmpty(row.data).worktreeIsolation;
}

const sqliteModule =() => loadWithoutDatabaseModuleWarning(() => createRequire(import.meta.url)("node:sqlite"));

export function readOlderBoard(databasePath, slug) {
  if (!existsSync(databasePath)) return { isPresent: false };
  try {
    const database = new (sqliteModule().DatabaseSync)(databasePath, { readOnly: true });
    try {
      const categoryRows = queryOrEmpty(database, "SELECT id, kind FROM project_categories WHERE project = ?", slug);
      return {
        isPresent: true,
        openByStatus: readOpenTickets(database, slug),
        openTickets: listOpenTickets(database, slug),
        profile: readProfile(database, slug),
        worktreeIsolation: readWorktreeIsolation(database, slug),
        projectCategories: categoryRows.map((row) => String(row.id)),
        projectCategoryRoles: Object.fromEntries(categoryRows.map((row) => [String(row.id), String(row.kind)])),
      };
    } finally {
      database.close();
    }
  } catch (error) {
    return { isPresent: true, unreadable: error.message };
  }
}

const readToolshedInstalls = (configDirectory) => toolshedInstallsOf(readJsonOrEmpty(join(configDirectory, "plugins", "installed_plugins.json")));

const appliesToProject = (project) => (entry) => entry.scope === "user" || (typeof entry.projectPath === "string" && isSamePath(entry.projectPath, project));

const projectSettingsOf = (projectPath) => [COMMITTED_SETTINGS, LOCAL_SETTINGS].map((file) => readJsonOrEmpty(join(projectPath, file)));

export const GATEWAY_WIRING_LIST = "wired-projects.json";

function parsedOrUndefined(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const isListOfPaths = (projects) => Array.isArray(projects) && projects.every((path) => typeof path === "string");

// The older gateway records each project it wires here. Only a list that was read whole lets the scan say nothing else is wired.
export function readGatewayWiringList(configDirectory) {
  const path = join(configDirectory, GATEWAY_PLUGIN, GATEWAY_WIRING_LIST);
  if (!existsSync(path)) return { state: "missing", projects: [] };
  const projects = parsedOrUndefined(readTextOrEmpty(path))?.projects;
  return isListOfPaths(projects) ? { state: "read", projects } : { state: "unreadable", projects: [] };
}

const projectFoldersInTheRecord = (record) =>
  Object.values(recordOrEmpty(record.plugins))
    .flatMap((entries) => (Array.isArray(entries) ? entries : []))
    .map((entry) => entry?.projectPath)
    .filter((path) => typeof path === "string" && path !== "");

// A project can be wired with no gateway install of its own and off the gateway's list, so every project folder the install record names is looked at too.
function gatewayCandidateProjects(configDirectory, wiringList) {
  const record = readJsonOrEmpty(join(configDirectory, "plugins", "installed_plugins.json"));
  return [...wiringList.projects, ...projectFoldersInTheRecord(record)];
}

const withoutRepeatedPaths = (paths) => paths.filter((path, index) => paths.findIndex((other) => isSamePath(other, path)) === index);

export function readGatewayWiredElsewhere(configDirectory, project, wiringList = readGatewayWiringList(configDirectory)) {
  const userSettingsFile = join(configDirectory, "settings.json");
  const projects = gatewayCandidateProjects(configDirectory, wiringList).filter((path) => existsSync(path) && !isSamePath(path, project));
  const wiredProjects = withoutRepeatedPaths(projects.filter((path) => projectSettingsOf(path).some(isWiredToTheGateway)));
  return [...wiredProjects, ...(isWiredToTheGateway(readJsonOrEmpty(userSettingsFile)) ? [userSettingsFile] : [])];
}

// The install record, the gateway's own folder in the config folder, or a settings file that is wired or names the plugin.
function readGatewayWasOnThisMachine(configDirectory, installs, settingsFiles) {
  const isInstalled = installs.some((install) => install.name === GATEWAY_PLUGIN);
  return isInstalled || existsSync(join(configDirectory, GATEWAY_PLUGIN)) || settingsFiles.some(showsTheGateway);
}

export function readProjectFacts(project, configDirectory) {
  const git = readGitFacts(project);
  const installs = readToolshedInstalls(configDirectory);
  const wiringList = readGatewayWiringList(configDirectory);
  const committed = readJsonOrEmpty(join(project, ".claude", "settings.json"));
  const local = readJsonOrEmpty(join(project, ".claude", "settings.local.json"));
  const userSettingsFile = join(configDirectory, "settings.json");
  const user = readJsonOrEmpty(userSettingsFile);
  return {
    path: resolve(project),
    committed,
    local,
    user,
    userSettingsFile,
    pluginsNamedInSettings: pluginNamesInSettings(committed, local, user),
    installs: installs.filter(appliesToProject(project)),
    gatewayWiredElsewhere: readGatewayWiredElsewhere(configDirectory, project, wiringList),
    gatewayWiringList: wiringList.state,
    gatewayWasOnThisMachine: readGatewayWasOnThisMachine(configDirectory, installs, [committed, local, user]),
    keptAnswers: readKeptAnswers(project),
    agentTeams: switchEntriesOf({ project, userSettingsFile, isTracked: (path) => git.isRepository && isTracked(project, path) }),
    ...git,
    isTeam: git.authorCount > 1,
    paths: readPathFacts(project),
    tracked: readTrackedFacts(project, git.isRepository),
    instructionFiles: readInstructionFiles(project, git.isRepository),
    memoryNotes: readMemoryNotes(configDirectory, project),
    olderWorktreeFolder: readOlderWorktreeFolder(configDirectory, project, git.linkedWorktrees),
    currentCategories: currentBoardCategories(project),
    currentWorktrees: currentBoardWorktrees(project),
    currentTiers: currentBoardTiers(project),
    board: readOlderBoard(join(configDirectory, "sidequest", "sidequest.db"), olderBoardSlug(project)),
  };
}

function modifiedMsOrUndefined(path) {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return undefined;
  }
}

function newestSessionMs(configDirectory, projectPath) {
  const folder = join(configDirectory, "projects", hostProjectSlug(projectPath));
  const times = entriesOf(folder)
    .filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"))
    .map((entry) => modifiedMsOrUndefined(join(folder, entry.name)))
    .filter((time) => time !== undefined);
  return times.length === 0 ? undefined : Math.max(...times);
}

function lastCommitMs(projectPath) {
  const seconds = Number(gitLines(projectPath, ["log", "-1", "--format=%ct"])[0]);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
}

// The host keeps a project's transcripts for about 30 days, and work done without a session is still use, so the newer of the last session and the last commit counts.
export function readLastUse(configDirectory, projectPath, isFolderPresent) {
  const session = newestSessionMs(configDirectory, projectPath);
  return lastUseOf(session, isFolderPresent ? lastCommitMs(projectPath) : undefined);
}

const installedPathOf = (entry) => (entry.scope === "user" || !entry.projectPath ? USER_SCOPE : entry.projectPath);

const projectKeyOf = (path) => (path === USER_SCOPE ? path : comparablePath(path));

function groupByProject(entries) {
  const projects = new Map();
  for (const entry of entries) {
    const path = installedPathOf(entry);
    const key = projectKeyOf(path);
    const project = projects.get(key) ?? { path, scopes: new Set(), plugins: new Set(), olderInstalls: [] };
    project.scopes.add(entry.scope);
    project.plugins.add(entry.name);
    if (isOlderVersionOfThisVersionsPlugin(entry)) project.olderInstalls.push(installWords(entry));
    projects.set(key, project);
  }
  return [...projects.values()];
}

function settingsFor(projectPath, configDirectory) {
  if (projectPath === USER_SCOPE) return { committed: readJsonOrEmpty(join(configDirectory, "settings.json")), local: {} };
  return {
    committed: readJsonOrEmpty(join(projectPath, ".claude", "settings.json")),
    local: readJsonOrEmpty(join(projectPath, ".claude", "settings.local.json")),
  };
}

// Only what is the older version by its install: this version under the same name is not listed here.
export function readInstalledProjects(configDirectory) {
  const olderEntries = readToolshedInstalls(configDirectory).filter((entry) => entry.state === OLDER);
  return groupByProject(olderEntries).map((project) => {
    const settings = settingsFor(project.path, configDirectory);
    const isFolderPresent = project.path === USER_SCOPE || existsSync(project.path);
    return {
      path: project.path,
      scopes: [...project.scopes],
      installed: [...project.plugins],
      olderPluginsOn: olderPluginsStillOn(settings.committed, settings.local),
      olderInstalls: project.olderInstalls,
      isGatewayKept: project.path !== USER_SCOPE && readKeptAnswers(project.path).gateway !== undefined,
      isFolderPresent,
      lastUse: project.path === USER_SCOPE ? undefined : readLastUse(configDirectory, project.path, isFolderPresent),
    };
  });
}

const HOME_FOLDERS = [
  "sidequest",
  "codebase-mapper-state",
  "live-rules-state",
  "quartermaster-state",
  TOOLSHED_MARKETPLACE,
  "toolshed/registry",
  "codex-gateway",
  "model-gateway",
  `plugins/cache/${TOOLSHED_MARKETPLACE}`,
];

function olderAgentFiles(configDirectory) {
  const generated = entriesOf(join(configDirectory, "agents"))
    .filter((entry) => /^\.?sidequest-exec/.test(entry.name))
    .map((entry) => `agents/${entry.name}`);
  const backups = entriesOf(configDirectory).filter((entry) => entry.name.startsWith("agents-backup-sidequest")).map((entry) => entry.name);
  return [...generated, ...backups];
}

const subfoldersOf = (folder) => entriesOf(folder).filter((entry) => entry.isDirectory()).map((entry) => join(folder, entry.name));

export const olderWorktreeRootOf = (configDirectory) => join(configDirectory, OLDER_BOARD_FOLDER, "worktrees");

// The older board kept one folder per project under its worktree root, each holding that project's worktrees.
export const olderWorktreeFolders = (configDirectory) => subfoldersOf(olderWorktreeRootOf(configDirectory)).flatMap(subfoldersOf);

// A plugin of a shared name keeps its data folder through the update, so that folder is this version's now. Only the
// plugins this version does not have leave data nothing reads.
const OLDER_ONLY_DATA_FOLDERS = OLDER_ONLY_PLUGINS.map((name) => `${name}-${TOOLSHED_MARKETPLACE}`);

export function readHomeFacts(configDirectory) {
  return {
    olderBoardEntries: entriesOf(join(configDirectory, OLDER_BOARD_FOLDER)).map((entry) => entry.name),
    olderWorktreeFolderCount: olderWorktreeFolders(configDirectory).length,
    existingPaths: HOME_FOLDERS.filter((path) => existsSync(join(configDirectory, path))),
    olderAgentFiles: olderAgentFiles(configDirectory),
    olderPluginData: entriesOf(join(configDirectory, "plugins", "data"))
      .filter((entry) => OLDER_ONLY_DATA_FOLDERS.includes(entry.name))
      .map((entry) => `plugins/data/${entry.name}`),
    userSettings: readJsonOrEmpty(join(configDirectory, "settings.json")),
  };
}

export function readMachineInstalls(configDirectory) {
  const installs = readToolshedInstalls(configDirectory);
  const olderOfThisVersionsPlugins = installs.filter(isOlderVersionOfThisVersionsPlugin);
  const earlierName = installs.filter((entry) => entry.state === EARLIER_NAME);
  const isToolshedMarketplaceKnown = TOOLSHED_MARKETPLACE in readJsonOrEmpty(join(configDirectory, "plugins", "known_marketplaces.json"));
  return {
    olderOfThisVersionsPlugins: olderOfThisVersionsPlugins.map(installWords),
    updateCommands: olderOfThisVersionsPlugins.length === 0 ? [] : updateCommands(olderOfThisVersionsPlugins),
    earlierName: earlierName.map(installWords),
    moveCommands: earlierName.length === 0 ? [] : moveCommands(earlierName, isToolshedMarketplaceKnown, installs.filter((entry) => entry.state !== EARLIER_NAME)),
  };
}

const isThisProject = (installed, project) => installed.path !== USER_SCOPE && isSamePath(installed.path, project);

export function scan(options) {
  const installedProjects = readInstalledProjects(options.configDirectory);
  return {
    marketplaces: { name: TOOLSHED_MARKETPLACE, earlierName: EARLIER_NAME_OF_THIS_VERSION },
    machine: readMachineInstalls(options.configDirectory),
    installedProjects: installedProjects.map((installed) => ({ ...installed, isThisProject: isThisProject(installed, options.project) })),
    project: classifyProject(readProjectFacts(options.project, options.configDirectory)),
    home: { folder: options.configDirectory, ...classifyHome(readHomeFacts(options.configDirectory), installedProjects) },
  };
}

const halfMovedWords = (project) => {
  if (project.isNoCopyRunning) return `half-moved: this version is installed under both names and no copy is switched on here, with the ${EARLIER_NAME_OF_THIS_VERSION} copy and traces left`;
  return project.runsUnderEarlierName === false
    ? `half-moved: this version is installed under both names and the host runs the ${TOOLSHED_MARKETPLACE} copy, with the ${EARLIER_NAME_OF_THIS_VERSION} copy and traces left`
    : `half-moved: this version runs here under its earlier name ${EARLIER_NAME_OF_THIS_VERSION}, with traces left`;
};

const SHAPE_WORDS = {
  team: (project) => `team repository (${project.isSettingsCommitted ? "settings committed, " : ""}${project.authorCount} people committed)`,
  solo: () => "solo project",
  "half-moved": halfMovedWords,
  "update-first": () => "update first: the older version of a plugin is still installed for this project. Run the commands under Update first, reload plugins, and scan again",
  moved: () => "moved: nothing left to do here. What is listed under Kept stays on purpose, for the reason under it",
};

const COMMITTED_CHANGE_WORDS = {
  team: "draft the committed change as a local branch for the team, or keep it personal (recommended: keep it personal)",
  solo: "apply the committed change in the working tree and show git diff for you to commit, or keep it personal (recommended: apply)",
};

const QUESTION_WORDS = {
  "open-tickets": "what to do with the open tickets on the old board",
  deletions: "one yes for the list of what gets deleted",
  "the-move": `one yes for the move from the earlier name ${EARLIER_NAME_OF_THIS_VERSION}, its commands and the files it rewrites shown in the same message`,
  "routing-categories": "write the categories listed under will write, each with its model, into .sidequest/board.json (recommended: yes); on a no they are left out and tickets that used them run as ordinary build work on the standard tier",
  "committed-change": (project) => COMMITTED_CHANGE_WORDS[project.isTeam ? "team" : "solo"],
  "home-deletions": "one yes or no per home group, in the home cleanup's own run (never on a project's yes), the board database offered as an archive to keep",
};

const questionWords = (id, project) => (typeof QUESTION_WORDS[id] === "function" ? QUESTION_WORDS[id](project) : QUESTION_WORDS[id]);

const leftoverLines = (leftovers) =>
  leftovers.flatMap((leftover) => [
    `  ${leftover.verdict.padEnd(8)}${leftover.where}`,
    `          ${leftover.why}`,
    ...(leftover.plannedRoutes ?? []).map((line) => `          will write ${line}`),
    ...(leftover.readyLines ?? []).map((line) => `            ${line}`),
  ]);

const olderInstallWords = (installed) => ((installed.olderInstalls ?? []).length === 0 ? "" : `  older version installed: ${installed.olderInstalls.join(", ")}`);

const installedRow = (installed) => {
  const state = installed.olderPluginsOn.length > 0 ? `on   ${installed.olderPluginsOn.join(", ")}` : "off";
  const versions = olderInstallWords(installed);
  const lastUse = installed.path === USER_SCOPE ? "" : `  ${lastUseWords(installed.lastUse)}`;
  return `  ${installed.isThisProject ? "*" : " "} ${installed.path}  ${state}${versions}${lastUse}${installed.isFolderPresent ? "" : "  (folder gone)"}`;
};

const isOlderStillOn = (installed) => installed.olderPluginsOn.length > 0;

function installedLines(installedProjects, isAllListed, nowMs) {
  if (isAllListed) {
    const stillOn = installedProjects.filter(isOlderStillOn).length;
    return [
      `The older version is installed for ${installedProjects.length} project(s), a plugin of it switched on in ${stillOn}, most recently used first:`,
      ...orderedByLastUse(installedProjects).map(installedRow),
    ];
  }
  const others = installedProjects.filter((installed) => !installed.isThisProject);
  return [olderProjectCountLine(others, nowMs), ...installedProjects.filter((installed) => installed.isThisProject).map(installedRow)];
}

const questionLine = (questions, project = {}) =>
  questions.length === 0
    ? "Questions for the person: none"
    : `Questions for the person (${questions.length}): ${questions.map((id) => questionWords(id, project)).join("; ")}`;

const OFFER_HEADING = "Agent teams switch (one offer per project file, never done unasked):";

const FINDING_WORDS = { "agent-teams-switch": "offer", "agent-teams-home": "note", "agent-teams-unreadable": "unread" };

const wordsOfFinding = (finding) => (finding.kept === undefined ? FINDING_WORDS[finding.kind] : "kept");

const whyOfFinding = (finding) => (finding.kept === undefined ? finding.why : `agent teams is on here and stays: kept on ${finding.kept.date}: ${finding.kept.reason}`);

const findingLines = (finding) => [`  ${wordsOfFinding(finding).padEnd(8)}${finding.where}`, `          ${whyOfFinding(finding)}`];

function agentTeamsLines({ findings }) {
  return findings.length === 0 ? [] : [OFFER_HEADING, ...findings.flatMap(findingLines)];
}

const titledLeftoverLines = (title, leftovers) => (leftovers.length === 0 ? [] : [title, ...leftoverLines(leftovers)]);

function deletionListLines(leftovers) {
  const listed = leftovers.filter((leftover) => leftover.isOnDeletionList);
  if (listed.length === 0) return [];
  return ["Deletion list, the whole of what the one deletions yes covers:", ...listed.map((leftover) => `  ${leftover.where}`)];
}

export const EVERYTHING_WAITS_LINE = "Everything left here waits for the person: this run is done until they answer.";

const olderPluginsOnWords = (project) => (project.olderPluginsOn.length === 0 ? "none" : project.olderPluginsOn.join(", "));

function projectLines(project) {
  const routing = project.routing.lines.length === 0 ? [] : [`Old routes (${project.routing.profile}):`, ...project.routing.lines.map((line) => `  ${line}`)];
  return [
    `This project: ${project.path}`,
    `Shape: ${SHAPE_WORDS[project.shape](project)}`,
    ...(project.installedUnderBothNames ?? []).map((words) => `Installed under both names: ${words}`),
    `Older plugins on: ${olderPluginsOnWords(project)}`,
    ...titledLeftoverLines("Still to do:", project.leftovers.filter((leftover) => leftover.isStillToDo)),
    ...titledLeftoverLines("Kept, each for the reason under it:", project.leftovers.filter((leftover) => !leftover.isStillToDo)),
    ...deletionListLines(project.leftovers),
    ...agentTeamsLines(project.agentTeams),
    ...routing,
    ...(project.boardProblem === "" ? [] : [project.boardProblem]),
    questionLine(project.questions, project),
    ...(project.isWaitingForThePerson ? [EVERYTHING_WAITS_LINE] : []),
  ];
}

const commandLines = (commands) => commands.map((command) => `  ${command}`);

// The update and the move are for the whole machine, so they print once, before any project.
export function machineLines(machine) {
  const update =
    machine.updateCommands.length === 0
      ? []
      : [`Update first: the older version is still installed (${machine.olderOfThisVersionsPlugins.join("; ")}). Run these, reload plugins, and scan again:`, ...commandLines(machine.updateCommands)];
  const move =
    machine.moveCommands.length === 0
      ? []
      : [
          `The earlier name: this version is installed as ${EARLIER_NAME_OF_THIS_VERSION} (${machine.earlierName.join("; ")}). The move, on one yes, in this order (adding the marketplace before the removal fails with "already on disk"):`,
          ...commandLines(machine.moveCommands),
        ];
  return [...update, ...move];
}

const MOST_GATEWAY_PROJECTS_NAMED = 3;

const projectCount = (count) => `${count} project${count === 1 ? "" : "s"}`;

// The line said "on somewhere" and left the person to find where: on a real machine the wiring was gone everywhere and
// the plugin's key was still on in three projects, which is all this reads.
export function gatewayLines(projects = []) {
  if (projects.length === 0) return [];
  const beyond = projects.length - MOST_GATEWAY_PROJECTS_NAMED;
  const named = `${projects.slice(0, MOST_GATEWAY_PROJECTS_NAMED).join(", ")}${beyond > 0 ? ` and ${beyond} more` : ""}`;
  return [`The gateway plugin is still switched on in ${projectCount(projects.length)}: ${named}. That is its settings key, whatever is wired or running. Ask the gateway question once, before the first project moves.`];
}

const groupLines = (groups) => groups.flatMap((group) => [`  ${group.id}: ${group.name}, ${group.count} entries`, `          loses ${group.loses}`]);

const HOME_CLEANUP_LINE =
  "Not part of this project's run. The home cleanup is its own run with a yes or no per group: upgrade-home.mjs gives sizes and the worktree verdicts first.";

const QUIET_STEP_LINE = `Projects not used in the last ${QUIET_DAYS} days can be switched off together in one step with one yes: upgrade-quiet-projects.mjs lists them first and writes nothing.`;

export function readyHomeHeadline(home) {
  const except = home.projectsKeptOnPurpose > 0 ? `, except ${home.projectsKeptOnPurpose} kept on purpose (a kept gateway)` : "";
  return `Home folder ${home.folder}: no project has a plugin of the older version switched on or installed${except}, so the one home cleanup can run.`;
}

const userScopeSentence = (home) => {
  const line = userScopeWaitLine(home.userScopeOlderPluginsOn ?? []);
  return line === "" ? [] : [`${line}.`];
};

function homeLines(home, recentUses) {
  const headline = home.isReadyForCleanup
    ? readyHomeHeadline(home)
    : [
        `Home folder ${home.folder}: the cleanup waits until no project has a plugin of the older version switched on or installed (${home.projectsStillOn} do, ${recentUses} of those were used in the last ${QUIET_DAYS} days).`,
        QUIET_STEP_LINE,
        ...userScopeSentence(home),
      ].join(" ");
  const gateway = gatewayLines(home.gatewayProjects);
  const groups = home.groups.length === 0 ? [] : [HOME_CLEANUP_LINE, ...groupLines(home.groups)];
  return [headline, ...gateway, ...groups, ...leftoverLines(home.leftovers), ...(home.isReadyForCleanup ? [questionLine(home.questions)] : [])];
}

const markScannedProjects = (reports) => {
  const scannedPaths = new Set(reports.flatMap((report) => report.installedProjects.filter((installed) => installed.isThisProject).map((installed) => installed.path)));
  return reports[0].installedProjects.map((installed) => ({ ...installed, isThisProject: scannedPaths.has(installed.path) }));
};

const NO_MACHINE_STEPS = { updateCommands: [], moveCommands: [] };

// The install list, the machine steps and the home part are the same for every project, so they print once.
export function renderPlans(reports, isAllListed = false, nowMs = Date.now()) {
  const installedProjects = markScannedProjects(reports);
  return [
    ...installedLines(installedProjects, isAllListed, nowMs),
    ...machineLines(reports[0].machine ?? NO_MACHINE_STEPS),
    ...reports.flatMap((report) => ["", ...projectLines(report.project)]),
    "",
    ...homeLines(reports[0].home, recentUseCount(projectsStillOnOlderVersion(installedProjects), nowMs)),
    "",
    "Nothing changes until /reload-plugins or a new session: a running session keeps the hooks it started with until then.",
  ].join("\n");
}

export const renderPlan = (report, isAllListed = false) => renderPlans([report], isAllListed);

const ONE_LINE_WORDS = {
  "update-first": (project) =>
    `The older Toolshed is still installed for this project (${project.olderInstalls.join("; ")}): update it first with claude plugin marketplace update ${TOOLSHED_MARKETPLACE} and claude plugin update for each plugin, then the \`upgrade\` skill moves what it left. Nothing changes until you ask.`,
  "half-moved": (project) =>
    project.isNoCopyRunning
      ? `This project has this version installed under both ${TOOLSHED_MARKETPLACE} and ${EARLIER_NAME_OF_THIS_VERSION}, and no copy is switched on here. The \`upgrade\` skill removes the ${EARLIER_NAME_OF_THIS_VERSION} one; nothing changes until you ask.`
      : project.runsUnderEarlierName === false
      ? `This project has this version installed under both ${TOOLSHED_MARKETPLACE} and ${EARLIER_NAME_OF_THIS_VERSION}, and the host runs the ${TOOLSHED_MARKETPLACE} copy. The \`upgrade\` skill removes the ${EARLIER_NAME_OF_THIS_VERSION} one; nothing changes until you ask.`
      : `This project runs this version under its earlier name ${EARLIER_NAME_OF_THIS_VERSION}. The \`upgrade\` skill moves it to ${TOOLSHED_MARKETPLACE}; nothing changes until you ask.`,
};

function leftoversLine(project) {
  const plugins = project.olderPluginsOn;
  const named = plugins.length === 0 ? "" : `, with ${plugins.join(", ")} still on`;
  return `This project has leftovers of the older Toolshed${named}. The \`upgrade\` skill moves them; nothing changes until you ask.`;
}

export function olderVersionLine(report) {
  const project = report.project;
  if (project.shape === "moved") return "";
  return (ONE_LINE_WORDS[project.shape] ?? leftoversLine)(project);
}

const openTicketLine = (ticket) => `${ticket.ref}  ${ticket.status}  ${ticket.title}`;

export function openTicketLines(report) {
  const tickets = report.project.openTickets;
  return tickets.length === 0 ? ["No open tickets on the old board."] : tickets.map(openTicketLine);
}

function valueAfter(commandLineArguments, flag) {
  const index = commandLineArguments.indexOf(flag);
  return index === -1 ? undefined : commandLineArguments[index + 1];
}

function valuesAfter(commandLineArguments, flag) {
  return commandLineArguments.flatMap((argument, index) => (argument === flag && index + 1 < commandLineArguments.length ? [commandLineArguments[index + 1]] : []));
}

export function readOptions(commandLineArguments, environment, cwd) {
  const home = valueAfter(commandLineArguments, "--home");
  const projects = valuesAfter(commandLineArguments, "--project").map((project) => resolve(project));
  return {
    configDirectory: home === undefined ? configDirectoryOf(environment, homedir()) : join(resolve(home), ".claude"),
    project: projects[0] ?? resolve(cwd),
    projects: projects.length === 0 ? [resolve(cwd)] : projects,
    isJson: commandLineArguments.includes("--json"),
    isOneLine: commandLineArguments.includes("--line"),
    isOpenTicketsListed: commandLineArguments.includes("--open-tickets"),
    isAllListed: commandLineArguments.includes("--all-projects"),
  };
}

function printedReports(options, reports) {
  if (options.isJson) return JSON.stringify(reports.length === 1 ? reports[0] : reports, null, 2);
  return renderPlans(reports, options.isAllListed);
}

function linesToPrint(options, reports) {
  if (options.isOneLine) return reports.map(olderVersionLine).filter((line) => line !== "");
  if (options.isOpenTicketsListed) return reports.flatMap(openTicketLines);
  return [printedReports(options, reports)];
}

export function runScan(commandLineArguments, environment, cwd) {
  const options = readOptions(commandLineArguments, environment, cwd);
  const reports = options.projects.map((project) => scan({ ...options, project }));
  for (const line of linesToPrint(options, reports)) console.log(line);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = runScan(process.argv.slice(2), process.env, process.cwd());
}
