// Whether each plugin whose files the view reads is there for a project: installed on this machine, switched on in the
// project's settings, and with files of its own in the project. Whether a session loaded it cannot be seen from here.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

/** @typedef {{ installed: boolean, enabledHere: boolean, loaded: "yes" | "no" | "unknown", hasData: boolean, note?: string }} Availability */

const PLUGIN_NAMES = { sidequest: "sidequest", quartermaster: "quartermaster", observability: "observability", liveRules: "live-rules" };

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function jsonObjectOrEmpty(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function namesIn(folder) {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

const present = (value) => (typeof value === "string" && value !== "" ? value : undefined);

/** CLAUDE_CONFIG_DIR, else .claude under the home folder: where Claude Code keeps its installs and the usage ledger. */
export function configDirectoryOf(environment) {
  const configured = present(environment.CLAUDE_CONFIG_DIR);
  if (configured !== undefined) return configured;
  const home = present(environment.USERPROFILE) ?? present(environment.HOME) ?? homedir();
  return join(home, ".claude");
}

const namesBeforeTheAt = (record) => Object.keys(record).map((key) => key.split("@")[0]);

function installedPluginNames(configDirectory) {
  const record = jsonObjectOrEmpty(join(configDirectory, "plugins", "installed_plugins.json"));
  return new Set(namesBeforeTheAt(isPlainObject(record.plugins) ? record.plugins : {}));
}

const enabledPluginsOf = (settings) => (isPlainObject(settings.enabledPlugins) ? settings.enabledPlugins : {});

// The first settings file that names a plugin decides, in the order the host reads them.
function switchedOnPluginNames(configDirectory, mainCheckout) {
  const files = [join(mainCheckout, ".claude", "settings.local.json"), join(mainCheckout, ".claude", "settings.json"), join(configDirectory, "settings.json")];
  const decided = new Map();
  for (const switchboard of files.map(jsonObjectOrEmpty).map(enabledPluginsOf)) {
    for (const [key, value] of Object.entries(switchboard)) if (!decided.has(key.split("@")[0])) decided.set(key.split("@")[0], value === true);
  }
  return new Set([...decided].filter(([, isOn]) => isOn).map(([name]) => name));
}

// The ledger names a project by its folder name and a hash of its full path, as the usage plugin writes it.
function pathHash(path) {
  let hash = 0x811c9dc5;
  for (const character of path.replace(/\\/g, "/").toLowerCase()) hash = Math.imul(hash ^ character.charCodeAt(0), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0").slice(0, 6);
}

export function ledgerNameOf(projectFolder) {
  const trimmed = projectFolder.replace(/[\\/]+$/, "");
  return `${basename(trimmed).replace(/[^\w.-]/g, "_")}-${pathHash(trimmed)}`;
}

const hasLedger = (configDirectory, mainCheckout) =>
  namesIn(join(configDirectory, "observability", "ledger")).some((name) => name.startsWith(`${ledgerNameOf(mainCheckout)}.`));

const hasRules = (mainCheckout) => [".claude/rules", ".claude/prompt-rules"].some((folder) => namesIn(join(mainCheckout, folder)).some((name) => name.endsWith(".md")));

function dataFound(reading) {
  return {
    sidequest: reading.boardFound,
    quartermaster: existsSync(join(reading.mainCheckout, ".claude", "quartermaster")),
    observability: hasLedger(reading.configDirectory, reading.mainCheckout),
    liveRules: hasRules(reading.mainCheckout),
  };
}

function noteOf(installed, enabledHere, hasData) {
  if (!installed) return hasData ? "not installed on this machine, only earlier data is here" : "not installed on this machine";
  if (enabledHere) return "a running session's plugins cannot be seen from here";
  return hasData ? "installed, not switched on in this project, only earlier data is here" : "installed, not switched on in this project";
}

function availabilityOf(name, found, installedNames, switchedOnNames) {
  const installed = installedNames.has(name);
  const enabledHere = switchedOnNames.has(name);
  return { installed, enabledHere, loaded: "unknown", hasData: found, note: noteOf(installed, enabledHere, found) };
}

/**
 * @param {{ mainCheckout: string, boardFound: boolean, configDirectory: string }} reading
 * @returns {{ sidequest: Availability, quartermaster: Availability, observability: Availability, liveRules: Availability }}
 */
export function readPluginAvailability(reading) {
  const installedNames = installedPluginNames(reading.configDirectory);
  const switchedOnNames = switchedOnPluginNames(reading.configDirectory, reading.mainCheckout);
  const found = dataFound(reading);
  return Object.fromEntries(
    Object.entries(PLUGIN_NAMES).map(([key, name]) => [key, availabilityOf(name, found[key], installedNames, switchedOnNames)]),
  );
}
