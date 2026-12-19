// The rules a project holds: counts and names of its path rules and prompt rules. Only names, never what a rule says.
import { readdirSync } from "node:fs";
import { join } from "node:path";

/** @typedef {{ pathRules: string[], promptRules: string[] }} RulesEvidence */

// The codebase map is not a rule even though it sits among them.
const NOT_A_RULE = new Set(["codebase-map.md"]);

function ruleNamesIn(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md") && !NOT_A_RULE.has(entry.name))
      .map((entry) => entry.name.replace(/\.md$/, ""))
      .sort();
  } catch {
    return [];
  }
}

/** @param {string} mainCheckout @returns {RulesEvidence | undefined} nothing when the project holds no rule */
export function readRulesEvidence(mainCheckout) {
  const pathRules = ruleNamesIn(join(mainCheckout, ".claude", "rules"));
  const promptRules = ruleNamesIn(join(mainCheckout, ".claude", "prompt-rules"));
  return pathRules.length + promptRules.length === 0 ? undefined : { pathRules, promptRules };
}
