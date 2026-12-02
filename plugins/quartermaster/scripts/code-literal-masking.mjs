// A secret in code is mostly a string literal, and the name that says so is not always on the same line as the value or even
// in front of it (`connect("db", "admin", "hunter2")`, `password:` with its value on the next line). So a line that mentions
// anything secret-looking, or logs in somewhere, loses every string literal it holds, and the line after a line that opens
// such a value loses its literals too. Over-masking only costs a few words of a code excerpt; a miss costs a secret.
import { MASKED } from './secret-masking.mjs';

const SECRET_WORD_IN_LINE = /pass|pwd|pw|secret|token|key|credential|cookie|session|signature|auth/i;
const LOGIN_CALL = /(?:connect|login|log_in|authenticate|sign_?in|create_?client)\w*\s*\(/i;
const STRING_LITERAL = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\\n]|\\.)*`/g;
const UNFINISHED_LITERAL = /["'`][^\n]*$/;
const VALUE_OPENING_AT_END = /(?:[:=(\[{`]|=>)\s*$/;
const KEY_BLOCK_START = /-----BEGIN [A-Z ]*-----/;
const KEY_BLOCK_END = /-----END [A-Z ]*-----/;
const INDENTATION = /^\s*/;

const isSensitive = (line) => SECRET_WORD_IN_LINE.test(line) || LOGIN_CALL.test(line);

function withoutLiterals(line) {
  return line.replace(STRING_LITERAL, MASKED).replace(UNFINISHED_LITERAL, MASKED);
}

function afterKeyBlockLine(line) {
  return { whole: KEY_BLOCK_END.test(line) ? null : 'key block', carry: false };
}

function afterTemplateLine(line) {
  return { whole: line.includes('`') ? null : 'template', carry: false };
}

function stateAfterOpeningLine(line) {
  const opensValue = isSensitive(line) && VALUE_OPENING_AT_END.test(line);
  return { whole: opensValue && line.trimEnd().endsWith('`') ? 'template' : null, carry: opensValue };
}

const CONTINUATIONS = { 'key block': afterKeyBlockLine, template: afterTemplateLine };

// What the next line is to be treated as, from the line just read and what it was read under.
function stateAfter(line, state) {
  const continuation = CONTINUATIONS[state.whole];
  if (continuation) return continuation(line);
  return KEY_BLOCK_START.test(line) ? afterKeyBlockLine(line) : stateAfterOpeningLine(line);
}

function maskedUnder(line, state) {
  if (state.whole) return `${INDENTATION.exec(line)[0]}${MASKED}`;
  return state.carry || isSensitive(line) ? withoutLiterals(line) : line;
}

/** The lines of one excerpt with the string literals of every secret-looking line, and of the line after one that opens a value, masked. */
export function withLiteralsMasked(lines) {
  let state = { whole: null, carry: false };
  return lines.map((line) => {
    const masked = maskedUnder(line, state);
    state = stateAfter(line, state);
    return masked;
  });
}
