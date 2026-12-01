import { holdsMaskedPart } from './secret-masking'

type CommandShape = { command: string; words: readonly string[] }

const shapeOf = (command: string): CommandShape => ({ command, words: command.trim().split(/\s+/) })

const lowercaseTokens = (command: string): string[] => command.toLowerCase().split(/[^a-z0-9]+/).filter(token => token !== '')

// Every piece of every word is checked, so `rails db:drop`, `psql -c "DROP TABLE users"`, `--force` and
// `build:deploy` are found too.
const DESTRUCTIVE_WORDS: ReadonlySet<string> = new Set([
  'rm', 'rmdir', 'del', 'delete', 'erase', 'remove', 'unlink', 'kill', 'killall', 'pkill', 'taskkill', 'drop', 'truncate',
  'destroy', 'shred', 'mkfs', 'force', 'hard', 'reset', 'clean', 'prune', 'purge', 'wipe', 'flush', 'flushall', 'flushdb',
  'deploy', 'publish', 'unpublish', 'release', 'push', 'merge', 'rebase', 'amend', 'apply', 'migrate', 'prod', 'production',
  'shutdown', 'reboot', 'halt', 'chmod', 'chown', 'upload', 'install', 'uninstall', 'exec', 'execdir', 'eval', 'sudo',
])

const hasDestructiveWord = (shape: CommandShape): boolean => lowercaseTokens(shape.command).some(token => DESTRUCTIVE_WORDS.has(token))

const INTERPRETERS_AND_WRAPPERS: ReadonlySet<string> = new Set([
  'node', 'deno', 'bunx', 'python', 'python3', 'py', 'ruby', 'perl', 'php', 'bash', 'sh', 'zsh', 'fish', 'pwsh', 'powershell',
  'cmd', 'npx', 'pnpx', 'uvx', 'env', 'doas', 'xargs', 'ssh', 'source', 'nohup', 'timeout', 'watch', 'nice', 'time',
])

const hasInterpreter = (shape: CommandShape): boolean =>
  shape.words.some(word => INTERPRETERS_AND_WRAPPERS.has(word.toLowerCase().replace(/^-+/, '').replace(/\.exe$/, '')))

const SHELL_KEYWORDS: ReadonlySet<string> = new Set(['for', 'while', 'until', 'if', 'case', 'function', 'select'])

/**
 * The setup skill's list of rules it never proposes, as far as it can be checked cheaply on the text. Noticing such a
 * command would only offer a rule nobody may draft, so it is not noticed at all.
 */
const NEVER_PROPOSED: readonly ((shape: CommandShape) => boolean)[] = [
  // What really runs is unknown once part of it is masked.
  shape => holdsMaskedPart(shape.command),
  // Allowing an interpreter or a wrapper allows whatever it is handed.
  shape => hasInterpreter(shape),
  // Destructive even once is destructive: a slip at the prompt must not become a standing yes.
  shape => hasDestructiveWord(shape),
  shape => SHELL_KEYWORDS.has((shape.words[0] ?? '').toLowerCase()),
  // A rule for a compound command covers only its text, never the commands it joins.
  shape => /[;&|<>\r\n]|\\\s*$/.test(shape.command),
  // What a variable, a substitution or a glob expands to is decided when it runs, not when it was approved.
  shape => /[$`*?[\]{}~]|%\w+%/.test(shape.command),
  shape => /plugins[\\/]cache|scratchpad/i.test(shape.command),
]

/** Only `Bash` is ever proposed: the setup skill proposes no PowerShell rule. */
export const isNeverProposed = (tool: string | undefined, command: string): boolean => {
  const shape = shapeOf(command)

  return tool !== 'Bash' || NEVER_PROPOSED.some(refuses => refuses(shape))
}
