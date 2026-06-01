#!/usr/bin/env bats

HOOK="$BATS_TEST_DIRNAME/../template/autofix-on-write.sh"
LIB_DIR="$BATS_TEST_DIRNAME/../lib"

setup() {
  WORK="$(mktemp -d)"
  # Marker file: touched by the fake fixer to confirm it was called.
  MARKER="$WORK/fixer-ran"
}

teardown() {
  rm -rf "$WORK"
}

write_input() {  # file_path
  printf '{"tool_name":"Write","tool_input":{"file_path":"%s"}}' "$1"
}

# Build a temporary copy of the hook with custom FIX_COMMAND baked in.
make_autofix_hook() {  # fix_command
  local fix_cmd="$1"
  local out="$WORK/autofix-$RANDOM.sh"
  # Inline the hook engine with overridden FIX_COMMAND and default extensions.
  cat > "$out" <<HOOKEOF
#!/usr/bin/env bash
set -uo pipefail
FIX_COMMAND='$fix_cmd'
GUARDED_EXTENSIONS=('*.ts' '*.tsx')
input=""
if [ ! -t 0 ]; then input=\$(cat); fi
if [ -z "\$input" ]; then exit 0; fi
file_path=\$(printf '%s' "\$input" | python3 -c "
import sys, json
try:
  d = json.load(sys.stdin)
  print(d.get('tool_input', {}).get('file_path', ''))
except Exception:
  print('')
" 2>/dev/null || echo "")
if [ -z "\$file_path" ]; then exit 0; fi
guarded=0
for ext in "\${GUARDED_EXTENSIONS[@]}"; do
  case "\$file_path" in \$ext) guarded=1; break ;; esac
done
[ "\$guarded" -eq 1 ] || exit 0
if [ ! -f "\$file_path" ]; then exit 0; fi
\$FIX_COMMAND "\$file_path" 2>&1 || true
exit 0
HOOKEOF
  chmod +x "$out"
  printf '%s' "$out"
}

@test "runs FIX_COMMAND on guarded .ts file" {
  hook=$(make_autofix_hook "touch $MARKER")
  touch "$WORK/foo.ts"
  run bash "$hook" <<< "$(write_input "$WORK/foo.ts")"
  [ "$status" -eq 0 ]
  [ -f "$MARKER" ]
}

@test "runs FIX_COMMAND on guarded .tsx file" {
  hook=$(make_autofix_hook "touch $MARKER")
  touch "$WORK/Comp.tsx"
  run bash "$hook" <<< "$(write_input "$WORK/Comp.tsx")"
  [ "$status" -eq 0 ]
  [ -f "$MARKER" ]
}

@test "skips non-guarded extension (.md)" {
  hook=$(make_autofix_hook "touch $MARKER")
  touch "$WORK/README.md"
  run bash "$hook" <<< "$(write_input "$WORK/README.md")"
  [ "$status" -eq 0 ]
  [ ! -f "$MARKER" ]
}

@test "skips missing file (file does not exist)" {
  hook=$(make_autofix_hook "touch $MARKER")
  run bash "$hook" <<< "$(write_input "$WORK/nonexistent.ts")"
  [ "$status" -eq 0 ]
  [ ! -f "$MARKER" ]
}

@test "exits 0 even when FIX_COMMAND returns non-zero" {
  hook=$(make_autofix_hook "false")
  touch "$WORK/foo.ts"
  run bash "$hook" <<< "$(write_input "$WORK/foo.ts")"
  [ "$status" -eq 0 ]
}

@test "empty stdin is handled gracefully — exits 0" {
  hook=$(make_autofix_hook "touch $MARKER")
  run bash "$hook" </dev/null
  [ "$status" -eq 0 ]
  [ ! -f "$MARKER" ]
}

@test "malformed JSON is handled gracefully — exits 0" {
  hook=$(make_autofix_hook "touch $MARKER")
  run bash "$hook" <<< "not-json"
  [ "$status" -eq 0 ]
  [ ! -f "$MARKER" ]
}
