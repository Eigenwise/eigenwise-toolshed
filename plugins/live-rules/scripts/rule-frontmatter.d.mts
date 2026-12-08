export type FrontmatterValue = string | number | boolean | null | FrontmatterValue[];
export type FrontmatterData = Record<string, FrontmatterValue>;

export class RuleParseError extends Error {}
export function parseRuleText(text: string): { data: FrontmatterData; body: string };
export function splitFrontmatter(text: string): { frontmatterLines: string[]; body: string };
export function parseFrontmatterLines(lines: readonly string[], firstLineNumber?: number): FrontmatterData;
export function splitOutsideBraces(text: string): string[];
export function splitPathPatterns(declared: unknown): string[];
export function effectivePatterns(declared: unknown): string[] | null;
