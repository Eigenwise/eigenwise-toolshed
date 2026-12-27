import { checkoutAt, currentCheckout, runGit } from "./checkout.js"
import { hookCommand, hookEvents, hookSection, ignoreLine, ignoreLineMarker, localSettingsPath, needsNewerGit } from "./git-hook.js"
import { isOnForProject } from "./plugin-switch.js"

/** There once the person was told that git is too old. */
export const oldGitToldPath = (commonGitFolder) => `${commonGitFolder}/worktree-settings.old-git`

export async function setUpNewWorktrees($) {
  const checkout = await currentCheckout($)
  if (!checkout) return
  const { mainFolder, commonGitFolder } = checkout
  if ((await checkoutAt($, mainFolder)).hasCommittedSettings) return
  // A worktree keeps the plugin on in its own file after the project switched it off.
  if (!(await isOnForProject($, checkout))) return

  const version = await $.process.run(["git", "--version"])
  if (needsNewerGit(version.stdout)) return tellOldGitOnce($, commonGitFolder, version.stdout.trim())

  await ignoreLocalSettings($, mainFolder, commonGitFolder)
  await setGitHook($, mainFolder)
}

async function tellOldGitOnce($, commonGitFolder, version) {
  const told = await $.fs.write(oldGitToldPath(commonGitFolder), `${version}\n`, { ifVersion: 0 })
  if (!told.isSet) return
  $.ui.log(`This is ${version}. The first chat in a new worktree has your local settings only with git 2.54 or newer. To update: git update-git-for-windows`)
}

/** False when git shows the file all the same: it is committed there, or a .gitignore asks for it. */
export async function ignoreLocalSettings($, folder, gitFolder) {
  if (await isIgnored($, folder)) return true
  await addIgnoreLine($, gitFolder)
  return isIgnored($, folder)
}

async function isIgnored($, folder) {
  const { exitCode } = await $.process.run(["git", "check-ignore", "-q", localSettingsPath], { cwd: folder })
  return exitCode === 0
}

async function addIgnoreLine($, gitFolder) {
  const excludeFile = `${gitFolder}/info/exclude`
  const excluded = (await $.fs.exists(excludeFile)) ? await $.fs.read(excludeFile) : ""
  if (excluded.split(/\r?\n/).includes(ignoreLine)) return
  const separator = excluded === "" || excluded.endsWith("\n") ? "" : "\n"
  await $.fs.write(excludeFile, `${excluded}${separator}${ignoreLineMarker}\n${ignoreLine}\n`)
}

export async function stopIgnoringLocalSettings($, commonGitFolder) {
  const excludeFile = `${commonGitFolder}/info/exclude`
  if (!(await $.fs.exists(excludeFile))) return
  const lines = (await $.fs.read(excludeFile)).split("\n")
  const isPluginLine = (index) => lines[index]?.trimEnd() === ignoreLineMarker && lines[index + 1]?.trimEnd() === ignoreLine
  const remaining = lines.filter((_, index) => !isPluginLine(index) && !isPluginLine(index - 1))
  if (remaining.length < lines.length) await $.fs.write(excludeFile, remaining.join("\n"))
}

// Written only on a change, because two chats that start together would meet on git's configuration lock.
async function setGitHook($, mainFolder) {
  const [commandKey, eventKey] = [`${hookSection}.command`, `${hookSection}.event`]
  const commands = await valuesInGitConfiguration($, mainFolder, commandKey)
  if (commands.length > 1 || commands[0] !== hookCommand()) await runGit($, mainFolder, ["config", "--local", "--replace-all", commandKey, hookCommand()])
  const events = await valuesInGitConfiguration($, mainFolder, eventKey)
  for (const event of hookEvents) {
    // Replacing only its own line adds an event once, also when two chats do it together.
    if (!events.includes(event)) await runGit($, mainFolder, ["config", "--local", "--replace-all", eventKey, event, `^${event}$`])
  }
}

async function valuesInGitConfiguration($, mainFolder, key) {
  const { stdout } = await $.process.run(["git", "config", "--local", "--get-all", key], { cwd: mainFolder })
  return stdout.trimEnd().split(/\r?\n/)
}
