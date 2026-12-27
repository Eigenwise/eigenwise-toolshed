# worktree-settings

A Claude Code plugin for Windows. The first chat in a new git worktree has the settings you keep for yourself in a project: your plugins, approvals, variables and hooks. And what you allow in one worktree counts in the whole project.

> **Free and MIT-licensed.** If it saves you time, [sponsoring on GitHub](https://github.com/sponsors/Eigenwise) or [buying me a coffee](https://ko-fi.com/eigenwise) helps me keep building and maintaining it. More in [Support](#support).

Claude Code keeps those settings in `.claude/settings.local.json`. On Linux, a chat in a worktree uses the file of the main folder, which is the folder you cloned or created the project in. On Windows it looks in the worktree itself, and a worktree made with `git worktree add` has no such file, because git ignores it. So your plugins are missing there and Claude asks again for what you already allowed.

If you only make worktrees with `claude --worktree`, Claude Code can do part of this by itself: put a [`.worktreeinclude` file](https://code.claude.com/docs/en/worktrees#copy-gitignored-files-into-worktrees) in the project's main folder with the line `.claude/settings.local.json`, and your settings are copied along when the worktree is made. It does nothing for a plain `git worktree add`, and what you allow in the worktree doesn't come back to the main folder. This plugin does both.

With this plugin, Windows does the same as Linux, apart from [a few differences](#what-stays-different). By its documentation a Mac works like Linux; I haven't tried one. On a Mac, on Linux and in WSL the plugin does nothing.

## Switch it on

You need git 2.54 or newer. `git --version` shows yours, and `git update-git-for-windows` updates it. With [an older git](#what-stays-different) you get most of it. I tried it with Claude Code 2.1.358, not with older versions.

1. Open a terminal in the project's **main folder**, not in a worktree, and run:

   ```bash
   claude plugin marketplace add Eigenwise/eigenwise-toolshed --scope local
   claude plugin install worktree-settings@eigenwise-toolshed --scope local
   ```

2. Start a new chat in the main folder and send a message. That sets up the project, once.
3. Make a worktree, for example with `git worktree add ../login -b login`, and start a chat in it. It has your settings from its first message.

That also works for a worktree Codex makes with `codex --worktree`, and for one you add with `--no-checkout` and check out later. Worktrees you already had get your settings in step 2: start a new chat there after it.

Do this in each project where you want it. It has to be switched on in the project itself: installed for your whole computer only (without `--scope local`), it doesn't set up new worktrees, and the first chat in one starts without your settings.

## What travels and what stays

"Don't ask again" in one worktree counts in the main folder, and from there in the other worktrees. The same goes for everything else you set, change or remove in a worktree, including plugins you switch on or off there. This plugin too: switch it off in one worktree and it's off in the whole project.

- **Everything in the main folder's `.claude/settings.local.json` travels**, also keys and passwords you put in there. Each worktree gets its own copy, which git ignores.
- **When both changed the same setting, the main folder's counts**, and you're told once.
- **What a worktree already had before the plugin first looked at it stays there.** Where the main folder has another value for it, you're told once.
- **`pluginConfigs` in a worktree stays in that worktree.**
- **A settings file that is committed in a branch doesn't reach the main folder.** What such a branch leaves in a worktree, after a switch or a merge for example, stays in that worktree. Only when you fetch the file yourself, with `git restore --source`, `git apply` or out of a stash, does it count as set by you.
- **Emptying or losing the main folder's file removes nothing in the worktrees.** What a worktree has by then stays there. Take out the settings one by one if you want them gone everywhere.

If you'd rather keep approvals in the worktree, there's [a setting for that](#keep-approvals-in-the-worktree).

## Keep approvals in the worktree

Do you want what you allow in a worktree to count only there? Add this to `.claude/settings.local.json` in the **main folder**, next to what is in it already:

```json
{
  "pluginConfigs": {
    "worktree-settings@eigenwise-toolshed": {
      "options": { "keepApprovalsInWorktree": true }
    }
  }
}
```

It's for everything you set, change or remove in a worktree, so also a model or a variable. The worktree keeps its own value, also when the main folder's changes later. Everything else in the main folder still travels to the worktrees.

It counts for all worktrees of the project, and only in the main folder's file: in a worktree's file it does nothing. To switch it off, make it `false` or take it out. What you set from then on travels again.

Switching moves nothing by itself. An approval you gave while it was on belongs to that worktree for good, also when you remove it there and give it again later. If you want it in the whole project after all, give it in the main folder.

## What stays different

- **It takes a moment.** The plugin works while a chat is open, in that worktree or in the main folder. A worktree you already had looks for changes when you start a chat in it or send a message, and Claude Code needs a moment to notice them. If Claude runs a command before that, it can ask once more.
- **A plugin you switch on can need one chat more.** Plugins load when a chat starts. If no chat was open in the main folder since, the next chat in a worktree you already had only fetches the setting, and the one after it has the plugin.
- **A chat you start in a subfolder** has none of this. On Windows, Claude Code then reads and saves the settings in that subfolder. Start your chats in the top folder of the worktree.
- **With git older than 2.54**, the first chat in a new worktree starts without your settings. The plugin tells you so once per project. Start a chat in the main folder after you make the worktree, and the next chat in that worktree has them. After you update git, the next chat in the main folder does the rest.
- **Some programs switch git hooks off by name when they make a worktree.** This plugin's hook then doesn't run, and the first chat there starts without your settings. Do the same as with an older git: first a chat in the main folder, then a new one in the worktree.
- **Something you remove in the very moment it arrived can come back once.** The plugin then can't tell it from an older file that Claude Code saved over the new one. Remove it again and it stays away. Whatever you remove later stays away the first time, also when no chat was open.
- **A link to another drive gets nothing from the worktrees.** If the main folder's `settings.local.json` is a link to a file on another drive, the plugin can't replace that file in one step, so it tells you and leaves it as it is. The worktrees still get what is in it.
- **What happens while no chat is open can be missed.** If the main folder's file is lost and a new one is made before a chat looked, the worktrees follow the new one. And if you change by hand what a branch left in a worktree, before a chat looked, it counts as set by you.
- **Two changes at the very same moment.** The plugin replaces the main folder's file in one step, and only when nobody changed it since it looked. A change that lands exactly between that look and the replacing can still get lost. Claude Code's own saves have such a moment too.
- **Git gets a little slower.** The hook also runs at commands like `git add` and `git commit`, in the main folder too. That adds a fraction of a second to each.

The plugin leaves these alone:

- Projects that have `.claude/settings.local.json` in git, or a `.gitignore` that makes git show it. While the main folder is on a branch that has the file in git, nothing travels either.
- Submodules, and worktrees of a bare repository.

## Take it off

1. Leave a chat open in the main folder. In a terminal in that same folder, run:

   ```bash
   claude plugin uninstall worktree-settings@eigenwise-toolshed --scope local
   ```

2. Type `/reload-plugins` in the chat and leave it open a moment. The plugin then removes what it put in the project's `.git` folder: a hook in the git configuration, a line in `.git/info/exclude` and its notes.

Without an open chat, the hook goes at the next new worktree. The line in `.git/info/exclude` and the notes stay, and do no harm.

The settings files in the worktrees stay, because approvals that are only there can be in them. `git status` can show them from then on, when nothing else ignores them, so check that you don't commit the keys in them. They also still name this plugin, so a chat there can load it, but it no longer changes anything. Delete a file when you don't need its approvals.

If you switch the plugin on again later, a worktree keeps what it has by then to itself, and gets what it lacks from the main folder.

## Support

Worktree Settings is free and MIT-licensed. If it saves you time, [a coffee](https://ko-fi.com/eigenwise) or [a GitHub sponsorship](https://github.com/sponsors/Eigenwise) helps me keep building and maintaining it.

| Ko-fi | GitHub Sponsors |
|:-----:|:---------------:|
| <a href="https://ko-fi.com/eigenwise"><img height="32" alt="Support me on Ko-fi" src="https://ko-fi.com/img/githubbutton_sm.svg"></a> | <a href="https://github.com/sponsors/Eigenwise"><img height="32" alt="Sponsor on GitHub" src="https://img.shields.io/badge/Sponsor-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white"></a> |

## License

MIT.
