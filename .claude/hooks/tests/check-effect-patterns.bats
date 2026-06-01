#!/usr/bin/env bats

HOOK="$BATS_TEST_DIRNAME/../check-effect-patterns.sh"

setup() {
  WORK="$(mktemp -d)"
  mkdir -p "$WORK/packages/host/src" "$WORK/packages/host/tests"
}

teardown() {
  rm -rf "$WORK"
}

# Produce a Claude-Code-mode JSON payload for the given relative file path.
hook_input() { printf '{"tool_name":"Write","tool_input":{"file_path":"%s"}}' "$1"; }

# Run the hook in Claude Code mode (stdin = JSON, cwd = WORK so relative paths resolve).
run_hook() {  # relative_file_path
  cd "$WORK"
  run bash "$HOOK" <<< "$(hook_input "$1")"
}

# ── Date / Clock ──────────────────────────────────────────────────────────────

@test "Date.now() in src/ file fails" {
  printf 'const t = Date.now();\n' > "$WORK/packages/host/src/timing.ts"
  run_hook packages/host/src/timing.ts
  [ "$status" -eq 1 ]
  [[ "$output" == *"Date.now()"* ]]
}

@test "new Date() in src/ file fails" {
  printf 'const d = new Date();\n' > "$WORK/packages/host/src/stamp.ts"
  run_hook packages/host/src/stamp.ts
  [ "$status" -eq 1 ]
  [[ "$output" == *"new Date()"* ]]
}

@test "Date.now() in a comment line is allowed (false-positive fix)" {
  printf '// never use Date.now() — use Clock.currentTimeMillis\n' > "$WORK/packages/host/src/comment-date.ts"
  run_hook packages/host/src/comment-date.ts
  [ "$status" -eq 0 ]
}

@test "Date.now() in a double-quoted string literal is allowed (string-literal fix)" {
  printf 'const msg = "Date.now() is forbidden — use Clock";\n' > "$WORK/packages/host/src/strlit-date.ts"
  run_hook packages/host/src/strlit-date.ts
  [ "$status" -eq 0 ]
}

@test "Date.now() in a single-quoted string literal is allowed" {
  printf "const msg = 'Date.now() is forbidden — use Clock';\n" > "$WORK/packages/host/src/strlit-date-single.ts"
  run_hook packages/host/src/strlit-date-single.ts
  [ "$status" -eq 0 ]
}

@test "Date.now() on a live code line is still caught even with a comment elsewhere" {
  {
    printf '// never use Date.now() directly\n'
    printf 'const t = Date.now();\n'
  } > "$WORK/packages/host/src/live-plus-comment.ts"
  run_hook packages/host/src/live-plus-comment.ts
  [ "$status" -eq 1 ]
  [[ "$output" == *"Date.now()"* ]]
}

# ── Effect test harness ───────────────────────────────────────────────────────

@test "Effect.runPromise in test file fails" {
  printf 'Effect.runPromise(program);\n' > "$WORK/packages/host/tests/prog.ts"
  run_hook packages/host/tests/prog.ts
  [ "$status" -eq 1 ]
  [[ "$output" == *"Effect.runPromise"* ]]
}

@test "Effect.gen in test without @effect/vitest import fails" {
  printf 'const p = Effect.gen(function* () {});\n' > "$WORK/packages/host/tests/gen.ts"
  run_hook packages/host/tests/gen.ts
  [ "$status" -eq 1 ]
  [[ "$output" == *"@effect/vitest"* ]]
}

@test "Effect.gen in test WITH @effect/vitest import passes" {
  {
    printf "import { it } from '@effect/vitest';\n"
    printf 'const p = Effect.gen(function* () {});\n'
  } > "$WORK/packages/host/tests/ok.ts"
  run_hook packages/host/tests/ok.ts
  [ "$status" -eq 0 ]
}

@test "Effect.gen in a comment line is allowed" {
  printf '// Effect.gen is the pattern — import from @effect/vitest\n' > "$WORK/packages/host/tests/gen-comment.ts"
  run_hook packages/host/tests/gen-comment.ts
  [ "$status" -eq 0 ]
}

@test "Effect.gen in a single-quoted string literal is allowed" {
  printf "const msg = 'Effect.gen requires @effect/vitest import';\n" > "$WORK/packages/host/tests/gen-strlit.ts"
  run_hook packages/host/tests/gen-strlit.ts
  [ "$status" -eq 0 ]
}

@test "plain it() with @effect/vitest it import fails" {
  {
    printf "import { it } from '@effect/vitest';\n"
    printf "it('test', () => {});\n"
  } > "$WORK/packages/host/tests/plain-it.ts"
  run_hook packages/host/tests/plain-it.ts
  [ "$status" -eq 1 ]
  [[ "$output" == *"it.effect"* ]]
}

@test "it.effect() with @effect/vitest it import passes" {
  {
    printf "import { it } from '@effect/vitest';\n"
    printf "it.effect('test', () => Effect.gen(function* () {}));\n"
  } > "$WORK/packages/host/tests/effect-it.ts"
  run_hook packages/host/tests/effect-it.ts
  [ "$status" -eq 0 ]
}

# ── Effect test harness — exemptions ─────────────────────────────────────────

@test "Effect.runPromise in a comment line is allowed (consistent with Date.now fix)" {
  printf '// Effect.runPromise is forbidden — use it.effect instead\n' > "$WORK/packages/host/tests/runpromise-comment.ts"
  run_hook packages/host/tests/runpromise-comment.ts
  [ "$status" -eq 0 ]
}

@test "Effect.gen with ManagedRuntime.runPromise bridge is exempt from @effect/vitest rule" {
  {
    printf "import { ManagedRuntime } from 'effect';\n"
    printf 'const rt = ManagedRuntime.make(layer);\n'
    printf 'const x = rt.runPromise(Effect.gen(function* () {}));\n'
  } > "$WORK/packages/host/tests/bridge.ts"
  run_hook packages/host/tests/bridge.ts
  [ "$status" -eq 0 ]
}

@test "it.skip() with @effect/vitest it import is allowed" {
  {
    printf "import { it } from '@effect/vitest';\n"
    printf "it.skip('pending test', () => {});\n"
  } > "$WORK/packages/host/tests/skip.ts"
  run_hook packages/host/tests/skip.ts
  [ "$status" -eq 0 ]
}

@test "it() inside a comment line is not flagged as plain it()" {
  {
    printf "import { it } from '@effect/vitest';\n"
    printf "// it('this is a commented-out test', () => {});\n"
    printf "it.effect('real test', () => Effect.gen(function* () {}));\n"
  } > "$WORK/packages/host/tests/it-comment.ts"
  run_hook packages/host/tests/it-comment.ts
  [ "$status" -eq 0 ]
}

@test "it.live() with @effect/vitest it import is allowed" {
  {
    printf "import { it } from '@effect/vitest';\n"
    printf "it.live('live test', () => Effect.gen(function* () {}));\n"
  } > "$WORK/packages/host/tests/live.ts"
  run_hook packages/host/tests/live.ts
  [ "$status" -eq 0 ]
}

@test "it.scoped() with @effect/vitest it import is allowed" {
  {
    printf "import { it } from '@effect/vitest';\n"
    printf "it.scoped('scoped test', () => Effect.gen(function* () {}));\n"
  } > "$WORK/packages/host/tests/scoped.ts"
  run_hook packages/host/tests/scoped.ts
  [ "$status" -eq 0 ]
}

@test "@effect/vitest imported without 'it' — plain it() is not restricted" {
  # Only `it` from @effect/vitest triggers the it.effect rule.
  # Importing just `describe` should leave plain it() unchallenged.
  {
    printf "import { describe } from '@effect/vitest';\n"
    printf "it('test', () => {});\n"
  } > "$WORK/packages/host/tests/no-it-import.ts"
  run_hook packages/host/tests/no-it-import.ts
  [ "$status" -eq 0 ]
}

# ── Correlation ID ─────────────────────────────────────────────────────────────

@test "correlationId: randomUUID() in src/ fails" {
  printf 'const e = { correlationId: randomUUID() };\n' > "$WORK/packages/host/src/event.ts"
  run_hook packages/host/src/event.ts
  [ "$status" -eq 1 ]
  [[ "$output" == *"correlationId"* ]]
}

@test "correlationId: randomUUID() in a string literal is allowed (string-literal fix)" {
  printf 'const msg = "correlationId: randomUUID() is forbidden here";\n' > "$WORK/packages/host/src/corr-strlit.ts"
  run_hook packages/host/src/corr-strlit.ts
  [ "$status" -eq 0 ]
}

@test "correlationId: randomUUID() in a single-quoted string literal is allowed" {
  printf "const msg = 'correlationId: randomUUID() is forbidden here';\n" > "$WORK/packages/host/src/corr-strlit-single.ts"
  run_hook packages/host/src/corr-strlit-single.ts
  [ "$status" -eq 0 ]
}

@test "correlationId: randomUUID() in a comment line is allowed (false-positive fix)" {
  printf '// correlationId: randomUUID() is forbidden — use CurrentCorrelationId\n' > "$WORK/packages/host/src/corr-comment.ts"
  run_hook packages/host/src/corr-comment.ts
  [ "$status" -eq 0 ]
}

# ── Unannotated casts ─────────────────────────────────────────────────────────

@test "unannotated 'as Type' cast in src/ fails" {
  printf 'const x = foo as Bar;\n' > "$WORK/packages/host/src/cast.ts"
  run_hook packages/host/src/cast.ts
  [ "$status" -eq 1 ]
  [[ "$output" == *"unannotated"* ]]
}

@test "annotated cast with '// cast:' passes" {
  printf 'const x = foo as Bar; // cast: narrowed by runtime check\n' > "$WORK/packages/host/src/cast-ok.ts"
  run_hook packages/host/src/cast-ok.ts
  [ "$status" -eq 0 ]
}

@test "inline comment containing 'as Type' after live code is not flagged as a cast" {
  printf 'const x = 1; // treat value as Foo for reference purposes\n' > "$WORK/packages/host/src/inline-comment-cast.ts"
  run_hook packages/host/src/inline-comment-cast.ts
  [ "$status" -eq 0 ]
}

@test "'as const' is not treated as an unannotated cast" {
  printf 'const config = { key: "value" } as const;\n' > "$WORK/packages/host/src/config.ts"
  run_hook packages/host/src/config.ts
  [ "$status" -eq 0 ]
}

@test "'import * as X' is not treated as an unannotated cast" {
  printf "import * as Effect from 'effect';\n" > "$WORK/packages/host/src/imports.ts"
  run_hook packages/host/src/imports.ts
  [ "$status" -eq 0 ]
}

@test "'import { Foo as Bar }' named re-import is not treated as an unannotated cast" {
  printf "import { Effect as Eff } from 'effect';\n" > "$WORK/packages/host/src/named-import.ts"
  run_hook packages/host/src/named-import.ts
  [ "$status" -eq 0 ]
}

@test "it.only() with @effect/vitest it import is allowed" {
  {
    printf "import { it } from '@effect/vitest';\n"
    printf "it.only('solo run', () => Effect.gen(function* () {}));\n"
  } > "$WORK/packages/host/tests/only.ts"
  run_hook packages/host/tests/only.ts
  [ "$status" -eq 0 ]
}

# ── Multi-violation accumulation ─────────────────────────────────────────────

@test "two violations in same file both appear in output and exit is 1" {
  {
    printf 'const t = Date.now();\n'
    printf 'const e = { correlationId: randomUUID() };\n'
  } > "$WORK/packages/host/src/multi.ts"
  run_hook packages/host/src/multi.ts
  [ "$status" -eq 1 ]
  [[ "$output" == *"Date.now()"* ]]
  [[ "$output" == *"correlationId"* ]]
}

# ── Clean file ────────────────────────────────────────────────────────────────

@test "clean src/ file passes" {
  printf 'export const x = 1;\n' > "$WORK/packages/host/src/clean.ts"
  run_hook packages/host/src/clean.ts
  [ "$status" -eq 0 ]
}

# ── Scope guard ───────────────────────────────────────────────────────────────

@test "file outside packages/host/ is ignored" {
  run_hook packages/app/src/foo.ts
  [ "$status" -eq 0 ]
}

# ── Known scope gaps (document current behaviour, not desired) ────────────────
# These tests pin the observed behaviour so any unintended change is noticed.

@test "Date.now() in a test file is not checked — only src/ is scoped for clock rule" {
  # Clock violations in test files are a real problem (defeats TestClock) but the
  # hook currently only enforces this in SRC_FILES, not TEST_FILES.
  # This test documents the gap: a violation here exits 0 (not caught).
  printf 'const t = Date.now();\n' > "$WORK/packages/host/tests/clock-gap.ts"
  run_hook packages/host/tests/clock-gap.ts
  [ "$status" -eq 0 ]  # gap: should ideally be 1
}

@test "file in a tests/ subdirectory (laws/) is treated as a test-scope file" {
  mkdir -p "$WORK/packages/host/tests/laws"
  # The file is classified under TEST_FILES scope (case pattern matches subdir).
  # It is NOT checked for Date.now() (src-only rule) but IS checked for test rules.
  printf 'Effect.runPromise(program);\n' > "$WORK/packages/host/tests/laws/law.ts"
  run_hook packages/host/tests/laws/law.ts
  [ "$status" -eq 1 ]
  [[ "$output" == *"Effect.runPromise"* ]]
}
