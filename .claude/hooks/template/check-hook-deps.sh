#!/usr/bin/env bash
# check-hook-deps.sh — verify and align hook tool references with package.json
#
# Scans all .sh files under the hooks directory for `npx TOOL` invocations,
# cross-references each tool against devDependencies in package.json, and
# reports alignment status.
#
# Usage:
#   ./check-hook-deps.sh           # report status (exits 1 if any gap found)
#   ./check-hook-deps.sh --fix     # rewrite 'npx TOOL' → 'pnpm exec TOOL'
#                                  # for every tool present in devDependencies

set -uo pipefail

FIX=0
if [[ "${1:-}" == "--fix" ]]; then
  FIX=1
fi

# Allow overrides via environment for testing
HOOKS_DIR="${HOOK_DEPS_HOOKS_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
PKG_JSON="${HOOK_DEPS_PKG_JSON:-$(cd "$HOOKS_DIR/../.." && pwd)/package.json}"

if [ ! -f "$PKG_JSON" ]; then
  echo "ERROR: package.json not found at $PKG_JSON" >&2
  exit 1
fi

# Build newline-separated list of devDependency names
dev_deps=$(python3 -c "
import json, sys
try:
  with open('$PKG_JSON') as f:
    d = json.load(f)
  for k in d.get('devDependencies', {}):
    print(k)
except Exception as e:
  sys.exit(1)
" 2>/dev/null)

get_version() {  # tool_name
  python3 -c "
import json
with open('$PKG_JSON') as f:
  d = json.load(f)
print(d.get('devDependencies', {}).get('$1', ''))
" 2>/dev/null
}

GAPS=0

# Find all hook .sh files (skip lib/ — those are sourced utilities, not hooks)
while IFS= read -r hook_file; do
  # Extract every distinct tool name referenced as `npx TOOL` or `npx TOOL@x`
  while IFS= read -r tool_raw; do
    tool_name="${tool_raw%%@*}"   # strip any @version suffix
    [ -n "$tool_name" ] || continue
    rel="${hook_file#$HOOKS_DIR/}"

    if printf '%s\n' "$dev_deps" | grep -qx "$tool_name"; then
      version=$(get_version "$tool_name")
      echo "✓  $rel  →  $tool_name  ($version in devDependencies)"
      if [ "$FIX" -eq 1 ]; then
        # Replace 'npx TOOL' and 'npx TOOL@...' with 'pnpm exec TOOL'
        sed -i "s|npx ${tool_name}@[^ '\"]*|pnpm exec ${tool_name}|g" "$hook_file"
        sed -i "s|npx ${tool_name}\b|pnpm exec ${tool_name}|g" "$hook_file"
        echo "   ↳ aligned: 'npx ${tool_name}' → 'pnpm exec ${tool_name}'"
      else
        echo "   tip: use 'pnpm exec ${tool_name}' to always use the pinned version"
      fi
    else
      echo "✗  $rel  →  $tool_name  (NOT in devDependencies)"
      echo "   add '$tool_name' to devDependencies or pin it with 'npx ${tool_name}@<version>'"
      GAPS=$((GAPS + 1))
    fi
  done < <(
    # Extract npx invocations from live code only — skip comment and echo/string lines
    grep -E "npx[[:space:]]+[a-zA-Z0-9@/_-]+" "$hook_file" 2>/dev/null \
      | grep -v "^[[:space:]]*#" \
      | grep -v "echo\|printf\|tip:\|pin it" \
      | grep -oE "npx[[:space:]]+[a-zA-Z0-9@/_-]+" \
      | sed 's/npx[[:space:]]*//' \
      | sort -u
  )
done < <(find "$HOOKS_DIR" -name "*.sh" ! -path "*/lib/*" | sort)

if [ "$GAPS" -gt 0 ]; then
  echo ""
  echo "$GAPS tool(s) not found in devDependencies. Add them or pin versions explicitly."
  exit 1
fi

exit 0
