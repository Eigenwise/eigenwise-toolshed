import type { EngineInterface } from 'claude-code'
import { isRecording, readProject } from './session-ledger'
import { validTicket } from './ticket-scope'

const keyFor = (id: string) => 'ticket-session:' + id

export async function sessionTicket($: EngineInterface): Promise<string | undefined> {
  const value = await $.store.get(keyFor(await $.session.id()))
  return validTicket(value) ? value : undefined
}

export async function chooseSessionTicket($: EngineInterface, value: string | undefined): Promise<string> {
  const id = await $.session.id()
  const key = value?.toUpperCase()
  if (key === 'CLEAR') {
    await $.store.delete(keyFor(id))
    return 'observability: session ticket cleared for future turns'
  }
  if (!validTicket(key)) return 'Usage: /track ticket KEY-123 or /track ticket clear'
  await $.store.set(keyFor(id), key)
  const enabled = await isRecording($, await readProject($))
  const reminder = enabled ? '' : '. Recording is off for this project. Use /track on to start.'
  return 'observability: future turns in this session belong to ' + key + reminder
}
