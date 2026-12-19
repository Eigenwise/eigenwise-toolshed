// The desktop shell: one window on the companion's own page, a tray icon (the menu bar on a Mac) that stays, and
// nothing else. Every decision is made in ../scripts/lib/desktop-behaviour.mjs, where it is tested without Electron;
// this file only carries the decisions out. It starts the same server the browser route uses, in this process.
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BrowserWindow, Menu, Tray, app, dialog, nativeImage, session } from "electron";
import { DEFAULT_PORT, startCompanion } from "../scripts/companion.mjs";
import * as behaviour from "../scripts/lib/desktop-behaviour.mjs";
import { defaultInstanceFolder, findInstanceOnPort } from "../scripts/lib/desktop-instance.mjs";

const ICONS = fileURLToPath(new URL("./icons/", import.meta.url));
const TITLE = "Workspace";
const STATUS_NOTIFIER_MILLISECONDS = 2000;
const CHECK_COMMANDS_MILLISECONDS = 150;
const options = behaviour.desktopArgumentsFrom(process.argv.slice(1));

const shell = {
  roots: options.roots,
  settings: { port: undefined, route: undefined },
  running: undefined,
  window: undefined,
  tray: undefined,
  trayNote: undefined,
  toldNoTray: false,
  quitting: false,
  stopped: false,
};

/** With --report the shell writes what it did as one JSON line each, for desktop-check to read. */
function report(event) {
  if (options.report) process.stdout.write(`${JSON.stringify({ ...event, at: new Date().toISOString() })}\n`);
}

// The settings file lives in the shell's own data folder, beside the page storage Electron keeps there.
const settingsFile = () => join(app.getPath("userData"), "desktop.json");

function readSettings() {
  try {
    return behaviour.settingsFrom(readFileSync(settingsFile(), "utf8"));
  } catch {
    return behaviour.settingsFrom("");
  }
}

function saveSettings() {
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(settingsFile(), `${JSON.stringify(shell.settings, null, 2)}\n`);
}

function rememberRoute(url) {
  const route = shell.running ? behaviour.routeOf(url, shell.running.address) : undefined;
  if (route !== undefined) shell.settings.route = route;
}

async function startServer(roots, plan) {
  try {
    return await startCompanion({ roots, port: plan.port, portMovesOn: plan.movesOn, readOnly: options.readOnly, instanceFolder: defaultInstanceFolder(), kind: "desktop" });
  } catch (error) {
    if (error?.code !== "EADDRINUSE") throw error;
    const message = behaviour.portTakenMessage(plan.port, await findInstanceOnPort(defaultInstanceFolder(), plan.port));
    console.error(message);
    report({ event: "port-taken", port: plan.port });
    if (!options.report) await dialog.showMessageBox({ type: "warning", title: TITLE, message });
    return undefined;
  }
}

function currentWindowState() {
  const window = shell.window;
  if (window === undefined || window.isDestroyed()) return behaviour.windowStateOf({ exists: false });
  return behaviour.windowStateOf({ exists: true, visible: window.isVisible(), minimised: window.isMinimized(), focused: window.isFocused() });
}

function toFront(window) {
  if (process.platform === "darwin") app.focus({ steal: true });
  window.show();
  window.focus();
}

const WINDOW_ACTIONS = {
  create: () => {
    shell.window = createWindow();
  },
  show: toFront,
  focus: toFront,
  restore: (window) => {
    window.restore();
    toFront(window);
  },
  "open-menu": () => shell.tray?.popUpContextMenu(),
};

function carryOut(action) {
  WINDOW_ACTIONS[action](shell.window);
}

const bringForward = () => carryOut(behaviour.bringForwardAction(currentWindowState()));

function tellNoTrayOnce(window) {
  if (shell.trayNote === undefined || shell.toldNoTray) return;
  shell.toldNoTray = true;
  report({ event: "no-tray", reason: shell.trayNote });
  dialog.showMessageBox(window, { type: "info", title: TITLE, message: behaviour.noTrayNotice(shell.trayNote) });
}

function onWindowClose(window, event) {
  rememberRoute(window.webContents.getURL());
  saveSettings();
  const action = behaviour.closeAction({ hasTray: shell.tray !== undefined, quitting: shell.quitting });
  report({ event: "window-closed", action });
  if (action !== "hide") return;
  event.preventDefault();
  window.hide();
}

function createWindow() {
  const address = shell.running.address;
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 360,
    minHeight: 480,
    show: false,
    title: TITLE,
    autoHideMenuBar: true,
    icon: join(ICONS, "icon.png"),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false },
  });
  if (process.platform !== "darwin") window.removeMenu();
  // The window shows this companion's page and nothing else: no other address, no new windows.
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  const keepToOwnAddress = (event, url) => {
    if (!behaviour.isOwnAddress(url, address)) event.preventDefault();
  };
  window.webContents.on("will-navigate", keepToOwnAddress);
  // A redirect raises no will-navigate, so it is held to the same address here.
  window.webContents.on("will-redirect", keepToOwnAddress);
  window.webContents.on("did-navigate-in-page", (_event, url) => rememberRoute(url));
  window.on("close", (event) => onWindowClose(window, event));
  window.on("closed", () => {
    if (shell.window === window) shell.window = undefined;
  });
  window.on("show", () => report({ event: "window-shown" }));
  window.on("hide", () => report({ event: "window-hidden" }));
  window.once("ready-to-show", () => {
    window.show();
    tellNoTrayOnce(window);
  });
  window.loadURL(behaviour.addressToOpen(address, shell.settings.route));
  return window;
}

function trayMenu() {
  const actions = { open: bringForward, quit: () => app.quit() };
  const entries = behaviour.trayMenuEntries(shell.running.address).map(({ action, ...entry }) => (action ? { ...entry, click: actions[action] } : entry));
  return Menu.buildFromTemplate(entries);
}

function makeTray() {
  try {
    const image = nativeImage.createFromPath(join(ICONS, behaviour.trayIconName(process.platform)));
    if (process.platform === "darwin") image.setTemplateImage(true);
    const tray = new Tray(image);
    tray.setToolTip(TITLE);
    tray.setContextMenu(trayMenu());
    // On a Mac the menu bar icon opens its menu by itself; elsewhere a left click brings the window forward.
    if (process.platform !== "darwin") tray.on("click", () => carryOut(behaviour.trayClickAction(process.platform, currentWindowState())));
    return tray;
  } catch {
    return undefined;
  }
}

function askStatusNotifier() {
  const { command, args } = behaviour.STATUS_NOTIFIER_QUESTION;
  return new Promise((resolveAnswer) => {
    execFile(command, args, { timeout: STATUS_NOTIFIER_MILLISECONDS }, (error, output) => resolveAnswer(behaviour.statusNotifierFrom(String(output ?? ""), error != null)));
  });
}

async function createTray() {
  const made = makeTray();
  const statusNotifier = process.platform === "linux" ? await askStatusNotifier() : undefined;
  const availability = behaviour.trayAvailability({ platform: process.platform, made: made !== undefined, statusNotifier });
  if (availability.usable) return made;
  made?.destroy();
  shell.trayNote = availability.reason;
  return undefined;
}

function startsAtLogin() {
  try {
    return app.getLoginItemSettings().openAtLogin === true;
  } catch {
    return false;
  }
}

function stateOfShell() {
  return {
    pid: process.pid,
    lock: app.hasSingleInstanceLock(),
    windows: BrowserWindow.getAllWindows().length,
    visible: shell.window?.isVisible() ?? false,
    tray: shell.tray !== undefined,
    trayNote: shell.trayNote,
    port: shell.running?.port,
    instanceId: shell.running?.instanceId,
    startsAtLogin: startsAtLogin(),
    platform: process.platform,
  };
}

async function restartServer(roots) {
  const port = shell.running.port;
  await shell.running.close();
  shell.running = await startServer(roots, { port, movesOn: false });
  if (shell.running === undefined) return app.quit();
  shell.roots = roots;
  if (shell.window && !shell.window.isDestroyed()) shell.window.reload();
}

/** A second start handed over its folders and exited: join them in, then bring the one window forward. */
async function onSecondStart(handed) {
  const given = Array.isArray(handed?.roots) ? handed.roots.filter((root) => typeof root === "string") : [];
  const joined = behaviour.joinedRoots(shell.roots, given);
  if (joined.changed) await restartServer(joined.roots);
  bringForward();
  report({ event: "second-start", rootsChanged: joined.changed, ...stateOfShell() });
}

const STOPPERS = {
  tray: async () => {
    shell.tray.destroy();
    shell.tray = undefined;
  },
  // Closing the server stops the board watcher and removes this companion's own instance file, nothing else.
  server: async () => {
    await shell.running.close();
    shell.running = undefined;
  },
  window: async () => {
    if (!shell.window.isDestroyed()) shell.window.destroy();
  },
};

async function stopOwnThings() {
  saveSettings();
  const started = { tray: shell.tray !== undefined, server: shell.running !== undefined, window: shell.window !== undefined };
  for (const thing of behaviour.quitList(started)) await STOPPERS[thing]();
}

function onBeforeQuit(event) {
  shell.quitting = true;
  if (shell.stopped) return;
  event.preventDefault();
  stopOwnThings()
    .catch((error) => console.error(error))
    .finally(() => {
      shell.stopped = true;
      report({ event: "quit" });
      app.quit();
    });
}

function probe(script) {
  if (shell.window === undefined) return report({ event: "probe", seen: undefined });
  shell.window.webContents
    .executeJavaScript(script)
    .then((seen) => report({ event: "probe", seen }))
    .catch((error) => report({ event: "probe", error: String(error) }));
}

// The checker's commands, one a line, in a file in the profile folder it gave this run.
function commandLines(file) {
  try {
    return readFileSync(file, "utf8").split("\n").filter((line) => line.trim() !== "");
  } catch {
    return [];
  }
}

// Commands come through that file and not standard input: a windowed program on Windows is handed none it can read.
// Lines already there belong to an earlier run in the same profile and are left alone.
function listenToChecker() {
  const commands = {
    state: () => report({ event: "state", ...stateOfShell() }),
    "close-window": () => shell.window?.close(),
    "tray-click": () => carryOut(behaviour.trayClickAction(process.platform, currentWindowState())),
    "tray-open": bringForward,
    "probe-write": () => probe('localStorage.setItem("desktop-check", "kept"); location.hash = "#/p2"; location.hash'),
    "probe-read": () => probe('JSON.stringify({ kept: localStorage.getItem("desktop-check"), route: location.hash })'),
    quit: () => app.quit(),
  };
  const file = join(app.getPath("userData"), behaviour.CHECK_COMMANDS_FILE);
  let taken = commandLines(file).length;
  setInterval(() => {
    const lines = commandLines(file);
    for (const line of lines.slice(taken)) if (Object.hasOwn(commands, line.trim())) commands[line.trim()]();
    taken = lines.length;
  }, CHECK_COMMANDS_MILLISECONDS);
}

// The page needs no camera, microphone, location or notifications; with no handler Electron would grant them all.
function refusePermissions() {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}

async function start() {
  await app.whenReady();
  refusePermissions();
  const roles = behaviour.applicationMenuRoles(process.platform);
  Menu.setApplicationMenu(roles.length === 0 ? null : Menu.buildFromTemplate(roles.map((role) => ({ role }))));
  app.dock?.setIcon(join(ICONS, "icon.png"));
  shell.settings = readSettings();
  const plan = behaviour.portPlan({ given: options.port, remembered: shell.settings.port, defaultPort: DEFAULT_PORT });
  shell.running = await startServer(shell.roots, plan);
  if (shell.running === undefined) return app.exit(1);
  shell.settings.port = shell.running.port;
  saveSettings();
  shell.tray = await createTray();
  shell.window = createWindow();
  app.on("second-instance", (_event, _argv, _folder, handed) => onSecondStart(handed).catch((error) => console.error(error)));
  app.on("activate", bringForward);
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", onBeforeQuit);
  if (options.report) listenToChecker();
  console.log(`Workspace window open on ${shell.running.address}`);
  report({ event: "ready", address: shell.running.address, ...stateOfShell() });
}

if (options.profile !== undefined) app.setPath("userData", options.profile);
process.on("SIGINT", () => app.quit());
process.on("SIGTERM", () => app.quit());

// One shell per person: a second start hands its folders to the first and exits.
if (app.requestSingleInstanceLock({ roots: shell.roots })) {
  if (process.platform === "win32") app.setAppUserModelId("toolshed.companion.desktop");
  start().catch((error) => {
    console.error(error);
    app.exit(1);
  });
} else {
  report({ event: "handed-over" });
  app.quit();
}
