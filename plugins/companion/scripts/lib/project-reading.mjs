// Everything the view needs from one project folder, read once per refresh: its board, its checkouts and which plugins
// have files there. The board is the main checkout's, as a session in a linked worktree finds it.
import { basename, join, resolve } from "node:path";
import { BOARD_FOLDER_NAME, readBoard } from "./board-files.mjs";
import { deliveryFactsOf, gitRunnerIn } from "./delivery-facts.mjs";
import { readUsageEvidence } from "./observability-files.mjs";
import { handoffFolderOf, readHandoffs } from "./handoff-files.mjs";
import { presentationFolderOf, readPresentations } from "./presentation-files.mjs";
import { configDirectoryOf, readPluginAvailability } from "./plugin-availability.mjs";
import { readQuartermasterEvidence } from "./quartermaster-files.mjs";
import { readRulesEvidence } from "./rules-files.mjs";
import { listWorktreesWithGit, mainCheckoutOf, parseWorktreeList } from "./worktrees.mjs";

/**
 * @typedef {{
 *   name: string, mainCheckout: string, boardFolder: string, board: import("./board-files.mjs").BoardRead,
 *   worktrees: import("./worktrees.mjs").Worktree[], plugins: ReturnType<typeof readPluginAvailability>,
 *   quartermaster?: import("./quartermaster-files.mjs").QuartermasterEvidence, usage?: import("./observability-files.mjs").UsageEvidence,
 *   rules?: import("./rules-files.mjs").RulesEvidence, delivery: Record<string, import("./delivery-facts.mjs").DeliveryFacts>,
 *   handoffFolder: string, handoffs: import("./handoffs.mjs").Handoff[],
 *   presentations: Record<string, { value?: unknown, unreadable?: string }>
 * }} ProjectRead
 * @typedef {{ listWorktrees?: (projectFolder: string) => string, configDirectory?: string, git?: (mainCheckout: string) => import("./delivery-facts.mjs").GitRunner }} ReadingOptions
 */

/** Where the board of a project folder is, from the same one git call the reading makes. */
export function boardFolderOf(projectFolder, options = {}) {
  const listWorktrees = options.listWorktrees ?? listWorktreesWithGit;
  const worktrees = parseWorktreeList(listWorktrees(resolve(projectFolder)));
  const mainCheckout = mainCheckoutOf(worktrees, resolve(projectFolder));
  return { worktrees, mainCheckout, boardFolder: join(mainCheckout, BOARD_FOLDER_NAME) };
}

// One set of facts per branch a ticket names, taken at refresh from fixed git calls.
function deliveryOf(board, git) {
  const branches = board.found ? new Set(board.tickets.flatMap((ticket) => ticket.branch ?? [])) : new Set();
  return Object.fromEntries([...branches].map((branch) => [branch, deliveryFactsOf(branch, git)]));
}

const presentOnly = (key, value) => (value === undefined ? {} : { [key]: value });

/** @param {string} projectFolder @param {ReadingOptions} options @returns {ProjectRead} */
export function readProject(projectFolder, options = {}) {
  const { worktrees, mainCheckout, boardFolder } = boardFolderOf(projectFolder, options);
  const board = readBoard(boardFolder);
  const configDirectory = options.configDirectory ?? configDirectoryOf(process.env);
  const handoffFolder = handoffFolderOf(mainCheckout);
  return {
    name: basename(mainCheckout).replace(/\.git$/, ""),
    mainCheckout,
    boardFolder,
    board,
    worktrees,
    plugins: readPluginAvailability({ mainCheckout, boardFound: board.found, configDirectory }),
    ...presentOnly("quartermaster", readQuartermasterEvidence(mainCheckout)),
    ...presentOnly("usage", readUsageEvidence(configDirectory, mainCheckout)),
    ...presentOnly("rules", readRulesEvidence(mainCheckout)),
    delivery: deliveryOf(board, (options.git ?? gitRunnerIn)(mainCheckout)),
    handoffFolder,
    handoffs: readHandoffs(handoffFolder),
    presentations: readPresentations(presentationFolderOf(mainCheckout)),
  };
}
