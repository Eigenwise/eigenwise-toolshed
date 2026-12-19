// What the desktop shell decides, apart from the shell itself so it can be checked without it: which port to take,
// what a tray click does to the window, what closing the window does, what Quit stops, what the tray menu holds and
// how a second start's folders join the first's. The shell only carries these decisions out.
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { sameRoots } from "./desktop-instance.mjs";

/**
 * The shell's own arguments. Electron and Chromium may add switches of their own, so anything unknown is passed over.
 * @param {string[]} args
 * @returns {{ roots: string[], port?: number, readOnly: boolean, report: boolean, profile?: string }}
 */
export function desktopArgumentsFrom(args) {
  const options = { root: { type: "string", multiple: true }, port: { type: "string" }, "read-only": { type: "boolean" }, report: { type: "boolean" }, profile: { type: "string" } };
  const { values } = parseArgs({ args, options, strict: false, allowPositionals: true });
  const port = /^\d+$/.test(String(values.port)) ? Number(values.port) : undefined;
  const profile = typeof values.profile === "string" ? resolve(values.profile) : undefined;
  return { roots: [values.root ?? []].flat().map((root) => resolve(String(root))), port, readOnly: values["read-only"] === true, report: values.report === true, profile };
}

/**
 * The port to take. The page's storage (the chosen project, a half-written answer) belongs to its address, so after
 * the first run the shell keeps the port it had, and says so when that port is taken instead of moving to another.
 * @param {{ given?: number, remembered?: number, defaultPort: number }} known
 * @returns {{ port: number, movesOn: boolean }}
 */
export function portPlan({ given, remembered, defaultPort }) {
  const fixed = given ?? remembered;
  return fixed === undefined ? { port: defaultPort, movesOn: true } : { port: fixed, movesOn: false };
}

/** What the shell keeps between runs in its own data folder: the port and the page's last route. */
export function settingsFrom(text) {
  try {
    const value = JSON.parse(text);
    const port = Number.isInteger(value?.port) ? value.port : undefined;
    return { port, route: typeof value?.route === "string" && value.route.startsWith("#") ? value.route : undefined };
  } catch {
    return { port: undefined, route: undefined };
  }
}

/** The page address to open, with the route the person last had when there is one. */
export const addressToOpen = (address, route) => (route === undefined ? address : `${address}${route}`);

/** The route part of an address of this companion, or nothing for any other address. */
export function routeOf(url, address) {
  const hash = String(url).startsWith(address) ? String(url).slice(address.length) : "";
  return hash.startsWith("#") ? hash : undefined;
}

/** Whether a page address belongs to this companion, so the window never navigates anywhere else. */
export const isOwnAddress = (url, address) => String(url).startsWith(address);

/** @param {number} port @param {{ kind: string, pid: number } | undefined} holder */
export function portTakenMessage(port, holder) {
  const by = holder === undefined
    ? "by another program"
    : `by a companion started ${holder.kind === "desktop" ? "as a desktop window" : "from a terminal"} (process ${holder.pid})`;
  return [
    `Port ${port} is in use ${by}.`,
    "The desktop window keeps its port, because the chosen project and any half-written answer are stored for that address.",
    `Stop what holds port ${port}, or start the desktop window with --port <number> to use another port and start with empty storage there.`,
  ].join(" ");
}

/**
 * The window as a tray click finds it.
 * @param {{ exists: boolean, visible?: boolean, minimised?: boolean, focused?: boolean }} window
 * @returns {"none" | "hidden" | "minimised" | "behind" | "front"}
 */
export function windowStateOf(window) {
  if (!window.exists) return "none";
  if (!window.visible) return "hidden";
  if (window.minimised) return "minimised";
  return window.focused ? "front" : "behind";
}

const BRING_FORWARD = { none: "create", hidden: "show", minimised: "restore", behind: "focus", front: "focus" };

/**
 * What a click on the tray icon does. The Mac menu bar icon opens its menu, as menu bar icons do there.
 * @returns {"open-menu" | "create" | "show" | "restore" | "focus"}
 */
export function trayClickAction(platform, windowState) {
  return platform === "darwin" ? "open-menu" : BRING_FORWARD[windowState];
}

/** What brings the window forward on a second start, from the menu's Open or from the dock, on every system. */
export const bringForwardAction = (windowState) => BRING_FORWARD[windowState];

/**
 * What closing the window does. With a tray the window hides and the icon stays; without one nothing would be left
 * to reopen it, so closing quits and no invisible process stays behind.
 * @returns {"hide" | "quit" | "close"}
 */
export function closeAction({ hasTray, quitting }) {
  if (quitting) return "close";
  return hasTray ? "hide" : "quit";
}

/**
 * What Quit stops, in order: only what this shell started. The instance file goes with the server, and only its own.
 * @param {{ tray: boolean, server: boolean, window: boolean }} started
 * @returns {("tray" | "server" | "window")[]}
 */
export function quitList(started) {
  return /** @type {const} */ (["tray", "server", "window"]).filter((thing) => started[thing] === true);
}

/** The tray menu: Open, the address as plain text, and Quit. */
export function trayMenuEntries(address) {
  return [
    { label: "Open", action: "open" },
    { label: address, enabled: false },
    { type: "separator" },
    { label: "Quit", action: "quit" },
  ];
}

/** The window's menu bar: none on Windows and Linux; on a Mac the app and edit menus, so Quit, copy and paste keep their keys. */
export const applicationMenuRoles = (platform) => (platform === "darwin" ? ["appMenu", "editMenu"] : []);

/** The tray image for this system: a template image for the Mac menu bar, which the system tints. */
export const trayIconName = (platform) => (platform === "darwin" ? "trayTemplate.png" : "tray.png");

/**
 * Whether the tray can be relied on. On Linux an icon is only shown when the desktop has a status notifier host, which
 * the session bus says; when that cannot be read the shell takes it as no tray, so closing the window quits.
 * @param {{ platform: string, made: boolean, statusNotifier?: "present" | "absent" | "unknown" }} found
 * @returns {{ usable: boolean, reason?: string }}
 */
export function trayAvailability({ platform, made, statusNotifier = "unknown" }) {
  if (!made) return { usable: false, reason: "the system refused to make a tray icon" };
  if (platform !== "linux" || statusNotifier === "present") return { usable: true };
  const reason = statusNotifier === "absent" ? "this desktop has no tray (no status notifier host on the session bus)" : "this desktop's tray could not be confirmed";
  return { usable: false, reason };
}

/** The fixed question the shell asks the session bus on Linux: is a status notifier host there. */
export const STATUS_NOTIFIER_QUESTION = {
  command: "gdbus",
  args: ["call", "--session", "--dest", "org.freedesktop.DBus", "--object-path", "/org/freedesktop/DBus", "--method", "org.freedesktop.DBus.NameHasOwner", "org.kde.StatusNotifierWatcher"],
};

/** @returns {"present" | "absent" | "unknown"} */
export function statusNotifierFrom(output, failed) {
  if (failed) return "unknown";
  if (/\(true,?\)/.test(output)) return "present";
  return /\(false,?\)/.test(output) ? "absent" : "unknown";
}

/** What the window says once when no tray could be made. */
export const noTrayNotice = (reason) =>
  `No tray icon here: ${reason}. Closing this window quits the workspace, so nothing keeps running unseen. Start it again with the same command.`;

/** A second start's folders joined to the first's, the first's first, so every project keeps its id. */
export function joinedRoots(current, handed, platform = process.platform) {
  const added = handed.filter((root) => !current.some((own) => sameRoots([own], [root], platform)));
  return { roots: [...current, ...added], changed: added.length > 0 };
}

/** Where the check writes its commands for a shell started with --report, inside that run's own profile folder. */
export const CHECK_COMMANDS_FILE = "check-commands.txt";
