import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { AGENT_TEAMS_SWITCH, isSwitchOn, readSwitchState, switchStateOf } from "./agent-teams-switch.mjs";

describe("what counts as the switch being on", () => {
  for (const value of ["1", "true", "TRUE", " yes ", "on", true, 1]) {
    test(`${JSON.stringify(value)} is on`, () => assert.equal(isSwitchOn(value), true));
  }

  for (const value of ["0", "false", "", "off", "no", "2", false, 0, undefined, null, {}]) {
    test(`${JSON.stringify(value)} is off`, () => assert.equal(isSwitchOn(value), false));
  }

  test("a settings object with no env, or an env that is not an object, is off", () => {
    assert.equal(switchStateOf({}), "off");
    assert.equal(switchStateOf({ env: "1" }), "off");
    assert.equal(switchStateOf({ env: [AGENT_TEAMS_SWITCH] }), "off");
  });
});

describe("reading a settings file", () => {
  let scratch;

  before(() => {
    scratch = mkdtempSync(join(tmpdir(), "quartermaster-switch-"));
  });

  after(() => rmSync(scratch, { recursive: true, force: true }));

  const fileWith = (name, text) => {
    const path = join(scratch, name);
    writeFileSync(path, text);
    return path;
  };

  test("a file that is not there is missing", () => assert.equal(readSwitchState(join(scratch, "none.json")), "missing"));

  test("a file that does not parse, or is not an object, is unreadable", () => {
    assert.equal(readSwitchState(fileWith("broken.json", "{ nope")), "unreadable");
    assert.equal(readSwitchState(fileWith("list.json", "[1]")), "unreadable");
  });

  test("an empty or blank file holds no switch, so it reads as off", () => {
    assert.equal(readSwitchState(fileWith("empty.json", "")), "off");
    assert.equal(readSwitchState(fileWith("blank.json", " \n\t ")), "off");
    assert.equal(readSwitchState(fileWith("bom-only.json", "﻿")), "off");
  });

  test("a byte order mark in front of the settings is stripped before parsing", () => {
    assert.equal(readSwitchState(fileWith("bom.json", `﻿${JSON.stringify({ env: { [AGENT_TEAMS_SWITCH]: "true" } })}`)), "on");
  });

  test("a folder where the file should be is unreadable, never a crash", () => assert.equal(readSwitchState(scratch), "unreadable"));

  test("a file with the switch on reads on", () => assert.equal(readSwitchState(fileWith("on.json", JSON.stringify({ env: { [AGENT_TEAMS_SWITCH]: "1" } }))), "on"));
});
