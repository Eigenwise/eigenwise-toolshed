import assert from "node:assert/strict"
import { existsSync, readFileSync, rmSync } from "node:fs"
import { after, before, describe, it } from "node:test"
import { needsNewerGit } from "../hooks/git-hook.js"
import { localSettings, makeProject, readJson, writeJson, writeText } from "./made-up-project.mjs"
import { startStandInModel } from "./stand-in-model.mjs"

it("asks for git 2.54, where hooks in the configuration began", () => {
  const answers = ["2.9.5", "2.52.0.windows.1", "2.54.0.windows.1", "2.56.1", "3.0.0"].map((version) => needsNewerGit(`git version ${version}`))
  assert.deepEqual(answers, [true, true, false, false, false])
})

describe("new worktrees on Windows", { skip: process.platform !== "win32" && "the plugin does nothing outside Windows" }, () => {
  let model
  before(async () => (model = await startStandInModel()))
  after(() => model.stop())

  function projectWithPluginOn(test, options) {
    const project = makeProject(model.address, options)
    test.after(() => project.remove())
    project.switchPluginOn("worktree-settings")
    return project
  }
  function addSparseWorktree(project, commit = "HEAD") {
    const worktree = `${project.home}/sparse`
    project.git(project.main, "worktree", "add", "--quiet", "--detach", "--no-checkout", worktree, commit)
    project.git(worktree, "sparse-checkout", "set", "--no-cone", "/README.md")
    project.git(worktree, "checkout", "--quiet")
    assert.ok(existsSync(`${worktree}/README.md`))
    return worktree
  }
  function assertHasMainSettings(project, worktree) {
    const [main, own] = [project.main, worktree].map((folder) => readFileSync(`${folder}/${localSettings}`, "utf8"))
    assert.equal(own, main)
    assert.equal(project.git(worktree, "status", "--porcelain"), "")
  }
  const gitConfiguration = (project) => readFileSync(`${project.main}/.git/config`, "utf8")

  it("first chat has the plugin, the variable and the approval", async (test) => {
    const project = projectWithPluginOn(test)
    project.switchPluginOn("greeter")
    const mainSettings = `${project.main}/${localSettings}`
    writeJson(mainSettings, {
      ...readJson(mainSettings),
      env: { MADE_UP_VARIABLE: "from the main folder" },
      permissions: { allow: ["Bash(printenv MADE_UP_VARIABLE)", "Bash(touch allowed-*)"] },
    })
    const settingsBefore = readFileSync(mainSettings, "utf8")
    await project.chat(project.main)

    const worktree = project.addWorktree("login")
    const chat = await project.chat(worktree, ["printenv MADE_UP_VARIABLE", "touch allowed-1", "touch refused-1"])

    assert.ok(chat.plugins.includes("greeter"), `plugins: ${chat.plugins}`)
    assert.equal(chat.outputs[0], "from the main folder")
    assert.deepEqual(chat.askedPermissionFor, ["touch refused-1"])
    assert.ok(existsSync(`${worktree}/allowed-1`))
    assert.equal(readFileSync(mainSettings, "utf8"), settingsBefore)
    const copied = readFileSync(`${project.main}/.git/worktrees/login/worktree-settings.copied`, "utf8").trim()
    assert.equal(copied, project.git(worktree, "hash-object", "--no-filters", localSettings))
  })

  it("options for the plugin in the main folder's file don't switch it off where the shared settings have it on", async (test) => {
    const project = projectWithPluginOn(test)
    const mainFile = `${project.main}/${localSettings}`
    const { enabledPlugins, ...settings } = readJson(mainFile)
    writeJson(`${project.main}/.claude/settings.json`, { enabledPlugins })
    writeJson(mainFile, { ...settings, pluginConfigs: { "worktree-settings@made-up": { options: {} } } })
    await project.chat(project.main)

    assertHasMainSettings(project, project.addWorktree("login"))
  })

  it("beside husky and beside a hook file", async (test) => {
    const project = projectWithPluginOn(test)
    await project.chat(project.main)
    const projectHook = (name) => `#!/bin/sh\necho ran >"${project.home}/${name}-ran"\n`

    writeText(`${project.main}/.git/hooks/post-checkout`, projectHook("hook-file"))
    const besideHookFile = project.addWorktree("beside-hook-file")
    assert.ok(existsSync(`${project.home}/hook-file-ran`))
    assert.ok(existsSync(`${besideHookFile}/${localSettings}`))

    writeText(`${project.main}/.husky/_/post-checkout`, projectHook("husky"))
    project.git(project.main, "config", "core.hooksPath", ".husky/_")
    const besideHusky = project.addWorktree("beside-husky")
    assert.ok(existsSync(`${project.home}/husky-ran`))
    assert.ok(existsSync(`${besideHusky}/${localSettings}`))
  })

  it("beside git lfs, installed after it", async (test) => {
    const project = projectWithPluginOn(test)
    await project.chat(project.main)

    project.git(project.main, "lfs", "install", "--local")

    assert.match(readFileSync(`${project.main}/.git/hooks/post-checkout`, "utf8"), /git lfs post-checkout/)
    assert.ok(existsSync(`${project.addWorktree("login")}/${localSettings}`))
  })

  it("a worktree made the way Codex does it, without hooks and checked out by a reset", async (test) => {
    const project = projectWithPluginOn(test)
    await project.chat(project.main)
    const worktree = `${project.home}/codex`

    project.git(project.main, "-c", "core.hooksPath=NUL", "worktree", "add", "--quiet", "--detach", "--no-checkout", worktree)
    project.git(worktree, "-c", "core.hooksPath=NUL", "reset", "--quiet", "--hard")

    assertHasMainSettings(project, worktree)
  })

  it("a worktree added empty and checked out later", async (test) => {
    const project = projectWithPluginOn(test)
    await project.chat(project.main)
    const worktree = addSparseWorktree(project)

    assertHasMainSettings(project, worktree)
  })

  it("a settings file that is committed but outside the sparse checkout is left alone", async (test) => {
    const project = projectWithPluginOn(test)
    await project.chat(project.main)
    project.git(project.main, "switch", "--quiet", "--create", "with-settings")
    project.git(project.main, "add", "--force", localSettings)
    project.git(project.main, "commit", "--quiet", "--message", "Commit local settings")
    project.git(project.main, "rm", "--quiet", "--cached", localSettings)
    project.git(project.main, "commit", "--quiet", "--message", "Take them out again")
    const excludeFile = `${project.main}/.git/info/exclude`
    writeText(excludeFile, "")

    const worktree = addSparseWorktree(project, "HEAD~1")

    assert.ok(!existsSync(`${worktree}/${localSettings}`))
    assert.equal(readFileSync(excludeFile, "utf8"), "")
    assert.equal(project.git(worktree, "status", "--porcelain"), "")
  })

  it("a settings file that is committed but not checked out yet is left alone", async (test) => {
    const project = projectWithPluginOn(test)
    await project.chat(project.main)
    const author = project.addWorktree("theirs")
    project.git(author, "add", "--force", localSettings)
    project.git(author, "commit", "--quiet", "--message", "Commit local settings")
    project.git(project.main, "worktree", "remove", "--force", author)
    const worktree = `${project.home}/empty`
    project.git(project.main, "worktree", "add", "--quiet", "--no-checkout", worktree, "theirs")

    writeText(`${worktree}/new.txt`, "new\n")
    project.git(worktree, "add", "new.txt")

    assert.ok(!existsSync(`${worktree}/${localSettings}`))
    await project.chat(worktree)
    assert.ok(!existsSync(`${worktree}/${localSettings}`))
  })

  it("an older version's hook also listens to a later checkout after the next chat", async (test) => {
    const project = projectWithPluginOn(test)
    project.git(project.main, "config", "hook.worktree-settings.command", "true")
    project.git(project.main, "config", "hook.worktree-settings.event", "post-checkout")

    await project.chat(project.main)
    await project.chat(project.main)

    const events = project.git(project.main, "config", "--get-all", "hook.worktree-settings.event").split(/\r?\n/)
    assert.deepEqual(events, ["post-checkout", "post-index-change"])
    assertHasMainSettings(project, addSparseWorktree(project))
  })

  it("a normal checkout or git add doesn't bring back a deleted settings file", async (test) => {
    const project = projectWithPluginOn(test)
    await project.chat(project.main)
    const worktree = project.addWorktree("login")
    rmSync(`${worktree}/${localSettings}`)

    project.git(worktree, "switch", "--quiet", "--create", "other")
    writeText(`${worktree}/new.txt`, "new\n")
    project.git(worktree, "add", "new.txt")

    assert.ok(!existsSync(`${worktree}/${localSettings}`))
  })

  it("git status stays clean", async (test) => {
    const project = projectWithPluginOn(test)
    await project.chat(project.main)
    assert.equal(project.git(project.main, "status", "--porcelain"), "")

    const worktree = project.addWorktree("login")

    assert.ok(existsSync(`${worktree}/${localSettings}`))
    assert.equal(project.git(worktree, "status", "--porcelain"), "")
  })

  it("git status stays clean on a branch from before the project ignored the file", async (test) => {
    const project = projectWithPluginOn(test)
    writeText(`${project.main}/.gitignore`, `${localSettings}\n`)
    project.git(project.main, "add", ".gitignore")
    project.git(project.main, "commit", "--quiet", "--message", "Ignore local settings")
    await project.chat(project.main)
    const worktree = project.addWorktree("earlier", "HEAD~1")

    assert.ok(existsSync(`${worktree}/${localSettings}`))
    assert.equal(project.git(worktree, "status", "--porcelain"), "")
  })

  it("copies nothing where git would show it, and adds its ignore line once", async (test) => {
    const project = projectWithPluginOn(test, { committedFiles: { ".gitignore": `!/${localSettings}\n` } })
    await project.chat(project.main)
    for (const name of ["first", "second"]) assert.ok(!existsSync(`${project.addWorktree(name)}/${localSettings}`))
    const excluded = readFileSync(`${project.main}/.git/info/exclude`, "utf8")
    assert.equal(excluded.split(`/${localSettings}`).length - 1, 1)
  })

  it("a project that commits its local settings is left alone", async (test) => {
    const project = projectWithPluginOn(test, { committedFiles: { [localSettings]: "{}\n" } })
    const configurationBefore = gitConfiguration(project)

    const chat = await project.chat(project.main)

    assert.ok(chat.plugins.includes("worktree-settings"))
    assert.equal(gitConfiguration(project), configurationBefore)
  })

  it("the hook takes itself out once the plugin is off", async (test) => {
    const project = projectWithPluginOn(test)
    const configurationBefore = gitConfiguration(project)
    await project.chat(project.main)
    assert.match(gitConfiguration(project), /worktree-settings/)
    project.switchPluginOff("worktree-settings")

    const worktree = project.addWorktree("login")

    assert.ok(!existsSync(`${worktree}/${localSettings}`))
    assert.equal(gitConfiguration(project), configurationBefore)
  })
})
