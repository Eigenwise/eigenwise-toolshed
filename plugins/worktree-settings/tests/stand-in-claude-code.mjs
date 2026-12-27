// Plays what Claude Code gives a hooks module, on real files and real git, for the cases that don't need a chat.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

// The clock is ahead, so that every file on disk counts as settled, unless a test sets it.
export function standInClaudeCode(folder, { now = () => Date.now() + 5000 } = {}) {
  const seen = { linesToPerson: [], filesRead: 0, processesStarted: 0 }
  const versionOf = (path) => (existsSync(path) ? Number(statSync(path, { bigint: true }).mtimeNs % 1_000_000_000_000n) + statSync(path).size : 0)
  const engine = {
    session: { info: async () => ({ platform: "windows" }), root: async () => folder },
    ui: { log: (line) => seen.linesToPerson.push(line) },
    fs: {
      exists: async (path) => existsSync(path),
      list: async (path) => readdirSync(path).map((name) => ({ name })),
      async read(path) {
        seen.filesRead += 1
        return readFileSync(path, "utf8")
      },
      async stat(path) {
        if (!existsSync(path)) throw new Error(`fs.stat ${path} failed: ENOENT`)
        const { mtimeMs, size } = statSync(path)
        return { mtimeMs, size, version: versionOf(path), realPath: realpathSync.native(path) }
      },
      async write(path, text, condition) {
        if (condition && condition.ifVersion !== versionOf(path)) return { isSet: false, version: versionOf(path) }
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, text)
        return { isSet: true, version: versionOf(path) }
      },
      async remove(path, condition) {
        if (condition.ifVersion !== versionOf(path)) return { isDeleted: false, version: versionOf(path) }
        rmSync(path)
        return { isDeleted: true, version: 0 }
      },
      rename: async (from, to) => renameSync(from, to),
    },
    clock: { now: async () => now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) },
    process: {
      async run([command, ...commandArguments], { cwd, env }) {
        seen.processesStarted += 1
        const { status, stdout, stderr } = spawnSync(command, commandArguments, { cwd, env: { ...process.env, ...env }, encoding: "utf8", windowsHide: true })
        return { exitCode: status, stdout, stderr }
      },
    },
  }
  return { engine, seen }
}
