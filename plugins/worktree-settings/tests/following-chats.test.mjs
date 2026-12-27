import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { after, before, describe, it } from "node:test"
import { localSettings, makeProject, readJson, writeJson, writeText } from "./made-up-project.mjs"
import { startStandInModel } from "./stand-in-model.mjs"

const textOf = (path) => readFileSync(path, "utf8")

describe("chats in worktrees on Windows", { skip: process.platform !== "win32" && "the plugin does nothing outside Windows" }, () => {
  let model
  before(async () => (model = await startStandInModel()))
  after(() => model.stop())

  async function projectWithSettings(test, settings) {
    const project = makeProject(model.address)
    test.after(() => project.remove())
    project.switchPluginOn("worktree-settings")
    const mainFile = `${project.main}/${localSettings}`
    const changeMain = (change) => writeJson(mainFile, { ...readJson(mainFile), ...change })
    changeMain(settings)
    await project.chat(project.main)
    return { ...project, mainFile, changeMain }
  }

  it("a permission given in a worktree counts in the whole project", async (test) => {
    const project = await projectWithSettings(test, {})
    const existing = project.addWorktree("existing")
    await project.chat(existing)
    const askedFor = async (folder, command) => (await project.chat(folder, [command])).askedPermissionFor.length

    for (const [name, folder, options] of [
      ["added", project.addWorktree("added"), {}],
      ["made-by-claude", project.main, { claudeOptions: ["--worktree", "made-by-claude"] }],
    ]) {
      const command = `mkdir ${name}`
      const approving = await project.chat(folder, [command], { dontAskAgain: true, ...options })
      assert.notEqual(approving.folder, project.main)
      assert.deepEqual(approving.askedPermissionFor, [command])

      for (const elsewhere of [project.main, existing, project.addWorktree(`later-than-${name}`)]) {
        assert.equal(await askedFor(elsewhere, `${command} again`), 0, `${elsewhere} after ${name}`)
      }
    }
    for (const folder of [project.main, existing]) assert.equal(project.git(folder, "status", "--porcelain", "--", localSettings), "")
  })

  const keepingApprovals = (isOn) => ({ pluginConfigs: { "worktree-settings@made-up": { options: { keepApprovalsInWorktree: isOn } } } })

  it("with the setting on an approval stays in its worktree, and once it's off only a new one counts in the project", async (test) => {
    const project = await projectWithSettings(test, {})
    const worktree = project.addWorktree("login")
    const approve = (command) => project.chat(worktree, [command], { dontAskAgain: true })
    const askedFor = async (folder, ...commands) => (await project.chat(folder, commands)).askedPermissionFor
    await approve("mkdir before")

    project.changeMain(keepingApprovals(true))
    const mainBefore = textOf(project.mainFile)
    assert.deepEqual((await approve("mkdir during")).askedPermissionFor, ["mkdir during"])
    assert.deepEqual(await askedFor(worktree, "mkdir before again", "mkdir during again"), [])
    assert.equal(textOf(project.mainFile), mainBefore)

    project.changeMain(keepingApprovals(false))
    await approve("mkdir after")
    assert.deepEqual(await askedFor(worktree, "mkdir during again", "mkdir after again"), [])
    assert.deepEqual(await askedFor(project.main, "mkdir before again", "mkdir during again", "mkdir after again"), ["mkdir during again"])
  })

  it("the setting in a worktree's own file changes nothing", async (test) => {
    const project = await projectWithSettings(test, {})
    const worktree = project.addWorktree("login")
    const worktreeFile = `${worktree}/${localSettings}`
    await project.chat(worktree)
    writeJson(worktreeFile, { ...readJson(worktreeFile), ...keepingApprovals(true) })

    await project.chat(worktree, ["mkdir made"], { dontAskAgain: true })

    assert.deepEqual((await project.chat(project.main, ["mkdir made again"])).askedPermissionFor, [])
    assert.equal(readJson(project.mainFile).pluginConfigs, undefined)
    assert.deepEqual(readJson(worktreeFile).pluginConfigs, keepingApprovals(true).pluginConfigs)
  })

  it("approvals given in two worktrees at the same moment both count in the main folder", async (test) => {
    const project = await projectWithSettings(test, {})
    const commands = new Map(["one", "two"].map((name) => [project.addWorktree(name), `mkdir from-${name}`]))

    await Promise.all([...commands].map(([folder, command]) => project.chat(folder, [command], { dontAskAgain: true })))

    const { askedPermissionFor } = await project.chat(project.main, [...commands.values()].map((command) => `${command} again`))
    assert.deepEqual(askedPermissionFor, [])
  })

  it("a model set in one worktree reaches the main folder and the other worktree", async (test) => {
    const project = await projectWithSettings(test, { model: "opus" })
    const [own, other] = [project.addWorktree("own"), project.addWorktree("other")]
    const ownFile = `${own}/${localSettings}`

    const setting = await project.chat(own, [() => writeJson(ownFile, { ...readJson(ownFile), model: "haiku" }), "true"])
    await project.chat(other)

    for (const folder of [project.main, own, other]) assert.equal(readJson(`${folder}/${localSettings}`).model, "haiku", folder)
    assert.deepEqual(setting.linesToPerson, [])
  })

  it("a change in the main folder reaches a worktree during a chat on either side", async (test) => {
    const project = await projectWithSettings(test, {})
    const worktree = project.addWorktree("login")
    for (const [folder, port] of [[worktree, "1"], [project.main, "2"]]) {
      await project.chat(folder, [() => project.changeMain({ env: { PORT: port } }), "true"])
      assert.equal(readJson(`${worktree}/${localSettings}`).env.PORT, port, folder)
    }
  })

  it("a half-written file on either side changes nothing, and no key gets into the log or the note", async (test) => {
    const key = "made-up-key-1234"
    const project = await projectWithSettings(test, { env: { MADE_UP_KEY: key } })
    const worktree = project.addWorktree("login")
    const worktreeFile = `${worktree}/${localSettings}`
    const debugLog = `${project.home}/debug.txt`
    const chatOptions = { claudeOptions: ["--debug-file", debugLog] }
    project.changeMain({ env: { MADE_UP_KEY: `${key}-new` } })
    await project.chat(worktree, [], chatOptions)
    assert.equal(readJson(worktreeFile).env.MADE_UP_KEY, `${key}-new`)
    const wholeTexts = new Map([project.mainFile, worktreeFile].map((path) => [path, textOf(path)]))
    const logs = [textOf(debugLog)]

    for (const [path, whole] of wholeTexts) {
      const halfWritten = whole.slice(0, whole.indexOf(key) + key.length)
      const { linesToPerson } = await project.chat(worktree, [() => writeText(path, halfWritten), "true"], chatOptions)
      assert.equal(linesToPerson.length, 1)
      assert.ok(linesToPerson[0].includes(`${path} can't be read as settings`), linesToPerson[0])
      for (const [other, before] of wholeTexts) assert.equal(textOf(other), other === path ? halfWritten : before)
      logs.push(textOf(debugLog))
      writeText(path, whole)
    }

    assert.match(logs.at(-1), /can't be read as settings/)
    for (const text of [...logs, textOf(`${project.main}/.git/worktrees/login/worktree-settings.json`)]) assert.ok(!text.includes(key))
  })
})
