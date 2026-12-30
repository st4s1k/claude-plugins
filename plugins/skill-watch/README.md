# claude-skill-watch

**Automatically alerts a running Claude Code session when any skill it already loaded changes on disk.**

When you iterate on a `SKILL.md` file in another terminal or pull updated team skills mid-session, long-running Claude Code sessions keep following the stale rules already in context. `claude-skill-watch` tracks every loaded skill's file hash and injects a crisp one-line reload notice on the very next prompt or tool result — at **zero extra model turns**.

![Skill change reload alert](../../docs/screenshots/skill-watch-alert.png)

## How it works

| Hook | What it does |
|---|---|
| `skill.prompt` | Records the resolved `SKILL.md` path, `mtime`, `size`, and content hash whenever a skill loads. |
| `UserPromptSubmit` | Stats each watched file (a few ms); if the hash changed externally, appends one `additionalContext` line naming the skill and path. |
| `PostToolUse` | Re-checks watched skills after tool runs — and ignores `Read` / `Edit` / `Write` calls made by the session itself so you never get noisy self-alerts. |

## Install

```sh
git clone https://github.com/st4s1k/claude-skill-watch.git
ln -s "$(pwd)/claude-skill-watch" ~/.claude/skills/skill-watch-mod
```

Run `/reload-plugins` in open Claude Code sessions.

## Development & checks

```sh
./check.sh
```

Runs `claude plugin test`, `tsc --noEmit`, and `claude plugin validate`.

## License

[MIT](LICENSE)
