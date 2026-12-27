// A made-up project with real git and real Claude Code. Its home folder, configuration and settings
// are its own, so nothing of the person who runs the tests is read or changed.
//
// WORKTREE_SETTINGS_GIT: the folder of the git.exe to use, when the one on the PATH is older than 2.54.
import { spawn, spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const pluginRoot = dirname(dirname(fileURLToPath(import.meta.url)))
export const localSettings = ".claude/settings.local.json"

export function makeProject(modelAddress, { committedFiles = {}, gitFolder = process.env.WORKTREE_SETTINGS_GIT } = {}) {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "worktree-settings-"))).replaceAll("\\", "/")
  const main = `${home}/main`
  const environment = environmentOf(home, modelAddress, gitFolder)

  const run = (cwd, command, ...commandArguments) => {
    const result = spawnSync(command, commandArguments, { cwd, env: environment, encoding: "utf8", windowsHide: true, timeout: 60_000 })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error(`${command} ${commandArguments.join(" ")} ended with ${result.status}: ${result.stdout}${result.stderr}`)
    return result.stdout.trim()
  }
  const git = (cwd, ...commandArguments) => run(cwd, "git", ...commandArguments)

  writeFileSync(`${home}/.gitconfig`, "[user]\n name = Made Up\n email = made-up@example.com\n[init]\n defaultBranch = main\n[core]\n autocrlf = false\n")
  mkdirSync(`${home}/temp`)
  writeText(`${main}/README.md`, "A made-up project\n")
  for (const [path, text] of Object.entries(committedFiles)) writeText(`${main}/${path}`, text)
  git(main, "init", "--quiet")
  git(main, "add", "--all", "--force")
  git(main, "commit", "--quiet", "--message", "Start")

  const pluginList = `${home}/plugin-list`
  writeJson(`${pluginList}/.claude-plugin/marketplace.json`, {
    name: "made-up",
    owner: { name: "made-up" },
    plugins: ["worktree-settings", "greeter"].map((name) => ({ name, source: `./${name}`, description: name })),
  })
  for (const folder of [".claude-plugin", "hooks"]) cpSync(join(pluginRoot, folder), `${pluginList}/worktree-settings/${folder}`, { recursive: true })
  writeJson(`${pluginList}/greeter/.claude-plugin/plugin.json`, { name: "greeter", version: "1.0.0", description: "Says hello" })
  writeText(`${pluginList}/greeter/skills/hello/SKILL.md`, "---\nname: hello\ndescription: says hello\n---\nHello\n")
  run(main, "claude", "plugin", "marketplace", "add", pluginList)

  const claudeState = `${home}/config/.claude.json`
  writeJson(claudeState, { ...(existsSync(claudeState) ? readJson(claudeState) : {}), hasCompletedOnboarding: true, projects: { [main]: { hasTrustDialogAccepted: true } } })

  return {
    home,
    main,
    git,
    switchPluginOn(name) {
      run(main, "claude", "plugin", "install", `${name}@made-up`, "--scope", "local")
      // Installing sometimes gets round to ignoring the settings file globally, and then the plugin has nothing to add.
      rmSync(`${environment.XDG_CONFIG_HOME}/git/ignore`, { force: true })
    },
    switchPluginOff: (name) => run(main, "claude", "plugin", "disable", `${name}@made-up`, "--scope", "local"),
    uninstallPlugin: (name) => run(main, "claude", "plugin", "uninstall", `${name}@made-up`, "--scope", "local"),
    addWorktree(name, ...options) {
      const worktree = `${home}/${name}`
      git(main, "worktree", "add", "--quiet", "-b", name, worktree, ...options)
      return worktree
    },
    chat: (cwd, steps, options) => chat(cwd, environment, steps, options),
    remove: () => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }),
  }
}

function environmentOf(home, modelAddress, gitFolder) {
  const ownSettings = /^(CLAUDE|T3|ANTHROPIC|GIT_|MCP)/i
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !ownSettings.test(name) && name.toUpperCase() !== "PATH"))
  return {
    ...inherited,
    PATH: gitFolder ? `${gitFolder};${process.env.PATH}` : process.env.PATH,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: `${home}/xdg`,
    TEMP: `${home}/temp`,
    TMP: `${home}/temp`,
    CLAUDE_CONFIG_DIR: `${home}/config`,
    ANTHROPIC_BASE_URL: modelAddress,
    ANTHROPIC_API_KEY: "sk-ant-made-up",
    DISABLE_AUTOUPDATER: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    GIT_TERMINAL_PROMPT: "0",
  }
}

/**
 * One chat that takes each step: a command is run, a slash command is given, a function is called between two messages. What Claude
 * Code asks permission for is refused, or with `dontAskAgain` allowed the way "don't ask again" does it.
 */
function chat(cwd, environment, steps = [], { dontAskAgain = false, claudeOptions = [] } = {}) {
  return new Promise((resolve, reject) => {
    const seen = { folder: "", plugins: [], askedPermissionFor: [], outputs: [], linesToPerson: [] }
    const remainingSteps = [...steps]
    const claudeArguments = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--permission-prompt-tool", "stdio", ...claudeOptions]
    const child = spawn("claude", claudeArguments, { cwd, env: environment, windowsHide: true })
    let errors = ""
    let unfinishedLine = ""
    const timeLimit = setTimeout(() => child.kill(), 60_000)

    const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`)
    const say = (content) => send({ type: "user", message: { role: "user", content } })
    const takeNextStep = async () => {
      while (typeof remainingSteps[0] === "function") await remainingSteps.shift()()
      if (remainingSteps.length === 0) return child.stdin.end()
      const step = remainingSteps.shift()
      say(step.startsWith("/") ? step : `bash: ${step}`)
    }
    const receive = (event) => {
      if (event.type === "system" && event.subtype === "init") {
        seen.folder = event.cwd.replaceAll("\\", "/")
        seen.plugins = event.plugins.map((plugin) => plugin.name)
      }
      if (event.type === "system" && event.subtype === "ui_log") seen.linesToPerson.push(event.text)
      if (event.type === "control_request" && event.request.subtype === "can_use_tool") {
        seen.askedPermissionFor.push(event.request.input.command)
        const answer = dontAskAgain
          ? { behavior: "allow", updatedInput: event.request.input, updatedPermissions: event.request.permission_suggestions }
          : { behavior: "deny", message: "no" }
        send({ type: "control_response", response: { subtype: "success", request_id: event.request_id, response: answer } })
      }
      if (event.type === "user" && Array.isArray(event.message.content)) {
        for (const part of event.message.content) if (part.type === "tool_result") seen.outputs.push(String(part.content?.[0]?.text ?? part.content))
      }
      if (event.type === "result") takeNextStep().catch(reject)
    }
    child.stdout.setEncoding("utf8").on("data", (text) => {
      const lines = (unfinishedLine + text).split("\n")
      unfinishedLine = lines.pop()
      for (const line of lines.filter(Boolean)) receive(JSON.parse(line))
    })
    child.stderr.setEncoding("utf8").on("data", (text) => (errors += text))
    child.on("error", reject)
    child.on("close", (exitCode) => {
      clearTimeout(timeLimit)
      if (exitCode === 0) resolve(seen)
      else reject(new Error(`claude ended with ${exitCode}: ${errors}`))
    })
    say("hello")
  })
}

export function writeText(path, text) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

export const readJson = (path) => JSON.parse(readFileSync(path, "utf8"))
export const writeJson = (path, value) => writeText(path, JSON.stringify(value, null, 2))
