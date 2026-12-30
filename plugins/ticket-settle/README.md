# ticket-settle

**Hand over a long Claude Code chat, clear its context, and resume cleanly — in one click or command.**

Long sessions slow down, burn context on old turns, and drift after compaction. `ticket-settle` saves a crisp handover note (to `WORK.md` for a Jira ticket, or to a session handover file under `~/.claude/projects/` for standalone work), runs `/clear`, and automatically resumes your fresh session right where you left off.

![Footer buttons and /handover command](../../docs/screenshots/footer-buttons.png)

## How it works

![Automatic clear and resume flow](../../docs/screenshots/handover-resume.png)

| Surface | What it does |
|---|---|
| **`handover`** button / `/handover` | Saves current progress, clears the chat, and auto-resumes on a fresh context while work continues. |
| **`settle`** button / `/settle` | Marks completed work done, records lessons to memory, clears the chat, and auto-resumes. |
| **`mcp__ticket-settle__clear`** tool | Arms a safe post-turn `/clear` + resume prompt (`key` + `name` for `WORK.md`, or `file` under `~/.claude/projects/`). |

### Guardrails built in

- **Zero extra turns** — `/handover` and `/settle` dispatch straight into your workflow skill via timer, never burning an intermediate model turn.
- **Project-skill friendly** — if a repository already defines its own `/settle` or `/handover` skill, `ticket-settle` yields to it automatically.
- **Works with or without `ticket-workflow`** — dispatches `/ticket-workflow` if installed in `~/.claude/skills/ticket-workflow/`, otherwise submits a self-contained handover/settle prompt directly.
- **Silent in headless runs** — disables itself in non-interactive `claude -p` sessions and when `TICKET_SETTLE_DISABLE=1` is set.
- **Path-scoped handovers** — refuses any standalone handover file outside `~/.claude/projects/`.

## Install

### 1. Symlink into Claude Code skills

```sh
git clone https://github.com/st4s1k/ticket-settle.git
ln -s "$(pwd)/ticket-settle" ~/.claude/skills/ticket-settle-mod
```

Run `/reload-plugins` in any open Claude Code session (or open a new session).

### 2. Allow the clear tool without a prompt

Add `"mcp__ticket-settle__clear"` to `permissions.allow` in `~/.claude/settings.json`:

```json
{
  "permissions": {
    "allow": [
      "mcp__ticket-settle__clear"
    ]
  }
}
```

## Development & checks

```sh
./check.sh
```

Runs `claude plugin test`, TypeScript checks (`tsc --noEmit`), and `claude plugin validate`.

## License

[MIT](LICENSE)
