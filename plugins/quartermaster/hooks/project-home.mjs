// Where a project's Quartermaster records live when the session, or the shell inside it, sits in a subfolder. The hooks
// module and the scripts both resolve it here, so neither looks in a folder the other did not write to.

const withForwardSlashes = (folder) => folder.replace(/\\/g, '/').replace(/\/+$/, '');

// Windows hands the same folder back with either drive-letter case.
export const sameFolder = (first, second) =>
  first === second || (/^[a-z]:/i.test(first) && first.toLowerCase() === second.toLowerCase());

const isInside = (folder, ancestor) => sameFolder(folder.slice(0, ancestor.length + 1), `${ancestor}/`) || sameFolder(folder, ancestor);

const parentOf = (folder) => folder.slice(0, folder.lastIndexOf('/'));

export const recordsFolderOf = (folder) => `${folder}/.claude/quartermaster`;

/** The folder itself, then each parent up to and including `stop`. A `stop` that does not hold the folder gives the folder alone. */
export function foldersUpTo(start, stop) {
  const from = withForwardSlashes(start);
  const to = withForwardSlashes(stop ?? start);
  if (!isInside(from, to)) return [from];
  const folders = [];
  for (let folder = from; folder.length > to.length; folder = parentOf(folder)) folders.push(folder);
  const last = from.slice(0, to.length);
  return [...folders, /^(?:[a-z]:)?$/i.test(last) ? `${last}/` : last];
}

/** The folder and every folder above it, nearest first, short of the drive itself. */
export function ancestorsOf(start) {
  const folders = [];
  for (let folder = withForwardSlashes(start); folder.includes('/'); folder = parentOf(folder)) folders.push(folder);
  return folders;
}

// The home folder's `.claude` is the config directory, which holds Quartermaster's event files under the same folder
// name. That is not a project's records.
const holdsTheConfigDirectory = (folder, configDirectory) =>
  typeof configDirectory === 'string' && sameFolder(`${folder}/.claude`, withForwardSlashes(configDirectory));

/**
 * Every folder that may be the project's home, nearest first: never above the checkout the session is in (the nearest
 * folder with a `.git`, so a linked worktree stays its own project), never the config directory's own parent.
 */
export function candidateHomes(start, checkoutRoot, configDirectory) {
  const folders = foldersUpTo(start, checkoutRoot);
  // A home folder kept in git is not one project: nothing above the session's own folder is looked at there.
  return folders.some((folder) => holdsTheConfigDirectory(folder, configDirectory)) ? folders.slice(0, 1) : folders;
}

/**
 * The nearest folder that already has records, so a subfolder with records of its own keeps them. With none anywhere,
 * the checkout itself (the last candidate), so a first round started in a subfolder is found again from the root; with
 * no checkout that is the session's own folder.
 */
export function projectHomeAmong(folders, hasRecords) {
  const nearest = folders.findIndex((_, index) => hasRecords[index] === true);
  return folders[nearest < 0 ? folders.length - 1 : nearest];
}
