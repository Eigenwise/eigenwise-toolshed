import type { EngineInterface } from 'claude-code'

import { SHOW_IN_FILE, hasPublishingTool, parseShowIn, placeFromWords, placesToOffer, serializeShowIn, showInAnswer, showInRefusal, showInSaved, whereShown } from './show-in'
import { hasSomeoneToTell } from './proposal-notice'
import { keepPrivateFolderOutOfGit, keepRecordsOutOfGit, quartermasterDirectory, readIfPresent } from './store'
import type { FileSystem } from './store'
import { stringField } from './tool-input'
import type { ToolInput } from './tool-input'
import type { ToolAnswer } from './proposal-tool'

/** Where Sidequest publishes the person's choice of where its plans are shown. */
const SIDEQUEST_SHOW_IN = { plugin: 'sidequest', key: 'showPlansIn' } as const

/** Where this plugin publishes its own choice, for Sidequest to follow; null until the person answered. */
const OWN_SHOW_IN = { plugin: 'quartermaster', key: 'showRoundsIn' } as const

const showInPath = (cwd: string): string => `${quartermasterDirectory(cwd)}/${SHOW_IN_FILE}`

async function publishedChoice($: EngineInterface): Promise<unknown> {
  return (await $.state.get(SIDEQUEST_SHOW_IN).catch(() => undefined))?.value
}

/** Publishes the person's own answer for this project, or null while there is none, only when it changed; what was followed is never passed on. */
export async function publishShownIn($: EngineInterface, files: FileSystem, cwd: string): Promise<void> {
  const own = parseShowIn(await readIfPresent(files, showInPath(cwd)).catch(() => undefined)) ?? null
  const published = (await $.state.get(OWN_SHOW_IN).catch(() => undefined))?.value
  if (published !== own) await $.state.set(OWN_SHOW_IN, own)
}

async function publishingToolIsThere($: EngineInterface): Promise<boolean> {
  return hasPublishingTool((await $.tool.list().catch(() => [])).map(tool => tool.name))
}

type Can = { canDrawPane: boolean; canPublish: boolean }

async function look($: EngineInterface, files: FileSystem, cwd: string, can: Can): Promise<ToolAnswer> {
  const stored = parseShowIn(await readIfPresent(files, showInPath(cwd)).catch(() => undefined))

  return { text: showInAnswer(whereShown({ stored, published: await publishedChoice($), ...can })) }
}

async function record($: EngineInterface, files: FileSystem, cwd: string, words: string, can: Can): Promise<ToolAnswer> {
  const choice = placeFromWords(words)
  if (choice === undefined || !placesToOffer(can.canDrawPane).includes(choice)) return { deny: `quartermaster: ${showInRefusal(placesToOffer(can.canDrawPane))}` }
  await keepRecordsOutOfGit(files, cwd)
  await keepPrivateFolderOutOfGit(files, cwd)
  await files.write(showInPath(cwd), serializeShowIn(choice))
  await publishShownIn($, files, cwd).catch(() => undefined)

  return { text: showInSaved(choice, can) }
}

/** Without `choice` it says where to show a round, or the one question to ask; with it, it keeps the person's answer and publishes it. */
export async function runShowIn($: EngineInterface, input: ToolInput, files: FileSystem, cwd: string): Promise<ToolAnswer> {
  const can = { canDrawPane: hasSomeoneToTell(await $.session.surfaces()), canPublish: await publishingToolIsThere($) }
  const choice = stringField(input, 'choice')

  return choice === undefined ? look($, files, cwd, can) : record($, files, cwd, choice, can)
}

/** A round is drawn in the pane unless the person chose another place for rounds, or no pane can be drawn here. */
export async function roundGoesToThePane($: EngineInterface, files: FileSystem, cwd: string): Promise<boolean> {
  const canDrawPane = hasSomeoneToTell(await $.session.surfaces())
  const stored = parseShowIn(await readIfPresent(files, showInPath(cwd)).catch(() => undefined))
  const shown = whereShown({ stored, published: await publishedChoice($), canDrawPane, canPublish: false })

  return shown.isKnown ? shown.place === 'pane' : canDrawPane
}
