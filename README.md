# claude-plugins

**A collection of lightweight, standalone Claude Code UI and session plugins.**

Install the marketplace once and pick any plugin you want. Every plugin is tested with `claude plugin test`, type-checked with TypeScript, and validated with `claude plugin validate`.

| Plugin | What it adds | Docs |
|---|---|---|
| **`ticketboard`** | Read-only TUI side pane (`/ticketboard`) and footer status line for tracking ticket progress across local git, GitHub PRs/CI, and Jira. | [plugins/ticketboard](plugins/ticketboard/README.md) |
| **`ticket-settle`** | `/handover` and `/settle` commands, footer buttons, and auto-clear + resume tool (`mcp__ticket-settle__clear`). | [plugins/ticket-settle](plugins/ticket-settle/README.md) |
| **`usage-line`** | Live weekly Claude usage and calendar-pace color right under your prompt, synced across all open sessions. | [plugins/usage-line](plugins/usage-line/README.md) |
| **`skill-watch`** | One-line reload notice at zero extra model turns whenever a loaded `SKILL.md` changes on disk. | [plugins/skill-watch](plugins/skill-watch/README.md) |

## Quick install

> **Requires** Claude Code with TypeScript plugin hooks/UI support (`hooks.json` `"modules"`).

```sh
claude plugin marketplace add st4s1k/claude-plugins

# Install any combination of plugins:
claude plugin install ticketboard@st4s1k-plugins
claude plugin install ticket-settle@st4s1k-plugins
claude plugin install usage-line@st4s1k-plugins
claude plugin install skill-watch@st4s1k-plugins
```

Run `/reload-plugins` in open Claude Code sessions.

---

## 1. `ticketboard`

A lightweight TUI mod for tracking progress in git, GitHub, and Jira — strictly read-only, with smart backoff polling, pause (`p`), and a Stories picker (`s`).

![Ticketboard TUI pane in Claude Code](docs/screenshots/ticketboard-pane.png)

![Stories picker view](docs/screenshots/stories-picker.png)

### Setup (Rust reader + optional Jira credentials)

Install the `ticketboard` binary directly with Cargo:

```sh
cargo install --git https://github.com/st4s1k/claude-plugins ticketboard
mkdir -p ~/.local/bin
ln -sf "$(command -v ticketboard)" ~/.local/bin/ticketboard
```

Or build from a local clone:

```sh
cargo build --release --manifest-path crates/ticketboard/Cargo.toml
mkdir -p ~/.local/bin
ln -sf "$(pwd)/crates/ticketboard/target/release/ticketboard" ~/.local/bin/ticketboard
```

Optional `~/.config/ticketboard/config.json`:

```json
{
  "tickets_dir": "~/tickets",
  "jira_site": "https://your-org.atlassian.net"
}
```

For live Jira status and comments, export `JIRA_EMAIL` and `JIRA_TOKEN` (and optionally `JIRA_SITE`, must be `https://`) or save them to `~/.config/ticketboard/jira.env` with `chmod 600 ~/.config/ticketboard/jira.env`. Story folders live under `<tickets_dir>/<repo-name>/<KEY>/` (with optional `WORK.md` and Jira XML exports).

---

## 2. `ticket-settle`

Hand over a long chat, clear its context automatically at turn end, and resume cleanly on a fresh window — with a ticket (`WORK.md`) or without one (`~/.claude/projects/`).

![Footer buttons and /handover command](docs/screenshots/footer-buttons.png)

![Automatic clear and resume flow](docs/screenshots/handover-resume.png)

Allow the clear tool without prompts in `~/.claude/settings.json`:

```json
{
  "permissions": {
    "allow": ["mcp__ticket-settle__clear"]
  }
}
```

Set `TICKET_SETTLE_DISABLE=1` to silence it in automated/background runs.

---

## 3. `usage-line`

Appends a calm weekly quota and calendar-pace indicator to Claude Code's footer (`muted green` behind pace, `muted amber` 1–5 % ahead, `muted red` > 5 % ahead), synced across all open sessions via `~/.claude/usage-line/latest.json`.

![Weekly usage pace states](docs/screenshots/usage-line-states.png)

Set `CLAUDE_USAGE_MODEL=Opus` (optional) to display a model-scoped weekly share before `week`.

---

## 4. `skill-watch`

Watches the file hash of every `SKILL.md` loaded in the current session and injects a one-line reload notice via `additionalContext` on the next prompt or tool result whenever a skill changes externally — ignoring self-edits and adding zero extra turns.

![Skill change reload alert](docs/screenshots/skill-watch-alert.png)

---

## Development & checks

```sh
./check.sh
```

Validates the marketplace manifest, runs `claude plugin test`, `tsc --noEmit`, and `claude plugin validate` across all four plugins, and runs the full Rust test suite for `crates/ticketboard`.

## License

[MIT](LICENSE)
