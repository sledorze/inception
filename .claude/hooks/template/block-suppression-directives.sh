#!/usr/bin/env bash
# Template hook: block-suppression-directives.sh
#
# PreToolUse[Edit|Write] hook. Blocks inline suppression directive comments
# from being written into source files.
#
# Wire into .claude/settings.json:
#   { "hooks": { "PreToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "command", "command": ".claude/hooks/template/block-suppression-directives.sh" }] }] } }
#
# Copy this file, edit the CONFIGURATION section, wire into settings.json.

set -uo pipefail

# shellcheck source=../lib/strip-quoted.sh
source "$(dirname "$0")/../lib/strip-quoted.sh"

# ── CONFIGURATION ────────────────────────────────────────────────────────────
# Suppression directive keywords (matched after a comment opener // or /*)
SUPPRESSION_KEYWORDS=(
  'eslint-disable'
  'oxlint-disable'
  '@ts-ignore'
  '@ts-nocheck'
  'biome-ignore'
)
# File extensions to guard (bash glob patterns, one per entry)
GUARDED_EXTENSIONS=(
  '*.ts'
  '*.tsx'
  '*.js'
  '*.jsx'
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

# Check if the file extension is guarded.
guarded=0
for ext in "${GUARDED_EXTENSIONS[@]}"; do
  case "$file_path" in
    $ext) guarded=1; break ;;
  esac
done
[ "$guarded" -eq 1 ] || exit 0

# Extract the content being written (new_string for Edit, content for Write).
content=$(printf '%s' "$input" | python3 -c "
import sys, json
try:
  d = json.load(sys.stdin)
  inp = d.get('tool_input', {})
  print(inp.get('new_string', inp.get('content', '')))
except Exception:
  print('')
" 2>/dev/null || echo "")

if [ -z "$content" ]; then
  exit 0
fi

# Strip quoted strings to avoid false positives on string literals.
stripped=$(printf '%s' "$content" | strip_quoted_pipe)

# Check each keyword.
for keyword in "${SUPPRESSION_KEYWORDS[@]}"; do
  if printf '%s' "$stripped" | grep -qE "(//|/\*)[[:space:]]*${keyword}"; then
    echo "BLOCKED: suppression directive '${keyword}' is not allowed in ${file_path}."
    echo "Fix the underlying violation instead of suppressing the rule."
    echo "  → Remove the '${keyword}' comment from the content you are writing."
    exit 1
  fi
done

exit 0
