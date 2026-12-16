#!/bin/sh
# UserPromptSubmit hook (Claude Code): quiet dobby-log nudge.
# DOBBY = the repo root (one level above hooks/). Fires only for sessions working under DOBBY's PARENT folder, so every
# repo checked out next to it is covered. Silent for 10 min after an entry. Timezone: $DOBBY_TZ, else this machine's zone.
DOBBY=$(cd "$(dirname "$0")/.." && pwd); PARENT=$(dirname "$DOBBY")
case "$PWD" in "$PARENT"|"$PARENT"/*) ;; *) exit 0 ;; esac
[ -n "$DOBBY_TZ" ] && export TZ="$DOBBY_TZ"
D=$(date +%F); T=$(date +%H:%M)
F="$DOBBY/logs/$D.md"
LAST=$(grep -E '^### [0-9]{2}:[0-9]{2}' "$F" 2>/dev/null | tail -1)
LT=$(printf '%s' "$LAST" | sed -E 's/^### ([0-9]{2}:[0-9]{2}).*/\1/')
if [ -n "$LT" ]; then
  AGO=$(( 10#${T%:*} * 60 + 10#${T#*:} - 10#${LT%:*} * 60 - 10#${LT#*:} ))
  [ "$AGO" -lt 10 ] && exit 0   # recent (or clock-skewed) entry -> silent
fi
echo "[dobby-log] $T. Last entry: ${LAST:-NONE}. If this turn did REAL work (files/code/decision/blocker), log ONE entry — shell, no subagent (0 tokens), terse: sh $DOBBY/scripts/dlog \"Title\" --status done --what \"…\" --why \"…\" --next \"…\" --agent claude --rebuild. Skip for chat/Q&A. Lost track? sh $DOBBY/scripts/dlog where."
