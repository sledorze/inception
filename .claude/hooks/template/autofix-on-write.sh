#!/usr/bin/env bash
# Template hook: autofix-on-write.sh
#
# PostToolUse[Edit|Write] hook. Runs a configurable auto-fix command
# immediately after Claude writes a file, giving instant feedback instead of
# accumulating cosmetic lint violations.
#
# Wire into .claude/settings.json:
#   { "hooks": { "PostToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "command", "command": ".claude/hooks/template/autofix-on-write.sh" }] }] } }
#
# Copy this file, edit the CONFIGURATION section, wire into settings.json.

set -uo pipefail

# ── CONFIGURATION ────────────────────────────────────────────────────────────
# Command to run for auto-fixing (receives file path as the last argument)
FIX_COMMAND='pnpm exec oxlint --fix'
# File extensions to trigger on (bash glob patterns, one per entry)
GUARDED_EXTENSIONS=(
  '*.ts'
  '*.tsx'
)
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

# Check if the file extension is guarded.
guarded=0
for ext in "${GUARDED_EXTENSIONS[@]}"; do
  case "$file_path" in
    $ext) guarded=1; break ;;
  esac
done
[ "$guarded" -eq 1 ] || exit 0

# Skip if file doesn't exist (e.g. write failed upstream).
if [ ! -f "$file_path" ]; then
  exit 0
fi

# Run the fix command; capture output but always exit 0 (advisory, not blocking).
$FIX_COMMAND "$file_path" 2>&1 || true

exit 0
