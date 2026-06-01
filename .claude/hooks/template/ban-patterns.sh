#!/usr/bin/env bash
# Template hook: ban-patterns.sh
#
# Dual-mode PostToolUse[Edit|Write] + lefthook pre-commit hook.
# Enforces a configurable list of banned code patterns with per-rule scoping.
#
# Wire into .claude/settings.json:
#   { "hooks": { "PostToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "command", "command": ".claude/hooks/template/ban-patterns.sh" }] }] } }
#
# Copy this file, edit the CONFIGURATION section, wire into settings.json.

set -uo pipefail

# shellcheck source=../lib/strip-quoted.sh
source "$(dirname "$0")/../lib/strip-quoted.sh"

# ── CONFIGURATION ────────────────────────────────────────────────────────────
# Each rule: "GREP_PATTERN|USER_MESSAGE|SCOPE"
# SCOPE: src | test | all
#   src  = only files matching SRC_GLOB
#   test = only files matching TEST_GLOB
#   all  = both
# Patterns are grep -E extended regex.
RULES=(
  # 'Date\.now\(\)|Use Clock.currentTimeMillis instead of Date.now()|src'
  # 'console\.log|Remove debug logging before committing|all'
)
# File globs that classify as "src" vs "test" (bash case patterns)
SRC_GLOB='src/*.ts'
TEST_GLOB='tests/*.ts'
# Directories to monitor (for lefthook mode)
MONITORED_DIR='src/'
# ── END CONFIGURATION ────────────────────────────────────────────────────────

FAIL=0

# ── Detect mode and collect files to check ────────────────────────────────────

FILES=()

input=""
if [ ! -t 0 ]; then
  input=$(cat)
fi

claude_file=""
if [ -n "$input" ]; then
  claude_file=$(printf '%s' "$input" | python3 -c "
import sys, json
try:
  d = json.load(sys.stdin)
  print(d.get('tool_input', {}).get('file_path', ''))
except Exception:
  print('')
" 2>/dev/null || echo "")
fi

if [ -n "$claude_file" ]; then
  # Claude Code PostToolUse mode: check the single file just written.
  FILES=("$claude_file")
else
  # lefthook pre-commit mode: check all staged files in MONITORED_DIR.
  while IFS= read -r f; do
    FILES+=("$f")
  done < <(git diff --cached --name-only --diff-filter=ACM 2>/dev/null | grep -E "^${MONITORED_DIR}" || true)
fi

# No rules or no files → nothing to do.
if [ "${#RULES[@]}" -eq 0 ] || [ "${#FILES[@]}" -eq 0 ]; then
  exit 0
fi

# ── Check each file against each rule ─────────────────────────────────────────

for file in "${FILES[@]}"; do
  [ -f "$file" ] || continue

  # Determine scope of this file.
  file_scope=""
  case "$file" in
    $SRC_GLOB) file_scope="src" ;;
    $TEST_GLOB) file_scope="test" ;;
    *) file_scope="other" ;;
  esac

  for rule in "${RULES[@]}"; do
    pattern="${rule%%|*}"
    rest="${rule#*|}"
    message="${rest%%|*}"
    scope="${rest##*|}"

    # Apply scope filter.
    case "$scope" in
      src)  [ "$file_scope" = "src"  ] || continue ;;
      test) [ "$file_scope" = "test" ] || continue ;;
      all)  [ "$file_scope" = "other" ] && continue ;;
    esac

    violations=$(grep -nE "$pattern" "$file" 2>/dev/null | \
                 grep -v '^[0-9]*:[[:space:]]*//' | \
                 strip_quoted_pipe | \
                 grep -E "$pattern" || true)
    if [ -n "$violations" ]; then
      printf '%s\n' "$violations"
      echo "ERROR $file: $message"
      FAIL=1
    fi
  done
done

exit $FAIL
