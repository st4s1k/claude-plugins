# claude-usage-line

**Live weekly Claude Code quota and calendar-pace indicator right under your prompt.**

Never get surprised by a weekly quota wall mid-task. `claude-usage-line` appends a single calm line to Claude Code's footer showing how much of your weekly window is used, how much remains, when it resets, and whether you are ahead of or behind calendar pace — synced across every open Claude Code session on your machine.

![Weekly usage pace states](../../docs/screenshots/usage-line-states.png)

## Pace colors

| Color | Meaning |
|---|---|
| **Muted green** | Behind calendar pace — plenty of room left in the week. |
| **Muted amber** | 1–5 % ahead of calendar pace — pace is warming up. |
| **Muted red** | > 5 % ahead of calendar pace — spending faster than the week elapses. |
| **Dim grey** | Right on pace, or reset time unavailable. |

## How it works

- **Cross-session sync** — reads Claude Code's own `session.usage()` and `session.measure` rate-limit updates and shares the newest reading across all open sessions via `~/.claude/usage-line/latest.json` (atomic temp-file + rename).
- **Live countdown** — refreshes every 30 seconds and only redraws when the displayed text changes.
- **Optional macOS OAuth pace read** — on macOS, claims a shared 5-minute rate-limited slot (honoring `Retry-After` on 429) to refresh the weekly figure even while a session sits idle, reading Claude Code's existing macOS Keychain token (`Claude Code-credentials`) via `curl -K -` stdin so the token never touches disk, logs, or process args. On Linux/Windows or without Keychain access, it falls back cleanly to `session.usage()` / `session.measure`.
- **Optional per-model pool** — set `CLAUDE_USAGE_MODEL=Opus` (or any model `display_name` returned by the usage endpoint) to show that model's weekly share right before `week`.

## Install

```sh
git clone https://github.com/st4s1k/claude-usage-line.git
ln -s "$(pwd)/claude-usage-line" ~/.claude/skills/usage-line-mod
```

Run `/reload-plugins` in open Claude Code sessions.

## Development & checks

```sh
./check.sh
```

Runs `claude plugin test`, `tsc --noEmit`, and `claude plugin validate`.

## License

[MIT](LICENSE)
