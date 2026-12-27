import { currentCheckout, runGit } from "./checkout.js"
import { newMainSettingsPath } from "./change-main-folder.js"
import { hookSection } from "./git-hook.js"
import { forgetNotes, removeIfThere } from "./notes.js"
import { isOnForProject } from "./plugin-switch.js"
import { oldGitToldPath, stopIgnoringLocalSettings } from "./set-up-new-worktrees.js"

/**
 * Takes away what the plugin put in git's folder, once the project has it off. The settings files in
 * the worktrees stay, because approvals that are only there can be in them.
 *
 * The git line goes first: Claude Code gives all of this 1.5 seconds.
 */
export async function cleanUpWhenSwitchedOff($) {
  const checkout = await currentCheckout($)
  if (!checkout || (await isOnForProject($, checkout))) return
  const { mainFolder, commonGitFolder } = checkout
  await removeGitHook($, mainFolder)
  await stopIgnoringLocalSettings($, commonGitFolder)
  await removeIfThere($, oldGitToldPath(commonGitFolder))
  await removeIfThere($, newMainSettingsPath(commonGitFolder))
  await forgetNotes($, commonGitFolder)
}

async function removeGitHook($, mainFolder) {
  const lines = await $.process.run(["git", "config", "--local", "--get-regexp", `^${hookSection.replace(".", "\\.")}\\.`], { cwd: mainFolder })
  if (lines.stdout === "") return
  await runGit($, mainFolder, ["config", "--local", "--remove-section", hookSection])
}
