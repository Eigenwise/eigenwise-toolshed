import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { after, before, describe, it } from "node:test"
import { localSettings, makeProject, readJson, writeJson, writeText } from "./made-up-project.mjs"
import { startStandInModel } from "./stand-in-model.mjs"

const textOf = (path) => readFileSync(path, "utf8")

describe("switching the plugin off on Windows", { skip: process.platform !== "win32" && "the plugin does nothing outside Windows" }, () => {
  let model
  before(async () => (model = await startStandInModel()))
  after(() => model.stop())

  // Two commands after the reload keep the chat open while the plugin cleans up.
  const reload = ["/reload-plugins", "true", "sleep 1"]

  function projectWithPluginOn(test) {
    const project = makeProject(model.address)
    test.after(() => project.remove())
    const configuration = `${project.main}/.git/config`
    const excludeFile = `${project.main}/.git/info/exclude`
    const untouched = { configuration: textOf(configuration), exclude: textOf(excludeFile) }
    project.switchPluginOn("worktree-settings")
    const leftInGitFolder = () =>
      readdirSync(`${project.main}/.git`, { recursive: true }).filter((path) => /worktree-settings\./.test(path))
    return { ...project, configuration, excludeFile, untouched, leftInGitFolder }
  }

  for (const [how, switchOff] of [
    ["switched off", (project) => project.switchPluginOff("worktree-settings")],
    ["uninstalled", (project) => project.uninstallPlugin("worktree-settings")],
  ]) {
    it(`${how} in a chat, only the settings files in the worktrees are left`, async (test) => {
      const project = projectWithPluginOn(test)
      await project.chat(project.main)
      const worktree = project.addWorktree("login")
      await project.chat(worktree)
      assert.equal(project.leftInGitFolder().length, 2)
      for (const event of ["post-checkout", "post-index-change"]) assert.ok(textOf(project.configuration).includes(`event = ${event}`), event)
      assert.notEqual(textOf(project.excludeFile), project.untouched.exclude)

      await project.chat(project.main, [() => switchOff(project), ...reload])

      assert.equal(textOf(project.configuration), project.untouched.configuration)
      assert.equal(textOf(project.excludeFile), project.untouched.exclude)
      assert.deepEqual(project.leftInGitFolder(), [])
      assert.ok(existsSync(`${worktree}/${localSettings}`))
    })

    it(`${how} in a chat, a chat in a worktree that still has it brings nothing back`, async (test) => {
      const project = projectWithPluginOn(test)
      await project.chat(project.main)
      const worktree = project.addWorktree("login")
      await project.chat(project.main, [() => switchOff(project), ...reload])
      writeJson(`${worktree}/${localSettings}`, { enabledPlugins: { "worktree-settings@made-up": true } })

      await project.chat(worktree)

      assert.equal(textOf(project.configuration), project.untouched.configuration)
      assert.deepEqual(project.leftInGitFolder(), [])
    })
  }

  it("uninstalled outside a chat, the git line goes at the next new worktree", async (test) => {
    const project = projectWithPluginOn(test)
    await project.chat(project.main)
    project.uninstallPlugin("worktree-settings")
    assert.notEqual(textOf(project.configuration), project.untouched.configuration)

    project.addWorktree("login")

    assert.equal(textOf(project.configuration), project.untouched.configuration)
  })

  it("loaded again, the project keeps it", async (test) => {
    const project = projectWithPluginOn(test)
    await project.chat(project.main)
    const worktree = project.addWorktree("login")
    const [configuration, exclude] = [textOf(project.configuration), textOf(project.excludeFile)]

    for (const folder of [worktree, project.main]) {
      await project.chat(folder, reload)
      assert.equal(textOf(project.configuration), configuration, folder)
      assert.equal(textOf(project.excludeFile), exclude, folder)
    }
  })

  it("switched off in a worktree, it's off in the whole project", async (test) => {
    const project = projectWithPluginOn(test)
    await project.chat(project.main)
    const worktree = project.addWorktree("login")
    const worktreeFile = `${worktree}/${localSettings}`
    const isOff = { "worktree-settings@made-up": false }

    await project.chat(worktree, [() => writeJson(worktreeFile, { ...readJson(worktreeFile), enabledPlugins: isOff }), ...reload])

    assert.deepEqual(readJson(`${project.main}/${localSettings}`).enabledPlugins, isOff)
    assert.equal(textOf(project.configuration), project.untouched.configuration)
    assert.deepEqual(project.leftInGitFolder(), [])
  })

  it("an ignore line the person had stays", async (test) => {
    const project = projectWithPluginOn(test)
    const ownExclude = `*.log\n/${localSettings}\n`
    writeText(project.excludeFile, ownExclude)
    await project.chat(project.main)

    await project.chat(project.main, [() => project.switchPluginOff("worktree-settings"), ...reload])

    assert.equal(textOf(project.configuration), project.untouched.configuration)
    assert.equal(textOf(project.excludeFile), ownExclude)
  })
})
