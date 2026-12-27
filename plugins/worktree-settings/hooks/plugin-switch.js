import { localSettingsPath } from "./git-hook.js"

const sharedSettingsPath = ".claude/settings.json"

/** Whether the project has the plugin on, by the rule that git's hook uses too (see hookCommand). */
export async function isOnForProject($, { mainFolder, folder }) {
  const ownSwitch = await switchInFile($, `${mainFolder}/${localSettingsPath}`)
  if (ownSwitch !== undefined) return ownSwitch
  return Boolean((await switchInFile($, `${mainFolder}/${sharedSettingsPath}`)) || (await switchInFile($, `${folder}/${sharedSettingsPath}`)))
}

/**
 * Whether the project has the plugin off while a chat in one of its worktrees still runs it. Where
 * neither file says so, the plugin is on for the whole computer.
 */
export async function isSwitchedOffForProject($, worktree, mainSettingsText, worktreeSettingsText) {
  const saysSo = switchIn(mainSettingsText) === false || switchIn(worktreeSettingsText)
  return Boolean(saysSo) && !(await isOnForProject($, worktree))
}

/** Undefined when these settings don't switch the plugin on or off. */
function switchIn(settingsText) {
  const switches = settingsText.replace(/\s/g, "").match(/"worktree-settings@[^"]*":(true|false)/g)
  return switches?.some((entry) => entry.endsWith(":true"))
}

/**
 * Whether the person wants what is set in a worktree to stay there. Only the main folder's own settings
 * count, so that a worktree can't choose it.
 */
export function keepsApprovalsInWorktree(mainSettings) {
  return Object.entries(mainSettings.pluginConfigs ?? {}).some(
    ([plugin, configuration]) => plugin.startsWith("worktree-settings@") && configuration?.options?.keepApprovalsInWorktree === true,
  )
}

async function switchInFile($, path) {
  return (await $.fs.exists(path)) ? switchIn(await $.fs.read(path)) : undefined
}
