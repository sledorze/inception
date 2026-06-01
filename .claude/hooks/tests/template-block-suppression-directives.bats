#!/usr/bin/env bats

HOOK="$BATS_TEST_DIRNAME/../template/block-suppression-directives.sh"

write_input() {  # file_path, content
  printf '{"tool_name":"Write","tool_input":{"file_path":"%s","content":"%s"}}' "$1" "$2"
}

edit_input() {  # file_path, new_string
  printf '{"tool_name":"Edit","tool_input":{"file_path":"%s","new_string":"%s"}}' "$1" "$2"
}

@test "blocks eslint-disable comment in .ts file" {
  run bash "$HOOK" <<< "$(write_input 'src/foo.ts' '// eslint-disable no-console')"
  [ "$status" -eq 1 ]
  [[ "$output" == *"BLOCKED"* ]]
}

@test "blocks @ts-ignore comment in .ts file" {
  run bash "$HOOK" <<< "$(write_input 'src/foo.ts' '// @ts-ignore')"
  [ "$status" -eq 1 ]
  [[ "$output" == *"BLOCKED"* ]]
}

@test "blocks biome-ignore in a .tsx file" {
  run bash "$HOOK" <<< "$(write_input 'src/Comp.tsx' '// biome-ignore lint: reason')"
  [ "$status" -eq 1 ]
  [[ "$output" == *"BLOCKED"* ]]
}

@test "blocks oxlint-disable in .ts file" {
  run bash "$HOOK" <<< "$(write_input 'src/foo.ts' '// oxlint-disable no-console')"
  [ "$status" -eq 1 ]
  [[ "$output" == *"BLOCKED"* ]]
}

@test "blocks @ts-nocheck in .tsx file" {
  run bash "$HOOK" <<< "$(edit_input 'src/Comp.tsx' '// @ts-nocheck')"
  [ "$status" -eq 1 ]
  [[ "$output" == *"BLOCKED"* ]]
}

@test "allows non-guarded file extension (.md)" {
  run bash "$HOOK" <<< "$(write_input 'README.md' '// eslint-disable')"
  [ "$status" -eq 0 ]
}

@test "allows .py file (non-guarded extension)" {
  run bash "$HOOK" <<< "$(write_input 'script.py' '# eslint-disable')"
  [ "$status" -eq 0 ]
}

@test "allows string literal containing keyword in .ts file" {
  run bash "$HOOK" <<< "$(write_input 'src/docs.ts' 'const msg = \"eslint-disable is banned\"')"
  [ "$status" -eq 0 ]
}

@test "allows backtick literal containing keyword in .ts file" {
  local payload
  payload='{"tool_name":"Write","tool_input":{"file_path":"src/doc.ts","content":"const s = `// eslint-disable docs`"}}'
  run bash "$HOOK" <<< "$payload"
  [ "$status" -eq 0 ]
}

@test "empty stdin is handled gracefully — exits 0" {
  run bash "$HOOK" </dev/null
  [ "$status" -eq 0 ]
}

@test "malformed JSON is handled gracefully — exits 0" {
  run bash "$HOOK" <<< "not-json"
  [ "$status" -eq 0 ]
}

@test "clean .ts file without any directive passes" {
  run bash "$HOOK" <<< "$(write_input 'src/clean.ts' 'export const x = 1;')"
  [ "$status" -eq 0 ]
}
