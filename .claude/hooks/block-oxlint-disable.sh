#!/usr/bin/env bash
# Claude Code PreToolUse hook: prevent writing '// oxlint-disable' or '/* oxlint-disable */'
# comments into .ts / .tsx files. Disable comments mask real violations — fix the code instead.
#
# Checks:
#   Edit tool  → new_string (the content being inserted/replaced)
#   Write tool → content (the full file being written)
# Exits 1 when a disable comment is detected, blocking the tool call.

set -uo pipefail

# shellcheck source=lib/strip-quoted.sh
source "$(dirname "$0")/lib/strip-quoted.sh"

input=""
if [ ! -t 0 ]; then
  input=$(cat)
fi

if [ -z "$input" ]; then
  exit 0
fi

tool_name=$(printf '%s' "$input" | python3 -c "
import sys, json
try:
  d = json.load(sys.stdin)
  print(d.get('tool_name', ''))
except Exception:
  print('')
" 2>/dev/null || echo "")

file_path=$(printf '%s' "$input" | python3 -c "
import sys, json
try:
  d = json.load(sys.stdin)
  print(d.get('tool_input', {}).get('file_path', ''))
except Exception:
  print('')
" 2>/dev/null || echo "")

case "$file_path" in
  *.ts|*.tsx) ;;
  *) exit 0 ;;
esac

# Extract the content being written (new_string for Edit, content for Write)
content=$(printf '%s' "$input" | python3 -c "
import sys, json
try:
  d = json.load(sys.stdin)
  inp = d.get('tool_input', {})
  # Edit tool uses new_string; Write tool uses content
  print(inp.get('new_string', inp.get('content', '')))
except Exception:
  print('')
" 2>/dev/null || echo "")

# Strip single-quoted, double-quoted, and backtick template literals before
# checking to avoid false positives on content such as:
#   const s = "// oxlint-disable docs"
#   const t = `// oxlint-disable template`
stripped=$(printf '%s' "$content" | strip_quoted_pipe)
if printf '%s' "$stripped" | grep -qE '(//|/\*)[[:space:]]*oxlint-disable'; then
  echo "BLOCKED: oxlint-disable comments are not allowed in .ts/.tsx files."
  echo "Fix the underlying violation instead of suppressing the lint rule."
  echo "  → Remove the 'oxlint-disable' comment from the content you are writing."
  exit 1
fi

exit 0
