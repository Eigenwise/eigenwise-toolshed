const CODE_MARK = /`/g
const TASK_MARKER = /^(\s*(?:[-*+]|\d+[.)])\s+)\[[ xX]\]\s*/gm

// A Button holds Text alone, which would show the backticks a session puts around code, so a row drops them. The
// lines after the first sit under the answer's own words, past the mark in front of it.
export const answerRowWords = (lines: readonly string[]): string => lines.map(line => line.replace(CODE_MARK, '')).join('\n  ')

// Seen by the owner on 2 December 2026: a proposed ticket's checks were drawn as tick boxes nothing could tick. The
// ticket file keeps its checklist; the plan view shows the checks as plain list lines.
export const checksAsPlainLines = (doneWhen: string): string => doneWhen.replace(TASK_MARKER, '$1')
