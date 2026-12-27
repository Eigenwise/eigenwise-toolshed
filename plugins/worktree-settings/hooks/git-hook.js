export const localSettingsPath = ".claude/settings.local.json"
export const ignoreLine = `/${localSettingsPath}`
/** Stands above an ignore line the plugin wrote, so that cleaning up leaves one of the person's own alone. */
export const ignoreLineMarker = "# Added by the worktree-settings plugin"
export const hookSection = "hook.worktree-settings"
/** A worktree added with --no-checkout, as Codex does, has no post-checkout: git first writes its index when it is filled. */
export const hookEvents = ["post-checkout", "post-index-change"]

/** Both stand in git's folder for a worktree. */
export const noteFileName = "worktree-settings.json"
export const copiedFileName = "worktree-settings.copied"

/** Hooks in the git configuration exist since git 2.54. `version` is what `git --version` prints. */
export function needsNewerGit(version) {
  const [major, minor] = version.match(/\d+\.\d+/)[0].split(".").map(Number)
  return major < 2 || (major === 2 && minor < 54)
}

/**
 * The shell line git runs at each of the hookEvents, from the root of the worktree. A worktree is new
 * when it has no settings file and git's folder for it has no trace of the plugin: with a trace, the
 * person deleted the file. Its exit code becomes the one of `git checkout`, so every path returns 0.
 *
 * Every git command that writes the index runs it, in the main folder too, so what tells most of
 * them apart comes first and starts no other process.
 *
 * Nothing tells a plugin that it was removed outside a chat, so the line looks for the plugin in
 * the settings files and takes itself out when it is no longer on.
 */
export function hookCommand() {
  return [
    `plugin_state() { cat "$@" 2>/dev/null | tr -d "[:space:]" | grep -oE '"worktree-settings@[^"]*":(true|false)'; };`,
    `copy_local_settings() {`,
    `own=${localSettingsPath};`,
    // Only a worktree has a file called .git.
    `if [ -e "$own" ] || [ ! -f .git ]; then return 0; fi;`,
    // WSL shares the git configuration of a project it opens on the Windows disk.
    `case "$(uname -s)" in MINGW*|MSYS*) ;; *) return 0;; esac;`,
    // Git can be writing another index than the worktree's own.
    `unset GIT_INDEX_FILE;`,
    `git_dir=$(git rev-parse --path-format=absolute --git-dir) || return 0;`,
    `if [ -e "$git_dir/${noteFileName}" ] || [ -e "$git_dir/${copiedFileName}" ]; then return 0; fi;`,
    `common=$(git rev-parse --path-format=absolute --git-common-dir) || return 0;`,
    `main=\${common%/.git};`,
    `if [ "$git_dir" = "$common" ] || [ "$main" = "$common" ]; then return 0; fi;`,
    `state=$(plugin_state "$main/$own");`,
    `[ -n "$state" ] || state=$(plugin_state "$main/.claude/settings.json" .claude/settings.json);`,
    `case "$state" in *:true*) ;; *) git config --local --get ${hookSection}.command >/dev/null && git config --local --remove-section ${hookSection}; return 0;; esac;`,
    `[ -f "$main/$own" ] || return 0;`,
    // A sparse checkout can leave out a file that is committed, and before the first checkout git's index is empty.
    `if git ls-files --error-unmatch --with-tree=HEAD -- "$own" >/dev/null 2>&1; then return 0; fi;`,
    // The branch of the new worktree can lack the .gitignore line that the main folder has.
    `git check-ignore -q "$own" || { grep -qxF "${ignoreLine}" "$common/info/exclude" 2>/dev/null || printf "\\n%s\\n%s\\n" "${ignoreLineMarker}" "${ignoreLine}" >>"$common/info/exclude"; git check-ignore -q "$own"; } || return 0;`,
    `mkdir -p .claude && cp "$main/$own" "$own" && git hash-object --no-filters "$own" >"$git_dir/${copiedFileName}";`,
    `return 0; };`,
    `copy_local_settings`,
  ].join(" ")
}
