# dobby-log

**A work diary your AI assistant writes for you.**

![dashboard](docs/screenshots/dashboard.png)

Every time your coding agent finishes something real, it writes one short line: what it did, why, and what comes next. At the end of the day you get a summary. At the end of the week you get a coach that tells you what keeps getting stuck. All on your own machine, in plain text files.

![demo](docs/demo.gif)
<!-- re-record with: vhs docs/demo.tape -->

## Why I built this

Working with AI agents all day, I'd finish a day having done a lot and remember almost none of it. Which repo was that fix in? Why did we pick that approach? What was I supposed to pick up tomorrow? The agent knew in the moment, then the chat closed and it was gone.

So I made the agent keep the diary. I've used it every working day since August 2026. It turned out to be more than a memory aid. Looking back at a week of "next" lines shows you the things you keep postponing, and the same blocker showing up for the fourth time. That's the part I didn't expect, and the part I use most.

## What you get

- **One-line logging.** One shell command per checkpoint: what, why, next. Costs your agent almost nothing.
- **A dashboard** you open in the browser. Today's open items, the full log with search, a growth coach, and a career tab that turns done work with proof into resume bullets.
- **A morning check** (`dlog digest`): what's still open, what's blocked, what keeps looping.
- **A Friday review** (`dlog weekly`): one strength, one stretch and one experiment, measured against last week, with a coach style you pick, from a warm mentor to a strict drill sergeant.
- **Works with any agent** that can run a shell command (Claude Code, Codex, Cursor, Aider, pi) or talk MCP.
- **Private by default.** Plain markdown files. No network calls, no tracking, no accounts.

## How to use

Needs `node >= 18`, `python3` and `sh`.

**1. Set up** (try fake data first with `--demo`):

```sh
git clone https://github.com/jiayuezyn/dobby-log && cd dobby-log
sh scripts/dlog init --demo
open dashboard/dobby-viewer.html
```

**2. Tell your agent to log.** Paste this into `AGENTS.md`, `CLAUDE.md`, `.cursorrules` or your system prompt:

```
After REAL work (files, code, decision, blocker) — not chat — log ONE terse entry:
  sh /path/to/dobby-log/scripts/dlog "Title" --status done --what "…" --why "…" --next "…" --agent <name>
Lost track after switching repos? run: sh /path/to/dobby-log/scripts/dlog where
```

Claude Code users can skip the paste: `sh scripts/dlog init --install` adds the skill and a gentle reminder hook.

MCP clients: add `{"command":"node","args":["/path/to/dobby-log/scripts/dlog-mcp.mjs"]}`.

**3. Read it back:**

```sh
sh scripts/dlog digest    # morning
sh scripts/dlog weekly    # Friday
```

Already have history? Seed from git: `node scripts/dlog.mjs import git /path/to/repo --since "6 months ago"`.

Settings live in `dobby.config.json` (see `dobby.config.example.json`). All commands: [docs/LOGGING.md](docs/LOGGING.md). How it fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Don't log secrets or personal data. `logs/`, `dashboard/` and your config are gitignored.

## Develop

`sh tests/smoke.sh` · [CONTRIBUTING.md](CONTRIBUTING.md) · MIT [LICENSE](LICENSE) (bundled Cytoscape.js is MIT, © The Cytoscape Consortium).
