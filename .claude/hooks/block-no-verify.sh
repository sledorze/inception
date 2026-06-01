#!/usr/bin/env bash
# Claude Code PreToolUse hook: block --no-verify in Bash commands
# Prevents AI agents from skipping pre-push hooks.

set -euo pipefail

# shellcheck source=lib/strip-quoted.sh
source "$(dirname "$0")/lib/strip-quoted.sh"

# Read tool input from stdin
input=$(cat)

# Extract the command field from the JSON input
command=$(echo "$input" | python3 -c "import sys,json; data=json.load(sys.stdin); print(data.get('tool_input',{}).get('command',''))" 2>/dev/null || echo "")

# Strip quoted-string content before checking so that --no-verify appearing
# inside a commit message (git commit -m "document --no-verify") is not
# mistaken for the actual skip-hooks flag.
# Strips: single-quoted ('...'), double-quoted ("..."), backtick (`...`),
# and $(...) command substitutions — all of which could embed the flag text
# without it being the real skip-hooks argument.
# Then require `git` to precede the flag in the same command segment
# (separators &, ;, | delimit segments).
stripped=$(printf '%s' "$command" | strip_quoted_pipe)
if echo "$stripped" | grep -qE '\bgit\b[^;&|]*--no-verify'; then
  cat <<'EOF'
{"decision":"block","reason":"--no-verify is not allowed. Pre-push hooks (typecheck, tests) must run before every push. Fix any failing checks instead of skipping them."}
EOF
  exit 0
fi

# Allow all other commands — exit 0 with no output
exit 0
