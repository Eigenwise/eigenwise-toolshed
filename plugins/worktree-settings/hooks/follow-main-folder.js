import { changeSettings, copyOf, entriesOf, isEmpty, put, settingName } from "./settings-entries.js"

/** Claude Code reads a settings file and puts the changed one in its place well within this time. */
export const settledAfterMs = 1000

/**
 * Brings a worktree's settings and the main folder's together.
 *
 * What changed on one side since the last call goes to the other, also when it was removed. When both
 * changed the same thing, the main folder's counts. What a worktree had before its first note is its
 * own: it stays there, and what was removed of it isn't put back. Without a note, whatever equals the
 * main folder's counts as copied from there.
 *
 * With `keepsChanges` nothing leaves the worktree: what changed there becomes its own as well, also
 * when it was sent but isn't in the main folder.
 *
 * `note` is what the previous call gave back. It's kept in a file, so it holds salted fingerprints
 * only, by setting or list item. `lastCopied` has that of the value both sides had, or null for the
 * worktree's own, and `toldClashes` has the clashes that were given back before.
 *
 * Claude Code can save an older picture of a file over what was just written there. So `sent` and
 * `arrived` have what stood in the main folder and in the worktree before a change was written, until
 * the change is seen in a file that is settled: old enough that no such save is still on its way.
 * What stood there before is then written over again, and isn't taken for a change of the person's.
 *
 * `writtenAt` has when such a change landed, from noteWritten. A file that was saved well after that
 * has what the person wants. Without a time the change may never have landed, so it's written again.
 *
 * `mainSettings` is undefined when the main folder needs no change. `clashes` names the settings where
 * the worktree keeps its own value and the main folder has another, each only the first time, and
 * `overruled` those where a change in the worktree gave way to the main folder.
 */
export async function followMainFolder(
  mainSettings,
  worktreeSettings,
  note,
  { keepsChanges = false, now = 0, mainSavedAt = -Infinity, worktreeSavedAt = -Infinity } = {},
) {
  const isSettled = (savedAt) => Math.abs(now - savedAt) > settledAfterMs
  const progress = startFrom(note, {
    keepsChanges,
    isMainSettled: isSettled(mainSavedAt),
    isWorktreeSettled: isSettled(worktreeSavedAt),
  })
  forgetSeenChanges(progress, { mainSavedAt, worktreeSavedAt })
  await settleEveryPlace(progress, entriesOf(mainSettings), entriesOf(worktreeSettings))

  const changedMainSettings = copyOf(mainSettings)
  takeBackWhatDoesNotFit(progress, changeSettings(changedMainSettings, progress.toSend, worktreeSettings))
  const followed = followedSettings(progress)
  forgetTimesOfSeenChanges(progress)

  const { salt, lastCopied, sent, arrived, writtenAt } = progress
  const { clashes, toldClashes } = await newClashes(progress, note)
  const isMainChanged = JSON.stringify(changedMainSettings) !== JSON.stringify(mainSettings)
  return {
    worktreeSettings: followed,
    mainSettings: isMainChanged ? changedMainSettings : undefined,
    note: { salt, lastCopied, sent, arrived, writtenAt, toldClashes },
    clashes,
    overruled: [...progress.overruled],
  }
}

/** What the last note says, copied, with room for what this call finds. */
function startFrom(note, circumstances) {
  const { salt = crypto.randomUUID(), lastCopied, sent, arrived, writtenAt } = { ...note }
  return {
    ...circumstances,
    salt,
    hasNote: Boolean(note),
    // Notes from before worktrees sent anything don't list what was set since they were written.
    canSend: sent !== undefined,
    lastCopied: { ...lastCopied },
    sent: { ...sent },
    arrived: { ...arrived },
    writtenAt: { ...writtenAt },
    clashing: new Set(),
    overruled: new Set(),
    following: [],
    toSend: [],
  }
}

function forgetSeenChanges({ sent, arrived, writtenAt }, { mainSavedAt, worktreeSavedAt }) {
  for (const [placeFingerprint, time] of Object.entries(writtenAt)) {
    if (mainSavedAt > time + settledAfterMs) delete sent[placeFingerprint]
    if (worktreeSavedAt > time + settledAfterMs) delete arrived[placeFingerprint]
  }
}

async function settleEveryPlace(progress, mainEntries, worktreeEntries) {
  const { salt, lastCopied, sent, arrived } = progress
  const unseenPlaces = new Set([lastCopied, sent, arrived].flatMap(Object.keys))
  for (const place of new Set([...worktreeEntries.keys(), ...mainEntries.keys()])) {
    const [inWorktree, inMain] = [worktreeEntries.get(place), mainEntries.get(place)]
    const change = {
      placeFingerprint: await fingerprint(salt, place),
      inWorktree,
      inMain,
      worktreeValue: await valueFingerprint(salt, place, inWorktree),
      mainValue: await valueFingerprint(salt, place, inMain),
    }
    unseenPlaces.delete(change.placeFingerprint)
    settle(progress, change)
  }
  for (const placeFingerprint of unseenPlaces) settleGoneOnBothSides(progress, placeFingerprint)
}

function settle(progress, change) {
  const isOwn = progress.lastCopied[change.placeFingerprint] === null
  if (isOwn) keepOwn(progress, change)
  else if (change.worktreeValue === change.mainValue) keepEqual(progress, change)
  else if (isOnlyChangedInMain(progress, change)) takeFromMain(progress, change)
  else settleChangeInWorktree(progress, change)
}

function settleChangeInWorktree(progress, change) {
  if (staysInWorktree(progress, change)) {
    keepOwn(progress, change)
  } else if (isUnchangedInMain(progress, change)) {
    sendToMain(progress, change)
  } else {
    takeFromMain(progress, change)
    progress.overruled.add(settingName(change.inMain ?? change.inWorktree))
  }
}

function isOnlyChangedInMain(progress, change) {
  return progress.hasNote ? isUnchangedInWorktree(progress, change) : !change.inWorktree
}

function isUnchangedInWorktree({ lastCopied, sent, arrived }, { placeFingerprint, worktreeValue }) {
  const isAsLastCopied = worktreeValue === (lastCopied[placeFingerprint] ?? null)
  return (isAsLastCopied && !(placeFingerprint in sent)) || worktreeValue === arrived[placeFingerprint]
}

function isUnchangedInMain({ lastCopied, sent }, { placeFingerprint, mainValue }) {
  return mainValue === (lastCopied[placeFingerprint] ?? null) || mainValue === sent[placeFingerprint]
}

// With pluginConfigs a worktree switches how the plugin itself works, and that is for the main folder alone.
function staysInWorktree({ canSend, keepsChanges }, { inWorktree, inMain }) {
  return !canSend || keepsChanges || (inWorktree ?? inMain).path[0] === "pluginConfigs"
}

function keepOwn({ lastCopied, sent, arrived, following, clashing }, { placeFingerprint, inWorktree, inMain, worktreeValue, mainValue }) {
  lastCopied[placeFingerprint] = null
  delete sent[placeFingerprint]
  delete arrived[placeFingerprint]
  if (!inWorktree) return
  following.push({ entry: inWorktree })
  if (inMain && worktreeValue !== mainValue) clashing.add(settingName(inWorktree))
}

function keepEqual(progress, { placeFingerprint, inWorktree, mainValue }) {
  agreeOn(progress, placeFingerprint, mainValue)
  progress.following.push({ entry: inWorktree })
}

function takeFromMain(progress, { placeFingerprint, inMain, worktreeValue, mainValue }) {
  agreeOn(progress, placeFingerprint, mainValue)
  delete progress.sent[placeFingerprint]
  progress.arrived[placeFingerprint] = worktreeValue
  delete progress.writtenAt[placeFingerprint]
  if (inMain) progress.following.push({ entry: inMain, placeFingerprint })
}

function sendToMain(progress, change) {
  const { placeFingerprint, inWorktree, worktreeValue, mainValue } = change
  progress.toSend.push(change)
  agreeOn(progress, placeFingerprint, worktreeValue)
  delete progress.arrived[placeFingerprint]
  progress.sent[placeFingerprint] = mainValue
  delete progress.writtenAt[placeFingerprint]
  if (inWorktree) progress.following.push({ entry: inWorktree, placeFingerprint })
}

function settleGoneOnBothSides(progress, placeFingerprint) {
  if (progress.lastCopied[placeFingerprint] === null) return
  if (progress.canSend) agreeOn(progress, placeFingerprint, null)
  else progress.lastCopied[placeFingerprint] = null
}

function agreeOn({ lastCopied, sent, arrived, isMainSettled, isWorktreeSettled }, placeFingerprint, value) {
  if (value === null) delete lastCopied[placeFingerprint]
  else lastCopied[placeFingerprint] = value
  if (isMainSettled) delete sent[placeFingerprint]
  if (isWorktreeSettled) delete arrived[placeFingerprint]
}

function forgetPlace({ lastCopied, sent, arrived }, placeFingerprint) {
  for (const fingerprints of [lastCopied, sent, arrived]) delete fingerprints[placeFingerprint]
}

function takeBackWhatDoesNotFit(progress, changesThatDoNotFit) {
  const { following, overruled } = progress
  for (const { placeFingerprint, inWorktree } of changesThatDoNotFit) {
    forgetPlace(progress, placeFingerprint)
    following.splice(following.findIndex(({ entry }) => entry === inWorktree), 1)
    if (!isEmpty(inWorktree.value)) overruled.add(settingName(inWorktree))
  }
}

function followedSettings(progress) {
  const followed = {}
  for (const { entry, placeFingerprint } of progress.following) {
    if (put(followed, entry) || !placeFingerprint) continue
    forgetPlace(progress, placeFingerprint)
    if (!isEmpty(entry.value)) progress.clashing.add(settingName(entry))
  }
  return followed
}

function forgetTimesOfSeenChanges({ sent, arrived, writtenAt }) {
  for (const placeFingerprint of Object.keys(writtenAt)) {
    if (!(placeFingerprint in sent) && !(placeFingerprint in arrived)) delete writtenAt[placeFingerprint]
  }
}

async function newClashes({ salt, clashing }, note) {
  const clashes = []
  const toldClashes = []
  for (const name of clashing) {
    const nameFingerprint = await fingerprint(salt, name)
    if (!note?.toldClashes.includes(nameFingerprint)) clashes.push(name)
    toldClashes.push(nameFingerprint)
  }
  return { clashes, toldClashes }
}

/** The note once what is new in `sent` or in `arrived`, as `direction` says, stands in the file it went to. */
export function noteWritten(note, direction, time) {
  const writtenAt = { ...Object.fromEntries(Object.keys(note[direction]).map((placeFingerprint) => [placeFingerprint, time])), ...note.writtenAt }
  return { ...note, writtenAt }
}

/** Null without an entry. With the place in it, two settings that share a value don't show that they do. */
async function valueFingerprint(salt, place, entry) {
  return entry ? fingerprint(salt, JSON.stringify([place, entry.value])) : null
}

export async function fingerprint(salt, text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}
