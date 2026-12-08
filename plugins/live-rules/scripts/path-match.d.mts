export type FileMatcher = (relativeFile: string) => boolean;
export function compilePathPatterns(patterns: readonly string[]): FileMatcher;
export function compilePathPattern(pattern: string): FileMatcher;
export function expandBraces(pattern: string): string[];
export function isNegatedPattern(pattern: string): boolean;
