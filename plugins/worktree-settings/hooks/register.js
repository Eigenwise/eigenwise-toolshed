import { cleanUpWhenSwitchedOff } from "./clean-up.js"
import { setUpNewWorktrees } from "./set-up-new-worktrees.js"
import { updateWorktrees } from "./update-worktrees.js"

export function register(on) {
  on("session.start", async ($, event, next) => {
    await setUpNewWorktrees($)
    await updateWorktrees($)
    return next(event)
  })
  on("turn.start", updateFirst)
  on("tool.call", async ($, event, next) => {
    const result = await next(event)
    await updateWorktrees($)
    return result
  }).catch(($, event, next) => next(event))
  on("turn.complete", updateFirst)
  on("session.end", async ($, event, next) => {
    if (event.reason === "unload") await cleanUpWhenSwitchedOff($)
    return next(event)
  })
}

async function updateFirst($, event, next) {
  await updateWorktrees($)
  return next(event)
}
