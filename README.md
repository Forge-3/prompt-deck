# Prompt Deck

A free, open-source Stream Deck plugin for people who run Claude Code in Windows Terminal.
It works with Claude Code installed on Windows and inside WSL.

![Prompt Deck on a Stream Deck XL: dictation, voice call, usage limits and terminal tabs](marketplace/photo.jpg)

The three blue keys in the photo belong to another plugin.

![Usage keys](marketplace/gallery-1-usage.png)

| Action | What it does |
| --- | --- |
| Usage | 5-hour and weekly limits on one key |
| 5-Hour Usage, Weekly Usage | The same limits as separate ring charts |
| Terminal Tab | Shows a Windows Terminal tab by name, whether Claude Code is working, ready or needs you, and switches to it |
| Slash Command | Runs a command such as `/compact`, `/context` or `/code-review`, or one you type in |
| Saved Prompt | Sends a prompt you wrote once in the key settings |
| Shortcut | Interrupt, switch mode, task list, background, stash prompt, switch model |
| Hold to Talk | Push-to-talk dictation: hold the key and speak, and your words appear in the prompt |
| Voice Call | One key that starts a call with `/voice call` and ends it with `/voice hangup`; every tab has its own |
| Toggle Microphone | Types `/voice mute` or `/voice unmute` and shows the state; every tab has its own |

## Install

You need Windows 10 or 11, Stream Deck 7.1 or newer and Windows Terminal.

1. Download `com.forge3.prompt-deck.streamDeckPlugin` from [Releases](https://github.com/Forge-3/prompt-deck/releases) and open it.
2. Drag actions from the **Prompt Deck** category onto your keys.
3. For the usage keys, select one and press **Connect** next to Windows or your WSL distribution.
   Numbers appear after the next reply in Claude Code (Pro, Max or Ultra plan).
4. Connect also lets the terminal keys follow tabs in the background. Open each tab once after it has
   shown its status line, so that the plugin learns which session runs in it.
5. For Hold to Talk, run `/voice hold` once in Claude Code to turn on
   [dictation](https://code.claude.com/docs/en/voice-dictation).

## What it changes and reads

- **Connect** adds a [status line](https://code.claude.com/docs/en/statusline) to `~/.claude/settings.json`
  and puts its files, including a backup of your settings, in `~/.claude/prompt-deck`.
  A status line you already had keeps working. **Disconnect** restores it; do that before you uninstall the plugin.
- The status line script saves only the usage percentages and reset times, to `%LOCALAPPDATA%\PromptDeck`.
- The status line also shows a short marker such as `#1a2b3c`, the start of the session ID. The plugin reads it
  from the screen to match tabs with sessions.
- While a terminal key is visible, the plugin runs `claude agents --json` every two seconds in connected
  environments to read the state of your sessions, and reads the visible text of the open tabs.
- The plugin never reads your Claude credentials and makes no internet requests.
- Keys that type read the visible text of the target tab. They type only what the key is set to,
  only into an empty Claude Code prompt, and press Enter only once the terminal shows exactly that text.
  `/clear` needs a second press.
- Hold to Talk holds the space bar in the target tab, like your keyboard would. It lets go when you release the key or
  when another window comes to the front. The plugin does not record sound; Claude Code does.

## Limitations

- Hold to Talk needs Claude Code's hold mode with the default space bar. It does not work with `/voice tap` or a
  different dictation key. The text is not sent by itself, unless you set `autoSubmit` in Claude Code.
- Usage updates only while you use Claude Code on this computer. Use the same account in Windows and WSL,
  otherwise the numbers of both accounts get mixed.
- The `/voice call` commands are not covered by the Claude Code documentation and may change.
- The call and microphone keys remember what they did themselves, per tab. A change made in the terminal shows up
  after the next press.
- Session states of Claude Code installed on Windows were not tested with a real installation.
- A custom `CLAUDE_CONFIG_DIR` is not supported.

## Development

You need Node.js 24 or newer. The plugin is strict TypeScript, compiled with `tsc`, without runtime dependencies.

    npm ci --ignore-scripts
    npm run check       # types, tests, build, manifest; run it on Windows too, it covers Git Bash and PowerShell
    npm run pack        # writes dist/com.forge3.prompt-deck.streamDeckPlugin

| Path | Role |
| --- | --- |
| `src/plugin/plugin.ts` | Stream Deck connection and key logic |
| `src/plugin/commands.ts` | The commands and shortcuts on offer |
| `src/plugin/slots.ts` | Decides which tab each Terminal Tab key shows |
| `src/plugin/sessions.ts` | Follows the state of Claude Code sessions |
| `src/plugin/calls.ts` | Remembers the voice call of each tab |
| `src/plugin/setup.ts` | Connects and disconnects the status line |
| `src/plugin/usage.ts` | Reads and merges the saved limits |
| `src/plugin/render.ts`, `icons.ts` | Draw the keys |
| `src/ui/settings.ts` | The settings page of a key |
| `com.forge3.prompt-deck.sdPlugin/bin/terminal.ps1` | Lists and focuses tabs, types text and shortcuts, holds the space bar |
| `com.forge3.prompt-deck.sdPlugin/statusline/` | Scripts that Claude Code runs |

Stream Deck silently ignores a package with the version that is already installed, so raise the version before you
install a new build.

### Releasing

Every push and pull request is checked on Linux and Windows. To publish a version:

1. Add a `## 1.2.3` section to [CHANGELOG.md](CHANGELOG.md) and commit it.
2. Run `npm version 1.2.3`. It updates both version numbers, commits and creates the tag `v1.2.3`.
3. Run `git push --follow-tags`. GitHub Actions checks the version, packs the plugin, signs its provenance and
   creates the release.

Check that a downloaded package was built here with
`gh attestation verify com.forge3.prompt-deck.streamDeckPlugin --repo Forge-3/prompt-deck` (from 1.3.1).

## License

[Apache License 2.0](LICENSE). You may use, change and share Prompt Deck, also commercially. If you share it or a
changed version, include the license, keep the credit to Forge3 from [NOTICE](NOTICE), and mark the files you changed.
Versions up to 1.3.1 were released under the MIT License.

This is an unofficial project. It is not affiliated with, endorsed by or sponsored by Anthropic or Elgato.
Claude and Claude Code are trademarks of Anthropic. Stream Deck is a trademark of Corsair/Elgato.
