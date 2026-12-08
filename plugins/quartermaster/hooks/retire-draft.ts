import { UNUSED_SKILL_DAYS, UNUSED_SKILL_MIN_SESSIONS } from './detectors'
import type { Candidate } from './detectors'
import { LOCAL_SETTINGS_FILE } from './skill-overrides'

/** What the proposal tool's create takes, for a proposal written from a template instead of by a model. */
export type DraftedProposal = {
  operation: 'create'
  kind: 'retire'
  target: string
  evidence: string[]
  expect: string
  baseline: number
  body: string
}

// Personal: the committed settings file would change every teammate's setup.
const SETTINGS_FILE = LOCAL_SETTINGS_FILE
const OVERRIDE = 'user-invocable-only'

// Typing it by hand in the next sessions shows it is still wanted; as many sessions as it took to call it unused.
const SESSIONS_TO_WATCH = UNUSED_SKILL_MIN_SESSIONS

/**
 * A skill's name is text anyone could have written, with any character in it. It reaches the body only as a JSON
 * string on its own indented line, which Markdown shows as written, so nothing in it can close a quote or start a
 * line. JSON leaves the two line separators unescaped, and a renderer may break on them.
 */
export const asJsonString = (name: string): string =>
  JSON.stringify(name).replace(/[\u2028\u2029]/g, separator => `\\u${separator.charCodeAt(0).toString(16)}`)

export const indented = (lines: readonly string[]): string[] => lines.map(line => `    ${line}`)

const changeSection = (key: string): string[] => [
  '## Change',
  `In \`${SETTINGS_FILE}\` in this project, the top-level key \`skillOverrides\` gets this one entry:`,
  '',
  ...indented([`${key}: "${OVERRIDE}"`]),
  '',
  'When there is no such file, create it with exactly this text:',
  '',
  ...indented(['{', '  "skillOverrides": {', `    ${key}: "${OVERRIDE}"`, '  }', '}']),
  '',
  'When the file holds a JSON object, add the entry to its `skillOverrides` object, making that key when it is missing. Change nothing else: every other line of the file stays byte for byte, but for the comma the line before a new entry or key needs. When the file does not parse as strict JSON (a comment, a trailing comma, an empty file), is not a JSON object, or its `skillOverrides` is not an object, change nothing: stop and say what it holds. When the skill already has an entry in `skillOverrides`, made after this was drafted, change nothing: stop and say so.',
  '',
  `\`skillOverrides\` and \`${OVERRIDE}\` come from the host's documentation: Quartermaster could not check them against the host's own type definitions. The setting does not apply to plugin skills, so none is proposed this way.`,
]

const retireBody = (key: string, candidate: Candidate): string =>
  [
    '## What changes',
    'Claude stops starting one of your skills by itself. You can still run it yourself any time: type a slash and its name. Its description leaves what Claude loads into every session. The skill\'s own files are not touched.',
    '',
    'The skill, its name written as a JSON string:',
    '',
    ...indented([key]),
    '',
    '## Why',
    `Nobody ran it from ${candidate.firstSeen.slice(0, 10)} to ${candidate.lastSeen.slice(0, 10)}, while other skills were run. Quartermaster saw it installed before that, and counted at least ${UNUSED_SKILL_MIN_SESSIONS} session day files in the last ${UNUSED_SKILL_DAYS} days (one per session for each day it ran, so a session over midnight counts twice).`,
    '',
    ...changeSection(key),
    '',
    '## Undo',
    `Roll it back with \`/quartermaster:review\`. That puts back the bytes \`${SETTINGS_FILE}\` had before the change, or names it for deletion when the change created it, but only while the file still holds what the change wrote. A file edited since is left alone and named: then take the entry out by hand, deleting the skill's line from \`skillOverrides\`, and \`skillOverrides\` itself when nothing else is left in it.`,
    '',
    'Quartermaster wrote this from its template for a skill nobody uses, with no model. Nothing changes until you approve it.',
  ].join('\n')

const onOneLine = (name: string): string => name.replace(/\s+/g, ' ').trim()

/** The `skillOverrides` entry for a project or user skill nobody used, or undefined for any other candidate. */
export const retireDraft = (candidate: Candidate): DraftedProposal | undefined =>
  candidate.kind === 'retire' && onOneLine(candidate.target) !== ''
    ? {
        operation: 'create',
        kind: 'retire',
        target: onOneLine(candidate.target),
        evidence: [candidate.fingerprint],
        expect: `times you type this skill yourself in the next ${SESSIONS_TO_WATCH} sessions`,
        baseline: 0,
        body: retireBody(asJsonString(candidate.target), candidate),
      }
    : undefined
