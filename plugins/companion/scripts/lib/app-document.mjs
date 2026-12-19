// The view as one self-contained document for an MCP host: the styles and every module inlined, put together at read
// time from web/, with no font, no file and no outside origin to fetch. The page's own files stay as they are; this only
// strings them together. Each module runs in its own function scope and hands its exports to the modules that import it.
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { WEB_FOLDER } from "./server.mjs";

export const APP_RESOURCE_URI = "ui://toolshed-companion/workspace.html";
export const APP_MIME_TYPE = "text/html;profile=mcp-app";
const ENTRY = "app.js";
const IMPORT_LINE = /^import \{([^}]*)\} from "(\.{1,2}\/[^"]+)";[ \t]*\r?$/gm;
const EXPORT_WORD = /^export (?=(?:async )?function[ *]|const |let |class )/gm;
const EXPORTED_NAME = /^export (?:async )?(?:function\*? ?|const |let |class )([A-Za-z_$][\w$]*)/gm;
const FONT_FACE = /@font-face\s*\{[^}]*\}\s*/g;

const readWeb = (name) => readFileSync(`${WEB_FOLDER}${name}`, "utf8");

/** `a, b as c` as a destructuring list: `a, b: c`. */
const bindingsOf = (names) => names.split(",").map((name) => name.trim()).filter((name) => name !== "").map((name) => name.replace(/\s+as\s+/, ": ")).join(", ");

const variableOf = (name) => `module_${name.replace(/[^A-Za-z0-9]/g, "_")}`;

function importsOf(name, source) {
  return [...source.matchAll(IMPORT_LINE)].map((match) => ({ bindings: bindingsOf(match[1]), name: posix.join(posix.dirname(name), match[2]) }));
}

function wrapped(name, source) {
  const imports = importsOf(name, source).map((found) => `const { ${found.bindings} } = ${variableOf(found.name)};`);
  const body = source.replace(IMPORT_LINE, "").replace(EXPORT_WORD, "");
  const exported = [...source.matchAll(EXPORTED_NAME)].map((match) => match[1]);
  return `const ${variableOf(name)} = (() => {\n${imports.join("\n")}\n${body}\nreturn { ${exported.join(", ")} };\n})();`;
}

/** Every module the entry reaches, each after the modules it imports. */
function modulesInOrder(name, order = [], visiting = new Set()) {
  if (order.some((module) => module.name === name)) return order;
  if (visiting.has(name)) throw new Error(`${name} imports itself through another module.`);
  visiting.add(name);
  const source = readWeb(name);
  for (const found of importsOf(name, source)) modulesInOrder(found.name, order, visiting);
  order.push({ name, source });
  return order;
}

// Text inside an inlined script or style must not close its element early.
const safeInScript = (text) => text.replace(/<\/(script)/gi, "<\\/$1");
const safeInStyle = (text) => text.replace(/<\/(style)/gi, "<\\/$1");

/** The modules as one script, entry last. */
export const appScript = () => modulesInOrder(ENTRY).map((module) => wrapped(module.name, module.source)).join("\n\n");

/** The styles with no font to fetch: the host's Georgia and system sans stand in. */
export const appStyles = () => readWeb("styles.css").replace(FONT_FACE, "");

/** The whole document an MCP host draws; a read-only server says so in it, so the view offers no Send. */
export function appDocument({ readOnly = false } = {}) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="companion-host" content="mcp-app">
<meta name="companion-read-only" content="${readOnly ? "yes" : "no"}">
<title>Workspace</title>
<style>
${safeInStyle(appStyles())}
</style>
</head>
<body>
<div id="app"></div>
<script type="module">
${safeInScript(appScript())}
</script>
</body>
</html>
`;
}
