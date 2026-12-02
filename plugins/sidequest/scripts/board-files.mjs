#!/usr/bin/env node
import { existsSync, lstatSync, readdirSync, realpathSync, rmSync, rmdirSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const BOARD_FOLDER = ".sidequest";
const WORKING_FOLDERS = ["briefs", "returns"];

// What the board itself writes under .sidequest/. Anything else there was put there by a person or a session.
const BOARDS_OWN = [/^board\.json$/, /^(?:tickets|stories|pages)\//, /^(?:briefs|returns)\/(?:\.gitignore|[^/]+\.md)$/];

// Every name the plugin writes at the top of .sidequest/. Seen on 2026-12-02: `others <project> --remove` matched the
// board's names against a project folder and took its source files, .git/HEAD, board.json and the tickets. So --remove
// takes nothing under any of these, even a file the listing names, and a name is checked again right before it goes.
export const PLUGINS_OWN_NAMES = ["board.json", "tickets", "stories", "pages", "briefs", "returns"];

export class BoardFolderRefusal extends Error {}

const NOTHING_TOUCHED = "Nothing was read or removed.";

const portable = (path) => path.split(sep).join("/");

const isBoardsOwn = (relativePath) => BOARDS_OWN.some((pattern) => pattern.test(relativePath));

function statusOf(path) {
  try {
    return lstatSync(path);
  } catch {
    return undefined;
  }
}

const isFile = (path) => statusOf(path)?.isFile() === true;

const isRealFolder = (path) => statusOf(path)?.isDirectory() === true;

const looksLikeABoard = (folder) => existsSync(join(folder, "board.json")) || isRealFolder(join(folder, "tickets"));

function folderProblem(folder) {
  const status = statusOf(folder);
  if (status === undefined) return `${folder} is not there.`;
  if (status.isSymbolicLink()) return `${folder} is a link or junction. Give the board's real folder.`;

  return status.isDirectory() ? undefined : `${folder} is not a folder.`;
}

const notABoardFolderWords = (folder) =>
  `${folder} is not a board's folder. Give the full path of the board's own folder: it ends in ${BOARD_FOLDER} and holds board.json or tickets/.`;

// Undefined when the folder is a board's own .sidequest folder, itself no link; otherwise why it is refused.
export function boardFolderProblem(folder) {
  const problem = folderProblem(folder);
  if (problem !== undefined) return problem;
  const real = realpathSync(folder);

  return basename(real) === BOARD_FOLDER && looksLikeABoard(real) ? undefined : notABoardFolderWords(folder);
}

export function realBoardFolder(folder) {
  const problem = boardFolderProblem(folder);
  if (problem !== undefined) throw new BoardFolderRefusal(`Refused: ${problem} ${NOTHING_TOUCHED}`);

  return realpathSync(folder);
}

// Only a file directly inside the briefs or returns folder of a board folder goes, whatever path it is asked to
// remove. A briefs or returns folder that is a link is never reached through.
const isWorkingFile = (path) => {
  const folder = dirname(path);

  return isFile(path) && WORKING_FOLDERS.includes(basename(folder)) && folderProblem(folder) === undefined && boardFolderProblem(dirname(folder)) === undefined;
};

function removeOne(path) {
  try {
    rmSync(path);
    return true;
  } catch {
    return false;
  }
}

// A file that cannot be removed (locked, gone) is left and not named: the rest still goes.
export function removeWorkingFiles(paths) {
  return paths.filter((path) => isWorkingFile(resolve(path)) && removeOne(resolve(path)));
}

// A link is listed as itself and never walked into, so nothing outside the board folder is ever reached.
function filesUnder(folder) {
  let entries = [];
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => (entry.isDirectory() && !entry.isSymbolicLink() ? filesUnder(join(folder, entry.name)) : [join(folder, entry.name)]));
}

function sizeOf(path) {
  try {
    return lstatSync(path).size;
  } catch {
    return 0;
  }
}

export function filesTheBoardDidNotWrite(boardFolder) {
  return filesUnder(boardFolder)
    .map((path) => ({ path, name: portable(relative(boardFolder, path)), size: sizeOf(path) }))
    .filter((file) => !isBoardsOwn(file.name));
}

const sizeWords = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

const countWords = (count) => (count === 1 ? "1 file" : `${count} files`);

const topLevelNameOf = (name) => name.split("/")[0];

const topLevelWordsOf = (file) => (file.name.includes("/") ? `${topLevelNameOf(file.name)}/` : file.name);

function groupedByTopLevel(files) {
  const groups = new Map();
  for (const file of files) {
    const name = topLevelWordsOf(file);
    const group = groups.get(name) ?? { count: 0, size: 0 };
    groups.set(name, { count: group.count + 1, size: group.size + file.size });
  }
  return [...groups].sort(([first], [second]) => first.localeCompare(second)).map(([name, group]) => `${name} (${countWords(group.count)}, ${sizeWords(group.size)})`);
}

export function describeOthers(boardFolder, files) {
  if (files.length === 0) return `Nothing in ${boardFolder} that the board did not write.`;
  const total = `${countWords(files.length)}, ${sizeWords(files.reduce((sum, file) => sum + file.size, 0))}`;
  return `Not the board's, in ${boardFolder}: ${groupedByTopLevel(files).join(", ")}, ${total} in all. The board never removes these.`;
}

const isPluginsOwnName = (name) => PLUGINS_OWN_NAMES.includes(topLevelNameOf(name).toLowerCase());

const isInside = (boardFolder, path) => {
  const name = relative(boardFolder, path);

  return name !== "" && !name.startsWith("..") && !isAbsolute(name);
};

const isFileOrLink = (path) => {
  const status = statusOf(path);

  return status !== undefined && (status.isFile() || status.isSymbolicLink());
};

// Allows nothing by default: a path goes only inside the board folder, outside every name the plugin writes, and as a
// file or a link (a link goes as itself), never a folder.
export const mayRemove = (boardFolder, path) => {
  const name = portable(relative(boardFolder, path));

  return isInside(boardFolder, path) && !isPluginsOwnName(name) && isFileOrLink(path);
};

function foldersUpTo(folder, boardFolder) {
  const parent = dirname(folder);
  return folder === boardFolder || parent === folder ? [] : [folder, ...foldersUpTo(parent, boardFolder)];
}

function removeEmptyFolders(folders, boardFolder) {
  const all = new Set(folders.flatMap((folder) => foldersUpTo(folder, boardFolder)));
  for (const folder of [...all].sort((first, second) => second.length - first.length)) {
    try {
      rmdirSync(folder);
    } catch {
      // Not empty, or gone: either way it stays as it is.
    }
  }
}

export function removeOthers(boardFolder, files) {
  const removed = files.filter((file) => mayRemove(boardFolder, file.path) && removeOne(file.path));
  removeEmptyFolders(removed.map((file) => dirname(file.path)), boardFolder);
  return removed.length;
}

const boardFolderIn = (arguments_) => resolve(arguments_.find((argument) => !argument.startsWith("--")) ?? BOARD_FOLDER);

const leftWords = (count) => (count === 0 ? "" : ` Left ${countWords(count)} inside the board's own folders.`);

function othersCommand(arguments_) {
  const boardFolder = realBoardFolder(boardFolderIn(arguments_));
  const listed = filesTheBoardDidNotWrite(boardFolder);
  if (!arguments_.includes("--remove")) return describeOthers(boardFolder, listed);
  const removable = listed.filter((file) => mayRemove(boardFolder, file.path));
  return `Removed ${countWords(removeOthers(boardFolder, removable))} the board did not write from ${boardFolder}.${leftWords(listed.length - removable.length)}`;
}

function removeWorkingCommand(paths) {
  for (const path of paths) realBoardFolder(dirname(dirname(resolve(path))));
  return JSON.stringify({ removed: removeWorkingFiles(paths) });
}

const COMMANDS = { "remove-working": removeWorkingCommand, others: othersCommand };

// Throws BoardFolderRefusal, before anything is read or removed, for a folder that is not a board's own.
export function run(args) {
  const [command, ...rest] = args;
  return (COMMANDS[command] ?? COMMANDS.others)(command in COMMANDS ? rest : args);
}

function main(args) {
  try {
    console.log(run(args));
  } catch (error) {
    if (!(error instanceof BoardFolderRefusal)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2));
}
