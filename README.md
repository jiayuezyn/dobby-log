# dobby-log
![dashboard](docs/screenshots/dashboard.png)

A work diary that your coding agent writes for you, a dashboard built from it, and weekly growth suggestions drawn from your own history. Local-first, zero dependencies, no LLM in the core path.

![demo](docs/demo.gif)
<!-- re-record with: vhs docs/demo.tape -->

```
you / your agent --dlog--> logs/YYYY-MM-DD.md --build_dashboard.py--> dashboard/dobby-viewer.html
                                          \--dlog digest | weekly--> open threads, loops, habits, growth profile
```

## Why
- **Log** in one shell call (~0 tokens): `WHAT · WHY · NEXT` per checkpoint.
- **Dashboard** (4 tabs, glass UI, light/dark): Today (next up + open threads), Log (collapsed entries, search), Growth (verdict + top 3 suggestions with evidence), Explore (heatmap, kanban, topic graph).
- **Growth**: `dlog digest` (open / blocked / looping NEXTs / habits) and `dlog weekly` (pattern rollup vs last week, 5 coach personas: drill, mirror, strategist, gardener, kinetic).
- Works with any agent that can run a shell command (Claude Code, Codex, Cursor, Aider, pi) or speaks MCP.

## Quickstart (5 min)
Needs `node >= 18`, `python3`, `sh`.
```sh
git clone <this repo> dobby-log && cd dobby-log
sh scripts/dlog init                 # asks name/coach/domain/tz (or pass flags: --owner --coach --domain --tz)
# one-shot: sh scripts/dlog init --owner "Your Name" --demo --install   (demo data + Claude Code skill & hook)
sh scripts/dlog "Fix login redirect" --status done --what "guard added" --why "callers unified" --next "watch errors" --agent me --rebuild
open dashboard/dobby-viewer.html     # or: xdg-open
sh scripts/dlog digest               # morning: what's open, what's looping
sh scripts/dlog weekly               # Friday: growth rollup
```
Try fake data first: `dlog init --demo`. Flags: `--install` (Claude Code skill + hook, idempotent, backs up settings.json), `--dry-run`, `--no-build`. Re-running `init` keeps your existing config keys.

Seed from existing history: `node scripts/dlog.mjs import git /path/to/repo --since "6 months ago"`.

## Wire your agent
Paste into `AGENTS.md` / `CLAUDE.md` / `.cursorrules` / system prompt:
```
After REAL work (files, code, decision, blocker) — not chat — log ONE terse entry:
  sh /path/to/dobby-log/scripts/dlog "Title" --status done --what "…" --why "…" --next "…" --agent <name>
Lost track after switching repos? run: sh /path/to/dobby-log/scripts/dlog where
```
- **Claude Code**: `dlog init --install`, or by hand copy `skills/dobby-log/` to `~/.claude/skills/`, and register `hooks/dobby-log-reminder.sh` as a `UserPromptSubmit` hook (quiet nudge, silent 10 min after an entry).
- **MCP clients**: add `{"command":"node","args":["/path/to/dobby-log/scripts/dlog-mcp.mjs"]}`; tools `dobby_log`, `dobby_eod`. **The MCP server ships in v1** — same stdlib-only core, no extra install.
- Full command reference and harness cookbook: [docs/LOGGING.md](docs/LOGGING.md).

## Config (`dobby.config.json`, see `dobby.config.example.json`)
| key | meaning |
|---|---|
| `owner` | name shown in the dashboard |
| `coach` | `drill` · `mirror` · `strategist` · `gardener` · `kinetic` |
| `domain` | `engineering` or `life` (changes the examples) |
| `timezone` | IANA zone for all timestamps; `$DOBBY_TZ` overrides; default = machine zone |
| `repos` | repo names to infer from old entry titles (optional) |
| `ops_repos` | repos whose open threads rank as urgent when they mention prod/outage/etc (optional) |

Tune topic detection in `scripts/topics.json`.

## Privacy
Everything is plain markdown under `logs/`. No network calls, no telemetry, no external fonts. `logs/`, `dashboard/`, `profile.md` and `dobby.config.json` are gitignored. Don't log secrets or PII.

## Develop
`sh tests/smoke.sh` · see [CONTRIBUTING.md](CONTRIBUTING.md) · [LICENSE](LICENSE) MIT (bundled Cytoscape.js is MIT, © The Cytoscape Consortium).
