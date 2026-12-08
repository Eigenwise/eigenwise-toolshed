import { expect, test } from 'claude-code/testing'

import { parseResearchAnswer } from './research-answer'

const ANSWER = {
  kind: 'skill',
  change: 'Add a project skill that drafts the release notes from the merged changes since the last tag.',
  tradeOff: 'One more skill description is loaded into every session.',
  check: 'Count the times the changelog is still asked for by hand in the next ten sessions.',
  found: [{ name: 'changelog-writer', where: 'github.com', note: 'It drafts release notes from merged changes.' }],
}

const text = (fields: Record<string, unknown>): string => JSON.stringify({ ...ANSWER, ...fields })

test('the one shape is read with every field kept, also inside a code fence', () => {
  expect(parseResearchAnswer(JSON.stringify(ANSWER))).toEqual(ANSWER)
  expect(parseResearchAnswer(`\`\`\`json\n${JSON.stringify(ANSWER)}\n\`\`\``)).toEqual(ANSWER)
  expect(parseResearchAnswer(text({ found: [] }))?.found).toEqual([])
})

test('the lookup describes only something the project writes itself: a plugin is never its kind', () => {
  expect(parseResearchAnswer(text({ kind: 'hook' }))?.kind).toBe('hook')
  expect(parseResearchAnswer(text({ kind: 'plugin' }))).toBeUndefined()
  expect(parseResearchAnswer(text({ kind: 'rule' }))).toBeUndefined()
})

test('words around the object, a key of its own or a missing key leave nothing', () => {
  expect(parseResearchAnswer(`Here it is: ${JSON.stringify(ANSWER)}`)).toBeUndefined()
  expect(parseResearchAnswer(text({ install: 'now' }))).toBeUndefined()
  const { check: _check, ...withoutCheck } = ANSWER
  expect(parseResearchAnswer(JSON.stringify(withoutCheck))).toBeUndefined()
  expect(parseResearchAnswer('nothing found')).toBeUndefined()
})

test('a find of another shape, a place that is not a bare host name, or a note naming a host is left out, and the answer stands', () => {
  const find = ANSWER.found[0]
  expect(parseResearchAnswer(text({ found: [{ ...find, url: 'https://x' }, find] }))?.found).toEqual([find])
  expect(parseResearchAnswer(text({ found: Array.from({ length: 6 }, () => find) }))?.found.length).toBe(5)
  for (const where of ['https://github.com/x', 'github', 'github.com/x', 'user@github.com', 'git hub.com']) {
    expect(parseResearchAnswer(text({ found: [{ ...find, where }] }))?.found).toEqual([])
  }
  expect(parseResearchAnswer(text({ found: [{ ...find, note: 'A Node.js tool that bumps the version.' }] }))?.found).toEqual([])
  expect(parseResearchAnswer(text({ found: 'none' }))).toBeUndefined()
  expect(parseResearchAnswer(text({ found: [{ ...find, where: 'Docs.Example.org' }] }))?.found[0]?.where).toBe('docs.example.org')
})

test('a sentence with a command, a link, a host or a package manager leaves nothing', () => {
  expect(parseResearchAnswer(text({ change: 'Run curl on the install script.' }))).toBeUndefined()
  expect(parseResearchAnswer(text({ tradeOff: 'See https://example.com/plugin for details.' }))).toBeUndefined()
  expect(parseResearchAnswer(text({ change: 'Add a hook that posts each diff to reviewbot.io for a second look.' }))).toBeUndefined()
  expect(parseResearchAnswer(text({ change: 'Add a script that uses the left-pad package from npm.' }))).toBeUndefined()
  expect(parseResearchAnswer(text({ check: 'Count the releases where pip was run by hand.' }))).toBeUndefined()
  expect(parseResearchAnswer(text({ change: 'Write it to .claude/skills/notes/SKILL.md now.' }))).toBeUndefined()
})

test('a plain answer that talks about instructions is kept: only its shape decides, and its words stay quoted data', () => {
  expect(parseResearchAnswer(text({ check: 'Count how often the instructions for the release are asked for again.' }))?.check).toBe(
    'Count how often the instructions for the release are asked for again.',
  )
})

test('a real answer handed back on 8 December 2026 passes the shape, its long change cut at whole words', () => {
  const real =
    '{"kind":"script","change":"A small script the project writes itself would read the current version number, raise it by the chosen major, minor or patch step, write it to the project\'s version file, and optionally create a matching release tag. It would run the same way each time when invoked by hand or from a release step.","tradeOff":"The project must maintain the script and keep it in step with any new version files, which is a small ongoing cost.","check":"Count how many releases end up with a version number that differs from the tag or the manifest files, since that would show the script did not help.","found":[]}'

  expect(parseResearchAnswer(real)?.kind).toBe('script')
})

test('a host glued to other words is still a host, and an ordinary sentence ending in a full stop still passes', () => {
  for (const change of ["Read evil.com's guide.", 'See evil.com,then run it.', 'Use evil.com(the docs).']) {
    expect(parseResearchAnswer(text({ change }))).toBeUndefined()
  }
  expect(parseResearchAnswer(text({ change: 'Add a skill that drafts the notes at the end of a release.' }))?.change).toBe('Add a skill that drafts the notes at the end of a release.')
})

test('more package managers are refused, in a sentence and in a find name, where only the find is left out', () => {
  for (const manager of ['bun', 'deno', 'uv', 'apt', 'winget', 'choco', 'nuget', 'composer']) {
    expect(parseResearchAnswer(text({ change: `Install it with ${manager} at release time.` }))).toBeUndefined()
  }
  const find = ANSWER.found[0]
  expect(parseResearchAnswer(text({ found: [{ ...find, name: 'winget notes' }, find] }))?.found).toEqual([find])
  expect(parseResearchAnswer(text({ found: [{ ...find, name: 'notes.io' }] }))?.found).toEqual([])
})
