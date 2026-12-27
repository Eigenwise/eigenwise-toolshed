// Claude Code takes this list whole from one file: https://code.claude.com/docs/en/settings.md
const orderedLists = new Set(["fallbackModel"])

/**
 * Every single value and every list item, by its place. The place of a list item holds the item
 * itself, so its position in the list doesn't matter. An empty list or object counts as a single
 * value, because an empty list can mean something else than no list, and so does a list whose order
 * has a meaning.
 */
export function entriesOf(settings) {
  const entries = new Map()
  const collect = (value, path) => {
    if (isListOfItems(value, path)) {
      for (const item of value) entries.set(freePlaceOf(entries, path, item), { path, value: item, isListItem: true })
    } else if (isFilledObject(value)) {
      for (const [key, child] of Object.entries(value)) collect(child, [...path, key])
    } else {
      entries.set(JSON.stringify([path]), { path, value, isListItem: false })
    }
  }
  for (const [key, value] of Object.entries(settings)) collect(value, [key])
  return entries
}

const isFilledObject = (value) => isObject(value) && !isEmpty(value)
const isListOfItems = (value, path) => Array.isArray(value) && !isEmpty(value) && !orderedLists.has(path.join("."))

/** The same item can be in a list more than once. */
function freePlaceOf(entries, path, item) {
  let place = JSON.stringify([path, item])
  for (let occurrence = 2; entries.has(place); occurrence += 1) place = JSON.stringify([path, item, occurrence])
  return place
}

/**
 * Makes the worktree's changes one by one in the main folder's settings, and touches nothing else there.
 * Gives back the changes that don't fit, because the main folder now has something of another shape.
 */
export function changeSettings(mainSettings, changes, worktreeSettings) {
  for (const { inWorktree, inMain } of changes) if (!inWorktree) remove(mainSettings, inMain, worktreeSettings)
  return changes.filter(({ inWorktree, inMain }) => {
    if (!inWorktree) return false
    if (!inMain) return !put(mainSettings, inWorktree)
    setKey(valueAt(mainSettings, inMain.path.slice(0, -1)), inMain.path.at(-1), copyOf(inWorktree.value))
    return false
  })
}

/** What gets empty by it goes too, unless the worktree still has something in that place. */
function remove(settings, entry, worktreeSettings) {
  const isLeftInWorktree = (path) => valueAt(worktreeSettings, path) !== undefined
  if (entry.isListItem) {
    removeListItem(settings, entry)
    removeEmptied(settings, entry.path, isLeftInWorktree)
  } else if (!isEmpty(entry.value) || !isLeftInWorktree(entry.path)) {
    removeKey(settings, entry.path)
    removeEmptied(settings, entry.path.slice(0, -1), isLeftInWorktree)
  }
}

function removeListItem(settings, { path, value }) {
  const list = valueAt(settings, path)
  list.splice(list.findLastIndex((item) => JSON.stringify(item) === JSON.stringify(value)), 1)
}

function removeKey(settings, path) {
  delete valueAt(settings, path.slice(0, -1))[path.at(-1)]
}

function removeEmptied(settings, path, isLeftInWorktree) {
  let emptied = path
  while (emptied.length > 0 && isEmpty(valueAt(settings, emptied)) && !isLeftInWorktree(emptied)) {
    removeKey(settings, emptied)
    emptied = emptied.slice(0, -1)
  }
}

/** False when something of another shape is in the way, such as `false` where a list has to go. An empty list or object gives way. */
export function put(settings, entry) {
  const parent = objectFor(settings, entry.path.slice(0, -1))
  if (!parent) return false
  return entry.isListItem ? putListItem(parent, entry) : putValue(parent, entry)
}

/** The object at this path, made where nothing is. Undefined when something of another shape is in the way. */
function objectFor(settings, path) {
  let object = settings
  for (const key of path) {
    if (givesWayToObject(object, key)) setKey(object, key, {})
    object = object[key]
    if (!isObject(object)) return undefined
  }
  return object
}

const givesWayToObject = (parent, key) => !Object.hasOwn(parent, key) || (isEmpty(parent[key]) && !isObject(parent[key]))
const isTaken = (parent, key) => Object.hasOwn(parent, key) && !isEmpty(parent[key])

function putListItem(parent, { path, value }) {
  const key = path.at(-1)
  if (!isTaken(parent, key) && !Array.isArray(parent[key])) setKey(parent, key, [])
  if (!Array.isArray(parent[key])) return false
  parent[key].push(copyOf(value))
  return true
}

function putValue(parent, { path, value }) {
  const key = path.at(-1)
  if (isTaken(parent, key)) return false
  setKey(parent, key, copyOf(value))
  return true
}

// An assignment to a key called __proto__ would add nothing.
function setKey(parent, key, value) {
  Object.defineProperty(parent, key, { value, writable: true, enumerable: true, configurable: true })
}

function valueAt(settings, path) {
  let value = settings
  for (const key of path) {
    if (!isObject(value) || !Object.hasOwn(value, key)) return undefined
    value = value[key]
  }
  return value
}

export const settingName = (entry) => entry.path.join(".")
export const copyOf = (value) => structuredClone(value)
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value)
export const isEmpty = (value) => typeof value === "object" && value !== null && Object.keys(value).length === 0
