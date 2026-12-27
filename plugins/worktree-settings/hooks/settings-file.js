import { localSettingsPath } from "./git-hook.js"

export const settingsFileIn = (folder) => `${folder}/${localSettingsPath}`

/** Undefined when there is no such file. */
export async function statOf($, path) {
  try {
    return await $.fs.stat(path, { resolve: true })
  } catch (error) {
    if (/\bENOENT\b/.test(error.message)) return undefined
    throw error
  }
}
