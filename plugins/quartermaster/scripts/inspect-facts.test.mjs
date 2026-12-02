import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { hostProjectSlug } from "./upgrade-scan.mjs";
import { agentTeamsReport, pluginLines, pluginReport, runInspectFacts } from "./inspect-facts.mjs";

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), "inspect-facts.mjs");

const row = (id, scope, projectPath, version = "7.0.0") => ({ id, version, scope, enabled: true, projectPath });

const record = (attachment) => JSON.stringify({ type: "attachment", attachment });

describe("inspect keeps to this project and names what it counts", () => {
  let scratch;
  let project;
  let environment;

  before(() => {
    scratch = mkdtempSync(join(tmpdir(), "quartermaster-inspect-"));
    project = join(scratch, "a project");
    mkdirSync(project, { recursive: true });
    environment = { ...process.env, CLAUDE_CONFIG_DIR: join(scratch, "config") };
    const folder = join(scratch, "config", "projects", hostProjectSlug(project));
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "newest.jsonl"),
      [
        record({ type: "hook_success", hookName: "SessionStart:startup" }),
        record({ type: "hook_cancelled", hookName: "PreToolUse:Bash", timedOut: true }),
        record({ type: "hook_cancelled", hookName: "PreToolUse:Bash" }),
        record({ type: "hook_cancelled", hookName: "Stop" }),
        "not json but says hook_cancelled",
      ].join("\n"),
    );
  });

  after(() => rmSync(scratch, { recursive: true, force: true }));

  test("lists only the rows that apply to this project, and counts what it left out", () => {
    const rows = [
      row("sidequest@eigenwise-toolshed", "local", project),
      row("sidequest@eigenwise-toolshed", "local", join(scratch, "other")),
      row("quartermaster@eigenwise-toolshed", "user"),
      row("unrelated@elsewhere", "project", join(scratch, "other")),
    ];
    const [header, ...kept] = pluginLines(rows, project);
    assert.match(header, /^2 of 4 plugin rows apply/);
    assert.deepEqual(kept.map((line) => line.split(" ")[0]), ["sidequest@eigenwise-toolshed", "quartermaster@eigenwise-toolshed"]);
  });

  test("says which of the three a row of ours is, by its version under the one marketplace name, and never offers an update for a plugin this version does not have", () => {
    const rows = [
      row("sidequest@eigenwise-toolshed", "user", undefined, "6.10.3"),
      row("quartermaster@eigenwise-toolshed", "user", undefined, "2.0.0"),
      row("live-rules@toolshed-next", "user", undefined, "0.6.0"),
      row("quality-gate@eigenwise-toolshed", "user", undefined, "1.5.1"),
      row("unrelated@elsewhere", "user"),
    ];
    const [, ...lines] = pluginLines(rows, project);
    assert.deepEqual(lines, [
      "sidequest@eigenwise-toolshed 6.10.3 user enabled (the older Toolshed: /quartermaster:upgrade says how to update it)",
      "quartermaster@eigenwise-toolshed 2.0.0 user enabled (this version)",
      "live-rules@toolshed-next 0.6.0 user enabled (this version under its earlier name: /quartermaster:upgrade moves it)",
      "quality-gate@eigenwise-toolshed 1.5.1 user enabled (the older Toolshed, not in this version: /quartermaster:upgrade offers to uninstall it, the gateway only once nothing is wired to it)",
      "unrelated@elsewhere 7.0.0 user enabled",
    ]);
    for (const name of ["quality-gate", "model-gateway"]) {
      const [, line] = pluginLines([row(`${name}@eigenwise-toolshed`, "user", undefined, "99.0.0")], project);
      assert.match(line, /offers to uninstall it/, name);
      assert.doesNotMatch(line, /update/, name);
    }
  });

  test("observability updates in place: version 1 is told how to update, version 2 is this version", () => {
    const [, older, current] = pluginLines(
      [row("observability@eigenwise-toolshed", "user", undefined, "1.1.1"), row("observability@eigenwise-toolshed", "project", undefined, "2.0.0")],
      project,
    );
    assert.equal(older, "observability@eigenwise-toolshed 1.1.1 user enabled (the older Toolshed: /quartermaster:upgrade says how to update it)");
    assert.equal(current, "observability@eigenwise-toolshed 2.0.0 project enabled (this version)");
  });

  test("says the list could not be read when the listing gives nothing", () => {
    assert.match(pluginReport("", project)[0], /could not read `claude plugin list --json` for/);
  });

  test("asks for the listing in the named folder, so enabled is that folder's", async () => {
    const listedIn = [];
    const listPlugins = (folder) => {
      listedIn.push(folder);
      const enabled = folder === project;
      return JSON.stringify([{ ...row("sidequest@eigenwise-toolshed", "local", project), enabled }]);
    };
    const lines = await runInspectFacts(["plugins", "--project", project], process.env, join(scratch, "elsewhere"), listPlugins);
    assert.deepEqual(listedIn, [project]);
    assert.match(lines[1], /sidequest@eigenwise-toolshed 7\.0\.0 local enabled \(this version\)$/);
  });

  test("names each cancelled hook with its count, newest transcript only", () => {
    const output = execFileSync(process.execPath, [scriptPath, "hooks", "--project", project], { env: environment, encoding: "utf8" });
    assert.match(output, /3 cancelled or timed-out hooks/);
    assert.match(output, /^2 PreToolUse:Bash$/m);
    assert.match(output, /^1 Stop$/m);
    assert.doesNotMatch(output, /SessionStart/);
  });

  test("says so when there is no transcript", () => {
    const output = execFileSync(process.execPath, [scriptPath, "hooks", "--project", join(scratch, "empty")], { env: environment, encoding: "utf8" });
    assert.match(output, /no transcript found/);
  });
});

describe("inspect says when the agent teams switch is on", () => {
  const SWITCH = "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS";
  let scratch;
  let counter = 0;

  before(() => {
    scratch = mkdtempSync(join(tmpdir(), "quartermaster-inspect-teams-"));
  });

  after(() => rmSync(scratch, { recursive: true, force: true }));

  const textOf = (content) => (typeof content === "string" ? content : JSON.stringify(content));

  function layout({ committed, local, user }) {
    counter += 1;
    const project = join(scratch, `project-${counter}`);
    const configDirectory = join(scratch, `config-${counter}`);
    mkdirSync(join(project, ".claude"), { recursive: true });
    mkdirSync(configDirectory, { recursive: true });
    const written = [[join(project, ".claude", "settings.json"), committed], [join(project, ".claude", "settings.local.json"), local], [join(configDirectory, "settings.json"), user]];
    written.filter(([, content]) => content !== undefined).forEach(([path, content]) => writeFileSync(path, textOf(content)));
    return { project, configDirectory };
  }

  const on = (value = "1") => ({ env: { [SWITCH]: value } });
  const noneTracked = () => false;
  const reportOf = (files, { environment = {}, isTracked = noneTracked } = {}) => agentTeamsReport(files.configDirectory, files.project, environment, isTracked);

  test("says it is on in the project settings, with what it does to an agent's return", () => {
    const [line, ...rest] = reportOf(layout({ committed: on() }));
    assert.deepEqual(rest, []);
    assert.match(line, /is on in \.claude\/settings\.json\./);
    assert.match(line, /cuts it at about 4,000 characters and it does not start a turn/);
    assert.match(line, /offers to take it out of \.claude\/settings\.json; keep it if you use agent teams on purpose\./);
  });

  test("says it is on in the local settings", () => {
    assert.match(reportOf(layout({ local: on("true") }))[0], /is on in \.claude\/settings\.local\.json\./);
  });

  test("says it is on at home, through the configuration directory, and that it is not offered there", () => {
    const files = layout({ user: on() });
    const [line] = reportOf(files);
    assert.ok(line.includes(`is on in ${join(files.configDirectory, "settings.json")}.`));
    assert.match(line, /It is not offered for .*: take that line out yourself/);
    assert.doesNotMatch(line, /offers to take it out/);
  });

  test("names every file it is on in, in one line", () => {
    const lines = reportOf(layout({ committed: on(), local: on(), user: on() }));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /\.claude\/settings\.json, \.claude\/settings\.local\.json, .*settings\.json\./);
  });

  test("says it is on in this session's environment when no settings file has it", () => {
    const [line] = reportOf(layout({}), { environment: { [SWITCH]: "1" } });
    assert.match(line, /is on in the environment of this session\./);
    assert.match(line, /unset it where this session was started/);
    assert.doesNotMatch(line, /off here/);
  });

  test("an environment value that is off leaves the line at off", () => {
    assert.equal(reportOf(layout({}), { environment: { [SWITCH]: "0" } })[0], `agent teams switch (${SWITCH}): off here`);
  });

  test("names the same file once when the project folder is the home folder", () => {
    counter += 1;
    const folder = join(scratch, `same-${counter}`);
    mkdirSync(join(folder, ".claude"), { recursive: true });
    writeFileSync(join(folder, ".claude", "settings.json"), textOf(on()));
    const [line] = agentTeamsReport(join(folder, ".claude"), folder, {}, noneTracked);
    assert.equal(line.split(`settings.json`).length - 1, 2);
    assert.match(line, /is on in \.claude\/settings\.json\./);
    assert.match(line, /It is not offered for \.claude\/settings\.json:/);
  });

  for (const value of ["0", "false", ""]) {
    test(`reads ${JSON.stringify(value)} as off`, () => {
      assert.equal(reportOf(layout({ local: on(value), user: on(value) }))[0], `agent teams switch (${SWITCH}): off here`);
    });
  }

  test("an empty or blank file reads as off, not as unread", () => {
    assert.equal(reportOf(layout({ committed: "", local: "  \n" }))[0], `agent teams switch (${SWITCH}): off here`);
  });

  test("a file that starts with a byte order mark is read", () => {
    assert.match(reportOf(layout({ local: `\uFEFF${textOf(on())}` }))[0], /is on in \.claude\/settings\.local\.json\./);
  });

  test("says a file could not be read, still reads the others, and joins the sentences cleanly", () => {
    const [line] = reportOf(layout({ committed: "{ broken", local: on() }));
    assert.match(line, /is on in \.claude\/settings\.local\.json\./);
    assert.match(line, /could not read \.claude\/settings\.json, so the agent teams switch was not checked there\.$/);
    assert.doesNotMatch(line, /\.;|\.\./);
  });

  test("says when git tracks the file it is on in, because the removal is then the person's to commit, with no stray punctuation", () => {
    const [line] = reportOf(layout({ committed: on(), local: on() }), { isTracked: (path) => path.endsWith("settings.json") });
    assert.match(line, /Git tracks \.claude\/settings\.json: the removal is yours to commit\./);
    assert.doesNotMatch(line, /\.;|\.\./);
  });

  test("asks git about a file only when the switch is on in it", () => {
    const asked = [];
    reportOf(layout({ committed: on("0"), local: on() }), { isTracked: (path) => asked.push(path) > 0 });
    assert.equal(asked.length, 1);
  });

  test("the command line topic prints the one line for the project it is given, and reads the process environment", () => {
    const files = layout({ local: on() });
    const output = execFileSync(process.execPath, [scriptPath, "agent-teams", "--project", files.project], { env: { ...process.env, CLAUDE_CONFIG_DIR: files.configDirectory }, encoding: "utf8" });
    assert.match(output, /is on in \.claude\/settings\.local\.json\./);
    const fromEnvironment = execFileSync(process.execPath, [scriptPath, "agent-teams", "--project", layout({}).project], { env: { ...process.env, CLAUDE_CONFIG_DIR: files.configDirectory, [SWITCH]: "1" }, encoding: "utf8" });
    assert.match(fromEnvironment, /is on in the environment of this session\./);
  });
});
