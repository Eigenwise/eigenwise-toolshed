import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { itemLine, reopenCommandFor, systemLine } from "./desktop-check.mjs";
import { DESKTOP_FOLDER, INSTALL_COMMANDS, electronProgramIn, launch, shellArguments } from "./desktop.mjs";
import { ORCHARD } from "./fixtures/fixture-boards.mjs";

const temporary = mkdtempSync(join(tmpdir(), "companion-desktop-"));
after(() => rmSync(temporary, { recursive: true, force: true }));

function desktopFolderWith(files) {
  const folder = mkdtempSync(join(temporary, "desktop-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(folder, name, ".."), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
  return folder;
}

describe("the launcher without the desktop dependency", () => {
  it("prints the install command for that folder and the browser route, and starts nothing", () => {
    const folder = desktopFolderWith({});
    const printed = [];
    let started = false;
    const code = launch(["--root", ORCHARD], { desktopFolder: folder, print: (text) => printed.push(text), start: () => (started = true) });
    assert.equal(code, 1);
    assert.equal(started, false);
    const words = printed.join("\n");
    assert.ok(words.includes(`cd ${folder}`) || words.includes(`cd "${folder}"`), words);
    assert.deepEqual(INSTALL_COMMANDS, ["npm ci", "npx --no install-electron"]);
    for (const command of INSTALL_COMMANDS) assert.ok(words.includes(`  ${command}\n`), words);
    assert.match(words, /companion\.mjs --root /);
    assert.ok(words.includes(ORCHARD), words);
    assert.match(words, /http:\/\/127\.0\.0\.1:4747\//);
  });

  it("counts the package without its downloaded program as not installed", () => {
    const folder = desktopFolderWith({ "node_modules/electron/package.json": "{}", "node_modules/electron/path.txt": "electron.exe" });
    assert.equal(electronProgramIn(folder), undefined);
  });

  it("refuses a missing folder with the usage line, before looking for the dependency", () => {
    const problems = [];
    const code = launch(["--root", join(temporary, "not-here")], { desktopFolder: desktopFolderWith({}), printProblem: (text) => problems.push(text) });
    assert.equal(code, 2);
    assert.match(problems.join("\n"), /Usage: node plugins\/companion\/scripts\/desktop\.mjs/);
  });
});

describe("the launcher with the desktop dependency", () => {
  it("starts the program the package downloaded, on the desktop folder, with the folders resolved", () => {
    const folder = desktopFolderWith({ "node_modules/electron/path.txt": "electron-program\n", "node_modules/electron/dist/electron-program": "" });
    const calls = [];
    const code = launch(["--root", ORCHARD, "--read-only"], { desktopFolder: folder, start: (...call) => calls.push(call) });
    assert.equal(code, undefined);
    assert.deepEqual(calls, [[join(folder, "node_modules", "electron", "dist", "electron-program"), folder, ["--root", ORCHARD, "--read-only"]]]);
  });

  it("passes a port only when one was given, so the shell keeps the port it had", () => {
    assert.deepEqual(shellArguments(["--root", "x"], { roots: ["/x"], port: 4747, readOnly: false }), ["--root", "/x"]);
    assert.deepEqual(shellArguments(["--root", "x", "--port=5000"], { roots: ["/x"], port: 5000, readOnly: false }), ["--root", "/x", "--port", "5000"]);
  });
});

describe("the desktop folder", () => {
  it("pins its one dependency to an exact version and runs no install script of its own", () => {
    const manifest = JSON.parse(readFileSync(join(DESKTOP_FOLDER, "package.json"), "utf8"));
    const lock = JSON.parse(readFileSync(join(DESKTOP_FOLDER, "package-lock.json"), "utf8"));
    assert.equal(manifest.private, true);
    assert.deepEqual(Object.keys(manifest.dependencies), ["electron"]);
    assert.match(manifest.dependencies.electron, /^\d+\.\d+\.\d+$/);
    assert.equal(manifest.scripts, undefined);
    assert.equal(lock.packages["node_modules/electron"].version, manifest.dependencies.electron);
    assert.deepEqual(lock.packages[""].dependencies, manifest.dependencies);
  });
});

describe("the desktop check's report", () => {
  it("prints one line per thing, seen or not seen", () => {
    assert.equal(itemLine({ label: "window shown", seen: true }), "seen      window shown");
    assert.equal(itemLine({ label: "port free again", seen: false, detail: "exit 1" }), "not seen  port free again (exit 1)");
  });

  it("names the system and, on Linux, the desktop and session type", () => {
    assert.equal(systemLine("win32", {}, "10.0.26200", "x64"), "System: Windows 10.0.26200 x64, the Windows desktop");
    assert.equal(systemLine("darwin", {}, "24.1.0", "arm64"), "System: macOS 24.1.0 arm64, the macOS desktop");
    assert.equal(systemLine("linux", { XDG_CURRENT_DESKTOP: "GNOME", XDG_SESSION_TYPE: "wayland" }, "6.8.0", "x64"), "System: Linux 6.8.0 x64, GNOME on wayland");
    assert.equal(systemLine("linux", {}, "6.8.0", "x64"), "System: Linux 6.8.0 x64, unknown desktop on an unknown session type");
  });

  it("reopens from the tray by a click, or by the menu's Open on a Mac", () => {
    assert.equal(reopenCommandFor("win32"), "tray-click");
    assert.equal(reopenCommandFor("linux"), "tray-click");
    assert.equal(reopenCommandFor("darwin"), "tray-open");
  });
});
