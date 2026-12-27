import { areStillTheSame, changeMainFolder, longHeldLock, newMainSettingsPath, obstacleInGit, removeAbandoned } from "./change-main-folder.js"
import { checkoutAt, currentCheckout, runGit } from "./checkout.js"
import { fingerprint, followMainFolder, noteWritten, settledAfterMs } from "./follow-main-folder.js"
import { copiedFileName, localSettingsPath, noteFileName } from "./git-hook.js"
import { forgetNoteIn, forgetNotes, gitFoldersOfWorktrees } from "./notes.js"
import { isSwitchedOffForProject, keepsApprovalsInWorktree } from "./plugin-switch.js"
import { ignoreLocalSettings } from "./set-up-new-worktrees.js"
import { settingsFileIn, statOf } from "./settings-file.js"

const mostTries = 3

const lastSeenFiles = new Map()
const problemOfPathTold = new Map()

/**
 * Brings the settings of the worktree this chat runs in and of the main folder together, or those of
 * every worktree when the chat runs in the main folder. Meant to be called often: it reads a file only
 * when its time or size changed.
 */
export async function updateWorktrees($) {
  const checkout = await currentCheckout($)
  if (!checkout) return
  try {
    await removeAbandoned($, checkout.commonGitFolder)
  } catch (error) {
    const path = newMainSettingsPath(checkout.commonGitFolder)
    tellOnce($, path, `${path} was left behind by a chat that closed, and can't be removed: ${error.message}`)
  }
  if (checkout.isMainFolder) await updateEveryWorktree($, checkout.mainFolder)
  else await updateWorktreeAt($, checkout.folder)
}

async function updateEveryWorktree($, mainFolder) {
  if ((await checkoutAt($, mainFolder)).hasCommittedSettings) return
  const mainFile = await statOf($, settingsFileIn(mainFolder))
  const seen = timeAndSize(mainFile)
  if (lastSeenFiles.get(mainFolder) === seen) return

  const areDone = []
  for (const path of await foldersOfCheckouts($, mainFolder)) areDone.push(await updateWorktreeAt($, path))
  if (!areDone.includes(false)) lastSeenFiles.set(mainFolder, seen)
}

async function foldersOfCheckouts($, mainFolder) {
  const list = await runGit($, mainFolder, ["worktree", "list", "--porcelain"])
  return list.split(/\r?\n/).filter((line) => line.startsWith("worktree ")).map((line) => line.slice("worktree ".length))
}

/**
 * False when it has to be looked at again at the next moment: others kept writing, or what was written
 * wasn't seen to stay yet. A worktree where a step fails doesn't hold up the others: the person is
 * told, and it's tried again after the next change.
 */
async function updateWorktreeAt($, path) {
  try {
    const worktree = await worktreeAt($, path)
    if (!worktree) return true
    return await (worktree.hasCommittedSettings ? leaveToBranch($, worktree) : updateWorktree($, worktree))
  } catch (error) {
    tellOnce($, path, `The settings in ${path} can't follow the main folder: ${error.message}`)
    return true
  }
}

async function worktreeAt($, path) {
  const checkout = (await isStillThere($, path)) ? await checkoutAt($, path) : undefined
  return checkout?.isMainFolder ? undefined : checkout
}

async function leaveToBranch($, worktree) {
  if (worktree.isOwnFileCommitted) await forgetNoteIn($, worktree.gitFolder)
  return true
}

// Git keeps listing a worktree whose folder was deleted, and writing a file would bring the folder back.
function isStillThere($, worktreeFolder) {
  return $.fs.exists(`${worktreeFolder}/.git`)
}

async function updateWorktree($, worktree) {
  for (let tries = 0; tries < mostTries; tries += 1) {
    const mainFile = await statOf($, settingsFileIn(worktree.mainFolder))
    const ownFile = await statOf($, settingsFileIn(worktree.folder))
    const seen = `${timeAndSize(mainFile)} ${timeAndSize(ownFile)}`
    if (lastSeenFiles.get(worktree.folder) === seen) return true
    lastSeenFiles.set(worktree.folder, seen)
    const outcome = await followOnce($, worktree, { mainFile, ownFile })
    if (outcome === "done") return true
    lastSeenFiles.delete(worktree.folder)
    if (outcome === "look again later") return false
  }
  return false
}

/**
 * "do it again" when somebody else wrote in between, so it has to be done with what is there now.
 *
 * Nothing is written before git was asked, and then the note comes first, the worktree's file second
 * and the main folder's last. The note says by then what is sent, so when that fails or gets lost, a
 * later look sends it again.
 */
async function followOnce($, worktree, files) {
  if (await isMainFileLost($, worktree, files.mainFile)) {
    await forgetNotes($, worktree.commonGitFolder)
    return files.mainFile ? "do it again" : "done"
  }
  return (await areTwoFiles($, worktree, files)) ? followFiles($, worktree, files) : "done"
}

async function followFiles($, worktree, files) {
  // The note comes before the settings: when another chat writes in between, saving over it is refused.
  const savedNote = await readNote($, worktree)
  const main = await readSettings($, settingsFileIn(worktree.mainFolder))
  const own = files.ownFile && (await readSettings($, settingsFileIn(worktree.folder)))
  return (await outcomeBeforeWriting($, worktree, files, { main, own })) ?? (await bringTogether($, worktree, files, { savedNote, main, own }))
}

/** Also when the worktree's own is still to be made. */
async function areTwoFiles($, worktree, { mainFile, ownFile }) {
  if (!mainFile || mainFile.realPath === ownFile?.realPath) return false
  return Boolean(ownFile) || isStillThere($, worktree.folder)
}

/** Undefined when nothing stands in the way of writing. */
async function outcomeBeforeWriting($, worktree, files, texts) {
  const unreadable = await outcomeOfUnreadable($, files, texts)
  if (unreadable) return unreadable
  // This chat would bring back the notes that switching the plugin off took away.
  if (await isSwitchedOffForProject($, worktree, texts.main.text, texts.own?.text ?? "")) return "done"
  return outcomeOfGit($, worktree, files)
}

async function outcomeOfUnreadable($, { mainFile, ownFile }, { main, own }) {
  if (!main) return (await isJustSaved($, mainFile)) ? "look again later" : "done"
  return ownFile && !own ? "done" : undefined
}

async function outcomeOfGit($, worktree, { mainFile, ownFile }) {
  const obstacle = await obstacleInGit($, worktree)
  if (obstacle) return stopAt($, worktree, obstacle)
  if (!(await ignoreLocalSettings($, worktree.folder, worktree.commonGitFolder))) {
    tellOnce($, worktree.folder, `Git doesn't ignore ${settingsFileIn(worktree.folder)}, so settings don't travel to or from there: they could end up in a commit.`)
    return "done"
  }
  return (await areStillTheSame($, worktree, mainFile, ownFile)) ? undefined : "do it again"
}

async function bringTogether($, worktree, files, { savedNote, main, own }) {
  const lastNote = await lastNoteOf($, worktree, files, { savedNote, own })
  const followed = await followMainFolder(main.settings, { ...own?.settings }, lastNote, {
    keepsChanges: keepsApprovalsInWorktree(main.settings),
    now: await $.clock.now(),
    mainSavedAt: files.mainFile.mtimeMs,
    worktreeSavedAt: files.ownFile?.mtimeMs,
  })
  const written = await writeInWorktree($, worktree, files, { savedNote, main, own, lastNote, followed })
  if (!written) return "do it again"
  tellWhatGaveWay($, settingsFileIn(worktree.folder), followed)

  const outcome = followed.mainSettings ? await sendAndNote($, worktree, files, followed.mainSettings, written) : "sent"
  if (outcome !== "sent") return outcome
  problemOfPathTold.delete(worktree.folder)
  return Object.keys({ ...followed.note.sent, ...followed.note.arrived }).length > 0 ? "look again later" : "done"
}

/** An emptied file is filled again like a missing one. Nobody means to empty the main folder's with it. */
async function lastNoteOf($, worktree, { ownFile }, { savedNote, own }) {
  const hasSettings = own && Object.keys(own.settings).length > 0
  return hasSettings ? noteAbout($, worktree, own, savedNote.text, ownFile.mtimeMs) : undefined
}

/** Undefined when somebody else wrote in between. */
async function writeInWorktree($, worktree, { ownFile }, { savedNote, main, own, lastNote, followed }) {
  const isWritten = isUpToDate(main, own, followed.worktreeSettings)
  const text = isWritten ? own.text : textOf(followed.worktreeSettings)
  const note = { ...followed.note, settingsText: await fingerprint(followed.note.salt, text) }
  return isWritten ? saveNote($, savedNote, note) : saveNoteAndSettings($, worktree, { savedNote, ownFile }, lastNote, note, text)
}

// Two equal files can be one file under two names, and then a write would change the main folder's.
const isUpToDate = (main, own, worktreeSettings) =>
  own && (own.text === main.text || JSON.stringify(worktreeSettings) === JSON.stringify(own.settings))

function tellWhatGaveWay($, path, { clashes, overruled }) {
  if (clashes.length > 0) $.ui.log(`${path} keeps its own value for ${clashes.join(", ")}. The main folder has another one.`)
  if (overruled.length > 0) $.ui.log(`${overruled.join(", ")} changed both in ${path} and in the main folder. The main folder's value counts.`)
}

async function sendAndNote($, worktree, { mainFile, ownFile }, mainSettings, written) {
  const outcome = await sendToMainFolder($, worktree, textOf(mainSettings), mainFile, written.ownFile ?? ownFile)
  if (outcome === "sent") await saveNote($, written.savedNote, noteWritten(written.note, "sent", await $.clock.now()))
  return outcome
}

async function readNote($, worktree) {
  const path = `${worktree.gitFolder}/${noteFileName}`
  const file = await statOf($, path)
  return { path, version: file?.version ?? 0, text: file && (await $.fs.read(path)) }
}

/** Undefined when another chat wrote a note since `savedNote`. */
async function saveNote($, savedNote, note) {
  const text = JSON.stringify(note)
  if (text === savedNote.text) return { savedNote, note }
  const { isSet, version } = await $.fs.write(savedNote.path, text, { ifVersion: savedNote.version })
  return isSet ? { savedNote: { ...savedNote, version, text }, note } : undefined
}

/** Undefined when somebody else wrote one of the two in between. */
async function saveNoteAndSettings($, worktree, { savedNote, ownFile }, lastNote, followedNote, text) {
  // Another chat can look between the two writes, and has to know which note goes with the file it sees.
  const announced = await saveNote($, savedNote, { ...followedNote, unfinished: { lastNote } })
  if (!announced) return undefined
  const written = await writeWorktreeSettings($, worktree, text, ownFile?.version ?? 0)
  if (!written.isSet) return undefined
  const note = noteWritten(followedNote, "arrived", await $.clock.now())
  // When another chat wrote the note meanwhile, that one has seen the settings too and is the newer.
  const finished = (await saveNote($, announced.savedNote, note)) ?? { savedNote: announced.savedNote, note }
  return { ...finished, ownFile: await statOf($, settingsFileIn(worktree.folder)) }
}

async function sendToMainFolder($, worktree, text, mainFile, ownFile) {
  try {
    const outcome = await changeMainFolder($, worktree, text, mainFile, ownFile)
    if (outcome === "changed") return "sent"
    return outcome === "changed meanwhile" ? "do it again" : stopAt($, worktree, outcome)
  } catch (error) {
    tellOnce($, worktree.folder, `What you set in ${settingsFileIn(worktree.folder)} hasn't reached the main folder yet: ${error.message}`)
    return "look again later"
  }
}

async function stopAt($, worktree, obstacle) {
  if (obstacle === "git is writing") {
    const lock = await longHeldLock($, worktree)
    if (lock) tellOnce($, lock, `Settings don't travel while ${lock} is there, and it's more than a minute old. If no git command is running, delete it.`)
    return "look again later"
  }
  if (obstacle === "committed in the worktree") await forgetNoteIn($, worktree.gitFolder)
  return "done"
}

/**
 * Whether the main folder's file is gone, or has nothing left while worktrees still have what came from
 * it. Whatever comes in its place never had those settings, so it can't have removed them.
 */
async function isMainFileLost($, { mainFolder, commonGitFolder }, mainFile) {
  if (!mainFile) return true
  if (!(await isMainFileEmptied($, mainFolder, mainFile))) return false
  for (const gitFolder of await gitFoldersOfWorktrees($, commonGitFolder)) {
    if (await hasCopiesFromMain($, gitFolder, mainFolder, mainFile)) return true
  }
  return false
}

async function isMainFileEmptied($, mainFolder, mainFile) {
  const text = await $.fs.read(settingsFileIn(mainFolder))
  if (isBlank(text)) return !(await isJustSaved($, mainFile))
  const settings = parseObject(text)
  return Boolean(settings) && Object.keys(settings).length === 0
}

async function hasCopiesFromMain($, gitFolder, mainFolder, mainFile) {
  const { text } = await readNote($, { gitFolder })
  // Without a note, git's hook made a copy that no chat has looked at yet.
  return text ? hasCopies(parseObject(text), mainFile.mtimeMs) : isCopyOfAnotherText($, gitFolder, mainFolder)
}

/** An editor that saves in place leaves a file blank or half-written for a moment. */
async function isJustSaved($, file) {
  return (await $.clock.now()) - file.mtimeMs <= settledAfterMs
}

/** What was sent and not seen in the main folder yet only counts once that file was saved well after it: it may never have been there. */
function hasCopies(note, mainSavedAt) {
  const mayNeverHaveLanded = (place) => place in (note.sent ?? {}) && !(mainSavedAt > note.writtenAt?.[place] + settledAfterMs)
  return Object.entries(note?.lastCopied ?? {}).some(([place, value]) => value !== null && !mayNeverHaveLanded(place))
}

async function isCopyOfAnotherText($, gitFolder, mainFolder) {
  const path = `${gitFolder}/${copiedFileName}`
  return (await $.fs.exists(path)) && (await $.fs.read(path)).trim() !== (await hashOfSettings($, mainFolder))
}

async function hashOfSettings($, folder, filters = ["--no-filters"]) {
  return (await runGit($, folder, ["hash-object", ...filters, localSettingsPath])).trim()
}

/** The only place that writes a worktree's settings file. */
export async function writeWorktreeSettings($, worktree, text, version) {
  const path = settingsFileIn(worktree.folder)
  const [mainFile, ownFile] = [await statOf($, settingsFileIn(worktree.mainFolder)), await statOf($, path)]
  if (ownFile && ownFile.realPath === mainFile?.realPath) throw new Error(`${path} is the main folder's own settings file, which isn't written this way`)
  return $.fs.write(path, text, { ifVersion: version })
}

/** The note that goes with the worktree's settings as they are now, or undefined when nobody knows where they came from. */
async function noteAbout($, worktree, own, noteText, savedAt) {
  const saved = noteText && parseObject(noteText)
  return saved ? noteAfterBranches($, worktree, own, saved, savedAt) : noteOfUnseenCopy($, worktree, own)
}

async function noteAfterBranches($, worktree, own, saved, savedAt) {
  const ownText = await fingerprint(saved.salt, own.text)
  const note = noteOfText(saved, ownText)
  if (!note || note.settingsText === ownText) return note
  return (await isLeftByBranch($, worktree, savedAt)) ? undefined : note
}

function noteOfText({ unfinished, ...finishedNote }, ownText) {
  return !unfinished || finishedNote.settingsText === ownText ? finishedNote : unfinished.lastNote
}

/** Git's hook made a copy, and no chat has looked at it yet. */
async function noteOfUnseenCopy($, worktree, own) {
  const copiedPath = `${worktree.gitFolder}/${copiedFileName}`
  if (!(await $.fs.exists(copiedPath))) return undefined
  const copied = await $.fs.read(copiedPath)
  if (copied.trim() !== (await hashOfSettings($, worktree.folder))) return undefined
  return (await followMainFolder(own.settings, own.settings)).note
}

/**
 * Whether a branch left the worktree's settings file as it is now, also when git no longer has the file
 * in this commit: git knows this exact text, and wrote its index after the file. A file that is newer
 * was saved by the person, who can come back to a text that was committed once.
 */
async function isLeftByBranch($, { folder, gitFolder }, savedAt) {
  const index = await statOf($, `${gitFolder}/index`)
  if (!index || savedAt > index.mtimeMs) return false
  // Both ways of line endings, because the commit can be from before the person chose theirs.
  for (const filters of [[], ["--no-filters"]]) {
    const hash = await hashOfSettings($, folder, filters)
    // In a partial clone git would ask the server for a text it doesn't have.
    const { exitCode } = await $.process.run(["git", "cat-file", "-e", hash], { cwd: folder, env: { GIT_NO_LAZY_FETCH: "1" } })
    if (exitCode === 0) return true
  }
  return false
}

/** Undefined when the file can't be read as settings, which is told once until it can be again. */
async function readSettings($, path) {
  const text = await $.fs.read(path)
  const settings = parseObject(text)
  if (settings) {
    problemOfPathTold.delete(path)
    return { text, settings }
  }
  tellOnce($, path, `${path} can't be read as settings. Worktrees follow the main folder again once it can.`)
  return undefined
}

function tellOnce($, path, problem) {
  if (problemOfPathTold.get(path) === problem) return
  problemOfPathTold.set(path, problem)
  $.ui.log(problem)
}

// Windows PowerShell 5 starts a file with a byte order mark, and Claude Code reads past it.
const withoutByteOrderMark = (text) => text.replace(/^\uFEFF/, "")
const isBlank = (text) => withoutByteOrderMark(text).trim() === ""

function parseObject(text) {
  try {
    const value = JSON.parse(withoutByteOrderMark(text))
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

const textOf = (settings) => `${JSON.stringify(settings, null, 2)}\n`
const timeAndSize = (file) => (file ? `${file.mtimeMs}/${file.size}` : "missing")
