# Dobby logging — WHAT · WHY · NEXT

One shell command, no LLM, ~0 tokens. Any agent, any harness, any repo that sits next to this `dobby/` folder.

```
dlog "Checkout: retry window fixed" --status done \
  --what "retry window read in local tz, overnight ranges ok" \
  --why  "server clock is UTC, 09:00-18:00 opened 17:00-02:00 local" \
  --next "merge branch, redeploy"  --agent claude --rebuild
```
Writes this to `logs/YYYY-MM-DD.md` (time = your configured timezone, stamped for you):
```
### 12:31 — Checkout: retry window fixed
Status: done
What:   retry window read in local tz, overnight ranges ok
Why:    server clock is UTC, 09:00-18:00 opened 17:00-02:00 local
Next:   merge branch, redeploy
Repo:   checkout         <- auto: the folder you ran it from
Agent:  claude
```
**WHAT** = outcome in one line. **WHY** = the reason / who asked. **NEXT** = the very next step (this is what future-you reads when you come back).

## Commands
| Command | Does |
|---|---|
| `dlog "Title" --what … [--why … --next … --status … --agent … --repo … --rebuild]` | one diary entry. Status: `done` (default) · `in-progress` · `blocked` · `dispatched` · `waiting-approval` |
| `dlog where` | **where was I?** latest entry per repo, open threads first, with their NEXT. Use it every time you switch repos |
| `dlog eod < body.md` | EOD summary. Body must start `### 💡 Conclusion` (exactly 5 sentences about outcomes), then Done / Carry Forward / Blocked / Needs Owner Decision |
| `dlog cost --title … --tokens N` | add a row to the token ledger (`logs/token-ledger.jsonl`) |
| `dlog --help` | usage |

Refuses: duplicate title in the same minute, EOD without the Conclusion, EOD written twice. Never edits old entries.

## Make any agent use it (works under the folder that contains `dobby/`)
`dlog` finds its own folder, so nothing is hard-coded. To find it from any repo next to `dobby/`:
```sh
DLOG=$(d=$PWD; while [ "$d" != / ]; do [ -f "$d/dobby/scripts/dlog" ] && echo "$d/dobby/scripts/dlog" && break; d=$(dirname "$d"); done)
sh "$DLOG" "Title" --what "…" --why "…" --next "…" --agent <name>
```
Paste this into the repo's agent instructions (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, a system prompt — whatever your harness reads):
```
After REAL work (files, code, decision, blocker) — not chat — log ONE caveman-terse entry:
  sh "$DLOG" "Title" --status done --what "…" --why "…" --next "…" --agent <your-name>
Find $DLOG by walking up from the cwd to the folder that contains dobby/scripts/dlog. Fragments, no filler, one line per field.
Lost track after switching repos? run: sh "$DLOG" where
```

## Harness cookbook
| Harness | How |
|---|---|
| **Claude Code** | already wired: `hooks/dobby-log-reminder.sh` (UserPromptSubmit) nudges quietly — silent for 10 min after an entry — and the `dobby-log` skill says how. Register the hook in `~/.claude/settings.json`. |
| **pi, Codex CLI, Cursor, Aider, any CLI agent** | put the instruction block above in the repo's agent-instructions file; the agent just runs the command. |
| **MCP clients** (Claude Desktop, Cursor, Codex, …) | no shell needed: add `{"command":"node","args":["<dobby>/scripts/dlog-mcp.mjs"]}` as an MCP server. Tools: `dobby_log`, `dobby_eod`. Zero dependencies. |
| **Agent SDKs / custom harness** | wrap the CLI as a tool: `execFile("node", [dlog.mjs, title, "--what", …])` (no shell string, no injection). |
| **git** (optional) | `.git/hooks/post-commit`: `sh /path/to/dobby/scripts/dlog "commit: $(git log -1 --pretty=%s)" --what "$(git log -1 --pretty=%h)" --agent git` — noisy, use only if you want every commit logged. |
| **cron / CI** | call `dlog` at the end of a job with `--agent ci`. |

## Style (caveman)
Fragments, no filler, one line per field, `X -> Y` for cause, exact technical terms and error text. Log **real work only**; skip chat and Q&A; one entry per checkpoint, not per prompt. No secrets or PII.

## Dashboard
`python3 scripts/build_dashboard.py` -> `dashboard/dobby-viewer.html` (or `--rebuild` on any `dlog` call). The build also runs `weekly.mjs --report`, which writes `logs/growth-report.json` and `logs/wins.json`. Tabs:
- **Today**: one "Next up", your top open threads (click to expand What/Why/Next), today's counts, 14-day rhythm, recently done, and a collapsed cleanup list for stale threads (one button copies the close-all commands).
- **Log**: day rail, filters (status, repo, agent), collapsed entries (title + one-line headline; click for What/Why/Next), EOD conclusion on top, global search (press `/`).
- **Growth**: the coach's week in one line, what grew, what to stretch next, one experiment; a scoreboard (last 7 days vs the 7 before, with weekly sparklines), skill areas, a topic x week heatmap and a topic graph.
- **Career**: the resume bank. Every done entry that carries proof (a number, a before -> after, or a real check), scored strongest first, filterable by skill, one button copies the top 20 as resume bullets.
- **Setup**: install status and the everyday commands.
- **Learn** (only if `learning/state.json` exists) and an **On you** to-do card (only if `logs/todos.jsonl` exists) are optional hooks for your own tooling.

Entry headline = the optional `--sum "short line"`, else the first sentence of `--what`. `dlog` notes when `--what` runs past 200 characters.
Light and dark follow the OS. No external fonts or network calls.

## Token ledger
`logs/token-ledger.jsonl`, one JSON row per logging run: `{log_date, time_local, title, kind, tokens, tool_uses, duration_ms}`. `dlog` itself costs ~0; rows exist for runs that used a subagent (11k–36k tokens each — the reason `dlog` exists). Add yours with `--tokens N` or `dlog cost`.

## Config
`DOBBY_HOME` (point at a dobby folder) · `DLOG_AGENT` (default agent name) · `DLOG_TODAY` (pin "today" for the coach, e.g. to build the demo as of its last day). Needs `node` ≥ 18 for `dlog`/`dlog-mcp`, `python3` for the dashboard. Timezone: `DOBBY_TZ` > `timezone` in `dobby.config.json` > this machine's zone.

## Files
`scripts/dlog` + `dlog.mjs` (CLI) · `scripts/dlog-mcp.mjs` (MCP server) · `scripts/build_dashboard.py` + `dashboard_template.html` · `logs/` (diary, feed JSONs, ledger) · `hooks/dobby-log-reminder.sh` · `skills/dobby-log/SKILL.md` (agent-facing rules).

## Growth loop (self-improvement)
| Command | Does |
|---|---|
| `dlog weekly` | growth coach: last 7 calendar days vs the 7 before, one strength, one stretch, one experiment; saves one snapshot per week to `logs/growth.jsonl`, writes `logs/growth-report.json` + `logs/wins.json` (resume bank), updates `profile.md` |
| `dlog digest [--all\|--days N]` | read view: OPEN threads / BLOCKS / LOOPS / HABITS |

Habit: run `dlog digest` every morning (clear decision gates), `dlog weekly` every Friday (see your patterns). `profile.md` = living growth profile; hand-edit the archetype/goals sections, scores auto-update.
