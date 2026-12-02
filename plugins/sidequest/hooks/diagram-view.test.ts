import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, ToolCallResult } from 'claude-code'

const ROOT = '/repo'

const portablePath = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const entriesUnder = (files: Map<string, string>, folder: string) => {
  const prefix = `${folder}/`

  return [...files.keys()]
    .filter(path => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
    .map(path => ({ name: path.slice(prefix.length), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))
}

const standInForEngine = (on: On, files: Map<string, string>): void => {
  on('fs.read', (_, event) => {
    const text = files.get(portablePath(event.path))

    return text === undefined ? { deny: `ENOENT ${event.path}` } : { value: text }
  })
  on('fs.write', (_, event) => {
    files.set(portablePath(event.path), event.text)

    return { value: undefined }
  })
  on('fs.list', (_, event) => {
    const entries = entriesUnder(files, portablePath(event.path))

    return entries.length > 0 ? { value: entries } : { deny: `ENOENT ${event.path}` }
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: `${ROOT}/.git\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('env.get', () => ({ value: undefined }))
  on('clock.now', () => ({ value: Date.parse('2026-12-01T10:02:00Z') }))
  on('tool.register', (_, event) => ({ value: { tool: `mcp__sidequest__${event.name}` } }))
  on('session.start', (_, event) => ({ cwd: event.cwd }))
}

const textOf = (answer: ToolCallResult): string => (typeof answer.result === 'string' ? answer.result : `deny: ${answer.deny}`)

const stop = (what: string, line: number, more: Record<string, unknown> = {}) => ({ what, file: 'src/request.ts', line, ...more })

const diagramOfStory = async ($: Engine, path: Record<string, unknown>[]): Promise<string> => {
  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'story', title: 'Requests', destination: 'Requests are checked.', path }] })

  return textOf(await $.tool.call({ tool: 'mcp__sidequest__board', view: 'diagram', id: 'REPO-S1' }))
}

const edgesOf = (diagram: string): string[] => diagram.split('\n').filter(line => line.includes('->'))

test('a forked path sent through the ticket tool keeps its fork, its join and its second caller all the way to the diagram view', async ($, on) => {
  standInForEngine(on, new Map([[`${ROOT}/.git/info/exclude`, '']]))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })

  const diagram = await diagramOfStory($, [
    stop('The field is checked', 10),
    stop('The request is refused', 20),
    stop('Setup asks the first question', 30, { from: [1] }),
    stop('The answer is stored', 40, { from: [2, 3] }),
    stop('A batch job calls it too', 50, { from: [] }),
  ])

  expect(edgesOf(diagram)).toEqual(['  step1 --> step2', '  step1 --> step3', '  step2 --> step4', '  step3 --> step4'])
})

test('outcome words sent through the ticket tool come back on the arrows, with the stop they leave drawn as a decision', async ($, on) => {
  standInForEngine(on, new Map([[`${ROOT}/.git/info/exclude`, '']]))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })

  const diagram = await diagramOfStory($, [
    stop('The field is checked', 10),
    stop('The request is refused', 20, { when: ' refused\n' }),
    stop('The request goes on', 30, { from: [1], when: 'accepted' }),
  ])

  expect(diagram).toContain('  step1{"The field is checked<br/>src/request.ts:10"}')
  expect(edgesOf(diagram)).toEqual(['  step1 -->|"refused"| step2', '  step1 -->|"accepted"| step3'])
})

test('a stop whose what or when holds a carriage return or a line separator is refused naming that field and stop, not the file', async ($, on) => {
  standInForEngine(on, new Map([[`${ROOT}/.git/info/exclude`, '']]))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })

  const path = [stop('The field\ris checked', 10), stop('The request goes on', 30, { from: [1], when: 'yes\u2028no' })]
  const answer = textOf(await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'story', title: 'Requests', path }] }))

  expect(answer).toContain('path: stop 1: "what" holds a carriage return or a line separator')
  expect(answer).toContain('path: stop 2: "when" holds a carriage return or a line separator')
  expect(answer).not.toContain('(file "src/request.ts")')
})

test('a path sent as one chain gets the sentence that there is nothing to draw from the diagram view', async ($, on) => {
  standInForEngine(on, new Map([[`${ROOT}/.git/info/exclude`, '']]))
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })

  const answer = await diagramOfStory($, [stop('The field is checked', 10), stop('The request goes on', 30)])

  expect(answer).toBe('The path of REPO-S1 does not branch, so there is nothing to draw: leave the diagram out and say the change in a sentence.')
})
