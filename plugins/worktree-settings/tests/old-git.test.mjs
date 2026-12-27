// Runs with the git on the PATH, or with the git.exe in the folder WORKTREE_SETTINGS_OLD_GIT.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { after, before, describe, it } from "node:test"
import { needsNewerGit } from "../hooks/git-hook.js"
import { localSettings, makeProject, readJson, writeJson } from "./made-up-project.mjs"
import { startStandInModel } from "./stand-in-model.mjs"

const gitFolder = process.env.WORKTREE_SETTINGS_OLD_GIT ?? ""
const version = spawnSync(gitFolder ? `${gitFolder}/git.exe` : "git", ["--version"], { encoding: "utf8" }).stdout.trim()
const reasonToSkip =
  (process.platform !== "win32" && "the plugin does nothing outside Windows") ||
  (!needsNewerGit(version) && `${version} is new enough: name the folder of an older git.exe in WORKTREE_SETTINGS_OLD_GIT`)

describe("git older than 2.54", { skip: reasonToSkip }, () => {
  let model
  before(async () => (model = await startStandInModel()))
  after(() => model.stop())

  it("writes no hook, says so once, and gives a worktree its settings from a chat in the main folder", async (test) => {
    const project = makeProject(model.address, { gitFolder })
    test.after(() => project.remove())
    assert.equal(project.git(project.main, "--version"), version)
    for (const name of ["worktree-settings", "greeter"]) project.switchPluginOn(name)
    const mainFile = `${project.main}/${localSettings}`
    writeJson(mainFile, { ...readJson(mainFile), permissions: { allow: ["Bash(touch allowed-*)"] } })
    const configuration = () => readFileSync(`${project.main}/.git/config`, "utf8")
    const hookFiles = () => readdirSync(`${project.main}/.git/hooks`)
    const [configurationBefore, hookFilesBefore] = [configuration(), hookFiles()]
    const worktree = project.addWorktree("login")
    assert.ok(!existsSync(`${worktree}/${localSettings}`))

    const first = await project.chat(project.main)
    const second = await project.chat(project.main)
    const inWorktree = await project.chat(worktree, ["touch allowed-1"])

    assert.deepEqual([configuration(), hookFiles()], [configurationBefore, hookFilesBefore])
    assert.equal(first.linesToPerson.length, 1)
    for (const part of [version, "2.54", "git update-git-for-windows"]) assert.ok(first.linesToPerson[0].includes(part), first.linesToPerson[0])
    assert.deepEqual([second.linesToPerson, inWorktree.linesToPerson], [[], []])
    assert.ok(inWorktree.plugins.includes("greeter"))
    assert.deepEqual(inWorktree.askedPermissionFor, [])
    assert.ok(existsSync(`${worktree}/allowed-1`))

    project.git(project.main, "lfs", "install", "--local")
    assert.ok(hookFiles().includes("post-checkout"))

    await project.chat(project.main, [() => project.switchPluginOff("worktree-settings"), "/reload-plugins", "true", "sleep 1"])
    assert.ok(!existsSync(`${project.main}/.git/worktree-settings.old-git`))
  })
})
