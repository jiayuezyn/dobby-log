---
name: dobby-log
description: Keep a daily work diary current while working. Use every session in a repo that has dobby-log set up, on task start, at each meaningful checkpoint (done/blocked/decision), and at session end (EOD summary). Triggers - "log my progress", "update the logs", "EOD", "log it", "what did we do today".
---

# dobby-log — log progress as you go

Find the CLI by walking up from the cwd to the folder containing `scripts/dlog` (or use `$DOBBY_HOME`):
```sh
DLOG=${DOBBY_HOME:+$DOBBY_HOME/scripts/dlog}
[ -z "$DLOG" ] && DLOG=$(d=$PWD; while [ "$d" != / ]; do [ -f "$d/dobby-log/scripts/dlog" ] && echo "$d/dobby-log/scripts/dlog" && break; d=$(dirname "$d"); done)
```

## Write (one shell call, ~0 tokens, no subagent)
`sh "$DLOG" "Title" --status done --what "…" --why "…" --next "…" --agent <name> --rebuild`
It stamps the configured timezone, creates the day file, refuses duplicates. EOD: `sh "$DLOG" eod < body.md` (body starts `### 💡 Conclusion`, exactly 5 sentences about outcomes). Lost track: `sh "$DLOG" where`.

**Style:** fragments, no filler, one line per field, `X -> Y` for cause, exact technical terms and error text.
**Log less:** only real work (files, code, decision, blocker). Skip chat and Q&A. One entry per checkpoint, not per prompt.

## When
1. Start of task: `--status in-progress`.
2. Checkpoint: deliverable done, blocker hit, approval needed, scope change.
3. User says "log"/"progress": write immediately.
4. Session end: EOD summary.
Rule: real work done and no entry yet -> write before replying "done".

## Entry format
```
### HH:MM — {title}
Status: in-progress | done | blocked | dispatched | waiting-approval
What:   {one line outcome}
Why:    {reason / who asked}
Next:   {very next step}
```
Never edit old entries; log a new one with the new status.

## Don't
- No secrets, tokens or PII in logs.
- No batching a whole day into one entry at the end.
- No chatter.

Reply after logging: one short line (e.g. `Logged auth fix.`). No recap.
