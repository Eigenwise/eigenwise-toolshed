import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, linkSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync } from "node:fs"
import { tmpdir } from "node:os"
import { describe, it } from "node:test"
import { localSettings, readJson, writeJson, writeText } from "./made-up-project.mjs"
import { standInClaudeCode } from "./stand-in-claude-code.mjs"

// The git settings of whoever runs the tests may ignore the settings file already.
Object.assign(process.env, { GIT_CONFIG_GLOBAL: "NUL", GIT_CONFIG_NOSYSTEM: "1", XDG_CONFIG_HOME: "C:/made-up/no-such-folder" })

let chats = 0
/** A chat with a memory of its own, as each has in its own process. */
async function startChat(folder, options) {
  chats += 1
  const { updateWorktrees, writeWorktreeSettings } = await import(`../hooks/update-worktrees.js?chat=${chats}`)
  const { engine, seen } = standInClaudeCode(folder, options)
  return { engine, seen, writeWorktreeSettings, look: () => updateWorktrees(engine) }
}

function makeRepository(test, { settings, committedFiles = {} }) {
  const home = realpathSync.native(mkdtempSync(`${tmpdir()}/update-worktrees-`)).replaceAll("\\", "/")
  test.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
  const main = `${home}/main`
  const git = (cwd, ...commandArguments) => {
    const options = ["-c", "user.name=Made Up", "-c", "user.email=made-up@example.com"]
    const { status, stdout, stderr } = spawnSync("git", [...options, ...commandArguments], { cwd, encoding: "utf8", windowsHide: true })
    assert.equal(status, 0, stderr)
    return stdout.trim()
  }
  writeText(`${main}/README.md`, "A made-up project\n")
  for (const [path, text] of Object.entries(committedFiles)) writeText(`${main}/${path}`, text)
  git(main, "init", "--quiet")
  git(main, "add", "--all", "--force")
  git(main, "commit", "--quiet", "--message", "Start")
  if (settings) writeJson(`${main}/${localSettings}`, settings)
  return {
    main,
    git,
    mainFile: `${main}/${localSettings}`,
    addWorktree(name) {
      const folder = `${home}/${name}`
      git(main, "worktree", "add", "--quiet", "-b", name, folder)
      return { folder, file: `${folder}/${localSettings}`, gitFolder: `${main}/.git/worktrees/${name}` }
    },
  }
}

const newMainSettingsIn = (repository) => `${repository.main}/.git/worktree-settings.new-main-settings`
const textOf = (path) => readFileSync(path, "utf8")
const allowing = (...rules) => ({ permissions: { allow: rules } })
const [aMinute, anHour] = [60_000, 3_600_000]
/** Saves settings as if it happened at that time. */
function saveAt(file, settings, time) {
  writeJson(file, settings)
  utimesSync(file, time / 1000, time / 1000)
}

describe("worktrees and the main folder", { skip: process.platform !== "win32" && "the plugin does nothing outside Windows" }, () => {
  it("a change in the main folder reaches every worktree from a chat there", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const worktrees = [repository.addWorktree("one"), repository.addWorktree("two")]
    const chat = await startChat(repository.main)
    await chat.look()
    writeJson(repository.mainFile, { model: "sonnet" })
    const mainBefore = textOf(repository.mainFile)

    await chat.look()

    for (const { file } of worktrees) assert.deepEqual(readJson(file), { model: "sonnet" })
    assert.equal(textOf(repository.mainFile), mainBefore)
    assert.deepEqual(chat.seen.linesToPerson, [])
  })

  it("what is set in a worktree reaches the main folder and the other worktree, and leaves nothing behind", async (test) => {
    const repository = makeRepository(test, { settings: { env: { KEY: "made-up-key" }, ...allowing("Bash(npm test)", "Bash(git log *)") } })
    const [own, other] = [repository.addWorktree("own"), repository.addWorktree("other")]
    const [ownChat, otherChat] = [await startChat(own.folder), await startChat(other.folder)]
    // What just arrived counts as the worktree's once a second look has seen it there.
    for (const chat of [ownChat, otherChat, ownChat, otherChat]) await chat.look()
    const expected = { env: { KEY: "another-key" }, ...allowing("Bash(npm test)", "Bash(touch *)") }
    writeJson(own.file, expected)

    await ownChat.look()
    await otherChat.look()

    for (const file of [repository.mainFile, other.file]) assert.deepEqual(readJson(file), expected)
    for (const folder of [repository.main, own.folder, other.folder]) assert.equal(repository.git(folder, "status", "--porcelain"), "")
    for (const name of readdirSync(`${repository.main}/.git`, { recursive: true }).filter((path) => /worktree-settings\./.test(path))) {
      assert.match(name, /worktree-settings\.json$/)
      assert.doesNotMatch(textOf(`${repository.main}/.git/${name}`), /-key|touch|KEY/)
    }
    assert.deepEqual([...ownChat.seen.linesToPerson, ...otherChat.seen.linesToPerson], [])
  })

  it("the main folder wins when both changed the same, and the person is told once", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(worktree.folder)
    await chat.look()
    writeJson(worktree.file, { model: "haiku" })
    writeJson(repository.mainFile, { model: "sonnet" })

    for (const _look of ["first", "second"]) await chat.look()

    for (const file of [repository.mainFile, worktree.file]) assert.deepEqual(readJson(file), { model: "sonnet" })
    assert.deepEqual(chat.seen.linesToPerson, [`model changed both in ${worktree.file} and in the main folder. The main folder's value counts.`])
  })

  it("worktrees that send at the same moment all keep theirs", async (test) => {
    const repository = makeRepository(test, { settings: allowing("Bash(npm test)") })
    const worktrees = ["one", "two", "three"].map((name) => repository.addWorktree(name))
    const chats = []
    for (const { folder } of worktrees) chats.push(await startChat(folder))
    for (const chat of chats) await chat.look()
    worktrees.forEach(({ file }, index) => writeJson(file, allowing("Bash(npm test)", `Bash(approved-${index} *)`)))

    await Promise.all(chats.map((chat) => chat.look()))

    const expected = ["Bash(approved-0 *)", "Bash(approved-1 *)", "Bash(approved-2 *)", "Bash(npm test)"]
    assert.deepEqual(readJson(repository.mainFile).permissions.allow.sort(), expected)
    for (const chat of chats) await chat.look()
    for (const { file } of worktrees) assert.deepEqual(readJson(file).permissions.allow.sort(), expected)
  })

  it("a rule the person adds to the main folder's file while the plugin writes there is kept", async (test) => {
    const repository = makeRepository(test, { settings: allowing("Bash(npm test)") })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(worktree.folder)
    await chat.look()
    writeJson(worktree.file, allowing("Bash(npm test)", "Bash(touch *)"))
    const { write } = chat.engine.fs
    let isAdded = false
    chat.engine.fs.write = async (path, ...rest) => {
      const written = await write(path, ...rest)
      if (path === newMainSettingsIn(repository) && !isAdded) {
        isAdded = true
        writeJson(repository.mainFile, { made: "by hand", ...allowing("Bash(npm test)", "Bash(by hand)") })
      }
      return written
    }

    await chat.look()

    assert.ok(isAdded)
    assert.deepEqual(readJson(repository.mainFile), { made: "by hand", ...allowing("Bash(npm test)", "Bash(by hand)", "Bash(touch *)") })
  })

  it("an older file saved over what was just sent, or over what just arrived, loses nothing", async (test) => {
    const [before, approved] = [allowing("Bash(npm test)"), allowing("Bash(npm test)", "Bash(touch *)")]
    for (const from of ["main", "worktree"]) {
      const repository = makeRepository(test, { settings: before })
      const worktree = repository.addWorktree("login")
      const chat = await startChat(worktree.folder)
      await chat.look()
      const [changed, overwritten] = from === "worktree" ? [worktree.file, repository.mainFile] : [repository.mainFile, worktree.file]
      writeJson(changed, approved)
      await chat.look()
      // However long a look takes here, for the chat it's still the moment that file was saved, so it isn't settled.
      chat.engine.clock.now = async () => statSync(overwritten).mtimeMs
      await chat.look()
      assert.deepEqual(readJson(overwritten), approved)
      saveAt(overwritten, before, statSync(overwritten).mtimeMs + 100)

      await chat.look()

      for (const file of [repository.mainFile, worktree.file]) assert.deepEqual(readJson(file), approved, `changed in ${from}`)
    }
  })

  it("what is changed by hand after the chat that sent it closed counts, on either side", async (test) => {
    const [without, withRule] = [allowing("Bash(npm test)"), allowing("Bash(npm test)", "Bash(touch *)")]
    for (const [what, before, sent] of [["approved", without, withRule], ["removed", withRule, without]]) {
      const repository = makeRepository(test, { settings: before })
      const [worktree, other] = [repository.addWorktree("login"), repository.addWorktree("other")]
      for (const { folder } of [worktree, other]) await (await startChat(folder)).look()
      const start = Date.now()
      saveAt(worktree.file, sent, start + aMinute)
      await (await startChat(worktree.folder, { now: () => start + aMinute })).look()
      assert.deepEqual(readJson(repository.mainFile), sent, what)
      saveAt(repository.mainFile, before, start + 2 * aMinute)

      for (const { folder } of [worktree, other]) await (await startChat(folder, { now: () => start + anHour })).look()

      for (const file of [repository.mainFile, worktree.file, other.file]) assert.deepEqual(readJson(file), before, what)
    }
  })

  it("what never landed in the main folder still gets there after somebody else changed it", async (test) => {
    const repository = makeRepository(test, { settings: allowing("Bash(npm test)") })
    const worktree = repository.addWorktree("login")
    const closing = await startChat(worktree.folder)
    await closing.look()
    writeJson(worktree.file, allowing("Bash(npm test)", "Bash(touch *)"))
    closing.engine.fs.rename = async () => {
      throw new Error("the chat closed")
    }
    await closing.look()
    const start = Date.now()
    saveAt(repository.mainFile, allowing("Bash(npm test)", "Bash(from elsewhere)"), start + aMinute)

    await (await startChat(worktree.folder, { now: () => start + anHour })).look()

    const expected = ["Bash(from elsewhere)", "Bash(npm test)", "Bash(touch *)"]
    for (const file of [repository.mainFile, worktree.file]) assert.deepEqual(readJson(file).permissions.allow.sort(), expected)
  })

  it("a removal in the main folder counts once a chat has seen there what it sent", async (test) => {
    const repository = makeRepository(test, { settings: allowing("Bash(npm test)") })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(repository.main)
    await chat.look()
    writeJson(worktree.file, allowing("Bash(npm test)", "Bash(touch *)"))
    await (await startChat(repository.main)).look()
    await chat.look()
    writeJson(repository.mainFile, allowing("Bash(npm test)"))

    await chat.look()

    for (const file of [repository.mainFile, worktree.file]) assert.deepEqual(readJson(file), allowing("Bash(npm test)"))
  })

  it("an approval from before worktrees sent anything is still only there", async (test) => {
    const repository = makeRepository(test, { settings: allowing("Bash(npm test)") })
    const worktree = repository.addWorktree("login")
    await (await startChat(worktree.folder)).look()
    const notePath = `${worktree.gitFolder}/worktree-settings.json`
    const { salt, lastCopied, toldClashes } = readJson(notePath)
    writeText(notePath, JSON.stringify({ salt, lastCopied, toldClashes }))
    writeJson(worktree.file, allowing("Bash(npm test)", "Bash(touch *)"))
    const mainBefore = textOf(repository.mainFile)

    for (const folder of [worktree.folder, repository.main]) await (await startChat(folder)).look()

    assert.equal(textOf(repository.mainFile), mainBefore)
    assert.deepEqual(readJson(worktree.file), allowing("Bash(npm test)", "Bash(touch *)"))
  })

  it("settings that come from a branch never reach the main folder", async (test) => {
    const committed = allowing("Bash(from the branch)")
    for (const when of ["switched", "switching", "taken out of git again", "committed in the main folder"]) {
      const repository = makeRepository(test, { settings: allowing("Bash(npm test)") })
      const { git, main } = repository
      const worktree = repository.addWorktree("login")
      const chat = await startChat(worktree.folder)
      await chat.look()
      const mainBefore = textOf(repository.mainFile)
      writeJson(worktree.file, committed)
      if (when === "switching") writeText(`${worktree.gitFolder}/index.lock`, "")
      else if (when === "committed in the main folder") git(main, "add", "--force", localSettings)
      else git(worktree.folder, "add", "--force", localSettings)
      await chat.look()
      if (when === "taken out of git again") {
        git(worktree.folder, "rm", "--quiet", "--cached", localSettings)
        await (await startChat(worktree.folder)).look()
      }

      assert.equal(textOf(repository.mainFile), mainBefore, when)
      assert.ok(!existsSync(newMainSettingsIn(repository)), when)
    }
  })

  /** A branch whose newest commit adds the settings file, on top of an ordinary one. */
  function addBranchWithSettings({ git, main }, settings) {
    git(main, "worktree", "add", "--quiet", "-b", "theirs", "../author")
    const author = `${main}/../author`
    writeText(`${author}/new.txt`, "new\n")
    git(author, "add", "new.txt")
    git(author, "commit", "--quiet", "--message", "Something else")
    writeJson(`${author}/${localSettings}`, settings)
    git(author, "add", "--force", localSettings)
    git(author, "commit", "--quiet", "--message", "Commit local settings")
    git(main, "worktree", "remove", "--force", author)
  }

  it("settings a branch left in a worktree while no chat was looking stay there", async (test) => {
    const [mine, theirs] = [allowing("Bash(npm test)"), allowing("Bash(from the branch)")]
    for (const [how, leaveBehind, branch = "theirs"] of [
      ["taken out in a commit", (git) => (git("rm", "--quiet", "--cached", localSettings), git("commit", "--quiet", "--message", "Take them out"))],
      ["reset to before", (git) => git("reset", "--quiet", "HEAD~1")],
      ["reset to before, and git's log gone", (git, worktree) => (git("reset", "--quiet", "HEAD~1"), rmSync(`${worktree.gitFolder}/logs/HEAD`))],
      ["taken out of a merge before its commit", (git) => (git("merge", "--quiet", "--no-ff", "--no-commit", "theirs"), git("rm", "--quiet", "--cached", localSettings), git("commit", "--quiet", "--message", "Merge")), "login"],
      ["taken out of a squashed merge", (git) => (git("merge", "--quiet", "--squash", "theirs"), git("reset", "--quiet")), "login"],
      ["taken out of a cherry-pick", (git) => (git("cherry-pick", "--no-commit", "theirs"), git("reset", "--quiet")), "login"],
    ]) {
      const repository = makeRepository(test, { settings: mine })
      addBranchWithSettings(repository, theirs)
      const worktree = repository.addWorktree("login")
      await (await startChat(worktree.folder)).look()
      const mainBefore = textOf(repository.mainFile)
      const git = (...commandArguments) => repository.git(worktree.folder, ...commandArguments)
      git("switch", "--quiet", branch)
      if (branch === "login") rmSync(worktree.file)
      leaveBehind(git, worktree)
      assert.deepEqual(readJson(worktree.file), theirs)

      for (const folder of [worktree.folder, repository.main]) await (await startChat(folder)).look()

      assert.equal(textOf(repository.mainFile), mainBefore, how)
      assert.deepEqual(readJson(worktree.file).permissions.allow, ["Bash(from the branch)", "Bash(npm test)"], how)

      writeJson(worktree.file, allowing("Bash(from the branch)", "Bash(npm test)", "Bash(touch *)"))
      await (await startChat(worktree.folder)).look()
      assert.deepEqual(readJson(repository.mainFile), allowing("Bash(npm test)", "Bash(touch *)"), how)
    }
  })

  it("an approval travels after commits and branches without settings, and after one with them that left nothing", async (test) => {
    const repository = makeRepository(test, { settings: allowing("Bash(npm test)") })
    addBranchWithSettings(repository, allowing("Bash(from the branch)"))
    const worktree = repository.addWorktree("login")
    const git = (...commandArguments) => repository.git(worktree.folder, ...commandArguments)
    await (await startChat(worktree.folder)).look()
    git("commit", "--quiet", "--allow-empty", "--message", "Go on")
    git("switch", "--quiet", "--detach", "theirs~1")
    writeJson(worktree.file, allowing("Bash(npm test)", "Bash(touch *)"))
    await (await startChat(worktree.folder)).look()
    assert.deepEqual(readJson(repository.mainFile), allowing("Bash(npm test)", "Bash(touch *)"))

    git("switch", "--quiet", "theirs")
    git("switch", "--quiet", "login")
    assert.ok(!existsSync(worktree.file))
    await (await startChat(worktree.folder)).look()
    writeJson(worktree.file, allowing("Bash(npm test)", "Bash(touch *)", "Bash(mkdir *)"))
    await (await startChat(worktree.folder)).look()
    assert.deepEqual(readJson(repository.mainFile), allowing("Bash(npm test)", "Bash(touch *)", "Bash(mkdir *)"))
  })

  it("a branch with settings in the main folder changes nothing in the worktrees, also after switching back", async (test) => {
    const mine = allowing("Bash(npm test)")
    const repository = makeRepository(test, { settings: mine })
    addBranchWithSettings(repository, allowing("Bash(from the branch)"))
    const [one, two] = [repository.addWorktree("one"), repository.addWorktree("two")]
    const back = repository.git(repository.main, "branch", "--show-current")
    const chats = [await startChat(repository.main), await startChat(one.folder)]
    for (const chat of chats) await chat.look()

    for (const branch of ["theirs", back]) {
      repository.git(repository.main, "switch", "--quiet", branch)
      for (const chat of chats) await chat.look()
      for (const { file } of [one, two]) assert.deepEqual(readJson(file), mine, `on ${branch}`)
    }
  })

  it("a branch that was in the main folder only while a chat looked changes nothing in the worktree", async (test) => {
    const mine = allowing("Bash(npm test)")
    const repository = makeRepository(test, { settings: mine })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(worktree.folder)
    await chat.look()
    writeJson(repository.mainFile, allowing("Bash(from the branch)"))
    const { read } = chat.engine.fs
    let isBack = false
    chat.engine.fs.read = async (path) => {
      const text = await read(path)
      if (path === repository.mainFile && !isBack) {
        isBack = true
        writeJson(repository.mainFile, { made: "after switching back", ...mine })
      }
      return text
    }

    await chat.look()

    assert.ok(isBack)
    assert.deepEqual(readJson(worktree.file), { made: "after switching back", ...mine })
  })

  it("a worktree's file that changes just before the move is looked at again first", async (test) => {
    const repository = makeRepository(test, { settings: allowing("Bash(npm test)") })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(worktree.folder)
    await chat.look()
    writeJson(worktree.file, allowing("Bash(npm test)", "Bash(first *)"))
    const { write } = chat.engine.fs
    let isChanged = false
    chat.engine.fs.write = async (path, ...rest) => {
      if (path === newMainSettingsIn(repository) && !isChanged) {
        isChanged = true
        writeJson(worktree.file, allowing("Bash(npm test)", "Bash(second thoughts *)"))
      }
      return write(path, ...rest)
    }

    await chat.look()

    assert.ok(isChanged)
    assert.deepEqual(readJson(repository.mainFile), allowing("Bash(npm test)", "Bash(second thoughts *)"))
  })

  it("a git lock that stays is told once, and what waited for it travels after it", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(worktree.folder)
    await chat.look()
    writeJson(worktree.file, { model: "haiku" })
    const lock = `${worktree.gitFolder}/index.lock`
    writeText(lock, "")
    await chat.look()
    assert.deepEqual(chat.seen.linesToPerson, [])
    utimesSync(lock, Date.now() / 1000 - 120, Date.now() / 1000 - 120)

    for (const _look of ["first", "second"]) await chat.look()

    assert.equal(chat.seen.linesToPerson.length, 1)
    assert.ok(chat.seen.linesToPerson[0].includes(lock), chat.seen.linesToPerson[0])
    assert.deepEqual(readJson(repository.mainFile), { model: "opus" })
    rmSync(lock)
    await chat.look()
    assert.deepEqual(readJson(repository.mainFile), { model: "haiku" })
  })

  it("a temporary file that can't be removed doesn't hold up what travels", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(worktree.folder)
    await chat.look()
    chat.engine.fs.remove = async () => {
      throw new Error("EPERM")
    }
    writeJson(worktree.file, { model: "haiku" })
    await chat.look()
    assert.deepEqual(readJson(repository.mainFile), { model: "haiku" })
    await chat.look()
    assert.deepEqual(chat.seen.linesToPerson, [])
    const leftBehind = newMainSettingsIn(repository)
    writeText(leftBehind, "{}")
    utimesSync(leftBehind, Date.now() / 1000 - 60, Date.now() / 1000 - 60)
    writeJson(repository.mainFile, { model: "sonnet" })

    for (const _look of ["first", "second"]) await chat.look()

    assert.deepEqual(readJson(worktree.file), { model: "sonnet" })
    assert.deepEqual(chat.seen.linesToPerson, [`${leftBehind} was left behind by a chat that closed, and can't be removed: EPERM`])
  })

  it("a branch switched just before the move leaves the main folder's file alone", async (test) => {
    const repository = makeRepository(test, { settings: allowing("Bash(npm test)") })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(worktree.folder)
    await chat.look()
    const mainBefore = textOf(repository.mainFile)
    writeJson(worktree.file, allowing("Bash(npm test)", "Bash(touch *)"))
    const { write } = chat.engine.fs
    chat.engine.fs.write = async (path, ...rest) => {
      if (path === newMainSettingsIn(repository)) repository.git(worktree.folder, "add", "--force", localSettings)
      return write(path, ...rest)
    }

    await chat.look()

    assert.equal(textOf(repository.mainFile), mainBefore)
    assert.ok(!existsSync(newMainSettingsIn(repository)))
  })

  it("a main folder that can't be written is told once, leaves nothing behind and gets it later", async (test) => {
    const repository = makeRepository(test, { settings: allowing("Bash(npm test)") })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(worktree.folder)
    await chat.look()
    writeJson(worktree.file, allowing("Bash(npm test)", "Bash(made-up-secret)"))
    const { rename } = chat.engine.fs
    chat.engine.fs.rename = async () => {
      throw new Error("EPERM")
    }
    for (const _look of ["first", "second"]) await chat.look()
    assert.deepEqual(readJson(repository.mainFile), allowing("Bash(npm test)"))
    assert.ok(!existsSync(newMainSettingsIn(repository)))
    assert.deepEqual(chat.seen.linesToPerson, [`What you set in ${worktree.file} hasn't reached the main folder yet: EPERM`])
    chat.engine.fs.rename = rename

    await chat.look()

    assert.deepEqual(readJson(repository.mainFile), allowing("Bash(npm test)", "Bash(made-up-secret)"))
  })

  it("what a chat left behind when it was closed halfway is removed, and what another chat is making isn't", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const path = newMainSettingsIn(repository)
    writeText(path, "{}")
    const chat = await startChat(repository.main)
    await chat.look()
    assert.ok(existsSync(path))
    const aMinuteAgo = Date.now() / 1000 - 60
    utimesSync(path, aMinuteAgo, aMinuteAgo)

    await chat.look()

    assert.ok(!existsSync(path))
  })

  it("an emptied or deleted settings file in a worktree removes nothing from the main folder", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(worktree.folder)
    await chat.look()
    for (const lose of [() => writeText(worktree.file, "{}"), () => rmSync(worktree.file)]) {
      // What just arrived counts as the worktree's once a second look has seen it there.
      await chat.look()
      lose()
      await chat.look()
      for (const file of [repository.mainFile, worktree.file]) assert.deepEqual(readJson(file), { model: "opus" })
    }
  })

  it("reads nothing and starts nothing while both files are as they were", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const worktree = repository.addWorktree("login")
    for (const folder of [repository.main, worktree.folder]) {
      const chat = await startChat(folder)
      await chat.look()
      await chat.look()
      const { filesRead, processesStarted } = chat.seen
      await chat.look()
      assert.deepEqual([chat.seen.filesRead, chat.seen.processesStarted], [filesRead, processesStarted])
    }
  })

  it("a copy git's hook made follows the main folder, one that was changed before the first chat doesn't", async (test) => {
    const repository = makeRepository(test, { settings: { model: "sonnet" } })
    for (const [name, sinceCopied, expected] of [["untouched", "opus", "sonnet"], ["changed", "haiku", "haiku"]]) {
      const worktree = repository.addWorktree(name)
      writeJson(worktree.file, { model: "opus" })
      writeText(`${worktree.gitFolder}/worktree-settings.copied`, `${repository.git(worktree.folder, "hash-object", "--no-filters", localSettings)}\n`)
      writeJson(worktree.file, { model: sinceCopied })

      await (await startChat(worktree.folder)).look()

      assert.deepEqual(readJson(worktree.file), { model: expected }, name)
    }
  })

  it("a file that is gone comes back and stays out of git status, a worktree that is gone doesn't", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const [gone, withoutFile] = [repository.addWorktree("gone"), repository.addWorktree("without-file")]
    await (await startChat(repository.main)).look()
    rmSync(gone.folder, { recursive: true })
    rmSync(withoutFile.file)

    await (await startChat(repository.main)).look()

    assert.deepEqual(readJson(withoutFile.file), { model: "opus" })
    assert.equal(repository.git(withoutFile.folder, "status", "--porcelain"), "")
    assert.ok(!existsSync(gone.folder))
  })

  it("an emptied main file empties no worktree, and one that never had anything gets what is approved", async (test) => {
    const emptied = makeRepository(test, { settings: { model: "opus" } })
    const worktrees = [emptied.addWorktree("one"), emptied.addWorktree("two")]
    const chat = await startChat(emptied.main)
    await chat.look()
    writeText(emptied.mainFile, "{}")
    await chat.look()
    for (const { file } of worktrees) assert.deepEqual(readJson(file), { model: "opus" })

    const neverFilled = makeRepository(test, { settings: {} })
    const worktree = neverFilled.addWorktree("login")
    await (await startChat(worktree.folder)).look()
    writeJson(worktree.file, allowing("Bash(touch *)"))
    await (await startChat(worktree.folder)).look()
    assert.deepEqual(readJson(neverFilled.mainFile), allowing("Bash(touch *)"))
  })

  it("a missing main file changes nothing", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(worktree.folder)
    await chat.look()
    const before = textOf(worktree.file)
    rmSync(repository.mainFile)

    await chat.look()

    assert.equal(textOf(worktree.file), before)
    assert.ok(!existsSync(repository.mainFile))
  })

  it("a new main file after a lost or emptied one takes nothing out of any worktree, whichever chat looked", async (test) => {
    const plugin = { enabledPlugins: { "worktree-settings@made-up": true } }
    for (const [how, lose] of [["lost", (file) => rmSync(file)], ["emptied", (file) => writeText(file, "{}")], ["blank", (file) => writeText(file, "\uFEFF\n")]]) {
      for (const switchedOn of [plugin, {}]) {
        const repository = makeRepository(test, { settings: { ...switchedOn, ...allowing("Bash(npm test)") } })
        const [looks, looked, copied] = ["looks", "looked", "copied"].map((name) => repository.addWorktree(name))
        for (const { folder } of [looks, looked]) await (await startChat(folder)).look()
        // As git's hook leaves it in a new worktree.
        writeText(copied.file, textOf(repository.mainFile))
        writeText(`${copied.gitFolder}/worktree-settings.copied`, repository.git(copied.folder, "hash-object", "--no-filters", localSettings))
        lose(repository.mainFile)
        let time = Date.now()
        const chat = await startChat(looks.folder, { now: () => time })
        await chat.look()
        time += aMinute
        await chat.look()
        const newMain = { ...switchedOn, ...allowing("Bash(touch *)") }
        writeJson(repository.mainFile, newMain)

        for (const { folder, file } of [looks, looked, copied]) {
          await (await startChat(folder)).look()
          assert.deepEqual(readJson(file).permissions.allow, ["Bash(npm test)", "Bash(touch *)"], how)
        }
        assert.deepEqual(readJson(repository.mainFile), newMain, how)
      }
    }
  })

  it("an approval after the main file was emptied travels, and the ones from before stay in each worktree", async (test) => {
    const repository = makeRepository(test, { settings: allowing("Bash(npm test)") })
    const [one, two] = [repository.addWorktree("one"), repository.addWorktree("two")]
    await (await startChat(repository.main)).look()
    writeText(repository.mainFile, "{}")
    await (await startChat(one.folder)).look()
    writeJson(one.file, allowing("Bash(npm test)", "Bash(touch *)"))

    for (const { folder } of [one, two]) await (await startChat(folder)).look()

    assert.deepEqual(readJson(repository.mainFile), allowing("Bash(touch *)"))
    assert.deepEqual(readJson(two.file), allowing("Bash(npm test)", "Bash(touch *)"))
  })

  it("an approval that is taken back goes everywhere, also when the older text was committed once", async (test) => {
    const before = allowing("Bash(npm test)")
    const repository = makeRepository(test, { settings: before })
    const worktree = repository.addWorktree("login")
    writeJson(worktree.file, before)
    repository.git(worktree.folder, "hash-object", "-w", localSettings)
    await (await startChat(worktree.folder)).look()
    for (const settings of [allowing("Bash(npm test)", "Bash(touch *)"), before]) {
      writeJson(worktree.file, settings)
      await (await startChat(worktree.folder)).look()
    }

    for (const file of [repository.mainFile, worktree.file]) assert.deepEqual(readJson(file), before)
  })

  it("an approval travels to an empty main file while a new worktree wasn't opened yet", async (test) => {
    const repository = makeRepository(test, { settings: {} })
    const [one, unopened] = [repository.addWorktree("one"), repository.addWorktree("unopened")]
    await (await startChat(one.folder)).look()
    writeText(unopened.file, textOf(repository.mainFile))
    writeText(`${unopened.gitFolder}/worktree-settings.copied`, repository.git(unopened.folder, "hash-object", "--no-filters", localSettings))
    writeJson(one.file, allowing("Bash(touch *)"))

    for (const { folder } of [one, unopened]) await (await startChat(folder)).look()

    for (const file of [repository.mainFile, unopened.file]) assert.deepEqual(readJson(file), allowing("Bash(touch *)"))
  })

  it("an approval that travelled stays when the main file is emptied before a chat saw it there", async (test) => {
    const repository = makeRepository(test, { settings: {} })
    const worktree = repository.addWorktree("login")
    const start = Date.now()
    await (await startChat(worktree.folder, { now: () => start })).look()
    writeJson(worktree.file, allowing("Bash(touch *)"))
    await (await startChat(worktree.folder, { now: () => start + aMinute })).look()
    assert.deepEqual(readJson(repository.mainFile), allowing("Bash(touch *)"))
    saveAt(repository.mainFile, {}, start + anHour)

    await (await startChat(worktree.folder, { now: () => start + 2 * anHour })).look()

    assert.deepEqual(readJson(worktree.file), allowing("Bash(touch *)"))
  })

  it("a file that starts with a byte order mark is read", async (test) => {
    const repository = makeRepository(test, {})
    writeText(repository.mainFile, `\uFEFF${JSON.stringify({ model: "opus" })}`)
    const worktree = repository.addWorktree("login")

    await (await startChat(worktree.folder)).look()

    assert.deepEqual(readJson(worktree.file), { model: "opus" })
  })

  it("a worktree that can't be written is told once and doesn't hold up the others", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const [readOnly, other] = [repository.addWorktree("read-only"), repository.addWorktree("other")]
    const chat = await startChat(repository.main)
    await chat.look()
    chmodSync(readOnly.file, 0o444)
    for (const model of ["sonnet", "haiku"]) {
      writeJson(repository.mainFile, { model })
      await chat.look()
      assert.deepEqual(readJson(other.file), { model })
    }

    assert.equal(chat.seen.linesToPerson.length, 1)
    assert.ok(chat.seen.linesToPerson[0].includes(readOnly.folder), chat.seen.linesToPerson[0])
    await chat.look()
    const { processesStarted } = chat.seen
    await chat.look()
    assert.equal(chat.seen.processesStarted, processesStarted)

    chmodSync(readOnly.file, 0o666)
    writeJson(repository.mainFile, { model: "opus" })
    await chat.look()
    chmodSync(readOnly.file, 0o444)
    writeJson(repository.mainFile, { model: "sonnet" })
    await chat.look()
    assert.equal(chat.seen.linesToPerson.length, 2)
  })

  it("a worktree of a bare repository called .git is left alone", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const bare = `${repository.main}/../bare`
    repository.git(repository.main, "clone", "--quiet", "--bare", ".", `${bare}/.git`)
    repository.git(`${bare}/.git`, "worktree", "add", "--quiet", "-b", "login", "../login")
    const chat = await startChat(`${bare}/login`)

    await chat.look()

    assert.ok(!existsSync(`${bare}/login/.claude`))
    assert.deepEqual(chat.seen.linesToPerson, [])
  })

  it("nothing travels to or from where git would show the settings", async (test) => {
    const shown = makeRepository(test, { settings: { model: "opus" }, committedFiles: { ".gitignore": `!/${localSettings}\n` } })
    const worktree = shown.addWorktree("login")
    const chat = await startChat(shown.main)
    await chat.look()
    assert.ok(!existsSync(worktree.file))
    assert.equal(chat.seen.linesToPerson.length, 1)

    const shownLater = makeRepository(test, { settings: { model: "opus" } })
    const approving = shownLater.addWorktree("login")
    const approvingChat = await startChat(approving.folder)
    await approvingChat.look()
    writeText(`${approving.folder}/.gitignore`, `!/${localSettings}\n`)
    writeJson(approving.file, { model: "opus", ...allowing("Bash(touch *)") })
    await approvingChat.look()
    assert.deepEqual(readJson(shownLater.mainFile), { model: "opus" })

    const switching = makeRepository(test, { settings: { model: "opus" } })
    const switched = switching.addWorktree("login")
    const chatBefore = await startChat(switching.main)
    await chatBefore.look()
    writeText(switched.file, "{}")
    switching.git(switched.folder, "add", "--force", localSettings)
    switching.git(switched.folder, "commit", "--quiet", "--message", "Commit local settings")
    writeJson(switching.mainFile, { model: "sonnet" })
    await chatBefore.look()
    assert.equal(textOf(switched.file), "{}")
  })

  it("a settings file that is committed is left alone, also when only the worktree's branch has it", async (test) => {
    const everywhere = makeRepository(test, { committedFiles: { [localSettings]: "{}" } })
    const onBranch = makeRepository(test, {})
    const committing = onBranch.addWorktree("login")
    writeText(committing.file, "{}")
    onBranch.git(committing.folder, "add", "--force", localSettings)
    onBranch.git(committing.folder, "commit", "--quiet", "--message", "Commit local settings")

    for (const [repository, worktree] of [[everywhere, everywhere.addWorktree("login")], [onBranch, committing]]) {
      writeJson(repository.mainFile, { model: "opus" })
      for (const folder of [repository.main, worktree.folder]) {
        await (await startChat(folder)).look()
        assert.equal(textOf(worktree.file), "{}", `from ${folder}`)
      }
    }
  })

  it("an unreadable file on either side is told once, stops both ways and goes on when it reads again", async (test) => {
    for (const halfWritten of ['{"model": "op', "", "null"]) {
      for (const side of ["main", "worktree"]) {
        const repository = makeRepository(test, { settings: { model: "opus" } })
        const worktree = repository.addWorktree("login")
        const chat = await startChat(worktree.folder)
        await chat.look()
        // Every file was saved just now.
        chat.engine.clock.now = async () => statSync(repository.mainFile).mtimeMs
        const broken = side === "main" ? repository.mainFile : worktree.file
        const whole = side === "main" ? worktree.file : repository.mainFile
        writeText(broken, halfWritten)
        const wholeBefore = textOf(whole)

        for (const extra of ["", " "]) {
          writeText(broken, halfWritten + extra)
          await chat.look()
          assert.deepEqual([textOf(broken), textOf(whole)], [halfWritten + extra, wholeBefore])
        }
        assert.deepEqual(chat.seen.linesToPerson, [`${broken} can't be read as settings. Worktrees follow the main folder again once it can.`])

        writeJson(worktree.file, { model: "opus" })
        writeJson(repository.mainFile, { model: "sonnet" })
        await chat.look()
        assert.deepEqual(readJson(worktree.file), { model: "sonnet" })
      }
    }
  })

  it("an approval saved while the plugin writes is kept", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(worktree.folder)
    await chat.look()
    writeJson(repository.mainFile, { model: "sonnet" })
    const { write } = chat.engine.fs
    let isSaved = false
    chat.engine.fs.write = async (path, ...rest) => {
      if (path === worktree.file && !isSaved) {
        isSaved = true
        writeJson(worktree.file, { model: "opus", ...allowing("Bash(touch *)") })
      }
      return write(path, ...rest)
    }

    await chat.look()

    assert.deepEqual(readJson(worktree.file), { model: "sonnet", ...allowing("Bash(touch *)") })
  })

  it("a worktree still follows when another chat updates it while this one looks", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus", ...allowing("Bash(touch *)") } })
    const worktree = repository.addWorktree("login")
    await (await startChat(worktree.folder)).look()
    writeJson(repository.mainFile, { model: "haiku", ...allowing("Bash(touch *)") })
    const [chat, otherChat] = [await startChat(repository.main), await startChat(worktree.folder)]
    const { read } = chat.engine.fs
    let hasOtherLooked = false
    chat.engine.fs.read = async (path) => {
      const text = await read(path)
      if (path === worktree.file && !hasOtherLooked) {
        hasOtherLooked = true
        await otherChat.look()
      }
      return text
    }
    await chat.look()
    writeJson(repository.mainFile, { model: "sonnet" })

    await chat.look()

    assert.deepEqual(readJson(worktree.file), { model: "sonnet" })
  })

  it("a chat in the main folder comes back to a worktree others kept writing in", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const worktree = repository.addWorktree("login")
    const chat = await startChat(repository.main)
    await chat.look()
    writeJson(repository.mainFile, { model: "sonnet" })
    const { write } = chat.engine.fs
    let refused = 0
    chat.engine.fs.write = async (path, ...rest) => {
      if (path !== worktree.file) return write(path, ...rest)
      refused += 1
      return { isSet: false }
    }
    await chat.look()
    assert.equal(refused, 3)
    chat.engine.fs.write = write

    await chat.look()

    assert.deepEqual(readJson(worktree.file), { model: "sonnet" })
  })

  it("a chat that ends halfway leaves a worktree that still follows", async (test) => {
    for (const settingsWereWritten of [false, true]) {
      const repository = makeRepository(test, { settings: { model: "opus" } })
      const worktree = repository.addWorktree("login")
      await (await startChat(worktree.folder)).look()
      writeJson(repository.mainFile, { model: "sonnet" })
      const ending = await startChat(worktree.folder)
      const { write } = ending.engine.fs
      ending.engine.fs.write = async (path, ...rest) => {
        const written = path !== worktree.file || settingsWereWritten ? await write(path, ...rest) : undefined
        if (path === worktree.file) throw new Error("the chat ended")
        return written
      }
      await ending.look()
      assert.match(ending.seen.linesToPerson[0], /the chat ended/)

      writeJson(repository.mainFile, { model: "haiku" })
      await (await startChat(worktree.folder)).look()

      assert.deepEqual(readJson(worktree.file), { model: "haiku" }, `settings written: ${settingsWereWritten}`)
    }
  })

  it("a worktree's file that is the main folder's under another name leaves it as it is", async (test) => {
    const withOddName = '{"env":{"__proto__":"made up"}}'
    for (const makeSameFile of [
      (repository, worktree) => symlinkSync(`${repository.main}/.claude`, `${worktree.folder}/.claude`, "junction"),
      (repository, worktree) => {
        writeText(worktree.file, "")
        rmSync(worktree.file)
        linkSync(repository.mainFile, worktree.file)
      },
    ]) {
      const repository = makeRepository(test, { settings: {} })
      writeText(repository.mainFile, withOddName)
      const worktree = repository.addWorktree("login")
      makeSameFile(repository, worktree)

      await (await startChat(worktree.folder)).look()

      assert.equal(textOf(repository.mainFile), withOddName)
    }
  })

  it("the place that writes a worktree's settings refuses the main folder's file", async (test) => {
    const repository = makeRepository(test, { settings: { model: "opus" } })
    const before = textOf(repository.mainFile)
    const { engine, writeWorktreeSettings } = await startChat(repository.main)
    const { version } = await engine.fs.stat(repository.mainFile)
    for (const folder of [repository.main, repository.main.toUpperCase()]) {
      await assert.rejects(writeWorktreeSettings(engine, { folder, mainFolder: repository.main }, "{}", version), /isn't written this way/)
    }
    assert.equal(textOf(repository.mainFile), before)
  })
})
