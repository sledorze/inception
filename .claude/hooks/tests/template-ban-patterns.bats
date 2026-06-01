#!/usr/bin/env bats

HOOK_DIR="$BATS_TEST_DIRNAME/../template"
LIB_DIR="$BATS_TEST_DIRNAME/../lib"

setup() {
  WORK="$(mktemp -d)"
  mkdir -p "$WORK/src" "$WORK/tests"

  # Build a ready-to-run hook script with rules baked in.
  # This mirrors what a user would do after copying the template and editing it.
  make_hook() {  # $1=rule_entry (one RULES element), $2=src_glob, $3=test_glob
    local rule="$1" src_glob="$2" test_glob="$3"
    local out="$WORK/hook-$RANDOM.sh"
    cat > "$out" <<HOOKEOF
#!/usr/bin/env bash
set -uo pipefail
source "$LIB_DIR/strip-quoted.sh"
RULES=('$rule')
SRC_GLOB='$src_glob'
TEST_GLOB='$test_glob'
MONITORED_DIR='$WORK/src/'
FAIL=0
input=""
if [ ! -t 0 ]; then input=\$(cat); fi
claude_file=""
if [ -n "\$input" ]; then
  claude_file=\$(printf '%s' "\$input" | python3 -c "
import sys, json
try:
  d = json.load(sys.stdin)
  print(d.get('tool_input', {}).get('file_path', ''))
except Exception:
  print('')
" 2>/dev/null || echo "")
fi
FILES=()
if [ -n "\$claude_file" ]; then
  FILES=("\$claude_file")
else
  while IFS= read -r f; do FILES+=("\$f"); done < <(git diff --cached --name-only --diff-filter=ACM 2>/dev/null | grep -E "^\$MONITORED_DIR" || true)
fi
if [ "\${#RULES[@]}" -eq 0 ] || [ "\${#FILES[@]}" -eq 0 ]; then exit 0; fi
for file in "\${FILES[@]}"; do
  [ -f "\$file" ] || continue
  file_scope=""
  case "\$file" in
    \$SRC_GLOB) file_scope="src" ;;
    \$TEST_GLOB) file_scope="test" ;;
    *) file_scope="other" ;;
  esac
  for rule in "\${RULES[@]}"; do
    pattern="\${rule%%|*}"
    rest="\${rule#*|}"
    message="\${rest%%|*}"
    scope="\${rest##*|}"
    case "\$scope" in
      src)  [ "\$file_scope" = "src"  ] || continue ;;
      test) [ "\$file_scope" = "test" ] || continue ;;
      all)  [ "\$file_scope" = "other" ] && continue ;;
    esac
    violations=\$(grep -nE "\$pattern" "\$file" 2>/dev/null | grep -v '^[0-9]*:[[:space:]]*//' | strip_quoted_pipe | grep -E "\$pattern" || true)
    if [ -n "\$violations" ]; then
      printf '%s\n' "\$violations"
      echo "ERROR \$file: \$message"
      FAIL=1
    fi
  done
done
exit \$FAIL
HOOKEOF
    chmod +x "$out"
    printf '%s' "$out"
  }
  export -f make_hook 2>/dev/null || true
}

teardown() {
  rm -rf "$WORK"
}

hook_input() { printf '{"tool_name":"Write","tool_input":{"file_path":"%s"}}' "$1"; }

@test "configured rule fires on violation in src file" {
  hook=$(make_hook 'Date\.now\(\)|Use Clock instead of Date.now()|src' "$WORK/src/*.ts" "$WORK/tests/*.ts")
  printf 'const t = Date.now();\n' > "$WORK/src/check.ts"
  run bash "$hook" <<< "$(hook_input "$WORK/src/check.ts")"
  [ "$status" -eq 1 ]
  [[ "$output" == *"Use Clock instead"* ]]
}

@test "rule with scope=all fires on src file" {
  hook=$(make_hook 'console\.log|Remove debug logging|all' "$WORK/src/*.ts" "$WORK/tests/*.ts")
  printf 'console.log("debug");\n' > "$WORK/src/check.ts"
  run bash "$hook" <<< "$(hook_input "$WORK/src/check.ts")"
  [ "$status" -eq 1 ]
  [[ "$output" == *"Remove debug logging"* ]]
}

@test "rule with scope=all fires on test file" {
  hook=$(make_hook 'console\.log|Remove debug logging|all' "$WORK/src/*.ts" "$WORK/tests/*.ts")
  printf 'console.log("debug");\n' > "$WORK/tests/check.ts"
  run bash "$hook" <<< "$(hook_input "$WORK/tests/check.ts")"
  [ "$status" -eq 1 ]
  [[ "$output" == *"Remove debug logging"* ]]
}

@test "rule with scope=src does not fire on test file" {
  hook=$(make_hook 'Date\.now\(\)|Use Clock instead|src' "$WORK/src/*.ts" "$WORK/tests/*.ts")
  printf 'const t = Date.now();\n' > "$WORK/tests/check.ts"
  run bash "$hook" <<< "$(hook_input "$WORK/tests/check.ts")"
  [ "$status" -eq 0 ]
}

@test "comment line exempted from violation" {
  hook=$(make_hook 'Date\.now\(\)|Use Clock instead|src' "$WORK/src/*.ts" "$WORK/tests/*.ts")
  printf '// Date.now() is forbidden — use Clock\n' > "$WORK/src/check.ts"
  run bash "$hook" <<< "$(hook_input "$WORK/src/check.ts")"
  [ "$status" -eq 0 ]
}

@test "single-quoted string exempted from violation" {
  hook=$(make_hook 'Date\.now\(\)|Use Clock instead|src' "$WORK/src/*.ts" "$WORK/tests/*.ts")
  printf "const msg = 'Date.now() is banned';\n" > "$WORK/src/check.ts"
  run bash "$hook" <<< "$(hook_input "$WORK/src/check.ts")"
  [ "$status" -eq 0 ]
}

@test "clean src file passes with rule defined" {
  hook=$(make_hook 'Date\.now\(\)|Use Clock instead|src' "$WORK/src/*.ts" "$WORK/tests/*.ts")
  printf 'export const x = 1;\n' > "$WORK/src/check.ts"
  run bash "$hook" <<< "$(hook_input "$WORK/src/check.ts")"
  [ "$status" -eq 0 ]
}

@test "empty RULES means nothing to check — exits 0" {
  # Use the template hook directly — RULES=() by default
  printf 'const t = Date.now();\n' > "$WORK/src/check.ts"
  run bash "$HOOK_DIR/ban-patterns.sh" <<< "$(hook_input "$WORK/src/check.ts")"
  [ "$status" -eq 0 ]
}

@test "malformed JSON input is handled gracefully — exits 0" {
  run bash "$HOOK_DIR/ban-patterns.sh" <<< "not-json"
  [ "$status" -eq 0 ]
}
