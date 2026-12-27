import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { followMainFolder, noteWritten } from "../hooks/follow-main-folder.js"

const allowing = (...rules) => ({ permissions: { allow: rules } })

/** The note after the plugin filled a worktree that had no settings of its own, and saw them there. */
async function noteOfCopy(settings) {
  const { worktreeSettings, note } = await followMainFolder(settings, {})
  assert.deepEqual(worktreeSettings, settings)
  return (await followMainFolder(settings, settings, note)).note
}

/** A note from the version in which nothing left the worktree. */
async function noteFromBefore(settings) {
  const { salt, lastCopied, toldClashes } = await noteOfCopy(settings)
  return { salt, lastCopied, toldClashes }
}

describe("a value the plugin put there", () => {
  it("follows a new default", async () => {
    const note = await noteOfCopy({ model: "opus" })
    const { worktreeSettings, clashes } = await followMainFolder({ model: "sonnet" }, { model: "opus" }, note)
    assert.deepEqual(worktreeSettings, { model: "sonnet" })
    assert.deepEqual(clashes, [])
  })

  it("counts as put there when a worktree without a note has the same", async () => {
    const { note } = await followMainFolder({ model: "opus" }, { model: "opus" })
    const { worktreeSettings } = await followMainFolder({ model: "sonnet" }, { model: "opus" }, note)
    assert.deepEqual(worktreeSettings, { model: "sonnet" })
  })

  it("isn't put back once it was removed in the worktree", async () => {
    const note = await noteOfCopy({ model: "opus", ...allowing("Bash(npm test)", "Bash(git log *)") })
    const { worktreeSettings, mainSettings } = await followMainFolder({ model: "opus", ...allowing("Bash(npm test)", "Bash(git log *)") }, allowing("Bash(git log *)"), note)
    assert.deepEqual(worktreeSettings, allowing("Bash(git log *)"))
    assert.deepEqual(mainSettings, allowing("Bash(git log *)"))
  })
})

describe("a value set in the worktree", () => {
  it("reaches the main folder, and follows it from then on", async () => {
    const changed = await followMainFolder({ model: "opus" }, { model: "sonnet" }, await noteOfCopy({ model: "opus" }))
    assert.deepEqual(changed.mainSettings, { model: "sonnet" })
    const seen = await followMainFolder(changed.mainSettings, changed.worktreeSettings, changed.note)
    assert.equal(seen.mainSettings, undefined)

    const { worktreeSettings, overruled } = await followMainFolder({ model: "haiku" }, seen.worktreeSettings, seen.note)

    assert.deepEqual(worktreeSettings, { model: "haiku" })
    assert.deepEqual(overruled, [])
  })

  it("gives way when the main folder changed too, and is named once", async () => {
    const [opus, sonnet, haiku] = ["opus", "sonnet", "haiku"].map((model) => ({ model }))
    for (const [what, copied, main, worktree] of [
      ["both changed", opus, haiku, sonnet],
      ["removed in the main folder", opus, {}, sonnet],
      ["removed in the worktree", opus, haiku, {}],
      ["new on both sides", {}, haiku, sonnet],
      ["of another shape", {}, { model: ["haiku"] }, sonnet],
    ]) {
      const withPort = (settings) => ({ env: { PORT: "1" }, ...settings })
      const first = await followMainFolder(withPort(main), withPort(worktree), await noteOfCopy(withPort(copied)))
      assert.deepEqual([first.worktreeSettings, first.mainSettings], [withPort(main), undefined], what)
      assert.deepEqual([first.overruled, first.clashes], [["model"], []], what)

      const second = await followMainFolder(withPort(main), first.worktreeSettings, first.note)
      assert.deepEqual([second.worktreeSettings, second.overruled], [withPort(main), []], what)
    }
  })

  it("stays when nobody knows where it came from, and is named once", async () => {
    const main = { model: "opus", env: { PORT: "1" } }
    const worktree = { model: "sonnet", env: { PORT: "2" } }
    const first = await followMainFolder(main, worktree)
    assert.deepEqual(first.worktreeSettings, worktree)
    assert.deepEqual(first.clashes, ["model", "env.PORT"])

    const second = await followMainFolder(main, first.worktreeSettings, first.note)
    assert.deepEqual(second.worktreeSettings, worktree)
    assert.deepEqual(second.clashes, [])
  })

  it("stays when only the worktree has it", async () => {
    const main = { env: { PORT: "1" } }
    const worktree = { env: { PORT: "1", ONLY_HERE: "yes" } }
    const first = await followMainFolder(main, worktree)
    const second = await followMainFolder(main, first.worktreeSettings, first.note)
    assert.deepEqual(second.worktreeSettings, worktree)
    assert.deepEqual([...first.clashes, ...second.clashes], [])
  })

  it("stays when the main folder has another shape for it", async () => {
    const inWorktreeAndMain = [
      [{ made: false }, { made: ["1.0.0"] }, "made"],
      [{ made: ["1.0.0"] }, { made: false }, "made"],
      [{ made: false }, { made: { up: "1.0.0" } }, "made.up"],
    ]
    for (const [worktree, main, name] of inWorktreeAndMain) {
      const { worktreeSettings, clashes } = await followMainFolder(main, worktree)
      assert.deepEqual(worktreeSettings, worktree)
      assert.deepEqual(clashes, [name])
    }
  })
})

it("a list where the order counts follows as a whole", async () => {
  const note = await noteOfCopy({ fallbackModel: ["opus", "sonnet"] })
  const { worktreeSettings } = await followMainFolder({ fallbackModel: ["haiku", "opus"] }, { fallbackModel: ["opus", "sonnet"] }, note)
  assert.deepEqual(worktreeSettings, { fallbackModel: ["haiku", "opus"] })
})

it("an item that is in a list twice stays there twice", async () => {
  const main = { made: { args: ["-g", "one", "-g", "two"] } }
  await noteOfCopy(main)
})

it("a missing variable is filled in", async () => {
  const { worktreeSettings } = await followMainFolder({ env: { PORT: "1", REGION: "north" } }, { env: { PORT: "1" } })
  assert.deepEqual(worktreeSettings, { env: { PORT: "1", REGION: "north" } })
})

describe("rules", () => {
  it("a new one in the main folder arrives, goes when it is removed there and can come again", async () => {
    const note = await noteOfCopy(allowing("Bash(npm test)"))
    const added = await followMainFolder(allowing("Bash(npm test)", "Bash(git log *)"), allowing("Bash(npm test)"), note)
    assert.deepEqual(added.worktreeSettings, allowing("Bash(npm test)", "Bash(git log *)"))

    const removed = await followMainFolder(allowing("Bash(git log *)"), added.worktreeSettings, added.note)
    assert.deepEqual(removed.worktreeSettings, allowing("Bash(git log *)"))

    const again = await followMainFolder(allowing("Bash(npm test)", "Bash(git log *)"), removed.worktreeSettings, removed.note)
    assert.deepEqual(again.worktreeSettings, allowing("Bash(git log *)", "Bash(npm test)"))
  })

  it("a new one arrives in a list the worktree has empty", async () => {
    const worktree = allowing()
    const { worktreeSettings } = await followMainFolder(allowing("Bash(npm test)"), worktree)
    assert.deepEqual(worktreeSettings, allowing("Bash(npm test)"))
    assert.deepEqual(worktree, allowing())
  })

  it("an empty list in the main folder arrives, unless the worktree has rules of its own", async () => {
    const filledIn = await followMainFolder({ availableModels: [] }, {})
    assert.deepEqual(filledIn.worktreeSettings, { availableModels: [] })

    const { worktreeSettings, clashes } = await followMainFolder(allowing(), allowing("Bash(touch *)"))
    assert.deepEqual(worktreeSettings, allowing("Bash(touch *)"))
    assert.deepEqual(clashes, [])
  })

  it("no empty list is left when the main folder drops the whole list", async () => {
    const note = await noteOfCopy({ model: "opus", availableModels: ["opus"] })
    const { worktreeSettings } = await followMainFolder({ model: "opus" }, { model: "opus", availableModels: ["opus"] }, note)
    assert.deepEqual(worktreeSettings, { model: "opus" })
  })

  it("new ones and removed ones on both sides all count", async () => {
    const note = await noteOfCopy(allowing("Bash(a)", "Bash(b)", "Bash(c)"))
    const main = allowing("Bash(a)", "Bash(b)", "Bash(from main)")
    const { worktreeSettings, mainSettings, clashes, overruled } = await followMainFolder(main, allowing("Bash(b)", "Bash(c)", "Bash(from worktree)"), note)
    assert.deepEqual(worktreeSettings, allowing("Bash(b)", "Bash(from worktree)", "Bash(from main)"))
    assert.deepEqual(mainSettings, allowing("Bash(b)", "Bash(from main)", "Bash(from worktree)"))
    assert.deepEqual(main, allowing("Bash(a)", "Bash(b)", "Bash(from main)"))
    assert.deepEqual([clashes, overruled], [[], []])
  })

  it("one the worktree had before its first note stays its own", async () => {
    let { worktreeSettings, note } = await followMainFolder({ model: "opus" }, allowing("Bash(touch *)"))
    for (const main of [{ model: "opus" }, { model: "opus", ...allowing("Bash(touch *)") }, { model: "opus" }]) {
      const next = await followMainFolder(main, worktreeSettings, note)
      ;({ worktreeSettings, note } = next)
      assert.deepEqual(worktreeSettings, { ...allowing("Bash(touch *)"), model: "opus" })
      assert.equal(next.mainSettings, undefined)
    }
  })

  it("one that was removed in the worktree and given again there counts in the main folder again", async () => {
    const denying = { permissions: { deny: ["Bash(rm *)"] } }
    const removed = await followMainFolder(denying, {}, await noteOfCopy(denying))
    assert.deepEqual(removed.mainSettings, {})
    const seen = await followMainFolder({}, {}, removed.note)
    const { mainSettings } = await followMainFolder({}, denying, seen.note)
    assert.deepEqual(mainSettings, denying)
  })

  it("one the worktree had first isn't put back once it was removed there", async () => {
    const own = await followMainFolder({}, allowing("Bash(touch *)"))
    const { worktreeSettings } = await followMainFolder(allowing("Bash(touch *)"), {}, own.note)
    assert.deepEqual(worktreeSettings, {})
  })
})

describe("a note from before worktrees sent anything", () => {
  it("keeps in the worktree what was changed there until the first look", async () => {
    const main = { model: "opus", env: { PORT: "1" }, ...allowing("Bash(npm test)") }
    const worktree = { model: "sonnet", ...allowing("Bash(npm test)", "Bash(touch *)") }
    let note = await noteFromBefore(main)
    for (const look of ["first", "second"]) {
      const next = await followMainFolder(main, worktree, note)
      assert.deepEqual([next.worktreeSettings, next.mainSettings], [worktree, undefined], `${look} look`)
      ;({ note } = next)
    }
    const later = await followMainFolder(main, { ...worktree, ...allowing("Bash(npm test)", "Bash(touch *)", "Bash(mkdir *)") }, note)
    assert.deepEqual(later.mainSettings, { ...main, ...allowing("Bash(npm test)", "Bash(mkdir *)") })
  })
})

describe("an older picture saved over", () => {
  const [old, approved] = [allowing("Bash(a)"), allowing("Bash(a)", "Bash(b)")]

  it("a change just sent: it's sent again until it is seen in a settled file", async () => {
    for (const [what, before, after] of [["new", old, approved], ["removed", approved, old], ["changed", { model: "opus" }, { model: "haiku" }]]) {
      let next = await followMainFolder(before, after, await noteOfCopy(before))
      for (const main of [before, after, before]) {
        next = await followMainFolder(main, after, next.note, { now: 1000, mainSavedAt: 1000 })
        assert.deepEqual(next.worktreeSettings, after, what)
        assert.deepEqual(next.mainSettings, main === before ? after : undefined, what)
      }

      const seen = await followMainFolder(after, after, next.note)
      const takenBack = await followMainFolder(before, after, seen.note)
      assert.deepEqual([takenBack.worktreeSettings, takenBack.mainSettings], [before, undefined], what)
    }
  })

  it("a change just copied: it's copied again and isn't removed from the main folder", async () => {
    const filled = await followMainFolder(old, {})
    const approvedMeanwhile = await followMainFolder(old, allowing("Bash(x)"), filled.note)
    assert.deepEqual(approvedMeanwhile.worktreeSettings, allowing("Bash(x)", "Bash(a)"))
    assert.deepEqual(approvedMeanwhile.mainSettings, allowing("Bash(a)", "Bash(x)"))

    const copied = await followMainFolder(approved, old, await noteOfCopy(old))
    const unsettled = await followMainFolder(approved, approved, copied.note, { now: 1000, worktreeSavedAt: 1000 })
    const { worktreeSettings, mainSettings } = await followMainFolder(approved, old, unsettled.note)
    assert.deepEqual([worktreeSettings, mainSettings], [approved, undefined])
  })
})

describe("a file saved well after a change was written there", () => {
  const [before, after] = [allowing("Bash(a)"), allowing("Bash(a)", "Bash(b)")]
  const [writtenAt, atOnce, later] = [10_000, 10_500, 60_000]

  it("has what the person wants there, though nobody saw the change arrive", async () => {
    for (const [what, from, to] of [["new", before, after], ["removed", after, before]]) {
      for (const [savedAt, expected] of [[atOnce, to], [later, from]]) {
        const sent = await followMainFolder(from, to, await noteOfCopy(from))
        const inMain = await followMainFolder(from, to, noteWritten(sent.note, "sent", writtenAt), { now: later, mainSavedAt: savedAt })
        assert.deepEqual([inMain.worktreeSettings, inMain.mainSettings ?? from], [expected, expected], `${what}, sent, saved at ${savedAt}`)

        const arrived = await followMainFolder(to, from, await noteOfCopy(from))
        const inWorktree = await followMainFolder(to, from, noteWritten(arrived.note, "arrived", writtenAt), { now: later, worktreeSavedAt: savedAt })
        assert.deepEqual([inWorktree.worktreeSettings, inWorktree.mainSettings ?? to], [expected, expected], `${what}, arrived, saved at ${savedAt}`)
      }
    }
  })
})

describe("while the worktree keeps its changes", () => {
  const keeping = { keepsChanges: true }

  it("they stay there, the rest still arrives, and after it only new ones reach the main folder", async () => {
    const main = { model: "opus", ...allowing("Bash(a)", "Bash(b)") }
    const worktree = { model: "haiku", ...allowing("Bash(b)", "Bash(kept)") }
    const kept = await followMainFolder(main, worktree, await noteOfCopy(main), keeping)
    assert.deepEqual([kept.worktreeSettings, kept.mainSettings], [worktree, undefined])
    assert.deepEqual([kept.clashes, kept.overruled], [["model"], []])

    const changedMain = { model: "sonnet", ...allowing("Bash(a)", "Bash(b)", "Bash(from main)") }
    const arrived = await followMainFolder(changedMain, worktree, kept.note, keeping)
    const withArrived = { model: "haiku", ...allowing("Bash(b)", "Bash(kept)", "Bash(from main)") }
    assert.deepEqual([arrived.worktreeSettings, arrived.mainSettings], [withArrived, undefined])

    const seen = await followMainFolder(changedMain, withArrived, arrived.note)
    assert.deepEqual([seen.worktreeSettings, seen.mainSettings], [withArrived, undefined])
    const withNew = { model: "haiku", ...allowing("Bash(b)", "Bash(kept)", "Bash(from main)", "Bash(new)") }
    const { worktreeSettings, mainSettings } = await followMainFolder(changedMain, withNew, seen.note)
    assert.deepEqual([worktreeSettings, mainSettings], [withNew, { model: "sonnet", ...allowing("Bash(a)", "Bash(b)", "Bash(from main)", "Bash(new)") }])
  })

  it("one that was sent before but isn't in the main folder stays too, and is never sent again", async () => {
    for (const [what, before, after] of [
      ["new", allowing("Bash(a)"), allowing("Bash(a)", "Bash(b)")],
      ["removed", allowing("Bash(a)", "Bash(b)"), allowing("Bash(a)")],
      ["changed", { model: "opus" }, { model: "haiku" }],
    ]) {
      let next = await followMainFolder(before, after, await noteOfCopy(before))
      assert.deepEqual(next.mainSettings, after, what)
      for (const options of [keeping, keeping, {}]) {
        next = await followMainFolder(before, after, next.note, options)
        assert.deepEqual([next.worktreeSettings, next.mainSettings], [after, undefined], what)
      }
    }
  })
})

it("plugin options stay in the worktree that has them, and still arrive from the main folder", async () => {
  const options = (keep) => ({ pluginConfigs: { "made-up@list": { options: { keep } } } })
  for (const [copied, worktree] of [[{}, options(true)], [options(false), options(true)], [options(false), {}]]) {
    const main = { model: "opus", ...copied }
    const { worktreeSettings, mainSettings } = await followMainFolder(main, { model: "haiku", ...worktree }, await noteOfCopy(main))
    assert.deepEqual([worktreeSettings, mainSettings], [{ model: "haiku", ...worktree }, { ...main, model: "haiku" }])
  }
  const arriving = await followMainFolder(options(true), options(false), await noteOfCopy(options(false)))
  assert.deepEqual(arriving.worktreeSettings, options(true))
})

describe("the main folder's settings change in one place only", () => {
  // JSON.parse keeps __proto__ as an ordinary key, a literal doesn't.
  const parse = (text) => JSON.parse(text)
  const unknown = '"made":{"list":[[],{},[1,[2]],null,"x","x"],"none":[],"nothing":{},"__proto__":{"deep":null}}'

  it("everything else keeps its value and its place", async () => {
    const main = parse(`{"permissions":{"allow":["Bash(a)"],"ask":[]},${unknown},"env":{"PORT":"1","KEY":"k"}}`)
    const worktree = parse(`{"env":{"PORT":"2","KEY":"k"},"permissions":{"ask":[],"allow":["Bash(a)","Bash(b)"]},${unknown}}`)
    const { mainSettings } = await followMainFolder(main, worktree, await noteOfCopy(main))
    assert.equal(JSON.stringify(mainSettings), `{"permissions":{"allow":["Bash(a)","Bash(b)"],"ask":[]},${unknown},"env":{"PORT":"2","KEY":"k"}}`)
  })

  it("empty lists, lists with doubles and other shapes", async () => {
    for (const [before, worktree, main, expected] of [
      [allowing("a"), allowing(), allowing("a"), allowing()],
      [allowing("a"), {}, allowing("a"), {}],
      [allowing("a"), allowing(), allowing("a", "b"), allowing("b")],
      [allowing(), allowing("a"), allowing(), allowing("a")],
      [{ made: ["a", "a"] }, { made: ["a"] }, { made: ["a", "a"] }, { made: ["a"] }],
      [{ made: ["a"] }, { made: false }, { made: ["a"] }, { made: false }],
      [{ made: false }, { made: { up: "a" } }, { made: false }, { made: { up: "a" } }],
      [{ made: { up: "a" } }, { made: ["a"] }, { made: { up: "a" } }, { made: ["a"] }],
      [{ made: ["a"] }, { made: { up: "a" } }, { made: ["a"] }, { made: { up: "a" } }],
      [{ fallbackModel: ["a", "b"] }, { fallbackModel: ["b", "a"] }, { fallbackModel: ["a", "b"] }, { fallbackModel: ["b", "a"] }],
    ]) {
      const sent = await followMainFolder(main, worktree, await noteOfCopy(before))
      const what = JSON.stringify({ before, worktree, main })
      assert.deepEqual([sent.mainSettings, sent.worktreeSettings], [expected, expected], what)
      assert.deepEqual([sent.clashes, sent.overruled], [[], []], what)

      const seen = await followMainFolder(sent.mainSettings, sent.worktreeSettings, sent.note)
      assert.deepEqual([seen.mainSettings, seen.worktreeSettings, seen.note.sent, seen.note.arrived], [undefined, expected, {}, {}], what)
    }
  })
})

const everyKind = {
  main: {
    model: "opus",
    env: { MADE_UP_KEY: "sk-made-up-key", PORT: "1" },
    ...allowing("Bash(npm test)"),
    hooks: { Stop: [{ hooks: [{ type: "command", command: "made-up-command --quiet" }] }] },
  },
  worktree: { model: "sonnet", env: { ONLY_HERE: "made-up-secret" }, permissions: { allow: ["Bash(touch *)"], deny: [] } },
}

it("a second time changes nothing", async () => {
  const first = await followMainFolder(everyKind.main, everyKind.worktree)
  const second = await followMainFolder(everyKind.main, first.worktreeSettings, first.note)
  assert.deepEqual(second, { ...first, note: { ...first.note, arrived: {} }, clashes: [] })
})

it("the note holds no name, value or command", async () => {
  const { note } = await followMainFolder({ ...everyKind.main, sent: "made-up" }, { ...everyKind.main, sent: "made up here" }, await noteOfCopy({ ...everyKind.main, sent: "made-up" }))
  const filled = await followMainFolder(everyKind.main, everyKind.worktree)
  assert.equal(Object.keys(note.sent).length, 1)
  for (const each of [note, filled.note]) assertOnlyFingerprints(each)
})

function assertOnlyFingerprints(note) {
  const { salt, lastCopied, sent, arrived, toldClashes } = note
  assert.deepEqual(Object.keys(note), ["salt", "lastCopied", "sent", "arrived", "writtenAt", "toldClashes"])
  assert.match(salt, /^[0-9a-f-]{36}$/)
  for (const text of [...[lastCopied, sent, arrived].flatMap(Object.entries).flat(), ...toldClashes]) {
    if (text !== null) assert.match(text, /^[0-9a-f]{64}$/)
  }
}
