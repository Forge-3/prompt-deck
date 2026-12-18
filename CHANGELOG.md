# Changelog

## 1.3.0

- New **Hold to Talk** key: hold it and speak, and Claude Code writes your words into the prompt. Turn on dictation in Claude Code once with `/voice hold`.
- The call key is now a toggle: it starts a call and hangs up. A separate Hang Up key that you already use keeps working.
- The source is now strict TypeScript, and packages are built and published by GitHub Actions.
- Fixed: an update could fail with "The process cannot access the file".

## 1.2.0

- Terminal keys show whether Claude Code is working, ready or needs you, also for tabs in the background.
- Every command, shortcut and prompt key has its own icon.
- Microphone and hang-up keys show which tab they control.
- Fixed: the microphone state is kept separately for each terminal tab and follows Claude Code's own answer.

## 1.1.0

- New Slash Command, Saved Prompt and Shortcut keys.
- Fixed: suggestions shown in an empty prompt no longer count as a draft.
- Fixed: opening a window no longer moves terminal tabs to different keys.

## 1.0.0

- First release.
