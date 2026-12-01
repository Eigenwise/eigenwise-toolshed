import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function jsonObjectOrEmpty(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const userFiles = (configDirectory, ...parts) => (configDirectory ? [path.join(configDirectory, ...parts)] : []);

/** Local settings first, then committed, then the user's: the order the host reads them in. For every project, the user's only. */
export function settingsFilesInOrder(configDirectory, projectPath, allProjects) {
  const projectFiles = [path.join(projectPath, '.claude', 'settings.local.json'), path.join(projectPath, '.claude', 'settings.json')];
  return [...(allProjects ? [] : projectFiles), ...userFiles(configDirectory, 'settings.json')];
}

const enabledPluginsOf = (settings) => (isPlainObject(settings.enabledPlugins) ? settings.enabledPlugins : {});

const firstSwitchIn = (switchboards, key) => switchboards.map((switchboard) => switchboard[key]).find((value) => typeof value === 'boolean');

/** Plugin names switched on, where the first settings file that names a plugin decides, as the host reads them. */
export function switchedOnPlugins(settingsInOrder) {
  const switchboards = settingsInOrder.map(enabledPluginsOf);
  const keys = [...new Set(switchboards.flatMap((switchboard) => Object.keys(switchboard)))];
  const switchedOn = keys.filter((key) => firstSwitchIn(switchboards, key) === true).map((key) => key.split('@')[0]);
  return [...new Set(switchedOn)].sort();
}

export function readSwitchedOnPlugins(configDirectory, projectPath, allProjects) {
  return switchedOnPlugins(settingsFilesInOrder(configDirectory, projectPath, allProjects).map(jsonObjectOrEmpty));
}

function skillFoldersIn(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(path.join(folder, entry.name, 'SKILL.md')))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/** The project's own skills and the user's. A plugin's skills come with the plugin, which is counted on its own. */
export function readInstalledSkills(configDirectory, projectPath, allProjects) {
  const folders = [...(allProjects ? [] : [path.join(projectPath, '.claude', 'skills')]), ...userFiles(configDirectory, 'skills')];
  return [...new Set(folders.flatMap(skillFoldersIn))].sort();
}
