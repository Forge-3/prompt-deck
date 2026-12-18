# Prompt Deck

A free, open-source Stream Deck plugin for people who run Claude Code in Windows Terminal.
It works with Claude Code installed on Windows and inside WSL.

![Usage keys](marketplace/gallery-1-usage.png)

| Action | What it does |
| --- | --- |
| Usage | 5-hour and weekly limits on one key |
| 5-Hour Usage, Weekly Usage | The same limits as separate ring charts |
| Terminal Tab | Shows a Windows Terminal tab by name, whether Claude Code is working, ready or needs you, and switches to it |
| Slash Command | Runs a command such as `/compact`, `/context` or `/code-review`, or one you type in |
| Saved Prompt | Sends a prompt you wrote once in the key settings |
| Shortcut | Interrupt, switch mode, task list, background, stash prompt, switch model |
| Start Voice Call, Hang Up | Types `/voice call` or `/voice hangup` |
| Toggle Microphone | Types `/voice mute` or `/voice unmute` and shows the state; every tab has its own |

## Install

You need Windows 10 or 11, Stream Deck 7.1 or newer and Windows Terminal.

1. Download `com.forge3.prompt-deck.streamDeckPlugin` from [Releases](https://github.com/Forge-3/prompt-deck/releases) and open it.
2. Drag actions from the **Prompt Deck** category onto your keys.
3. For the usage keys, select one and press **Connect** next to Windows or your WSL distribution.
   Numbers appear after the next reply in Claude Code (Pro, Max or Ultra plan).
4. Connect also lets the terminal keys follow tabs in the background. Open each tab once after it has
   shown its status line, so that the plugin learns which session runs in it.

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

## Limitations

- Usage updates only while you use Claude Code on this computer. Use the same account in Windows and WSL,
  otherwise the numbers of both accounts get mixed.
- The `/voice call` commands are not covered by the Claude Code documentation and may change. Finding the prompt,
  typing and reading the answer were tested in Claude Code; muting and hanging up only in a simulated call.
- The microphone key remembers what it did itself, per tab. It does not notice a change made in the terminal.
- Session states of Claude Code installed on Windows were not tested with a real installation.
- A custom `CLAUDE_CONFIG_DIR` is not supported.

## Development

There are no npm dependencies and no build step.

    npm test            # Node.js 24; run it on Windows too, it covers Git Bash and PowerShell
    npm run validate
    npm run pack        # writes dist/com.forge3.prompt-deck.streamDeckPlugin

| File in `com.forge3.prompt-deck.sdPlugin` | Role |
| --- | --- |
| `bin/plugin.js` | Stream Deck connection and key logic |
| `bin/terminal.ps1` | Lists and focuses tabs, types text and shortcuts |
| `bin/commands.js` | The commands and shortcuts on offer |
| `bin/slots.js` | Decides which tab each Terminal Tab key shows |
| `bin/setup.js` | Connects and disconnects the status line |
| `bin/sessions.js` | Follows the state of Claude Code sessions |
| `bin/calls.js` | Remembers the voice call of each tab |
| `bin/icons.js` | Icons on the keys |
| `bin/usage.js` | Reads and merges the saved limits |
| `bin/render.js` | Draws the keys |
| `statusline/` | Scripts that Claude Code runs |

## License

[MIT](LICENSE). This plugin was developed with the help of AI.

This is an unofficial project. It is not affiliated with, endorsed by or sponsored by Anthropic or Elgato.
Claude and Claude Code are trademarks of Anthropic. Stream Deck is a trademark of Corsair/Elgato.
