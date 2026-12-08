import { expect, test } from 'claude-code/testing'

import { addressesOfSearchResult, isFetchAllowed, isLookupCallAllowed, isSearchAllowed, lookupCallRule, standsAgainstTheLookup } from './lookup-calls'
import { fileSystemRootOf } from './research-agent'

const WORDS = ['release', 'notes', 'drafting']

test('a search holds only the capability words and the fixed ones', () => {
  expect(isSearchAllowed({ query: 'release notes drafting' }, WORDS)).toBe(true)
  expect(isSearchAllowed({ query: 'claude plugin release notes', mode: 'standard' }, WORDS)).toBe(true)
  expect(isSearchAllowed({ query: 'claude code plugin release notes' }, WORDS)).toBe(true)
  expect(isSearchAllowed({ query: 'claude code plugin skill release' }, WORDS)).toBe(true)
  expect(isSearchAllowed({ query: 'claude code plugin skill hook release' }, WORDS)).toBe(false)
  expect(isSearchAllowed({ query: 'release notes release notes' }, WORDS)).toBe(false)
  expect(isSearchAllowed({ query: 'release notes plugin plugin' }, WORDS)).toBe(false)
  for (const query of ['release notes for robin', 'release notes drafting acme', 'Release notes', 'release-notes', 'release notes "x"', '']) {
    expect(isSearchAllowed({ query }, WORDS)).toBe(false)
  }
})

test('a search that names domains, asks for the extended mode or carries another key is refused', () => {
  expect(isSearchAllowed({ query: 'release notes', allowed_domains: ['acme.example'] }, WORDS)).toBe(false)
  expect(isSearchAllowed({ query: 'release notes', mode: 'extended' }, WORDS)).toBe(false)
  expect(isSearchAllowed({ query: 'release notes', extra: 'x' }, WORDS)).toBe(false)
  expect(isSearchAllowed('release notes', WORDS)).toBe(false)
})

test('a fetch reads exactly a bare https address the searches returned, and no other path on the same host', () => {
  const returned = ['https://docs.example.org/release-notes', 'https://docs.example.org/x?project=shop', 'http://plain.example.org/x', 'https://robin:secret@docs.example.org/x']
  const addresses = new Set(returned)
  expect(isFetchAllowed({ url: 'https://docs.example.org/release-notes', prompt: 'what does it do' }, addresses)).toBe(true)
  for (const url of [
    'https://docs.example.org/release-notes/shop-api',
    'https://docs.example.org/robin',
    'https://github.com/someone/notes',
    'https://code.claude.com/docs/en/plugins',
    'https://docs.example.org/x?project=shop',
    'http://plain.example.org/x',
    'https://robin:secret@docs.example.org/x',
    'not a url',
  ]) {
    expect(isFetchAllowed({ url }, addresses)).toBe(false)
  }
  expect(isFetchAllowed({ url: 'https://docs.example.org/release-notes', headers: {} }, addresses)).toBe(false)
})

test('at most four web calls, only the two web tools, and nothing with the web part off', () => {
  const calls = { words: WORDS, addresses: new Set<string>(), webCalls: 3, hasHandedBack: false }
  expect(isLookupCallAllowed('WebSearch', { query: 'release notes' }, calls, true)).toBe(true)
  expect(isLookupCallAllowed('WebSearch', { query: 'release notes' }, { ...calls, webCalls: 4 }, true)).toBe(false)
  expect(isLookupCallAllowed('WebSearch', { query: 'release notes' }, calls, false)).toBe(false)
  expect(isLookupCallAllowed('Bash', { command: 'ls' }, calls, true)).toBe(false)
})

test("the host's hand-back is allowed once, outside the web calls and with the web part off, with its one field only", () => {
  const calls = { words: WORDS, addresses: new Set<string>(), webCalls: 4, hasHandedBack: false }
  expect(isLookupCallAllowed('SubagentHandback', { message: '{"kind":"skill"}' }, calls, false)).toBe(true)
  expect(isLookupCallAllowed('SubagentHandback', { message: 'x' }, { ...calls, hasHandedBack: true }, true)).toBe(false)
  expect(isLookupCallAllowed('SubagentHandback', { message: 'x', to: 'someone' }, calls, true)).toBe(false)
  expect(isLookupCallAllowed('SubagentHandback', { text: 'x' }, calls, true)).toBe(false)
  expect(isLookupCallAllowed('SendMessage', { message: 'x' }, calls, true)).toBe(false)
})

test('the addresses of a search come from its typed result, bare https only', () => {
  const hits = [
    { title: 'a', url: 'https://docs.example.org/a' },
    { title: 'b', url: 'http://plain.example.org/b' },
    { title: 'c', url: 'https://docs.example.org/c?ref=x' },
  ]
  const result = { query: 'release notes', results: [{ tool_use_id: 't', content: hits }, 'commentary'], durationSeconds: 1 }
  expect(addressesOfSearchResult(result)).toEqual(['https://docs.example.org/a'])
  expect(addressesOfSearchResult('https://docs.example.org')).toEqual([])
})

test("a deny or an ask that a rule, a hook or a plugin made stands; the mode's own does not", () => {
  expect(standsAgainstTheLookup({ decision: 'deny', rule: 'WebFetch' })).toBe(true)
  expect(standsAgainstTheLookup({ decision: 'deny', hook: 'PreToolUse' })).toBe(true)
  expect(standsAgainstTheLookup({ decision: 'deny', setting: 'permissions.blockReadsOutsideWorkingDirectories' })).toBe(true)
  expect(standsAgainstTheLookup({ decision: 'ask', rule: 'WebSearch' })).toBe(true)
  expect(standsAgainstTheLookup({ decision: 'deny' })).toBe(false)
  expect(standsAgainstTheLookup({ decision: 'allow', rule: 'WebSearch' })).toBe(false)
})

test('the lookup runs at the root of the plugin folder file system, a path that names nobody', () => {
  expect(fileSystemRootOf(String.raw`C:\Users\robin\.claude\plugins\cache\quartermaster`)).toBe('C:/')
  expect(fileSystemRootOf('d:/tools/plugins/quartermaster')).toBe('d:/')
  expect(fileSystemRootOf('/home/robin/.claude/plugins/quartermaster')).toBe('/')
  expect(fileSystemRootOf(String.raw`\\server\share\plugins`)).toBeUndefined()
  expect(fileSystemRootOf('//server/share/plugins')).toBeUndefined()
  expect(fileSystemRootOf('plugins/quartermaster')).toBeUndefined()
})

test('the searches a real lookup made pass with up to four fixed words, and a refusal says the rule exactly', () => {
  const words = ['release', 'version', 'bump']
  expect(isSearchAllowed({ query: 'claude code plugin skill release version bump' }, words)).toBe(true)
  expect(isSearchAllowed({ query: 'release version bump claude code skill' }, words)).toBe(true)
  expect(isSearchAllowed({ query: 'release version bump changelog claude code plugin marketplace' }, words)).toBe(false)
  expect(isSearchAllowed({ query: 'claude code marketplace mcp server version bump script' }, words)).toBe(false)
  expect(lookupCallRule(words)).toContain('each at most once: release, version, bump; and at most 4 of these')
  expect(lookupCallRule(words)).toContain('claude, code, plugin')
})
