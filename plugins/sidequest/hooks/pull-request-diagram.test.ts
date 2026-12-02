import { expect, test } from 'claude-code/testing'

import { mergeBoardConfig } from './board-config'
import { diagramViewText, keptSteps, pathAsMermaid } from './pull-request-diagram'
import type { PathStep } from '../types'

const step = (what: string, line: number, changed = false): PathStep => ({ what, file: 'src/upload.ts', line, note: '', ...(changed ? { changed: true } : {}) })

test('a story path comes back as a mermaid flowchart with the changed steps marked', () => {
  const diagram = pathAsMermaid([step('The upload is sent', 12), step('A failure is retried', 40, true), step('The person sees it', 7)])

  expect(diagram).toBe(
    [
      '```mermaid',
      'flowchart TD',
      '  step1["The upload is sent<br/>src/upload.ts:12"]',
      '  step2["A failure is retried (changed)<br/>src/upload.ts:40"]:::changed',
      '  step3["The person sees it<br/>src/upload.ts:7"]',
      '  step1 --> step2',
      '  step2 --> step3',
      '  classDef changed stroke-width:3px',
      '```',
    ].join('\n'),
  )
})

test('a label with quotes, brackets, a pipe or a fence cannot break the block', () => {
  const diagram = pathAsMermaid([step('Reads "name" from [rows] | then ``` and #1', 3)])
  const label = /step1\["(.*)"\]$/m.exec(diagram)?.[1] ?? ''

  expect(label).toBe('Reads #quot;name#quot; from #91;rows#93; #124; then #96;#96;#96; and #35;1<br/>src/upload.ts:3')
  expect(diagram.split('\n').filter(line => line.startsWith('```'))).toEqual(['```mermaid', '```'])
})

test('a long path keeps at most ten nodes: the first, the changed and the last, and says how many were left out', () => {
  const path = Array.from({ length: 14 }, (_, index) => step(`Step ${index + 1}`, index + 1, index === 5 || index === 9))

  expect(keptSteps(path).map(kept => kept.index + 1)).toEqual([1, 6, 10, 14])
  expect(pathAsMermaid(path)).toContain('  step1 -.->|4 steps left out| step6')

  const everyStepChanged = Array.from({ length: 14 }, (_, index) => step(`Step ${index + 1}`, index + 1, true))
  expect(keptSteps(everyStepChanged).length).toBe(10)
})

const edgesOf = (diagram: string): string[] => diagram.split('\n').filter(line => line.includes('->'))

test('a fork, a join and a second start become the same edges in the diagram, and no edge the path does not have', () => {
  const path = [step('Extract', 30), step('Instructions', 40), { ...step('Answer format', 50, true), from: [1] }, { ...step('Suggestions', 60), from: [2, 3] }, { ...step('Batch caller', 7), from: [] }]

  expect(edgesOf(pathAsMermaid(path))).toEqual(['  step1 --> step2', '  step1 --> step3', '  step2 --> step4', '  step3 --> step4'])
})

test('a long branching path counts the stops left out on each way into a kept stop, and stays one pass when every stop comes from every earlier one', () => {
  const branching = Array.from({ length: 14 }, (_, index) => ({ ...step(`Step ${index + 1}`, index + 1, index === 7), ...(index === 8 ? { from: [2] } : {}) }))
  expect(edgesOf(pathAsMermaid(branching))).toEqual(['  step1 -.->|6 steps left out| step8', '  step1 -.->|6 steps left out| step14'])

  const everyWay = Array.from({ length: 40 }, (_, index) => ({ ...step(`Step ${index + 1}`, index + 1), from: Array.from({ length: index }, (_, earlier) => earlier + 1) }))
  const started = performance.now()
  expect(edgesOf(pathAsMermaid(everyWay))).toEqual(['  step1 --> step40', '  step1 -.->|38 steps left out| step40'])
  expect(performance.now() - started).toBeLessThan(1000)
})

test('a dotted edge counts every stop left out between the kept pair, on the short branch and the long one', () => {
  const fromByStop = new Map([
    [4, [1]],
    [10, [3, 9]],
  ])
  const twoBranches = Array.from({ length: 12 }, (_, index) => {
    const from = fromByStop.get(index + 1)

    return { ...step(`Step ${index + 1}`, index + 1), ...(from === undefined ? {} : { from }) }
  })

  expect(edgesOf(pathAsMermaid(twoBranches))).toEqual(['  step1 -.->|10 steps left out| step12'])
})

test('a path that runs straight through gets a sentence that there is nothing to draw, and no diagram', () => {
  const chain = [step('The upload is sent', 12), { ...step('A failure is retried', 40, true), from: [1] }, step('The person sees it', 7)]

  expect(diagramViewText('ST-1', chain)).toBe('The path of ST-1 does not branch, so there is nothing to draw: leave the diagram out and say the change in a sentence.')
  expect(diagramViewText('ST-1', [step('One stop', 1)])).not.toContain('```')
  expect(diagramViewText('ST-1', [])).toBe('ST-1 has no path, so there is no diagram to draw.')
})

const SETUP_QUESTIONS = [
  step('The request field is checked', 10),
  { ...step('The request is refused', 14), when: 'refused' },
  { ...step('Setup asks to keep the logs', 30), from: [1], when: 'accepted' },
  { ...step('Logs are kept', 34, true), when: 'yes' },
  { ...step('Logs are dropped', 38), from: [3], when: 'no' },
  { ...step('Setup is saved', 50), from: [4, 5] },
]

test('a fork with outcome words draws each word on its arrow, a stop two outcomes leave as a decision, and the join under both', () => {
  expect(diagramViewText('ST-1', SETUP_QUESTIONS)).toBe(
    [
      '```mermaid',
      'flowchart TD',
      '  step1{"The request field is checked<br/>src/upload.ts:10"}',
      '  step2["The request is refused<br/>src/upload.ts:14"]',
      '  step3{"Setup asks to keep the logs<br/>src/upload.ts:30"}',
      '  step4["Logs are kept (changed)<br/>src/upload.ts:34"]:::changed',
      '  step5["Logs are dropped<br/>src/upload.ts:38"]',
      '  step6["Setup is saved<br/>src/upload.ts:50"]',
      '  step1 -->|"refused"| step2',
      '  step1 -->|"accepted"| step3',
      '  step3 -->|"yes"| step4',
      '  step3 -->|"no"| step5',
      '  step4 --> step6',
      '  step5 --> step6',
      '  classDef changed stroke-width:3px',
      '```',
    ].join('\n'),
  )
})

test('outcome words on a chain change nothing: two stops or one, the path does not branch and gets the sentence', () => {
  const sentence = 'The path of ST-1 does not branch, so there is nothing to draw: leave the diagram out and say the change in a sentence.'

  expect(diagramViewText('ST-1', [step('The field is checked', 1), { ...step('The request goes on', 2), when: 'accepted' }])).toBe(sentence)
  expect(diagramViewText('ST-1', [{ ...step('The field is checked', 1), when: 'always' }])).toBe(sentence)
})

const longPath = (count: number, more: (number: number) => Partial<PathStep>): PathStep[] =>
  Array.from({ length: count }, (_, index) => ({ ...step(`Step ${index + 1}`, index + 1), ...more(index + 1) }))

test('a fork whose other outcome is left out of a long path is a box with one exit, never a decision', () => {
  const extras = new Map<number, Partial<PathStep>>([
    [2, { when: 'yes', changed: true }],
    [8, { from: [1], when: 'no' }],
    [14, { from: [7, 13] }],
  ])
  const diagram = pathAsMermaid(longPath(14, number => extras.get(number) ?? {}))

  expect(diagram).toContain('  step1["Step 1<br/>src/upload.ts:1"]')
  expect(edgesOf(diagram)).toEqual(['  step1 -->|"yes"| step2', '  step1 -.->|6 steps left out| step14', '  step2 -.->|5 steps left out| step14'])
})

test('a branch whose every stop is left out and that never joins ends in a stop of its own, counted', () => {
  const diagram = pathAsMermaid(longPath(14, number => (number === 10 ? { from: [1] } : {})))

  expect(diagram).toContain('  end9(["the branch ends"])')
  expect(edgesOf(diagram)).toEqual(['  step1 -.->|4 steps left out| step14', '  step1 -.->|8 steps left out| end9'])
})

test('a second caller is drawn as its own start into the stop both callers reach', () => {
  const twoCallers = [step('The request handler calls it', 5), { ...step('A nightly job calls it', 9), from: [] }, { ...step('The setting is read', 20, true), from: [1, 2] }]

  expect(edgesOf(diagramViewText('ST-1', twoCallers))).toEqual(['  step1 --> step3', '  step2 --> step3'])
})

test('outcome words and box text with quotes, a pipe or braces cannot break the block', () => {
  const diagram = pathAsMermaid([step('Is {it} "on"', 1), { ...step('Off', 2), when: 'no | "off" {x}' }, { ...step('On', 3), from: [1], when: 'yes' }])

  expect(diagram).toContain('  step1{"Is #123;it#125; #quot;on#quot;<br/>src/upload.ts:1"}')
  expect(diagram).toContain('  step1 -->|"no #124; #quot;off#quot; #123;x#125;"| step2')
})

test('the pull request diagram setting is read from board.json, and absent means not asked yet', () => {
  expect(mergeBoardConfig({}).settings.pullRequestDiagram).toBeUndefined()
  expect(mergeBoardConfig({ settings: { pullRequestDiagram: true } }).settings.pullRequestDiagram).toBe(true)
  expect(mergeBoardConfig({ settings: { pullRequestDiagram: false } }).settings.pullRequestDiagram).toBe(false)
  expect(mergeBoardConfig({ settings: { pullRequestDiagram: 'yes' } }).settings.pullRequestDiagram).toBeUndefined()
})
