import { counted } from '../evidence'
import { ageLine, cleanText, isThin, spanWords, thinLine } from '../insights'
import type { Insights, NamedCount } from '../insights'
import type { StruggleCache } from '../struggle-cache'
import { noticedCandidates, proposalInWordsForAModel, proposalLine, proposalsInSight } from './inbox'
import type { Candidate, ProposalCard, Records } from './inbox'
import { struggleSection, struggleSectionInText } from './struggle-themes'

export const INSIGHTS_HEADING = 'How the work went'
export const BETTER_HEADING = 'What would make it better'
export const CHANGED_HEADING = 'What changed since last time'
export const WORK_HEADING = 'What the work was for'
export const LANDED_HEADING = 'Where it landed'
export const COST_HEADING = 'What got in the way'
export const USE_HEADING = 'What you use'
export const BETTER_HINT = 'Open a suggestion to answer it, or a noticed line to have a fix drafted.'
export const CORRECTIONS_ARE_LEADS = 'Corrections are found by their wording, so read them as leads, not an exact count.'
export const LOOK_AGAIN_DOES = 'Look again reads your recent sessions afresh. Nothing is sent anywhere.'

export type FactStyle = 'plain' | 'dim' | 'bold'
export type FactLine = { text: string; style: FactStyle }
export type FactSection = { heading: string; lines: FactLine[] }

const plain = (text: string): FactLine => ({ text, style: 'plain' })
const dim = (text: string): FactLine => ({ text, style: 'dim' })
const bold = (text: string): FactLine => ({ text, style: 'bold' })

const BAR_CELLS = 10

const filledCells = (count: number, most: number): number =>
  most <= 0 || count <= 0 ? 0 : Math.max(1, Math.round((count / most) * BAR_CELLS))

/** A bar of ten cells, drawn in text, so it compares in a 46-column pane and in plain text alike. */
export const barText = (count: number, most: number): string => {
  const filled = filledCells(count, most)

  return `${'█'.repeat(filled)}${'░'.repeat(BAR_CELLS - filled)}`
}

const barLines = (entries: readonly NamedCount[]): FactLine[] => {
  const most = Math.max(0, ...entries.map(entry => entry.count))

  return entries.map(entry => plain(`${barText(entry.count, most)} ${entry.count} ${entry.name}`))
}

const section = (heading: string, lines: readonly FactLine[]): FactSection[] => (lines.length === 0 ? [] : [{ heading, lines: [...lines] }])

const sessionName = (session: Insights['work']['heaviest'][number]): string => session.title || session.ask || 'A session with no title'

const goalWords = (session: Insights['work']['heaviest'][number]): string =>
  session.goal === undefined ? '' : `, goal ${session.goal.met ? 'met' : 'not met'}`

const goalsWereSampled = (work: Insights['work']): boolean => work.goalsLookedAt > 0 && work.goalsSet > work.goalsLookedAt

const sampleLine = (work: Insights['work']): FactLine[] =>
  goalsWereSampled(work) ? [dim(`From the newest ${work.goalsLookedAt} of ${work.goalsSet} goals set.`)] : []

const unmetGoalLines = (work: Insights['work']): FactLine[] =>
  work.unmetGoals.length === 0 ? [] : [bold('Goals set and never met'), ...work.unmetGoals.map(goal => plain(`- ${goal}`)), ...sampleLine(work)]

const workLines = (work: Insights['work']): FactLine[] => [
  ...unmetGoalLines(work),
  ...work.heaviest.flatMap(session => [
    plain(sessionName(session)),
    dim(`${counted(session.toolCalls, 'tool call')}, ${counted(session.prompts, 'prompt')}${goalWords(session)}`),
  ]),
]

const AFTER_NAME = new Map([
  ['corrections', ['time you corrected Claude', 'times you corrected Claude']],
  ['blocked', ['blocked tool call', 'blocked tool calls']],
  ['interrupts', ['turn you interrupted', 'turns you interrupted']],
  ['toolErrors', ['failed tool call', 'failed tool calls']],
] as const)

const costParts = (cost: Insights['cost']): string[] =>
  [...AFTER_NAME].filter(([key]) => cost[key] > 0).map(([key, [one, many]]) => `${cost[key]} ${cost[key] === 1 ? one : many}`)

const quoteLines = (cost: Insights['cost']): FactLine[] => {
  const [first] = cost.correctionQuotes

  return first === undefined ? [] : [dim(`"${first.quote}" (${first.theme})`)]
}

const correctionLines = (cost: Insights['cost']): FactLine[] =>
  cost.corrections === 0 ? [] : [bold('Corrections by theme'), ...barLines(cost.correctionThemes), ...quoteLines(cost), dim(CORRECTIONS_ARE_LEADS)]

const blockedLines = (cost: Insights['cost']): FactLine[] =>
  cost.blockedTools.length === 0 ? [] : [bold('Blocked, by tool'), ...barLines(cost.blockedTools)]

const costLines = (cost: Insights['cost']): FactLine[] => {
  const parts = costParts(cost)

  return parts.length === 0 ? [] : [plain(`${parts.join(', ')}.`), ...correctionLines(cost), ...blockedLines(cost)]
}

const titledBars = (title: string, entries: readonly NamedCount[]): FactLine[] => (entries.length === 0 ? [] : [bold(title), ...barLines(entries)])

const carriedWords = (use: Insights['use']): string =>
  use.listsAreWhole ? 'Switched on, with no recorded use here' : 'Not among the most used (the mining keeps the top 15)'

const NO_TRACE_WORDS = 'A plugin that only adds context or runs hooks leaves no trace, so check before switching one off.'

const noRecordedUseLine = (insights: Insights): FactLine =>
  dim(`Rests on ${counted(insights.window.sessions, 'session')} looked at, ${spanWords(insights)}. ${NO_TRACE_WORDS}`)

const carriedLines = (insights: Insights): FactLine[] => {
  const { use } = insights
  const carried = [...use.carriedPlugins, ...use.carriedSkills]

  return carried.length === 0 ? [] : [bold(carriedWords(use)), plain(carried.join(', ')), noRecordedUseLine(insights)]
}

const useLines = (insights: Insights): FactLine[] => [
  ...titledBars('Plugins, by tool calls', insights.use.plugins),
  ...titledBars('Skills, by times started', insights.use.skills),
  ...carriedLines(insights),
]

// Every list the file can hold is cut to what the view shows, so the facts fit in this many lines however large the file.
// Work 13 (1 + 3 goals + 1 note + 4 sessions of 2), landed 6, cost 17 (1 + 9 + 7), use 17 (7 + 7 + 3).
export const MOST_FACT_LINES = 53

/** The facts behind the loop. A thin history keeps only what the work was for. */
export const factSections = (insights: Insights): FactSection[] => [
  ...section(WORK_HEADING, workLines(insights.work)),
  ...(isThin(insights)
    ? []
    : [
        ...section(LANDED_HEADING, barLines(insights.areas)),
        ...section(COST_HEADING, costLines(insights.cost)),
        ...section(USE_HEADING, useLines(insights)),
      ]),
]

const CHANGED_STATUSES = ['applied', 'loaded', 'exercised', 'useful', 'rolled-back']

const RUNG_WORDS: Readonly<Record<string, string>> = {
  applied: 'applied, not seen in use yet',
  loaded: 'loaded, not seen in use yet',
  exercised: 'used since it landed',
  useful: 'used, and its check moved the right way',
  'rolled-back': 'rolled back',
}

const REVIEW_DAY = /^## Review, (\d{4}-\d{2}-\d{2})/gm
const VERDICT = /^Verdict: (keep|improve|roll back)\b/gim

const lastMatch = (text: string, pattern: RegExp): string | undefined => [...text.matchAll(pattern)].at(-1)?.[1]

/** The review skill ends its section with `Verdict: keep|improve|roll back.` under `## Review, <day>`. */
export const lastVerdictWords = (body: string): string => {
  const verdict = lastMatch(body, VERDICT)
  if (verdict === undefined) return ''
  const day = lastMatch(body, REVIEW_DAY)

  return ` Last review${day === undefined ? '' : ` ${day}`}: ${verdict.toLowerCase()}.`
}

const CHANGES_SHOWN = 5

const changeLines = (card: ProposalCard): FactLine[] => [
  plain(`${card.id} ${proposalInWordsForAModel(card)}`),
  dim(`${RUNG_WORDS[card.status] ?? card.status}.${lastVerdictWords(card.body)}`),
]

const newestFirst = (first: ProposalCard, second: ProposalCard): number => second.id.localeCompare(first.id)

const moreLine = (shown: number, total: number): FactLine[] => (total > shown ? [dim(`and ${total - shown} more`)] : [])

const turnedDownLines = (rejected: readonly string[]): FactLine[] =>
  rejected.length === 0 ? [] : [bold('Turned down for good, so they will not come back'), plain(rejected.join(', '))]

/** Every change applied through Quartermaster with its rung and last verdict, then what was turned down. */
export const changedSection = (proposals: readonly ProposalCard[], rejected: readonly string[]): FactSection[] => {
  const changed = proposals.filter(card => CHANGED_STATUSES.includes(card.status)).sort(newestFirst)
  const lines = [...changed.slice(0, CHANGES_SHOWN).flatMap(changeLines), ...moreLine(CHANGES_SHOWN, changed.length), ...turnedDownLines(rejected)]

  return section(CHANGED_HEADING, lines)
}

const lineInText = (line: FactLine): string => (line.style === 'bold' ? `${line.text}:` : `  ${line.text}`)

const sectionInText = (factSection: FactSection): string[] => ['', `${factSection.heading}:`, ...factSection.lines.map(lineInText)]

const betterInText = (records: Records, candidates: readonly Candidate[]): FactSection[] =>
  section(BETTER_HEADING, [
    ...proposalsInSight(records).map(card => plain(`${proposalLine(card)} (waits for your yes or no in /quartermaster)`)),
    ...noticedCandidates(candidates, records).map(candidate => plain(`${candidate.sentence} (a round can draft a fix)`)),
  ])

/** How the work went where nothing draws the pane: the same sections, in the same order, as text. */
export const insightsText = (insights: Insights, records: Records, candidates: readonly Candidate[], now: number, struggles: StruggleCache): string =>
  [
    `${INSIGHTS_HEADING}. ${ageLine(insights, now)}`,
    ...(isThin(insights) ? [thinLine(insights)] : []),
    ...betterInText(records, candidates).flatMap(sectionInText),
    ...struggleSectionInText(struggleSection(struggles, insights.sessionStarts, records.proposals)),
    ...[...changedSection(records.proposals, records.rejected), ...factSections(insights)].flatMap(sectionInText),
  ].join('\n')

const SHORT_GOAL = 80

const clipped = (text: string): string => cleanText(text, SHORT_GOAL)

const topTheme = (cost: Insights['cost']): NamedCount | undefined => cost.correctionThemes.find(theme => theme.name !== 'other')

const themeHint = (cost: Insights['cost']): string => {
  const theme = topTheme(cost)

  return theme === undefined || theme.count < 2 ? '' : `Your corrections were mostly about ${cleanText(theme.name)}.`
}

/** One line from the last look that makes the offer concrete: a goal never met first, else the commonest correction. */
export const offerHint = (insights: Insights | undefined): string => {
  if (insights === undefined) return ''
  const [goal] = insights.work.unmetGoals

  return goal === undefined ? themeHint(insights.cost) : `A goal set and never met: "${clipped(goal)}"`
}
