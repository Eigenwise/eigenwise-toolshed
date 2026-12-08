// No Node built-ins here: the plugin's hooks module imports this file, and that environment has no Node. The audit
// imports it too, so both match a rule's `paths` the way the host does.
//
// The host expands braces and then matches with gitignore rules as the `ignore` package (7.0) applies them, seen on
// 2.1.339: relative to the folder that holds `.claude`, in any case, `*` and `**` matching names that start with a
// dot, a pattern with no slash matching at any depth, a leading slash anchoring it, a trailing slash meaning a
// folder, a folder covering everything under it, `#` starting a comment, `!` taking a match back with the last match
// winning, and a bracket expression with no closing `]` matching nothing.
//
// No regular expression: a run of stars in one compiled expression backtracks exponentially (seen: 96 seconds for
// thirty stars), and this runs in-process on every file touch. The greedy matcher below goes back only to the last
// star, so it stays polynomial whatever the pattern.

import { characterClassAt } from "./path-match-classes.mjs";

const SEPARATOR = { kind: "separator" };
const STAR = { kind: "star" };
const GLOBSTAR = { kind: "globstar" };
const END = { kind: "end" };
const ANY_ONE_NAME = [STAR];
const NUMERIC_RANGE = /^(-?\d+)\.\.(-?\d+)$/;
const LETTER_RANGE = /^([a-zA-Z])\.\.([a-zA-Z])$/;
// Past this many alternatives a pattern stays as written: `{1..100000}` or sixteen brace pairs would otherwise make
// tens of thousands of patterns.
const MOST_ALTERNATIVES = 256;
// Read off the written pattern, as the package does: a slash anywhere but at the end anchors, even inside brackets.
const INNER_SLASH = /\/(?!$)/;

export function compilePathPatterns(patterns) {
  const rules = patterns.flatMap(expandBraces).map(parseRule).filter((rule) => rule !== null);
  return (relativeFile) => isCovered(rules, relativeFile.toLowerCase().split("/"));
}

export function compilePathPattern(pattern) {
  return compilePathPatterns([pattern]);
}

export function isNegatedPattern(pattern) {
  return pattern.startsWith("!");
}

// As in gitignore, a folder that is covered covers everything under it, and a file under it cannot be taken back.
function isCovered(rules, names) {
  for (let depth = 1; depth < names.length; depth++) {
    if (lastMatchWins(rules, names.slice(0, depth), true)) return true;
  }
  return lastMatchWins(rules, names, false);
}

function lastMatchWins(rules, names, isFolder) {
  let covered = false;
  for (const rule of rules) {
    if ((isFolder || !rule.isFolderOnly) && greedyMatch(rule.globs, names, isGlobstar, nameMatches)) covered = !rule.isNegated;
  }
  return covered;
}

function parseRule(declared) {
  const written = declared.replace(/(?<!\\) +$/, "");
  if (written === "" || written.startsWith("#")) return null;
  const isNegated = isNegatedPattern(written);
  const body = isNegated ? written.slice(1) : written;
  return ruleFromTokens({ isNegated, isAnchored: INNER_SLASH.test(body) }, patternTokens(body));
}

// Only one trailing slash is taken off, so `x//` keeps an empty last name and matches nothing.
function ruleFromTokens({ isNegated, isAnchored }, tokens) {
  if (tokens === null) return null;
  const isFolderOnly = tokens.at(-1) === SEPARATOR;
  const body = isFolderOnly ? tokens.slice(0, -1) : tokens;
  return body.length === 0 ? null : { isNegated, isFolderOnly, globs: pathGlobs(body, isAnchored) };
}

function patternTokens(text) {
  const tokens = [];
  for (let index = 0; index < text.length; ) {
    const read = tokenAt(text, index);
    if (read === null) return null;
    tokens.push(read.token);
    index = read.end;
  }
  return tokens;
}

function literal(character) {
  return { kind: "literal", character: character.toLowerCase() };
}

const SIMPLE_TOKENS = { "/": SEPARATOR, "*": STAR, "?": { kind: "any" } };

function tokenAt(text, index) {
  const character = text[index];
  if (character === "\\") return escapedAt(text, index);
  if (character in SIMPLE_TOKENS) return { token: SIMPLE_TOKENS[character], end: index + 1 };
  return character === "[" ? characterClassAt(text, index) : { token: literal(character), end: index + 1 };
}

// A backslash makes the next character itself; one escaping the final slash leaves nothing to match.
function escapedAt(text, index) {
  const escaped = text[index + 1] ?? "\\";
  if (escaped === "/") return index + 2 === text.length ? null : { token: SEPARATOR, end: index + 2 };
  return { token: literal(escaped), end: index + 2 };
}

function splitAtSeparators(tokens) {
  const segments = [[]];
  for (const token of tokens) {
    if (token === SEPARATOR) segments.push([]);
    else segments[segments.length - 1].push(token);
  }
  return segments;
}

function pathGlobs(tokens, isAnchored) {
  const segments = splitAtSeparators(tokens);
  const named = tokens[0] === SEPARATOR ? segments.slice(1) : segments;
  const globs = [...(isAnchored ? [] : [GLOBSTAR]), ...named.map(segmentGlob)].filter((glob, index, all) => !(glob === GLOBSTAR && all[index - 1] === GLOBSTAR));
  return globs.at(-1) === GLOBSTAR ? [...globs, ANY_ONE_NAME] : globs;
}

function segmentGlob(segment) {
  if (segment.length >= 2 && segment.every(isStar)) return GLOBSTAR;
  return segment.filter((token, index) => !(token === STAR && segment[index - 1] === STAR));
}

function isGlobstar(glob) {
  return glob === GLOBSTAR;
}

function nameMatches(glob, name) {
  return Array.isArray(glob) && greedyMatch(glob, [...name], isStar, characterMatches);
}

function isStar(token) {
  return token === STAR;
}

// Wildcard matching that goes back only to the last star: `pattern` against `subject`, item by item.
function greedyMatch(pattern, subject, isWildcard, matchesOne) {
  const state = { patternIndex: 0, subjectIndex: 0, starIndex: -1, resumeAt: 0 };
  while (state.subjectIndex < subject.length) {
    if (!advance(state, pattern, subject, isWildcard, matchesOne)) return false;
  }
  return pattern.slice(state.patternIndex).every(isWildcard);
}

function advance(state, pattern, subject, isWildcard, matchesOne) {
  const token = state.patternIndex < pattern.length ? pattern[state.patternIndex] : END;
  if (isWildcard(token)) {
    state.starIndex = state.patternIndex++;
    state.resumeAt = state.subjectIndex;
    return true;
  }
  if (matchesOne(token, subject[state.subjectIndex])) return moveBoth(state);
  if (state.starIndex === -1) return false;
  state.patternIndex = state.starIndex + 1;
  state.subjectIndex = ++state.resumeAt;
  return true;
}

function moveBoth(state) {
  state.patternIndex++;
  state.subjectIndex++;
  return true;
}

function inRanges(ranges, character) {
  return ranges.some(([low, high]) => low <= character && character <= high);
}

function characterMatches(token, character) {
  if (token.kind === "any") return true;
  if (token.kind === "literal") return token.character === character;
  if (token.kind !== "class") return false;
  return token.isNegated !== (inRanges(token.ranges, character) || inRanges(token.ranges, character.toUpperCase()));
}

export function expandBraces(pattern) {
  const expanded = expandWithin(pattern, MOST_ALTERNATIVES);
  return expanded ?? [pattern];
}

function expandWithin(pattern, budget) {
  const group = firstExpandableGroup(pattern, 0);
  if (group === undefined) return [pattern];
  if (group.alternatives.length > budget) return undefined;
  const before = pattern.slice(0, group.open);
  const after = pattern.slice(group.close + 1);
  return expandAlternatives(group.alternatives.map((alternative) => `${before}${alternative}${after}`), budget);
}

function expandAlternatives(patterns, budget) {
  const expanded = [];
  for (const pattern of patterns) {
    const more = expandWithin(pattern, budget - expanded.length);
    if (more === undefined || expanded.length + more.length > budget) return undefined;
    expanded.push(...more);
  }
  return expanded;
}

// `{a}` with no comma and no range stays as written.
function firstExpandableGroup(pattern, from) {
  const open = pattern.indexOf("{", from);
  if (open === -1) return undefined;
  const close = matchingClose(pattern, open);
  if (close === undefined) return undefined;
  const alternatives = braceAlternatives(pattern.slice(open + 1, close));
  return alternatives === undefined ? firstExpandableGroup(pattern, open + 1) : { open, close, alternatives };
}

function braceDepthChange(character) {
  if (character === "{") return 1;
  return character === "}" ? -1 : 0;
}

function matchingClose(pattern, open) {
  let depth = 0;
  for (let index = open; index < pattern.length; index++) {
    depth += braceDepthChange(pattern[index]);
    if (depth === 0) return index;
  }
  return undefined;
}

function braceAlternatives(body) {
  const parts = splitAtTopLevelCommas(body);
  return parts.length > 1 ? parts : rangeAlternatives(body);
}

function splitAtTopLevelCommas(body) {
  const parts = [""];
  let depth = 0;
  for (const character of body) {
    depth += braceDepthChange(character);
    if (character === "," && depth === 0) parts.push("");
    else parts[parts.length - 1] += character;
  }
  return parts;
}

// A range longer than the budget is not built at all.
function stepsBetween(first, last) {
  const count = Math.abs(last - first) + 1;
  if (count > MOST_ALTERNATIVES) return [];
  const step = first <= last ? 1 : -1;
  return Array.from({ length: count }, (_, index) => first + index * step);
}

function rangeAlternatives(body) {
  const numbers = NUMERIC_RANGE.exec(body);
  if (numbers !== null) return nonEmptyOrUndefined(stepsBetween(Number(numbers[1]), Number(numbers[2])).map(String));
  const letters = LETTER_RANGE.exec(body);
  if (letters === null) return undefined;
  return stepsBetween(letters[1].charCodeAt(0), letters[2].charCodeAt(0)).map((code) => String.fromCharCode(code));
}

function nonEmptyOrUndefined(list) {
  return list.length === 0 ? undefined : list;
}
