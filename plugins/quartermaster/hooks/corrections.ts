import type { CorrectionEvent } from './events'

// Openers that mean the previous turn went the wrong way, matched at the start of the prompt where a correction almost
// always lands. A bare "no", "no problem", "no, not now", "don't worry", "never mind" and an "actually" that goes on to agree are replies, not
// corrections. scripts/mine-text.mjs keeps a copy of these patterns and scripts/correction-patterns.test.mjs holds both to one fixture: change them in both files.
const CORRECTION_OPENERS =
  /^\s*(?:(?:no|nope)(?=\s*[,.;:!-]\s*\S)(?!\s*,?\s*(?:problem|thanks?|thank you|worries|rush)\b)(?!\s*,?\s*(?:not (?:right )?now|(?:maybe )?later|skip it)\s*[.!]*$)|stop\b|wrong\b|(?:don'?t|do not)\b(?!\s+(?:worry|mind)\b)|actually\b(?=,?\s+(?:no|not|don'?t|do not|never|wait|stop|use|it should|i (?:meant|want|said|didn'?t)|that'?s (?:not|wrong)|you should|please)\b)|not (?:like )?that\b|that'?s not\b|revert\b|undo\b|never\b(?!\s+mind\b)|please (?:don'?t|stop)\b)/i
const CORRECTION_PHRASES =
  /\b(?:i (?:already )?(?:told you|asked you|asked for|said (?:to|you|not|no|use|don'?t|only))|you keep|again,|why did you|i didn'?t ask|that'?s wrong|not what i)\b/i

const CORRECTION_THEMES: readonly (readonly [string, RegExp])[] = [
  ['commit/git', /\b(?:commit(?:s|ted|ting)?|push(?:es|ed|ing)?|branch(?:es|ed|ing)?|merg(?:e|es|ed|ing)|rebas(?:e|es|ed|ing)|git)\b/i],
  ['scope', /\b(?:scope[ds]?|only|just|don'?t touch|out of scope|stay in)\b/i],
  ['style/voice', /\b(?:em dash(?:es)?|voice|tone|wording|phrasing|style|comments?)\b/i],
  ['tooling', /\b(?:powershell|bash|scripts?|hooks?|plugins?|skills?|mcp)\b/i],
  ['verification', /\b(?:tests?|verif(?:y|ied|ies)|check(?:s|ed)?|prov(?:e|ed|en)|run it)\b/i],
]

const OTHER_THEME = 'other'

export const isCorrection = (text: string): boolean => CORRECTION_OPENERS.test(text) || CORRECTION_PHRASES.test(text)

export const correctionTheme = (text: string): string =>
  CORRECTION_THEMES.find(([, pattern]) => pattern.test(text))?.[0] ?? OTHER_THEME

/** The prompt's words are read here and dropped: the event holds the theme alone. */
export const correctionEvent = (text: string, at: string): CorrectionEvent | undefined =>
  isCorrection(text) ? { kind: 'correction', at, theme: correctionTheme(text) } : undefined
