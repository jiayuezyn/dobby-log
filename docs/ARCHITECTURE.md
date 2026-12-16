# Architecture — one owner per concept

Rule: every concept has exactly one owning module. If a concept shows up in two places, one of them is wrong.

## Ownership table

| Concept | Owner | Notes |
|---|---|---|
| Where is the dobby folder (JS) | `scripts/lib.mjs` (`ROOT`) | `DOBBY_HOME` env → script's parent dir. All `.mjs` scripts import `ROOT`/`LOGS` from lib; none resolve it themselves. |
| Where is the dobby folder (Python) | `scripts/build_dashboard.py` (`ROOT`) | Same rule, Python cannot import JS. The rule (env first, script-relative fallback) is identical; keep both sides in sync. |
| Where is the dobby folder (shell) | `tests/smoke.sh`, `hooks/dobby-log-reminder.sh` | Shell never *resolves* the path — it only *sets* `DOBBY_HOME` and calls the scripts. |
| `logs/` dir | `scripts/lib.mjs` (`LOGS`) / `build_dashboard.py` (`LOGS`) | Derived from ROOT only. |
| Config (`dobby.config.json`) | read: `lib.mjs` (`CFG`) · write: `dlog.mjs` `init` | Read-only consumers (digest, weekly, dashboard, MCP) take CFG from lib. |
| Timezone | `scripts/lib.mjs` (`TZ`) | `$DOBBY_TZ` → `config.timezone` → machine zone. |
| Entry format (`### ` header + `--status/--what/...` keys) | write: `dlog.mjs` · read: `digest.mjs`, `weekly.mjs`, `build_dashboard.py` | Known duplication: the parsers re-implement the header/keys grammar. If the format changes, update all readers (grep `HEAD_RE`, `/^### /m`). Keep the format stable; it is the file format's de-facto spec. |
| Dashboard build | `build_dashboard.py` | Sole producer of the HTML. `dlog.mjs` only *invokes* it (`--rebuild`). The built HTML must be portable: no absolute paths baked in (setup `root` is always `.`). |
| Skill + hook install | `dlog.mjs` `init --install` | Only writer of `~/.claude` (or `--skills-dir`/`--settings`). Idempotent. |

## Non-goals
- No LLM in the core path; `dlog` never calls a model.
- No server: the dashboard is a static HTML file, the logs are plain markdown.
- No cross-machine sync in v1; the folder is the unit.
