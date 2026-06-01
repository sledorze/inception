#!/usr/bin/env bash
# Template hook: redirect-local-source.sh
#
# PreToolUse[Read] hook. When Claude is about to read a file that matches a
# "canonical" path (e.g., node_modules/some-lib/), emit a [hint] suggesting
# the local alternative instead. Never blocks — hint only.
#
# Wire into .claude/settings.json:
#   { "hooks": { "PreToolUse": [{ "matcher": "Read", "hooks": [{ "type": "command", "command": ".claude/hooks/template/redirect-local-source.sh" }] }] } }
#
# Copy this file, edit the CONFIGURATION section, wire into settings.json.

set -uo pipefail

# ── CONFIGURATION ────────────────────────────────────────────────────────────
# Path patterns to redirect (bash case patterns, matched against file_path)
REDIRECT_PATTERNS=(
  '*/node_modules/my-lib/*'
  '*/node_modules/.pnpm/my-lib*'
)
# Paths that are exempt (the local alternative itself — don't hint on these)
EXEMPT_PATTERNS=(
  '*/vendor/my-lib/*'
)
# Local alternative path (shown in hint message)
LOCAL_ALTERNATIVE='vendor/my-lib/'
# ── END CONFIGURATION ────────────────────────────────────────────────────────

input=""
if [ ! -t 0 ]; then
  input=$(cat)
fi

if [ -z "$input" ]; then
  exit 0
fi

file_path=$(printf '%s' "$input" | python3 -c "
import sys, json
try:
  d = json.load(sys.stdin)
  print(d.get('tool_input', {}).get('file_path', ''))
except Exception:
  print('')
" 2>/dev/null || echo "")

if [ -z "$file_path" ]; then
  exit 0
fi

# Check EXEMPT_PATTERNS first — never hint on the local alternative itself.
for exempt in "${EXEMPT_PATTERNS[@]}"; do
  case "$file_path" in
    $exempt) exit 0 ;;
  esac
done

# Check REDIRECT_PATTERNS — hint if matched.
for pattern in "${REDIRECT_PATTERNS[@]}"; do
  case "$file_path" in
    $pattern)
      printf '\n[hint] Prefer reading from %s — it has the same source but is the project-local reference.\n\n' "$LOCAL_ALTERNATIVE"
      exit 0
      ;;
  esac
done

exit 0
