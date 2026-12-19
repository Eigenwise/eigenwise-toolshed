import type { Register } from 'claude-code'

import { presentationToolFailed, registerPresentationTool } from './presentation-tool'
import { presentPlan } from './write-presentation'

// Seen on 2026-12-18: a wrap of Sidequest's plan write ran in one load order only, since Sidequest answers its own tool,
// and a session's Write under .claude/ was refused as a sensitive file. So the companion takes a plan's words through a
// tool of its own and writes the file itself, in process, whatever order the plugins load in.

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await registerPresentationTool($).catch(() => undefined)

    return next(e)
  })
  on('tool.call', { tool: 'mcp__companion__present' }, async ($, e) => presentPlan($, e)).catch(($, e, next) => ({ deny: presentationToolFailed(next.error) }))
}
