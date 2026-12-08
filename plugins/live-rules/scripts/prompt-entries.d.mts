export function declaredPromptEntries(declared: unknown): string[];
export function promptMatchers(declared: unknown): RegExp[];
export function promptMatches(matchers: readonly RegExp[], text: string): boolean;
