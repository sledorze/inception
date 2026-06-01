#!/usr/bin/env bats
# tsgo-effect-check.sh: early-exit guards + suppression-directive detection.
#
# The tsgo diagnostic path (running tsgo and parsing 6-digit error codes)
# requires the tsgo binary and a full TypeScript project — integration concerns
# not covered here. The suppression-directive check requires git staging, which
# is covered by the last test via a temporary git repo.

HOOK="$BATS_TEST_DIRNAME/../tsgo-effect-check.sh"

ts_input() { printf '{"tool_input":{"file_path":"%s"}}' "$1"; }

# ── Early-exit guards ─────────────────────────────────────────────────────────

@test "exits 0 for a non-ts/tsx file" {
  run bash "$HOOK" <<< "$(ts_input 'lefthook.yml')"
  [ "$status" -eq 0 ]
}

@test "exits 0 when file_path is empty" {
  run bash "$HOOK" <<< '{"tool_input":{}}'
  [ "$status" -eq 0 ]
}

@test "exits 0 when stdin is empty (tty-guard path)" {
  run bash "$HOOK" </dev/null
  [ "$status" -eq 0 ]
}

@test "exits 0 when the .ts file does not exist on disk" {
  run bash "$HOOK" <<< "$(ts_input '/nonexistent/missing.ts')"
  [ "$status" -eq 0 ]
}

@test "exits 0 when the .ts file is outside all monitored packages" {
  # The hook only processes packages/host/, packages/app/, packages/backoffice/.
  # A file in /tmp falls through to the *) exit 0 ;; branch.
  local tmp_ts
  tmp_ts="$(mktemp /tmp/bats-tsgo-XXXXXX.ts)"
  printf 'const x = 1;\n' > "$tmp_ts"
  run bash "$HOOK" <<< "$(ts_input "$tmp_ts")"
  rm -f "$tmp_ts"
  [ "$status" -eq 0 ]
}

@test "handles malformed JSON gracefully" {
  run bash "$HOOK" <<< "not-json"
  [ "$status" -eq 0 ]
}

# ── Suppression-directive detection ──────────────────────────────────────────
# The hook uses `git diff HEAD` to find newly added suppression lines.
# A staged-but-not-committed new file satisfies this: all its lines appear as
# additions, so no commit to the repo is required.

@test "blocks a newly added @effect-diagnostics suppression directive" {
  # Resolve the real repo root: BATS_TEST_DIRNAME is .claude/hooks/tests/
  local REPO_ROOT
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../../.." && pwd)"
  local ts_file="$REPO_ROOT/packages/host/src/.bats-tsgo-suppress-test.ts"

  # Write the suppression directive and stage the file.
  # git diff HEAD on a brand-new staged file shows every line as an addition.
  printf '// @effect-diagnostics nodeBuiltinImport: off\nconst x = 1;\n' > "$ts_file"
  cd "$REPO_ROOT"
  git add "$ts_file"

  run bash "$HOOK" <<< "$(ts_input "$ts_file")"

  # Cleanup: unstage and remove the temp file (no commit was made)
  git reset HEAD "$ts_file" 2>/dev/null || true
  rm -f "$ts_file"

  [ "$status" -eq 1 ]
  [[ "$output" == *"suppression"* ]]
}
