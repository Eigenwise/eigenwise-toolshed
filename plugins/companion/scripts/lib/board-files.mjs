// Reads a board folder: board.json, tickets/<id>.md and stories/<id>.md. Only reads; nothing here writes or moves a file.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readStory, readTicket } from "./board-records.mjs";

export const BOARD_FOLDER_NAME = ".sidequest";

/**
 * @typedef {{ found: false } | {
 *   found: true, config: Record<string, unknown>,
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

function markdownNamesIn(folder) {
  try {
    return readdirSync(folder)
      .filter((name) => name.endsWith(".md"))
      .sort();
  } catch {
    return [];
  }
}

// A sync tool's or a file manager's copy carries the same id under another name: only the file named after its own id counts.
const isOwnFile = (record, name) => !record.isDamaged && record.id !== "" && `${record.id}.md` === name;

function recordsIn(folder, read) {
  return markdownNamesIn(folder).flatMap((name) => {
    const text = readTextOrNothing(join(folder, name));
    const record = text === undefined ? undefined : read(text);
    return record !== undefined && isOwnFile(record, name) ? [record] : [];
  });
}

export const boardIsThere = (boardFolder) => existsSync(join(boardFolder, "board.json")) || isFolder(join(boardFolder, "tickets"));

/** @param {string} boardFolder @returns {BoardRead} */
export function readBoard(boardFolder) {
  if (!boardIsThere(boardFolder)) return { found: false };
  return {
    found: true,
    config: readBoardConfig(boardFolder),
    tickets: recordsIn(join(boardFolder, "tickets"), readTicket).filter((ticket) => ticket.status !== ""),
    stories: recordsIn(join(boardFolder, "stories"), readStory),
  };
}
