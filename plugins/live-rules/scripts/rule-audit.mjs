import os from "node:os";
import path from "node:path";
import { UsageError } from "./command-line.mjs";
import { compilePathPattern, isNegatedPattern } from "./path-match.mjs";
import { listProjectFiles } from "./project-files.mjs";
import { effectivePatterns } from "./rule-frontmatter.mjs";
import { listMarkdownFiles, readRuleFile } from "./rule-files.mjs";
import { onOneLine, whenItApplies } from "./when-it-applies.mjs";

export const ALWAYS_LOADED_BUDGET_BYTES = 1500;
export const SCOPED_BUDGET_BYTES = 2048;

// Another plugin owns these files and checks them against its own limits, which differ from the ones for rules.
export const CODEBASE_MAP_INDEX_FILE = "codebase-map.md";
export const CODEBASE_MAP_CARDS_FOLDER = "map/";

// Seen: 25 rule files named 001.md to 019.md in two real projects, written that way by an earlier converter.
const NAME_THAT_SAYS_NOTHING = /^(?:[\d\s._-]*\d[\d\s._-]*|(?:rules?|notes?|untitled|new|misc|todo|temp|tmp|draft|test)[\d\s._-]*)$/i;

const MOVE_TO_PROMPT_RULES =
  'Move the file to .claude/prompt-rules/ with a "when" line that says when the rule applies; Live Rules shows Claude that line, and Claude reads the file when it does.';

const FIELDS_CLAUDE_CODE_IGNORES = {
  globs: 'Rename the key to "paths".',
  glob: 'Rename the key to "paths".',
  dirs: 'Move each directory into "paths" as "<dir>/**".',
  dir: 'Move the directory into "paths" as "<dir>/**".',
  when: MOVE_TO_PROMPT_RULES,
  prompt: MOVE_TO_PROMPT_RULES,
  prompts: MOVE_TO_PROMPT_RULES,
  keywords: MOVE_TO_PROMPT_RULES,
  include: 'Replace the key with an "@path" line in the body.',
  includes: 'Replace the key with an "@path" line in the body.',
  priority: "Rules have no priority. Delete the key.",
  enabled: "Rules have no on/off key. Move the file out of .claude/rules/ to switch it off.",
};

export function promptRulesDirectoryBeside(rulesDirectory) {
  return path.join(rulesDirectory, "..", "prompt-rules");
}

export function auditRulesDirectory({ rulesDirectory, projectRoot, onlyFile, promptRulesDirectory = promptRulesDirectoryBeside(rulesDirectory) }) {
  const everyRule = listMarkdownFiles(rulesDirectory).map((filePath) => loadRule(rulesDirectory, filePath));
  const loaded = everyRule.filter((rule) => !isCodebaseMapFile(rule.file));
  const skippedCodebaseMapFiles = everyRule.length - loaded.length;
  const codebaseMapIndexBytes = everyRule.find((rule) => rule.file === CODEBASE_MAP_INDEX_FILE && rule.patterns === null)?.bodyBytes ?? 0;
  const projectFiles = listFilesWhenNeeded(loaded, projectRoot);
  const duplicateFindings = findDuplicateFindings(loaded);
  const rules = loaded.map((rule) => auditRule(rule, projectFiles, duplicateFindings.get(rule.file) ?? []));
  const promptRules = listMarkdownFiles(promptRulesDirectory).map((filePath) => auditPromptRule(loadRule(promptRulesDirectory, filePath)));
  const locations = { rulesDirectory, promptRulesDirectory, projectRoot, onlyFile };
  return buildReport({ locations, rules, promptRules, globCheckRan: projectFiles !== null, skippedCodebaseMapFiles, codebaseMapIndexBytes });
}

function isCodebaseMapFile(file) {
  return file === CODEBASE_MAP_INDEX_FILE || file.startsWith(CODEBASE_MAP_CARDS_FOLDER);
}

function loadRule(rulesDirectory, filePath) {
  const file = path.relative(rulesDirectory, filePath).split(path.sep).join("/");
  try {
    const { data, body } = readRuleFile(filePath);
    return { file, data, body, patterns: effectivePatterns(data.paths), bodyBytes: Buffer.byteLength(body) };
  } catch (error) {
    return { file, parseError: error.message };
  }
}

// A Windows drive and folder names ignore case, so C:\Users\Me and c:\users\me are one folder.
export function isSamePath(left, right, platform = process.platform) {
  const normalized = [left, right].map((folder) => path.resolve(folder));
  const [leftFolder, rightFolder] = platform === "win32" ? normalized.map((folder) => folder.toLowerCase()) : normalized;
  return leftFolder === rightFolder;
}

function listFilesWhenNeeded(loaded, projectRoot) {
  const hasScopedRule = loaded.some((rule) => Array.isArray(rule.patterns));
  const isUserScope = isSamePath(projectRoot, os.homedir());
  if (!hasScopedRule || isUserScope) return null;
  return listProjectFiles(projectRoot);
}

function unreadableRule(rule) {
  const finding = makeFinding("parse-error", "error", rule.parseError, "Fix the frontmatter so each line is key: value or a - item.");
  return { file: rule.file, scope: "unreadable", paths: [], bodyBytes: 0, findings: [finding] };
}

function auditRule(rule, projectFiles, duplicateFindings) {
  if (rule.parseError !== undefined) return unreadableRule(rule);
  const findings = [
    ...unclearNameFindings(rule.file),
    ...ignoredFieldFindings(rule.data),
    ...unmatchedPatternFindings(rule.patterns, projectFiles),
    ...budgetFindings(rule.bodyBytes, rule.patterns === null),
    ...duplicateFindings,
  ];
  const scope = rule.patterns === null ? "always" : "paths";
  return { file: rule.file, scope, paths: rule.patterns ?? [], bodyBytes: rule.bodyBytes, findings };
}

// A prompt rule loads only when Claude reads it, so it is held to the path-scoped budget.
function auditPromptRule(rule) {
  if (rule.parseError !== undefined) return unreadableRule(rule);
  const findings = [...unclearNameFindings(rule.file), ...whenFindings(rule.data), ...budgetFindings(rule.bodyBytes, false)];
  return { file: rule.file, scope: "prompt", paths: [], bodyBytes: rule.bodyBytes, findings };
}

function unclearNameFindings(file) {
  const name = path.posix.basename(file, ".md");
  if (!NAME_THAT_SAYS_NOTHING.test(name)) return [];
  const fix = "Rename it to what the rule says, for example its heading in a few words.";
  return [makeFinding("unclear-name", "warning", `the name "${name}" says nothing about the rule`, fix)];
}

function whenFindings(data) {
  if (onOneLine(data.when) !== "") return [];
  const fix = 'Add one line that says when the rule applies, for example "when: before anything is released".';
  if (whenItApplies(data) === undefined) return [makeFinding("no-when", "warning", 'no "when" line, so Claude is never told about this rule', fix)];
  return [makeFinding("words-only", "warning", 'only a "prompt" list of words: it works, but a line says better when the rule applies', `${fix} Then drop "prompt".`)];
}

function makeFinding(code, severity, message, fix) {
  return { code, severity, message, fix };
}

function ignoredFieldFindings(data) {
  return Object.keys(data)
    .filter((key) => key in FIELDS_CLAUDE_CODE_IGNORES)
    .map((key) => makeFinding("ignored-field", "warning", `"${key}" is not a key Claude Code reads in a rule, so it is ignored`, FIELDS_CLAUDE_CODE_IGNORES[key]));
}

function unmatchedPatternFindings(patterns, projectFiles) {
  if (patterns === null || projectFiles === null) return [];
  return patterns
    .filter((pattern) => !isNegatedPattern(pattern) && !projectFiles.some(compilePathPattern(pattern)))
    .map((pattern) => makeFinding("no-match", "warning", `paths glob "${pattern}" matches no file in the project`, "Fix the glob, or delete the rule if that code is gone."));
}

function budgetFindings(bodyBytes, isAlwaysLoaded) {
  const budget = isAlwaysLoaded ? ALWAYS_LOADED_BUDGET_BYTES : SCOPED_BUDGET_BYTES;
  if (bodyBytes <= budget) return [];
  const fix = isAlwaysLoaded
    ? "Trim it, or add a paths glob so it loads only where it applies."
    : "Trim it, or split it by concern into separate files.";
  return [makeFinding("over-budget", "warning", `body is ${bodyBytes} bytes, the budget here is ${budget}`, fix)];
}

function findDuplicateFindings(loaded) {
  const readable = loaded.filter((rule) => rule.parseError === undefined);
  const findingsByFile = new Map();
  readable.forEach((later, index) => {
    for (const earlier of readable.slice(0, index).filter((candidate) => isPossibleDuplicate(candidate, later))) {
      const finding = makeFinding("possible-duplicate", "warning", `same paths and a shared heading as ${earlier.file}`, `Merge it into ${earlier.file} or delete one of the two.`);
      findingsByFile.set(later.file, [...(findingsByFile.get(later.file) ?? []), finding]);
    }
  });
  return findingsByFile;
}

function isPossibleDuplicate(first, second) {
  if (scopeKey(first) !== scopeKey(second)) return false;
  const secondHeadings = extractHeadings(second.body);
  return extractHeadings(first.body).some((heading) => secondHeadings.includes(heading));
}

function scopeKey(rule) {
  return rule.patterns === null ? "(always)" : [...rule.patterns].sort().join("\n");
}

function extractHeadings(body) {
  return body
    .split("\n")
    .map((line) => /^#{1,6}\s+(.+?)\s*$/.exec(line)?.[1].toLowerCase())
    .filter((heading) => heading !== undefined);
}

function buildReport({ locations, rules, promptRules, globCheckRan, skippedCodebaseMapFiles, codebaseMapIndexBytes }) {
  const { rulesDirectory, promptRulesDirectory, projectRoot, onlyFile } = locations;
  const alwaysLoaded = rules.filter((rule) => rule.scope === "always");
  const shown = selectShownRules({ rules, promptRules }, locations);
  const shownTogether = [...shown.rules, ...shown.promptRules];
  return {
    rulesDirectory,
    promptRulesDirectory,
    projectRoot,
    globCheck: globCheckRan ? "ran" : "skipped",
    rules: shown.rules,
    promptRules: shown.promptRules,
    skippedCodebaseMapFiles,
    codebaseMapIndexBytes,
    alwaysLoadedRuleCount: alwaysLoaded.length + (codebaseMapIndexBytes > 0 ? 1 : 0),
    alwaysLoadedBytes: alwaysLoaded.reduce((total, rule) => total + rule.bodyBytes, codebaseMapIndexBytes),
    errorCount: countFindings(shownTogether, "error"),
    warningCount: countFindings(shownTogether, "warning"),
  };
}

function rulesNamed(rules, directory, onlyFile) {
  const wanted = path.relative(directory, path.resolve(onlyFile)).split(path.sep).join("/");
  return rules.filter((rule) => rule.file === wanted);
}

function selectShownRules({ rules, promptRules }, { rulesDirectory, promptRulesDirectory, onlyFile }) {
  if (onlyFile === undefined) return { rules, promptRules };
  const selected = { rules: rulesNamed(rules, rulesDirectory, onlyFile), promptRules: rulesNamed(promptRules, promptRulesDirectory, onlyFile) };
  if (selected.rules.length + selected.promptRules.length === 0) {
    throw new UsageError(`no rule file matches ${onlyFile} under ${rulesDirectory} or ${promptRulesDirectory}`);
  }
  return selected;
}

function countFindings(rules, severity) {
  return rules.flatMap((rule) => rule.findings).filter((finding) => finding.severity === severity).length;
}
