import type { EngineInterface } from 'claude-code'

import type { VersionedFiles } from './store'

/** The session's files as the records are written through: a missing file stands at version 0, as the host's own conditional write counts it. */
export function filesOfSession($: EngineInterface): VersionedFiles {
  return {
    read: path => $.fs.read(path),
    write: (path, text) => $.fs.write(path, text),
    exists: path => $.fs.exists(path),
    list: path => $.fs.list(path),
    version: path => $.fs.stat(path).then(
      stat => stat.version ?? 0,
      () => 0,
    ),
    writeAtVersion: async (path, text, version) => (await $.fs.write(path, text, { ifVersion: version })).isSet,
  }
}
