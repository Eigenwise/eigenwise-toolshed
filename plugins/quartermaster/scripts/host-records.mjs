import { readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export function readJsonOrEmpty(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return parsed !== null && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const comparablePath = (path) => (process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path));

// One folder can be spelled two ways on Windows, a short name and the long one, and the host may record either.
// So paths are compared by what they resolve to on disk. A part that does not exist yet is kept as it was given.
function canonicalPath(path) {
  const absolute = resolve(path);
  try {
    return realpathSync.native(absolute);
  } catch {
    const parent = dirname(absolute);
    return parent === absolute ? absolute : join(canonicalPath(parent), basename(absolute));
  }
}

export const isSamePath = (first, second) => comparablePath(canonicalPath(first)) === comparablePath(canonicalPath(second));

export const hostProjectSlug = (projectPath) => resolve(projectPath).replace(/[^a-zA-Z0-9]/g, "-");
