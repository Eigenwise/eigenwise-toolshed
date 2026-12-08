import { splitOutsideBraces } from "./rule-frontmatter.mjs";

// No Node built-ins here: the plugin's hooks module imports this file, and that environment has no Node.
const REGULAR_EXPRESSION_ENTRY = /^\/(.+)\/$/s;
const WORD_CHARACTER = "[\\p{L}\\p{N}_]";

export function declaredPromptEntries(declared) {
  if (typeof declared === "string") return splitOutsideBraces(declared);
  if (!Array.isArray(declared)) return [];
  return declared
    .filter((entry) => typeof entry === "string" || typeof entry === "number")
    .map((entry) => String(entry).trim())
    .filter(Boolean);
}

export function promptMatchers(declared) {
  return declaredPromptEntries(declared)
    .map(entryMatcher)
    .filter((matcher) => matcher !== null);
}

export function promptMatches(matchers, text) {
  return matchers.some((matcher) => matcher.test(text));
}

function entryMatcher(entry) {
  const regularExpression = REGULAR_EXPRESSION_ENTRY.exec(entry);
  return regularExpression ? compiledOrNull(regularExpression[1], "i") : compiledOrNull(wordsExpression(entry), "iu");
}

// A word only counts whole: "ship" must not fire on "relationship".
function wordsExpression(entry) {
  const words = entry.split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"));
  return `(?<!${WORD_CHARACTER})${words.join("\\s+")}(?!${WORD_CHARACTER})`;
}

function compiledOrNull(source, flags) {
  try {
    return new RegExp(source, flags);
  } catch {
    return null;
  }
}
