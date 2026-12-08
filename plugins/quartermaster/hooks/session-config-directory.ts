import type { EngineInterface } from 'claude-code'

import { configDirectoryOf } from './config-directory.mjs'

export type SessionEnvironment = { env: Pick<EngineInterface['env'], 'get'> }

export async function configDirectoryOfSession($: SessionEnvironment): Promise<string | undefined> {
  const [CLAUDE_CONFIG_DIR, HOME, USERPROFILE] = await Promise.all([$.env.get('CLAUDE_CONFIG_DIR'), $.env.get('HOME'), $.env.get('USERPROFILE')])

  return configDirectoryOf({ CLAUDE_CONFIG_DIR, HOME, USERPROFILE })
}
