const CONTROL_CHARACTERS = /[\p{Cc}\u2028\u2029]/gu;
const NAME_CHARACTERS = /^[A-Za-z0-9][A-Za-z0-9._@-]*$/;

/** A single line of text from a file somebody else wrote: control characters (escape sequences, newlines) become spaces and runs of whitespace collapse. Anything that is not a string is empty. */
export function plainLine(value) {
  return typeof value === 'string' ? value.replace(CONTROL_CHARACTERS, ' ').replace(/\s+/g, ' ').trim() : '';
}

/** Whether a name is safe to paste into a command line: letters, digits, dot, underscore, hyphen and at-sign only, starting with a letter or digit. */
export const isCommandSafeName = (name) => typeof name === 'string' && NAME_CHARACTERS.test(name);
