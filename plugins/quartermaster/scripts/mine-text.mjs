import { plainLine } from './plain-text.mjs';
import { LONGEST_MASKED_COMMAND, maskSecrets } from './secret-masking.mjs';

export const TITLE_LIMIT = 120;
export const OPENING_ASK_LIMIT = 240;
export const GOAL_LIMIT = 300;
export const QUOTE_LIMIT = 300;
export const AFTER_LIMIT = 120;

// A copy of the patterns in hooks/corrections.ts, which a script cannot import. scripts/correction-patterns.test.mjs runs both
// against one fixture and fails when they differ: change a pattern in both files.
const CORRECTION_OPENERS =
  /^\s*(?:(?:no|nope)(?=\s*[,.;:!-]\s*\S)(?!\s*,?\s*(?:problem|thanks?|thank you|worries|rush)\b)(?!\s*,?\s*(?:not (?:right )?now|(?:maybe )?later|skip it)\s*[.!]*$)|stop\b|wrong\b|(?:don'?t|do not)\b(?!\s+(?:worry|mind)\b)|actually\b(?=,?\s+(?:no|not|don'?t|do not|never|wait|stop|use|it should|i (?:meant|want|said|didn'?t)|that'?s (?:not|wrong)|you should|please)\b)|not (?:like )?that\b|that'?s not\b|revert\b|undo\b|never\b(?!\s+mind\b)|please (?:don'?t|stop)\b)/i;
const CORRECTION_PHRASES =
  /\b(?:i (?:already )?(?:told you|asked you|asked for|said (?:to|you|not|no|use|don'?t|only))|you keep|again,|why did you|i didn'?t ask|that'?s wrong|not what i)\b/i;

const COMPACTION_PROMPT = /^\s*Below is a conversation log from a Claude Code coding session\./;
// A prompt that opens with a markup tag is the harness talking: a slash-command wrapper, piped command output, an injected line.
// Taking one as the opening ask would report "/clear" back as what the person wanted.
const HARNESS_PROMPT = /^\s*(?:<[a-z][a-z-]*>|Below is a conversation log from a Claude Code coding session\.)/i;
const HARNESS_BLOCK_START = /^\s*<(?:agent-message|command-message|command-name|cross-session-message|local-command(?:-caveat|-stdout)?|system-reminder|task-(?:notification|progress|result)|teammate-message)\b/i;
const HARNESS_BLOCK_OPEN = /^\s*<(agent-message|command-message|command-name|cross-session-message|local-command(?:-caveat|-stdout)?|system-reminder|task-(?:notification|progress|result)|teammate-message)\b[^>]*>/i;

const CORRECTION_THEMES = [
  ['commit/git', /\b(?:commit(?:s|ted|ting)?|push(?:es|ed|ing)?|branch(?:es|ed|ing)?|merg(?:e|es|ed|ing)|rebas(?:e|es|ed|ing)|git)\b/],
  ['scope', /\b(?:scope[ds]?|only|just|don'?t touch|out of scope|stay in)\b/],
  ['style/voice', /\b(?:em dash(?:es)?|voice|tone|wording|phrasing|style|comments?)\b/],
  ['tooling', /\b(?:powershell|bash|scripts?|hooks?|plugins?|skills?|mcp)\b/],
  ['verification', /\b(?:tests?|verif(?:y|ied|ies)|check(?:s|ed)?|prov(?:e|ed|en)|run it)\b/],
];
const UNTHEMED = 'other';

// maskSecrets masks a text past its length cap whole, which would turn every long prompt into the mask. Masking the first
// stretch and clipping that keeps the printed part masked, since a clip is always far shorter than the stretch.
const MASKED_STRETCH = LONGEST_MASKED_COMMAND - 100;

/** Text cut to a limit with what looks like a secret masked the way the plugin masks a command, so no secret is printed whole or cut. */
export function maskedClip(text, limit) {
  const value = plainLine(maskSecrets(String(text ?? '').slice(0, MASKED_STRETCH)));
  return value.length > limit ? `${value.slice(0, limit)}...` : value;
}

export function correctionTheme(text) {
  const value = String(text).toLowerCase();
  const theme = CORRECTION_THEMES.find(([, pattern]) => pattern.test(value));
  return theme ? theme[0] : UNTHEMED;
}

function leadingHarnessBlockEnd(text) {
  const opening = HARNESS_BLOCK_OPEN.exec(text);
  if (!opening) return null;
  const closing = new RegExp(`</${opening[1]}\\s*>`, 'i').exec(text.slice(opening[0].length));
  return closing ? opening[0].length + closing.index + closing[0].length : -1;
}

/** The prompt without the harness blocks in front of it, or null when nothing the person typed is left. */
export function textAfterLeadingHarnessBlocks(text) {
  let remainder = String(text ?? '');
  for (let end = leadingHarnessBlockEnd(remainder); end !== null; end = leadingHarnessBlockEnd(remainder)) {
    if (end < 0) return null;
    remainder = remainder.slice(end);
  }
  return HARNESS_BLOCK_START.test(remainder) ? null : remainder;
}

export function isCorrection(text) {
  if (!text || COMPACTION_PROMPT.test(text)) return false;
  return CORRECTION_OPENERS.test(text) || CORRECTION_PHRASES.test(text);
}

export function isHarnessPrompt(text) {
  return HARNESS_PROMPT.test(text);
}
