import fs from "node:fs";
import path from "node:path";
import { parseRuleText } from "./rule-frontmatter.mjs";

export { parseFrontmatterLines, RuleParseError, splitFrontmatter, splitOutsideBraces } from "./rule-frontmatter.mjs";

export function readRuleFile(filePath) {
  return parseRuleText(fs.readFileSync(filePath, "utf8"));
}

export function listMarkdownFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return listMarkdownFiles(entryPath);
      return entry.name.endsWith(".md") ? [entryPath] : [];
    })
    .sort();
}
