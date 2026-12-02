import { MASKED, maskSecrets } from './secret-masking'

// A hooks module cannot import the scripts, so this is the trail's masking (scripts/trail-masking.mjs and
// scripts/plain-secret-masking.mjs) carried over for the side reading. conversation-masking.test.ts holds both copies to
// one fixture: change them together.
const READ_LIMIT = 4000
const SHORTEST_PRIVATE_NAME = 3
const PATH_SEGMENT = String.raw`[^\s"'\x60<>|*?:;,()\[\]{}\\/]+`
const SEPARATOR = String.raw`[\\/]`
const ABSOLUTE_PATHS = [
  new RegExp(String.raw`\b[A-Za-z]:${SEPARATOR}(?:${PATH_SEGMENT}${SEPARATOR}?)*`, 'g'),
  new RegExp(String.raw`\\\\${PATH_SEGMENT}(?:\\${PATH_SEGMENT})*\\?`, 'g'),
  new RegExp(String.raw`(?:~|\$HOME|%USERPROFILE%)${SEPARATOR}(?:${PATH_SEGMENT}${SEPARATOR}?)*`, 'g'),
  new RegExp(String.raw`(?<![\w.:/<>~-])/(?:${PATH_SEGMENT}/)+(?:${PATH_SEGMENT})?`, 'g'),
]
const FILE_EXTENSION = /\.([A-Za-z0-9]{1,12})$/
const EMAIL_ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g
const URL_CREDENTIALS = /([a-z][a-z0-9+.-]*:\/\/)\S*@/gi

const VALUE = String.raw`(?:"[^"\n]*"|'[^'\n]*'|[^\s"',;]+)`
const PLAIN_WORD_SECRETS = [
  new RegExp(String.raw`(\b(?:password|passphrase)[ \t]+is[ \t]*(?:[:=][ \t]*)?)${VALUE}`, 'gi'),
  new RegExp(String.raw`(\b(?:password|passphrase)[ \t]*[:=][ \t]*)${VALUE}`, 'gi'),
  new RegExp(String.raw`(\b(?:password|passphrase)[ \t]+)(?!is\b|<)${VALUE}`, 'gi'),
  new RegExp(String.raw`(\b(?:pw|pwd|passwd)\b[ \t]*(?:[:=][ \t]*)?)${VALUE}`, 'gi'),
  new RegExp(String.raw`(\b(?:token|secret|key)[ \t]+is[ \t]*(?:[:=][ \t]*)?)${VALUE}`, 'gi'),
  new RegExp(String.raw`(\b(?:basic|bearer)[ \t]+(?:(?:auth|authorization|token)[ \t]+)?)${VALUE}`, 'gi'),
]
const PREFIXED_KEY = /\b(?:(?:sk|pk|rk)_(?:live|test)|whsec)_[A-Za-z0-9_]*/g
const IPV4_ADDRESS = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g
const HOST_NAME = /(?<![A-Za-z0-9.-])[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g
const INTERNAL_SUFFIXES: ReadonlySet<string> = new Set(['internal', 'local', 'lan', 'corp', 'intranet'])
const INTERNAL_LABELS: ReadonlySet<string> = new Set(['internal', 'intranet', 'staging', 'corp'])

/** Where the names that would say whose machine this is come from: the user name variables and the home folder. */
export type MachineOwner = { userNames: readonly (string | undefined)[]; homeDirectory: string | undefined }

const lastSegmentOf = (folder: string): string => folder.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) ?? ''

/** The user name and the home folder's name, lower case, each at least three letters. */
export const privateNamesOf = (owner: MachineOwner): string[] => {
  const candidates = [...owner.userNames, lastSegmentOf(owner.homeDirectory ?? '')]
  const names = candidates.map(name => (name ?? '').trim().toLowerCase()).filter(name => name.length >= SHORTEST_PRIVATE_NAME)

  return [...new Set(names)]
}

const kindOfPath = (absolutePath: string): string => {
  const extension = FILE_EXTENSION.exec(absolutePath.replace(/[\\/]+$/, ''))

  return extension === null ? '<path>' : `<.${(extension[1] ?? '').toLowerCase()} file>`
}

const escapedForPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const withoutPrivateNames = (text: string, privateNames: readonly string[]): string =>
  privateNames.reduce((masked, name) => masked.replace(new RegExp(escapedForPattern(name), 'gi'), '<user>'), text)

const withoutPlainSecrets = (text: string): string =>
  PLAIN_WORD_SECRETS.reduce((masked, pattern) => masked.replace(pattern, `$1${MASKED}`), text).replace(PREFIXED_KEY, MASKED)

const isInternalHost = (hostName: string): boolean => {
  const labels = hostName.toLowerCase().split('.')

  return INTERNAL_SUFFIXES.has(labels.at(-1) ?? '') || labels.some(label => INTERNAL_LABELS.has(label))
}

// Run after paths are reduced: a file named `corp.ts` is part of a path, not a host.
const withoutNetworkAddresses = (text: string): string =>
  text.replace(IPV4_ADDRESS, '<ip>').replace(HOST_NAME, hostName => (isInternalHost(hostName) ? '<internal host>' : hostName))

const withoutSecrets = (text: string): string => maskSecrets(withoutPlainSecrets(text.replace(URL_CREDENTIALS, `$1${MASKED}@`)))

// Secrets go first: a path or an e-mail mask that ran before could eat half of a secret and leave the shape that finds it broken.
/** Text with secrets, then absolute paths (reduced to the kind of file), e-mail addresses, network addresses and the person's names masked. */
export const withoutPrivateDetails = (text: string, privateNames: readonly string[]): string => {
  const withoutSecretValues = withoutSecrets(text.slice(0, READ_LIMIT))
  const withoutPaths = ABSOLUTE_PATHS.reduce((masked, pattern) => masked.replace(pattern, kindOfPath), withoutSecretValues)

  return withoutPrivateNames(withoutNetworkAddresses(withoutPaths.replace(EMAIL_ADDRESS, '<email>')), privateNames)
}
