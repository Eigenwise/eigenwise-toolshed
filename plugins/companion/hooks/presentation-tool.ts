import type { EngineInterface, HookFailure, ToolSpec } from 'claude-code'

import { DRAWN_ROW_KINDS } from '../scripts/lib/presentation.mjs'

// The one tool the companion adds: a session hands it a plan's words and pictures, and it writes the file the page
// reads. Its description is the whole contract a session reads, and it is carried in every session that loads it.

const text = (description: string) => ({ type: 'string', description })

const RANKED_ENTRY = {
  type: 'object',
  properties: {
    label: text('A real item read in the project, up to 40 characters.'),
    note: text("Optional, up to 60 characters: on the first, why this choice's rule puts it first."),
  },
  required: ['label'],
}

const SKETCH_ROW = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: [...DRAWN_ROW_KINDS] },
    label: text('title, folded, open: up to 32 characters.'),
    lines: { type: 'integer', description: 'text, list, open: 1 to 8.' },
    labels: { type: 'array', items: { type: 'string' }, description: 'tabs, buttons: 1 to 5, each up to 32 characters.' },
    active: { type: 'integer', description: 'tabs: the open tab, from 0.' },
    rows: {
      type: 'array',
      items: RANKED_ENTRY,
      description: "ranked: 2 to 5 items, the same under every choice, in the order that choice's rule gives; the first is the winner.",
    },
  },
  required: ['kind'],
}

const CHOICE = {
  type: 'object',
  properties: {
    letter: text("The plan's own letter: A the recommended answer, B and on the others."),
    label: text('The answer in a few plain words, up to 60 characters.'),
    consequence: text('What follows from it, one sentence up to 200 characters.'),
    sketch: { type: 'array', items: SKETCH_ROW, description: 'Up to 12 rows.' },
  },
  required: ['letter', 'label', 'consequence'],
}

const COMPARE_ROW = {
  type: 'object',
  properties: {
    aspect: text('What is compared, up to 40 characters.'),
    cells: { type: 'object', additionalProperties: { type: 'string' }, description: 'Per letter, up to 60 characters.' },
  },
  required: ['aspect', 'cells'],
}

const QUESTION = {
  type: 'object',
  properties: {
    index: { type: 'integer', description: "The question's number in the plan." },
    ask: text('The question in plain words, up to 120 characters.'),
    choices: { type: 'array', items: CHOICE, description: 'Every letter the question has, once.' },
    compare: { type: 'array', items: COMPARE_ROW, description: '2 to 4 rows.' },
  },
  required: ['index', 'ask', 'choices'],
}

const TASK = {
  type: 'object',
  properties: { name: text('A short name, up to 40 characters.'), outcome: text('What the person gets, up to 160 characters.') },
  required: ['name', 'outcome'],
}

export const PRESENTATION_TOOL: ToolSpec = {
  name: 'present',
  description:
    "Show a plan's decisions in plain words on the companion's page. Call it after you write or change a plan's open questions, and at the playback with a name and outcome per proposed task. Say only what the plan says; keep each question's number and each choice's letter and meaning, A the recommended answer. The tool reads the plan from the board, stamps its round and each task's filed title, checks everything with the page's own check and writes the file; each call replaces the last. A picture only where it helps: a wireframe sketch on every choice of a layout question; a sketch of one ranked row on every choice of a question between rules that order or pick things, built only from real items you have read in the project, the same items under every choice in the order that choice's rule gives, the first the winner with its reason as its note; a compare of 2 to 4 rows for a real tradeoff; nothing for a simple choice, and nothing when the data for a preview is missing: never invent items. Never a sketch beside a compare, or on some choices only. Each field says its row kinds and limits. A problem writes nothing and answers why, with the plan's questions and letters. On a plan's first round with questions, in the main session, the reply adds one line on the companion for this project, by the project's own switch. Unset: where it stands (its address, a read-only viewer that takes no answers, or none running) and what the person can say to have it opened at planning or now; it names no command, so run nothing and relay the line only if it helps. On (`openAtPlanning: true`): the line names the one command to run once, through your normal permission, and tell the person what it prints; beside a read-only viewer it starts a writable companion. Off: the reply adds nothing. A later round adds nothing.",
  inputSchema: {
    type: 'object',
    properties: {
      plan: text("The plan's id, like ST-3."),
      name: text("Optional: the feature's short name, up to 60 characters."),
      summary: text('Optional: what it does for the person, up to 300 characters.'),
      questions: { type: 'array', items: QUESTION, description: 'The open questions to show.' },
      tasks: { type: 'object', additionalProperties: TASK, description: 'By task id, for the tasks filed under the plan.' },
    },
    required: ['plan'],
  },
  isDeferred: true,
  searchHint: 'companion presentation plan decisions page',
}

// Published for other plugins, so a plan write's reply can name the tool sessions call.
const PUBLISHED_NAME = { plugin: 'companion', key: 'presentationTool' } as const

export async function registerPresentationTool($: Pick<EngineInterface, 'tool' | 'state'>): Promise<void> {
  const registered = await $.tool.register(PRESENTATION_TOOL)
  await $.state.set(PUBLISHED_NAME, registered.tool)
}

export const presentationToolFailed = (failure: HookFailure): string =>
  `The companion could not write the presentation just now (${failure.message ?? failure.kind}). Nothing else changed; the page shows the plan's own wording.`
