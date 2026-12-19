import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { isArtifactPage, openerFor, openWhiteboard, reasonNotToOpen, whiteboardLinkIn } from "./open-whiteboard.mjs";

const LINK = "https://claude.ai/artifact/abc_DEF-123";
const roots = [];

after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

function projectWith(whiteboardLine) {
  const root = mkdtempSync(join(tmpdir(), "open-whiteboard-"));
  roots.push(root);
  mkdirSync(join(root, ".sidequest", "stories"), { recursive: true });
  const line = whiteboardLine === undefined ? "" : `- Whiteboard: ${whiteboardLine}\n`;
  writeFileSync(join(root, ".sidequest", "stories", "REPO-S1.md"), `---\nid: REPO-S1\n---\n\n## Analysis\n### Canvas\n- Current: a -> b\n${line}`);
  return root;
}

function runIn(root, options = {}) {
  const launched = [];
  const line = openWhiteboard({ planId: "REPO-S1", projectFolder: root, environment: {}, platform: "win32", launch: (command) => launched.push(command), ...options });
  return { line, launched };
}

describe("the command that opens the link", () => {
  test("is the one opener per platform with the link as one argument", () => {
    assert.deepEqual(openerFor("win32", LINK), { command: "rundll32.exe", args: ["url.dll,FileProtocolHandler", LINK] });
    assert.deepEqual(openerFor("darwin", LINK), { command: "open", args: [LINK] });
    assert.deepEqual(openerFor("linux", LINK), { command: "xdg-open", args: [LINK] });
    const { launched, line } = runIn(projectWith(LINK));
    assert.deepEqual(launched, [openerFor("win32", LINK)]);
    assert.match(line, /^Opened the whiteboard in the default browser: https:\/\/claude\.ai\/artifact\/abc_DEF-123$/);
  });
});

describe("a link that is not a Claude artifact page", () => {
  const refused = [
    ["no link", undefined],
    ["a word instead of a link", "none"],
    ["another site", "https://example.com/artifact/abc"],
    ["http", "http://claude.ai/artifact/abc"],
    ["a query", `${LINK}?x=1`],
    ["a fragment", `${LINK}#top`],
    ["a longer path", `${LINK}/more`],
    ["a lookalike host", "https://claude.ai.example.com/artifact/abc"],
    ["other characters", "https://claude.ai/artifact/abc%20def"],
    ["nothing after the path", "https://claude.ai/artifact/"],
  ];
  for (const [name, value] of refused) {
    test(`launches nothing and says why for ${name}`, () => {
      const { launched, line } = runIn(projectWith(value));
      assert.deepEqual(launched, []);
      assert.match(line, /^Launched nothing: .+\.$/);
    });
  }

  test("is told apart by the whole link", () => {
    assert.equal(isArtifactPage(LINK), true);
    assert.equal(isArtifactPage(`${LINK} extra`), false);
    assert.equal(whiteboardLinkIn("### Canvas\n- Whiteboard: " + LINK + "\n"), LINK);
    assert.equal(whiteboardLinkIn("### Canvas\n- Whiteboard: none\n- Whiteboard: " + LINK + "\n"), LINK);
  });
});

describe("a host that is automated", () => {
  test("launches nothing in one line when a CI or remote shell variable is set", () => {
    for (const name of ["CI", "GITHUB_ACTIONS", "SSH_CONNECTION", "SSH_TTY"]) {
      const { launched, line } = runIn(projectWith(LINK), { environment: { [name]: "1" } });
      assert.deepEqual(launched, []);
      assert.equal(line.split("\n").length, 1);
      assert.match(line, /^Launched nothing: /);
    }
  });

  test("launches nothing on Linux with no display, and opens with either display variable", () => {
    assert.match(reasonNotToOpen({}, "linux"), /no display/);
    assert.equal(reasonNotToOpen({ DISPLAY: ":0" }, "linux"), undefined);
    assert.equal(reasonNotToOpen({ WAYLAND_DISPLAY: "wayland-0" }, "linux"), undefined);
    assert.equal(reasonNotToOpen({}, "win32"), undefined);
    const { launched } = runIn(projectWith(LINK), { platform: "linux" });
    assert.deepEqual(launched, []);
  });

  test("leaves no marker behind, so a later run on a desktop still opens it", () => {
    const root = projectWith(LINK);
    runIn(root, { environment: { CI: "true" } });
    assert.equal(existsSync(join(root, ".sidequest", "pages", "REPO-S1.whiteboard-opened")), false);
    assert.equal(runIn(root).launched.length, 1);
  });
});

describe("opening once per board", () => {
  test("a second run for the same link launches nothing and says it was already opened", () => {
    const root = projectWith(LINK);
    assert.equal(runIn(root).launched.length, 1);
    const second = runIn(root);
    assert.deepEqual(second.launched, []);
    assert.match(second.line, /already opened/);
    assert.equal(readFileSync(join(root, ".sidequest", "pages", ".gitignore"), "utf8"), "*\n");
  });

  test("a different link on the same plan opens once too", () => {
    const root = projectWith(LINK);
    runIn(root);
    writeFileSync(join(root, ".sidequest", "stories", "REPO-S1.md"), `### Canvas\n- Whiteboard: https://claude.ai/artifact/other-1\n`);
    assert.equal(runIn(root).launched.length, 1);
    assert.equal(runIn(root).launched.length, 0);
  });
});

describe("the plan id", () => {
  test("must be a board id that names a plan, or it is the one error", () => {
    const root = projectWith(LINK);
    assert.throws(() => openWhiteboard({ planId: "../REPO-S1", projectFolder: root, environment: {}, platform: "win32", launch: () => {} }), /No plan/);
    assert.throws(() => openWhiteboard({ planId: "REPO-S9", projectFolder: root, environment: {}, platform: "win32", launch: () => {} }), /No plan/);
  });
});
