// Reads the flat frontmatter the board's files carry: scalars, inline arrays, or a list as `- value` lines under a key.
// The same rules Sidequest writes by, kept here because plugins share files, never code.

/** @typedef {string | string[]} FrontmatterValue */
/** @typedef {{ fields: Record<string, FrontmatterValue>, body: string, isDamaged?: true }} FrontmatterDocument */

const FENCE = "---";
const BYTE_ORDER_MARK = "\uFEFF";
const FIELD_LINE = /^([A-Za-z][\w-]*):\s?(.*)$/;
const LIST_ITEM_LINE = /^[ \t]*-[ \t]+(.*)$/;
const ARRAY_ITEM = /"(?:[^"\\]|\\.)*"|[^,\s][^,]*/g;

const isWrappedIn = (raw, quote) => raw.length > 1 && raw.startsWith(quote) && raw.endsWith(quote);

function parseQuoted(raw) {
  try {
    const value = JSON.parse(raw);
    return typeof value === "string" ? value : raw;
  } catch {
    return raw.slice(1, -1);
  }
}

function parseScalar(raw) {
  if (isWrappedIn(raw, '"')) return parseQuoted(raw);
  if (isWrappedIn(raw, "'")) return raw.slice(1, -1).replace(/''/g, "'");
  return raw;
}

const parseInlineArray = (inner) => [...inner.matchAll(ARRAY_ITEM)].map((match) => parseScalar(match[0].trim()));

function listBelow(followingLines) {
  const items = [];
  for (const line of followingLines) {
    const item = LIST_ITEM_LINE.exec(line)?.[1];
    if (item === undefined) break;
    items.push(parseScalar(item.trim()));
  }
  return items.length > 0 ? items : undefined;
}

const isInlineArray = (raw) => raw.startsWith("[") && raw.endsWith("]");

function parseValue(raw, followingLines) {
  if (raw === "") return listBelow(followingLines) ?? "";
  return isInlineArray(raw) ? parseInlineArray(raw.slice(1, -1)) : parseScalar(raw);
}

// The last of a duplicated key wins, as the board reads it.
function parseFieldLines(lines) {
  const fields = {};
  lines.forEach((line, index) => {
    const [, key, raw = ""] = FIELD_LINE.exec(line) ?? [];
    if (key !== undefined) fields[key] = parseValue(raw.trim(), lines.slice(index + 1));
  });
  return fields;
}

/** @param {string} text @returns {FrontmatterDocument} */
export function parseFrontmatter(text) {
  const content = text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text;
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== FENCE) return { fields: {}, body: content };
  const end = lines.indexOf(FENCE, 1);
  if (end === -1) return { fields: {}, body: content, isDamaged: true };
  return { fields: parseFieldLines(lines.slice(1, end)), body: lines.slice(end + 1).join("\n") };
}
