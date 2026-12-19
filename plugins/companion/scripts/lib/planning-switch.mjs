// The person's own switch for the companion at planning: `.claude/companion/settings.json` in the project's main
// checkout. With no file or no `openAtPlanning` key it is unset and the companion is only offered; `true` opens it
// when planning starts, `false` keeps it quiet. Its folder keeps itself out of git, so the switch never leaves the
// machine. Nothing in a home folder is read.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { SWITCH_FILE_PARTS, switchStateFrom } from "./standing.mjs";

export const switchFileOf = (mainCheckout) => join(mainCheckout, ...SWITCH_FILE_PARTS);

function settingsIn(path) {
  try {
    const value = JSON.parse(readFileSync(path, "utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** The project's switch: "on", "off" or "unset". */
export const switchStateOf = (mainCheckout) => switchStateFrom(settingsIn(switchFileOf(mainCheckout)));

/** Writes the switch, with a `.gitignore` of `*` beside it when the folder has none. Any other key stays. */
function writeSwitch(mainCheckout, openAtPlanning) {
  const path = switchFileOf(mainCheckout);
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(join(dirname(path), ".gitignore"))) writeFileSync(join(dirname(path), ".gitignore"), "*\n");
  writeFileSync(path, `${JSON.stringify({ ...settingsIn(path), openAtPlanning }, null, 2)}\n`);
  return path;
}

export const keepClosed = (mainCheckout) => writeSwitch(mainCheckout, false);

export const openAtPlanning = (mainCheckout) => writeSwitch(mainCheckout, true);
