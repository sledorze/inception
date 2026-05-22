#!/usr/bin/env bash
# Injects dynamic session context: date, branch, uncommitted change summary,
# top open PAIN item, and next TODO item. PAIN/TODO are projected from the
# event store (packages/host/data/events.db) — never from MD files (S19).

DATE=$(date '+%Y-%m-%d')
BRANCH=$(git branch --show-current 2>/dev/null || echo "unknown")
DIRTY=$(git status --porcelain 2>/dev/null | wc -l | tr -d ' ')
AHEAD=$(git rev-list '@{u}..HEAD' 2>/dev/null | wc -l | tr -d ' ')

STATUS=""
[ "$DIRTY" -gt 0 ] && STATUS="$DIRTY uncommitted change(s)"
[ "$AHEAD" -gt 0 ] && STATUS="${STATUS:+$STATUS, }$AHEAD unpushed commit(s)"
[ -z "$STATUS" ] && STATUS="clean"

# Query the event store via the host's session-summary script.
SUMMARY=$(npx --no-install tsx packages/host/bin/session-summary.ts 2>/dev/null)
PAIN_LINE=$(echo "$SUMMARY" | grep '^PAIN:' || true)
TODO_LINE=$(echo "$SUMMARY" | grep '^TODO:' || true)

PAIN_COUNT=0
if [ -n "$PAIN_LINE" ]; then
  PAIN_COUNT=$(echo "$PAIN_LINE" | sed -E 's/^PAIN: ([0-9]+) .*/\1/')
fi

CONTEXT="Session started: $DATE | Branch: $BRANCH | Status: $STATUS"
[ -n "$PAIN_LINE" ] && CONTEXT="$CONTEXT | Top PAIN: $(echo "$PAIN_LINE" | sed -E 's/^PAIN: [0-9]+ open — top: //')"
[ -n "$TODO_LINE" ] && CONTEXT="$CONTEXT | Next TODO: $(echo "$TODO_LINE" | sed 's/^TODO: //' | cut -c1-120)"
[ "$PAIN_COUNT" -ge 3 ] && CONTEXT="$CONTEXT | ($PAIN_COUNT PAIN items open — consider /hunt)"
[ -z "$PAIN_LINE" ] && [ -z "$TODO_LINE" ] && CONTEXT="$CONTEXT | No open items — file a new PAIN or TODO via MCP, or run /hunt"

cat <<EOF
{
  "hookSpecificOutput": {
    "hookEventName": "SessionStart",
    "additionalContext": "$CONTEXT"
  }
}
EOF
