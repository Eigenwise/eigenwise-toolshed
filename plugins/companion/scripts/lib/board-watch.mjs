// Says which project changed, once per burst of writes. Only the board's own files count: board.json, the tickets and
// the plans. Working files beside them (briefs, returns, pages) change nothing the view shows. The project's handoff
// folder counts too: an answer queued, withdrawn or taken there, by this companion or another one, changes the view.
import { existsSync, watch } from "node:fs";

const BOARD_FILE = /^(?:board\.json|(?:tickets|stories)(?:\/[^/]+\.md)?)$/;
const HANDOFF_FILE = /^[A-HJ-NP-Z2-9]{6}(?:\.taken)?\.json$/;
const QUIET_MILLISECONDS = 150;
// A handoff folder is made by the first answer queued, possibly by another process: look for it again this often.
const LOOK_AGAIN_MILLISECONDS = 2000;

// Some platforms give no name for a change; then it may have been any file, so it counts.
const isUnnamed = (name) => name === null || name === undefined;

export const isBoardFileName = (name) => isUnnamed(name) || BOARD_FILE.test(String(name).replace(/\\/g, "/"));

export const isHandoffFileName = (name) => isUnnamed(name) || HANDOFF_FILE.test(String(name));

function watchFolder({ folder, id, recursive, counts }, onChange, timers) {
  const announce = () => {
    timers.delete(id);
    onChange(id);
  };
  const watcher = watch(folder, { recursive, persistent: false }, (_event, name) => {
    if (!counts(name)) return;
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(announce, QUIET_MILLISECONDS));
  });
  // A folder removed while it is watched ends its watch; the view still reads whatever is there on refresh.
  watcher.on("error", () => watcher.close());
  return watcher;
}

const boardWatch = (project) => ({ folder: project.boardFolder, id: project.id, recursive: true, counts: isBoardFileName });

const handoffWatch = (project) => ({ folder: project.handoffFolder, id: project.id, recursive: false, counts: isHandoffFileName });

/** Watches each handoff folder once it is there; never makes one. */
function watchHandoffFolders(projects, onChange, timers) {
  const watched = new Map();
  const lookForFolders = () => {
    const waiting = projects.filter((project) => project.handoffFolder !== undefined && !watched.has(project.id) && existsSync(project.handoffFolder));
    for (const project of waiting) watched.set(project.id, watchFolder(handoffWatch(project), onChange, timers));
    return waiting;
  };
  lookForFolders();
  // A folder that appears later was made by a first answer, already written before the watch began: that is a change.
  const lookAgain = setInterval(() => lookForFolders().forEach((project) => onChange(project.id)), LOOK_AGAIN_MILLISECONDS);
  lookAgain.unref();
  return () => {
    clearInterval(lookAgain);
    for (const watcher of watched.values()) watcher.close();
  };
}

/**
 * A board folder that is not there when the companion starts is not watched; the view still reads it on every refresh.
 * @param {{ id: string, boardFolder: string, handoffFolder?: string }[]} projects @param {(projectId: string) => void} onChange
 */
export function watchBoards(projects, onChange) {
  const timers = new Map();
  const watchers = projects.filter((project) => existsSync(project.boardFolder)).map((project) => watchFolder(boardWatch(project), onChange, timers));
  const stopHandoffs = watchHandoffFolders(projects, onChange, timers);
  return {
    close() {
      for (const watcher of watchers) watcher.close();
      stopHandoffs();
      for (const timer of timers.values()) clearTimeout(timer);
    },
  };
}
