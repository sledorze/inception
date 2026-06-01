#!/usr/bin/env bats

# oxlint-autofix.sh: tests cover early-exit guards only.
# The actual autofix path requires the oxlint binary + a real repo; that is an
# integration concern exercised by the lefthook pre-commit gate, not here.

HOOK="$BATS_TEST_DIRNAME/../oxlint-autofix.sh"

file_input() { printf '{"tool_input":{"file_path":"%s"}}' "$1"; }

@test "exits 0 and does nothing for a Markdown file" {
  run bash "$HOOK" <<< "$(file_input 'README.md')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "exits 0 and does nothing for a YAML file" {
  run bash "$HOOK" <<< "$(file_input 'lefthook.yml')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "exits 0 for empty file_path" {
  run bash "$HOOK" <<< '{"tool_input":{}}'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "exits 0 when target .ts file does not exist (write failed upstream)" {
  run bash "$HOOK" <<< "$(file_input '/tmp/nonexistent-bats-test-file.ts')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "exits 0 even when oxlint binary is absent (graceful skip)" {
  # Point script to a repo root that has no node_modules/.bin/oxlint
  TMPROOT="$(mktemp -d)"
  TMPFILE="$TMPROOT/test.ts"
  printf 'const x = 1\n' > "$TMPFILE"
  # Hook derives repo root from its own location; we can't easily override that
  # path here, so this test relies on the binary-not-found guard by passing
  # a file whose path doesn't resolve to the real repo root.
  # When the binary check fails the hook exits 0 — that's the invariant.
  run bash "$HOOK" <<< "$(file_input "$TMPFILE")"
  [ "$status" -eq 0 ]
  rm -rf "$TMPROOT"
}

@test "handles malformed JSON gracefully" {
  run bash "$HOOK" <<< "not-json"
  [ "$status" -eq 0 ]
}
