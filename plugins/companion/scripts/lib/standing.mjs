// Where the companion stands for one project, and the words for it: shared by the presentation tool, which reads it in
// process at a plan's first round, and the command line, which can also start the server and open the page. No Node
// here, so the hooks module can load it.

const BOARD_ID = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const AUTOMATED_HOST_VARIABLES = ["CI", "GITHUB_ACTIONS", "SSH_CONNECTION", "SSH_TTY"];
const ADDRESS_HOST = "127.0.0.1";

export const INSTANCE_NAME = /^[A-Za-z0-9-]+\.json$/;
export const SWITCH_FILE_PARTS = [".claude", "companion", "settings.json"];

export const isBoardId = (id) => typeof id === "string" && BOARD_ID.test(id);

const isSet = (value) => value !== undefined && value !== "";

const isRecordValue = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** @param {unknown} record */
export const isInstanceRecord = (record) =>
  isRecordValue(record) && [Number.isInteger(record.pid), Number.isInteger(record.port), typeof record.instanceId === "string", Array.isArray(record.roots)].every(Boolean);

const switchStates = new Map([[true, "on"], [false, "off"]]);

/** The project's switch as the person set it: "on", "off", or "unset" while the file or the key is missing. */
export const switchStateFrom = (settings) => (isRecordValue(settings) ? switchStates.get(settings.openAtPlanning) : undefined) ?? "unset";

/** Which of several live companions serves the project: a current writable one, then a current read-only viewer, then an older one. */
export const preferredCompanion = (lives) =>
  lives.find((live) => !live.readOnly && !isOlderCompanion(live)) ?? lives.find((live) => !isOlderCompanion(live)) ?? lives[0];

/** A folder as written, with forward slashes and no slash at the end; lower case where the system ignores case. */
export const comparablePath = (path, caseless) => {
  const written = String(path).replace(/\\/g, "/").replace(/(.)\/+$/, "$1");
  return caseless ? written.toLowerCase() : written;
};

/** The project's position among a companion's folders, each read as its main checkout; -1 when it serves other ones. */
export const projectIndexIn = (rootCheckouts, projectCheckout, caseless) =>
  rootCheckouts.map((checkout) => comparablePath(checkout, caseless)).indexOf(comparablePath(projectCheckout, caseless));

export const companionAddress = (port) => `http://${ADDRESS_HOST}:${port}/`;

/** The page a plan lands on: its question while it asks one and its reading after, as the frame routes it, else the overview. */
export const pageAddressOf = (port, projectId, planId) => `${companionAddress(port)}#/${isBoardId(planId) ? `${projectId}/plan/${planId}` : "overview"}`;

/**
 * The pages waiting on the server's change stream, from its GET /api/instance answer, when it is this instance. An
 * older companion does not say, which reads as null: unknown, never as no page open.
 */
export function pagesOpenFrom(answerText, instanceId) {
  try {
    const said = JSON.parse(answerText);
    if (said?.instanceId !== instanceId) return undefined;
    return Number.isInteger(said.pagesOpen) ? said.pagesOpen : null;
  } catch {
    return undefined;
  }
}

/** A companion that does not count its pages is an older one, which this one does not reuse. */
export const isOlderCompanion = (live) => live.pagesOpen === null;

/** A page is up when the server has one waiting on it, and always in the desktop window, which is its own page. */
export const isShowing = (live) => live.kind === "desktop" || live.pagesOpen > 0;

const hasNoDisplay = (variables, needsDisplay) => needsDisplay && !isSet(variables.DISPLAY) && !isSet(variables.WAYLAND_DISPLAY);

/** Why nothing may be started or opened here, or nothing when a page may open. */
export function reasonNotToOpen({ variables, needsDisplay, isRemote = false }) {
  if (isRemote) return "this session does not run on the person's machine";
  if (AUTOMATED_HOST_VARIABLES.some((name) => isSet(variables[name]))) return "this is an automated or remote host";
  if (hasNoDisplay(variables, needsDisplay)) return "this machine has no display";
  return undefined;
}

const firstSet = (values) => values.find(isSet);

/** The system's temporary folder as Node's own tmpdir finds it, from the same variables. */
export function temporaryFolderOf(variables, isWindows) {
  const named = isWindows ? firstSet([variables.TEMP, variables.TMP]) : firstSet([variables.TMPDIR, variables.TMP, variables.TEMP]);
  return comparablePath(named ?? (isWindows ? `${variables.SystemRoot ?? "C:/Windows"}/temp` : "/tmp"), false);
}

// Single quotes keep a path literal in bash and in PowerShell alike, but only while the path holds no quote of its own
// (PowerShell reads the curly ones as quotes too) and no control character: no escape holds in both shells at once.
const UNQUOTABLE = /['\u2018\u2019\u201A\u201B\u0000-\u001F\u007F]/;

export const isQuotable = (path) => !UNQUOTABLE.test(path);

export const quoted = (path) => `'${path}'`;

export const UNQUOTABLE_WORDS = "this folder's name cannot be passed safely in one command line, so no command is named; the person can start the companion through its skill";

/** One line that runs the companion's command over one project, in bash and in PowerShell; nothing when a path cannot be quoted safely. */
export function companionCommand(pluginRoot, checkout, flags = []) {
  const [script, root] = [`${comparablePath(pluginRoot, false)}/scripts/companion.mjs`, comparablePath(checkout, false)];
  return isQuotable(script) && isQuotable(root) ? ["node", quoted(script), "--root", quoted(root), ...flags].join(" ") : undefined;
}

/** The command that starts the companion for a project if none serves it, and opens the plan's page once. */
export const openCommandOf = (pluginRoot, checkout, planId) => companionCommand(pluginRoot, checkout, ["--open", ...(isBoardId(planId) ? ["--plan", planId] : [])]);

const RUN_IT = "Run this once, now, through your normal permission, and tell the person the line it prints:";
const OPT_IN_WORDS = 'The person can say "open the companion at planning" to have it opened whenever planning starts in this project, or "open the companion" to open it now.';

const runWords = (openCommand) => (openCommand === undefined ? `No command is named: ${UNQUOTABLE_WORDS}.` : `${RUN_IT} ${openCommand}`);

const viewerWords = (address) => `a read-only viewer is up at ${address}; it takes no answers`;

const olderWords = (live) => `an older companion is running at ${companionAddress(live.port)}; this one starts the current companion beside it and leaves it alone`;

function liveWords(live, planId, openCommand) {
  const address = pageAddressOf(live.port, live.projectId, planId);
  if (isOlderCompanion(live)) return `Companion: ${olderWords(live)}. ${runWords(openCommand)}`;
  if (live.readOnly) return `Companion: ${viewerWords(address)}. ${runWords(openCommand)} (it starts a writable companion beside the viewer and leaves the viewer alone)`;
  if (isShowing(live)) return `Companion: open for this project at ${address}. Nothing to run or open.`;
  return `Companion: running for this project with no page open. ${runWords(openCommand)}`;
}

function standingWords(live, planId) {
  if (live === undefined) return "Companion: none is running for this project.";
  if (isOlderCompanion(live)) return `Companion: an older companion is running at ${companionAddress(live.port)}.`;
  const address = pageAddressOf(live.port, live.projectId, planId);
  if (live.readOnly) return `Companion: ${viewerWords(address)}.`;
  return isShowing(live) ? `Companion: open for this project at ${address}.` : `Companion: running for this project at ${address}, with no page open.`;
}

const closedWords = (live, reason, openCommand, planId) =>
  live === undefined
    ? `Companion: not running for this project, and not started here: ${reason}. If the person asks for it, ${openCommand === undefined ? UNQUOTABLE_WORDS : `the command is ${openCommand}`}`
    : `Companion: serves this project at ${pageAddressOf(live.port, live.projectId, planId)}; nothing is opened here: ${reason}.`;

/**
 * The line a plan's first round carries about the companion for this project; empty when the project keeps it closed.
 * With no switch set it only says where the companion stands and how to ask for it, and names no command.
 * @param {{ live?: { port: number, projectId: string, kind?: string, readOnly: boolean, pagesOpen: number | null }, switchState: "on" | "off" | "unset", closedBy?: string, openCommand?: string, planId: string }} standing
 */
export function planningWords({ live, switchState, closedBy, openCommand, planId }) {
  if (switchState === "off") return "";
  if (switchState === "unset") return `${standingWords(live, planId)} ${OPT_IN_WORDS}`;
  if (closedBy !== undefined) return closedWords(live, closedBy, openCommand, planId);
  return live === undefined ? `Companion: not running for this project. ${runWords(openCommand)}` : liveWords(live, planId, openCommand);
}
