import assert from "node:assert/strict";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import {
  addressToOpen,
  applicationMenuRoles,
  bringForwardAction,
  closeAction,
  desktopArgumentsFrom,
  isOwnAddress,
  joinedRoots,
  noTrayNotice,
  portPlan,
  portTakenMessage,
  quitList,
  routeOf,
  settingsFrom,
  statusNotifierFrom,
  trayAvailability,
  trayClickAction,
  trayIconName,
  trayMenuEntries,
  windowStateOf,
} from "./desktop-behaviour.mjs";

const ADDRESS = "http://127.0.0.1:4747/";

describe("a click on the tray icon", () => {
  const states = [
    [{ exists: false }, "none", "create"],
    [{ exists: true, visible: false }, "hidden", "show"],
    [{ exists: true, visible: true, minimised: true }, "minimised", "restore"],
    [{ exists: true, visible: true, minimised: false, focused: false }, "behind", "focus"],
    [{ exists: true, visible: true, minimised: false, focused: true }, "front", "focus"],
  ];

  it("on Windows and Linux brings back a window that is closed, hidden, minimised or behind", () => {
    for (const [window, state, action] of states) {
      assert.equal(windowStateOf(window), state);
      for (const platform of ["win32", "linux"]) assert.equal(trayClickAction(platform, state), action, `${platform} ${state}`);
    }
  });

  it("on a Mac opens the menu bar icon's menu, whose Open brings the window forward the same way", () => {
    for (const [, state, action] of states) {
      assert.equal(trayClickAction("darwin", state), "open-menu");
      assert.equal(bringForwardAction(state), action);
    }
  });

  it("uses a template image only for the Mac menu bar", () => {
    assert.equal(trayIconName("darwin"), "trayTemplate.png");
    assert.equal(trayIconName("win32"), "tray.png");
    assert.equal(trayIconName("linux"), "tray.png");
  });
});

describe("closing the window", () => {
  it("hides it while a tray icon is there to bring it back", () => {
    assert.equal(closeAction({ hasTray: true, quitting: false }), "hide");
  });

  it("quits when there is no tray, so nothing keeps running unseen", () => {
    assert.equal(closeAction({ hasTray: false, quitting: false }), "quit");
  });

  it("closes for real while quitting, with or without a tray", () => {
    assert.equal(closeAction({ hasTray: true, quitting: true }), "close");
    assert.equal(closeAction({ hasTray: false, quitting: true }), "close");
  });
});

describe("whether a tray can be relied on", () => {
  it("is yes on Windows and macOS once the icon is made", () => {
    assert.deepEqual(trayAvailability({ platform: "win32", made: true }), { usable: true });
    assert.deepEqual(trayAvailability({ platform: "darwin", made: true }), { usable: true });
  });

  it("on Linux needs a status notifier host on the session bus, and takes not knowing as no", () => {
    assert.deepEqual(trayAvailability({ platform: "linux", made: true, statusNotifier: "present" }), { usable: true });
    assert.equal(trayAvailability({ platform: "linux", made: true, statusNotifier: "absent" }).usable, false);
    assert.equal(trayAvailability({ platform: "linux", made: true, statusNotifier: "unknown" }).usable, false);
    assert.match(trayAvailability({ platform: "linux", made: true, statusNotifier: "absent" }).reason, /no tray/);
  });

  it("is no with a reason when the icon could not be made", () => {
    const found = trayAvailability({ platform: "win32", made: false });
    assert.equal(found.usable, false);
    assert.match(noTrayNotice(found.reason), /Closing this window quits/);
  });

  it("reads the session bus answer", () => {
    assert.equal(statusNotifierFrom("(true,)\n", false), "present");
    assert.equal(statusNotifierFrom("(false,)\n", false), "absent");
    assert.equal(statusNotifierFrom("", true), "unknown");
    assert.equal(statusNotifierFrom("something else", false), "unknown");
  });
});

describe("what Quit stops", () => {
  it("is only what this shell started, the tray first and the window last", () => {
    assert.deepEqual(quitList({ tray: true, server: true, window: true }), ["tray", "server", "window"]);
    assert.deepEqual(quitList({ tray: false, server: true, window: false }), ["server"]);
    assert.deepEqual(quitList({ tray: false, server: false, window: false }), []);
  });

  it("never names anything it was not given", () => {
    const stopped = quitList({ tray: true, server: true, window: true, browser: true, otherCompanion: true });
    assert.deepEqual(stopped, ["tray", "server", "window"]);
  });
});

describe("the tray menu and the window's menu", () => {
  it("holds Open, the address as text that does nothing, and Quit", () => {
    const entries = trayMenuEntries(ADDRESS);
    assert.deepEqual(entries.filter((entry) => entry.action).map((entry) => entry.action), ["open", "quit"]);
    assert.deepEqual(entries.find((entry) => entry.label === ADDRESS), { label: ADDRESS, enabled: false });
  });

  it("has no menu bar on Windows and Linux, and only the app and edit menus on a Mac", () => {
    assert.deepEqual(applicationMenuRoles("win32"), []);
    assert.deepEqual(applicationMenuRoles("linux"), []);
    assert.deepEqual(applicationMenuRoles("darwin"), ["appMenu", "editMenu"]);
  });
});

describe("the port", () => {
  it("is the default, free to move on, only on the very first run", () => {
    assert.deepEqual(portPlan({ defaultPort: 4747 }), { port: 4747, movesOn: true });
  });

  it("stays the one from the last run, so the page's storage stays its own", () => {
    assert.deepEqual(portPlan({ remembered: 4748, defaultPort: 4747 }), { port: 4748, movesOn: false });
  });

  it("is the one given when one is given", () => {
    assert.deepEqual(portPlan({ given: 5000, remembered: 4748, defaultPort: 4747 }), { port: 5000, movesOn: false });
  });

  it("when taken, says by what and what to do, without moving", () => {
    assert.match(portTakenMessage(4748, undefined), /Port 4748 is in use by another program\./);
    assert.match(portTakenMessage(4748, { kind: "terminal", pid: 12 }), /from a terminal \(process 12\)/);
    assert.match(portTakenMessage(4748, { kind: "terminal", pid: 12 }), /--port <number>/);
  });
});

describe("what the shell keeps between runs", () => {
  it("reads the port and the page's last route, and nothing from a file that is not right", () => {
    assert.deepEqual(settingsFrom('{"port":4748,"route":"#/p2"}'), { port: 4748, route: "#/p2" });
    assert.deepEqual(settingsFrom('{"port":"4748","route":"http://elsewhere/"}'), { port: undefined, route: undefined });
    assert.deepEqual(settingsFrom("not json"), { port: undefined, route: undefined });
  });

  it("opens the page on the last route, and takes a route only from its own address", () => {
    assert.equal(addressToOpen(ADDRESS, "#/p2/plan/OR-S1"), `${ADDRESS}#/p2/plan/OR-S1`);
    assert.equal(addressToOpen(ADDRESS, undefined), ADDRESS);
    assert.equal(routeOf(`${ADDRESS}#/p2`, ADDRESS), "#/p2");
    assert.equal(routeOf("http://127.0.0.1:9999/#/p2", ADDRESS), undefined);
    assert.equal(isOwnAddress(`${ADDRESS}assets/app.js`, ADDRESS), true);
    assert.equal(isOwnAddress("https://example.invalid/", ADDRESS), false);
  });
});

describe("the shell's arguments", () => {
  it("takes the folders, the port and its own switches, and passes over what Electron adds", () => {
    const parsed = desktopArgumentsFrom(["/app/folder", "--root", "one", "--root", "two", "--port", "4800", "--report", "--enable-logging", "--profile", "p"]);
    assert.deepEqual(parsed, { roots: [resolve("one"), resolve("two")], port: 4800, readOnly: false, report: true, profile: resolve("p") });
    assert.equal(desktopArgumentsFrom(["--root", "one"]).port, undefined);
  });
});

describe("a second start's folders", () => {
  it("join the first's at the end, so every project keeps its id", () => {
    assert.deepEqual(joinedRoots(["/a", "/b"], ["/b", "/c"], "linux"), { roots: ["/a", "/b", "/c"], changed: true });
  });

  it("change nothing when they are the same folders", () => {
    assert.deepEqual(joinedRoots(["/a", "/b"], ["/b", "/a"], "linux"), { roots: ["/a", "/b"], changed: false });
    assert.equal(joinedRoots(["C:\\Work\\A"], ["c:\\work\\a"], "win32").changed, false);
  });
});
