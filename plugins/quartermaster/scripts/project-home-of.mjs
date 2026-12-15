// The folder a project's Quartermaster records live in, for a script handed the folder a session runs in. The hooks
// module resolves it by the same rule (hooks/project-home.mjs), so a script never writes where the pane does not read.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { candidateHomes, projectHomeAmong, recordsFolderOf } from '../hooks/project-home.mjs';
import { configDirectoryOf } from './config-directory.mjs';

function repositoryRootOf(start) {
  for (let folder = start; ; folder = path.dirname(folder)) {
    if (existsSync(path.join(folder, '.git'))) return folder;
    if (path.dirname(folder) === folder) return null;
  }
}

export function projectHomeOf(projectPath, environment) {
  const start = path.resolve(projectPath);
  const folders = candidateHomes(start, repositoryRootOf(start), configDirectoryOf(environment, homedir()));
  const home = projectHomeAmong(folders, folders.map((folder) => existsSync(recordsFolderOf(folder))));
  return home === folders[0] ? start : path.resolve(home);
}
