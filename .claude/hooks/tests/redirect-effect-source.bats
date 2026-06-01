#!/usr/bin/env bats

HOOK="$BATS_TEST_DIRNAME/../redirect-effect-source.sh"

read_input() { printf '{"tool_name":"Read","tool_input":{"file_path":"%s"}}' "$1"; }

# ── Matches that should emit a hint ──────────────────────────────────────────

@test "gives hint for pnpm virtual store path with version (effect@x.y.z)" {
  run bash "$HOOK" <<< "$(read_input '/workspace/node_modules/.pnpm/effect@3.0.0/node_modules/effect/src/index.ts')"
  [ "$status" -eq 0 ]
  [[ "$output" == *"[hint]"* ]]
}

@test "gives hint for pnpm virtual store path without version number" {
  # Matches the */node_modules/.pnpm/effect/* pattern (no @version suffix).
  run bash "$HOOK" <<< "$(read_input '/workspace/node_modules/.pnpm/effect/node_modules/effect/src/Effect.ts')"
  [ "$status" -eq 0 ]
  [[ "$output" == *"[hint]"* ]]
}

@test "gives hint for generic node_modules/effect/ path" {
  run bash "$HOOK" <<< "$(read_input '/workspace/node_modules/effect/src/Effect.ts')"
  [ "$status" -eq 0 ]
  [[ "$output" == *"[hint]"* ]]
}

@test "hint message mentions vendor/effect-smol as an alternative" {
  run bash "$HOOK" <<< "$(read_input '/workspace/node_modules/effect/src/Effect.ts')"
  [ "$status" -eq 0 ]
  [[ "$output" == *"vendor/effect-smol"* ]]
}

# ── Paths that must NOT emit a hint ──────────────────────────────────────────

@test "no hint for a normal source file" {
  run bash "$HOOK" <<< "$(read_input '/workspace/packages/host/src/foo.ts')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "no hint for vendor/effect-smol/ itself" {
  run bash "$HOOK" <<< "$(read_input '/workspace/vendor/effect-smol/packages/effect/src/Effect.ts')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "no hint for empty file_path" {
  run bash "$HOOK" <<< '{"tool_name":"Read","tool_input":{}}'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "handles malformed JSON gracefully" {
  run bash "$HOOK" <<< "not-json"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}
