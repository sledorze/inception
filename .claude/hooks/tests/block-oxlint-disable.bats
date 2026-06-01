#!/usr/bin/env bats

HOOK="$BATS_TEST_DIRNAME/../block-oxlint-disable.sh"

# Build an Edit-tool JSON payload
edit_input() {  # file_path, new_string
  printf '{"tool_name":"Edit","tool_input":{"file_path":"%s","new_string":"%s"}}' "$1" "$2"
}

# Build a Write-tool JSON payload
write_input() {  # file_path, content
  printf '{"tool_name":"Write","tool_input":{"file_path":"%s","content":"%s"}}' "$1" "$2"
}

# ── Edit tool ─────────────────────────────────────────────────────────────────

@test "blocks Edit on .ts file containing oxlint-disable in new_string" {
  run bash "$HOOK" <<< "$(edit_input 'src/foo.ts' '// oxlint-disable\nconst x = 1')"
  [ "$status" -eq 1 ]
  [[ "$output" == *"BLOCKED"* ]]
}

@test "blocks Edit on .tsx file containing oxlint-disable in new_string" {
  run bash "$HOOK" <<< "$(edit_input 'src/Comp.tsx' '/* oxlint-disable */')"
  [ "$status" -eq 1 ]
  [[ "$output" == *"BLOCKED"* ]]
}

@test "blocks Edit with oxlint-disable-next-line variant" {
  run bash "$HOOK" <<< "$(edit_input 'src/foo.ts' '// oxlint-disable-next-line no-console')"
  [ "$status" -eq 1 ]
}

@test "allows Edit on .ts file without oxlint-disable" {
  run bash "$HOOK" <<< "$(edit_input 'src/foo.ts' 'const x = 1')"
  [ "$status" -eq 0 ]
}

@test "allows Edit on non-ts/tsx file even if it contains oxlint-disable" {
  run bash "$HOOK" <<< "$(edit_input 'README.md' '// oxlint-disable')"
  [ "$status" -eq 0 ]
}

@test "allows Edit on .js file (only .ts/.tsx are guarded)" {
  run bash "$HOOK" <<< "$(edit_input 'src/foo.js' '// oxlint-disable')"
  [ "$status" -eq 0 ]
}

# ── Write tool ────────────────────────────────────────────────────────────────

@test "blocks Write on .ts file containing oxlint-disable in content" {
  run bash "$HOOK" <<< "$(write_input 'src/foo.ts' '/* oxlint-disable */\nconst x = 1')"
  [ "$status" -eq 1 ]
  [[ "$output" == *"BLOCKED"* ]]
}

@test "allows Write on .ts file without oxlint-disable" {
  run bash "$HOOK" <<< "$(write_input 'src/foo.ts' 'export const x = 1')"
  [ "$status" -eq 0 ]
}

# ── False-positive guard ───────────────────────────────────────────────────────
# The old pattern matched 'oxlint-disable' anywhere in the content, including
# string literals used in error messages or documentation.
# The fix requires the keyword to follow a comment opener (// or /*).

@test "allows .ts file mentioning oxlint-disable in a plain string literal" {
  run bash "$HOOK" <<< "$(write_input 'src/docs.ts' 'const msg = \"never use oxlint-disable in this codebase\"')"
  [ "$status" -eq 0 ]
}

@test "allows .ts file with oxlint-disable in a thrown error message" {
  run bash "$HOOK" <<< "$(write_input 'src/guard.ts' 'throw new Error(\"oxlint-disable comments are banned\")')"
  [ "$status" -eq 0 ]
}

@test "allows .ts string literal whose content starts with // (string-in-string fix)" {
  # The previous pattern matched (//|/*) anywhere, including inside "// oxlint-disable".
  # The quote-stripping fix prevents this false positive.
  local payload='{"tool_name":"Write","tool_input":{"file_path":"src/doc.ts","content":"const s = \"// oxlint-disable docs\""}}'
  run bash "$HOOK" <<< "$payload"
  [ "$status" -eq 0 ]
}

@test "still blocks when the same file has both a string mention and a real disable comment" {
  # Single-quoted string avoids JSON-breaking double quotes while still
  # exercising the case where live code mentions the word AND a real directive exists.
  local content
  content="const info = 'see docs'; // oxlint-disable no-console"
  run bash "$HOOK" <<< "$(write_input 'src/mixed.ts' "$content")"
  [ "$status" -eq 1 ]
  [[ "$output" == *"BLOCKED"* ]]
}

@test "allows .ts file with oxlint-disable inside a backtick template literal" {
  # Backtick template literals must now be stripped just like single/double quotes.
  local payload='{"tool_name":"Write","tool_input":{"file_path":"src/doc.ts","content":"const s = `// oxlint-disable docs`"}}'
  run bash "$HOOK" <<< "$payload"
  [ "$status" -eq 0 ]
}

# ── Edge cases ────────────────────────────────────────────────────────────────

@test "allows empty stdin" {
  run bash "$HOOK" </dev/null
  [ "$status" -eq 0 ]
}

@test "handles malformed JSON gracefully" {
  run bash "$HOOK" <<< "not-json"
  [ "$status" -eq 0 ]
}
