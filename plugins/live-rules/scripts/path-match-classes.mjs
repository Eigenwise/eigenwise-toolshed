// A bracket expression as gitignore reads it (git's wildmatch, which the `ignore` package follows): the first member
// is taken whatever it is, so `[]]` holds `]`; a backslash makes the next character a member; `a-c` is a range, and a
// backwards one keeps only its first member; `[:alpha:]` and the other POSIX names are classes; and a bracket that
// never closes, or names an unknown class, makes the whole pattern match nothing (null here).
// No Node built-ins: the plugin's hooks module imports this file.

const POSIX_CLASSES = {
  alnum: [["0", "9"], ["A", "Z"], ["a", "z"]],
  alpha: [["A", "Z"], ["a", "z"]],
  blank: [[" ", " "], ["\t", "\t"]],
  cntrl: [["\x00", "\x1f"], ["\x7f", "\x7f"]],
  digit: [["0", "9"]],
  graph: [["!", "."], ["0", "~"]],
  lower: [["a", "z"]],
  print: [[" ", "."], ["0", "~"]],
  punct: [["!", "."], [":", "@"], ["[", "`"], ["{", "~"]],
  space: [[" ", " "], ["\t", "\t"], ["\n", "\n"], ["\r", "\r"]],
  upper: [["A", "Z"]],
  xdigit: [["0", "9"], ["A", "F"], ["a", "f"]],
};

function isNegationMark(character) {
  return character === "!" || character === "^";
}

export function characterClassAt(text, start) {
  const isNegated = isNegationMark(text[start + 1]);
  const scan = { text, index: isNegated ? start + 2 : start + 1, ranges: [], previous: "" };
  for (;;) {
    if (!readMember(scan)) return null;
    scan.index++;
    if (scan.text[scan.index] === "]") return { token: { kind: "class", isNegated, ranges: scan.ranges }, end: scan.index + 1 };
  }
}

function readMember(scan) {
  const character = scan.text[scan.index];
  if (character === undefined) return false;
  if (character === "\\") return addMember(scan, scan.text[++scan.index]);
  if (opensRange(scan, character)) return addRange(scan);
  return opensNamedClass(scan, character) ? readNamedClass(scan) : addMember(scan, character);
}

function opensNamedClass(scan, character) {
  return character === "[" && scan.text[scan.index + 1] === ":";
}

function addMember(scan, character) {
  if (character === undefined) return false;
  scan.ranges.push([character, character]);
  scan.previous = character;
  return true;
}

function opensRange(scan, character) {
  const next = scan.text[scan.index + 1];
  return character === "-" && scan.previous !== "" && next !== undefined && next !== "]";
}

function addRange(scan) {
  scan.index++;
  const upTo = scan.text[scan.index] === "\\" ? scan.text[++scan.index] : scan.text[scan.index];
  if (upTo === undefined) return false;
  if (scan.previous <= upTo) scan.ranges.push([scan.previous, upTo]);
  scan.previous = "";
  return true;
}

// `[:` with no `:]` before the next `]` is a plain `[` member, and scanning goes on right after it.
function readNamedClass(scan) {
  const nameStart = scan.index + 2;
  const end = scan.text.indexOf("]", nameStart);
  if (end === -1) return false;
  if (end === nameStart || scan.text[end - 1] !== ":") return addMember(scan, "[");
  const ranges = POSIX_CLASSES[scan.text.slice(nameStart, end - 1)];
  if (ranges === undefined) return false;
  scan.ranges.push(...ranges);
  scan.previous = "";
  scan.index = end;
  return true;
}
