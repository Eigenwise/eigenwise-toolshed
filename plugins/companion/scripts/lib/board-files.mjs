// Reads a board folder: board.json, tickets/<id>.md and stories/<id>.md. Only reads; nothing here writes or moves a file.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readStory, readTicket } from "./board-records.mjs";

export const BOARD_FOLDER_NAME = ".sidequest";

/**
 * @typedef {{ found: false } | {
 *   found: true, unreadable?: string, damagedFiles: string[], config: Record<string, unknown>,
 *   tickets: import("./board-records.mjs").TicketRecord[], stories: import("./board-records.mjs").StoryRecord[]
 * }} BoardRead
 */

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function readTextOrNothing(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

function isFolder(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function parsedObjectOrEmpty(text) {
  try {
    const parsed = JSON.parse(text);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// A board.json that is missing or does not parse leaves the board readable, with no settings.
const readBoardConfig = (boardFolder) => parsedObjectOrEmpty(readTextOrNothing(join(boardFolder, "board.json")) ?? "{}");

// A folder or file that is gone was never there to read; any other failure means something on the board went unread.
const isGone = (error) => error?.code === "ENOENT";

/** The board's own files in one of its folders, or what could not be read there. */
function markdownNamesIn(folder, shownAs) {
  try {
    return { names: readdirSync(folder).filter((name) => name.endsWith(".md")).sort() };
  } catch (error) {
    return isGone(error) ? { names: [] } : { unreadable: `the ${shownAs} folder could not be listed` };
  }
}

function readTextOrWhyNot(path) {
  try {
    return { text: readFileSync(path, "utf8") };
  } catch (error) {
    return { isGone: isGone(error) };
  }
}

// A sync tool's or a file manager's copy carries the same id under another name: only the file named after its own id counts.
const isOwnFile = (record, name) => record.id !== "" && `${record.id}.md` === name;

function recordOf(folder, name, read) {
  const file = readTextOrWhyNot(join(folder, name));
  if (file.text === undefined) return file.isGone ? {} : { unreadable: name };
  const record = read(file.text);
  // A file cut off inside its own header may be a question waiting on the person, so it is never passed over.
  if (record.isDamaged) return { damaged: name };
  return isOwnFile(record, name) ? { record } : {};
}

/**
 * Every record in a folder, or why the folder could not be read: what goes unread may be a question waiting on the
 * person, so a board with any of it unread is never read as one with less on it.
 * @template {{ id: string, isDamaged?: true }} BoardRecord
 * @param {string} boardFolder @param {string} shownAs @param {(text: string) => BoardRecord} read
 * @returns {{ records: BoardRecord[], damaged: string[], unreadable?: string }}
 */
function recordsIn(boardFolder, shownAs, read) {
  const folder = join(boardFolder, shownAs);
  const listing = markdownNamesIn(folder, shownAs);
  if (listing.unreadable !== undefined) return { records: [], damaged: [], unreadable: listing.unreadable };
  const files = listing.names.map((name) => recordOf(folder, name, read));
  const unread = files.find((each) => each.unreadable !== undefined)?.unreadable;
  if (unread !== undefined) return { records: [], damaged: [], unreadable: `${shownAs}/${unread} could not be read` };
  return { records: files.flatMap((each) => each.record ?? []), damaged: files.flatMap((each) => (each.damaged === undefined ? [] : [`${shownAs}/${each.damaged}`])) };
}

export const boardIsThere = (boardFolder) => existsSync(join(boardFolder, "board.json")) || isFolder(join(boardFolder, "tickets"));

/** @param {string} boardFolder @returns {BoardRead} */
export function readBoard(boardFolder) {
  if (!boardIsThere(boardFolder)) return { found: false };
  const tickets = recordsIn(boardFolder, "tickets", readTicket);
  const stories = recordsIn(boardFolder, "stories", readStory);
  const unreadable = tickets.unreadable ?? stories.unreadable;
  if (unreadable !== undefined) return { found: true, unreadable, damagedFiles: [], config: {}, tickets: [], stories: [] };
  const damagedFiles = [...tickets.damaged, ...stories.damaged];
  return { found: true, damagedFiles, config: readBoardConfig(boardFolder), tickets: tickets.records.filter((ticket) => ticket.status !== ""), stories: stories.records };
}
