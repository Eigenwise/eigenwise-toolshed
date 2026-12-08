import type { ProjectHost } from './project-opportunity'
import { MARKET_SOURCE, officialEntries, pluginTrial } from './capability-check'
import type { CapabilityInventory, Fit } from './capability-check'
import type { SessionMemory } from './session-memory'
import { isJsonObject } from './tool-input'

// This catalog path discovers a plugin by the structured language map in today's listing.
// Neither its name nor the set of supported languages is built into Quartermaster.
const definitionGoal = /\b(?:go to|jump to|locate|find) (?:symbol )?definitions?\b.*?\bin ([a-z][a-z0-9+#-]{0,24}) (?:files?|code|sources?)\b/i
const safeName = /^[a-z][a-z0-9-]{0,63}$/
const isName = (value: unknown): value is string => typeof value === 'string' && safeName.test(value)

export const languageWanted = (goals: readonly string[], inventory: CapabilityInventory): string | undefined => {
  const active = [...inventory.tools, ...inventory.commands].map(one => one.name)
  if (active.some(name => /(?:^|[_:-])(?:lsp|go.to.definition)(?:$|[_:-])/i.test(name))) return undefined
  return goals.map(goal => definitionGoal.exec(goal)?.[1]?.toLowerCase()).find(Boolean)
}

type Server = { name: string; command: string; extensions: string[] }

const bundledServer = (entry: Record<string, unknown>, name: string): boolean =>
  entry.source === `./plugins/${name}` && isJsonObject(entry.author) && entry.author.name === 'Anthropic'

const matchingExtensions = (map: Record<string, unknown>, language: string): string[] =>
  Object.keys(map).filter(ext => /^\.[a-z0-9]{1,12}$/.test(ext) && map[ext] === language)

const serverIn = (name: string, value: unknown, language: string): Server[] => {
  if (!isJsonObject(value) || !isName(value.command)) return []
  if (!isJsonObject(value.extensionToLanguage)) return []
  const extensions = matchingExtensions(value.extensionToLanguage, language)
  return extensions.length ? [{ name, command: value.command, extensions }] : []
}

const serversIn = (entry: unknown, language: string): Server[] => {
  if (!isJsonObject(entry) || !isName(entry.name)) return []
  const name = entry.name
  if (!bundledServer(entry, name) || !isJsonObject(entry.lspServers)) return []
  return Object.values(entry.lspServers).flatMap(value => serverIn(name, value, language))
}

const projectHasSource = async (session: SessionMemory, extensions: readonly string[]): Promise<boolean> => {
  const folders = [session.cwd, `${session.cwd}/src`, `${session.cwd}/lib`]
  const lists = await Promise.all(folders.map(path => session.files.list(path).catch(() => [])))
  return lists.flat().some(file => file.kind === 'file' && extensions.some(ext => file.name.endsWith(ext)))
}

const binaryPaths = (path: string, command: string): string[] => {
  const windows = /[a-z]:[\\/]/i.test(path)
  const folders = path.split(windows ? ';' : ':').filter(dir => /^(?:\/|[a-z]:[\\/])/i.test(dir)).slice(0, 32)
  const endings = windows ? ['.exe', '.cmd', '.bat'] : ['']
  return folders.flatMap(dir => endings.map(ext => `${dir}/${command}${ext}`))
}

async function binaryPresent($: ProjectHost, command: string): Promise<boolean> {
  const paths = binaryPaths(await $.env.get('PATH') ?? '', command)
  const kinds = await Promise.all(paths.map(path => $.fs.stat(path).then(stat => stat.kind, () => undefined)))
  return kinds.includes('file')
}

const asFit = (server: Server, language: string): Fit => ({
  id: `definitions-${server.name}`, source: MARKET_SOURCE, kind: 'plugin', pluginName: server.name,
  goal: `jump to definitions in ${language} files`, target: `Try ${server.name} for finding definitions`,
  trial: `The official catalog maps this project's source extension to ${language}, and a file named ${server.command} exists on the session's PATH. ` +
    pluginTrial(server.name, 'Define a scratch helper and call it from a second file. Ask for the definition, move it down three lines and repeat. Keep the trial only if both results point to the exact definition.'),
})

const alreadyUsed = (name: string, inventory: CapabilityInventory, localText: string): boolean =>
  inventory.installed.some(id => id.split('@')[0] === name) || localText.toLowerCase().includes(name)

const singleServer = (catalog: string, language: string) => {
  const servers = officialEntries(catalog).flatMap(entry => serversIn(entry, language))
  return servers.length === 1 ? servers[0] : undefined
}

async function supportsProject($: ProjectHost, session: SessionMemory, server: Server): Promise<boolean> {
  return await projectHasSource(session, server.extensions) && await binaryPresent($, server.command)
}

export async function verifiedLanguageFit($: ProjectHost, session: SessionMemory, language: string, inventory: CapabilityInventory, localText: string, catalog: string) {
  const server = singleServer(catalog, language)
  if (!server || alreadyUsed(server.name, inventory, localText)) return undefined
  return await supportsProject($, session, server) ? asFit(server, language) : undefined
}
