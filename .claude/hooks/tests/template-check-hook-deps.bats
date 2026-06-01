#!/usr/bin/env bats
# Tests for template/check-hook-deps.sh — tool-version alignment checker.

SCRIPT="$BATS_TEST_DIRNAME/../template/check-hook-deps.sh"

setup() {
  WORK="$(mktemp -d)"
  # Minimal package.json with two devDependencies
  cat > "$WORK/package.json" <<'JSON'
{
  "devDependencies": {
    "oxlint": "^1.64.0",
    "prettier": "^3.8.1"
  }
}
JSON
  mkdir -p "$WORK/hooks/template"
  # Stub lib dir so sourced hooks don't fail
  mkdir -p "$WORK/hooks/lib"
  touch "$WORK/hooks/lib/strip-quoted.sh"
}

teardown() {
  rm -rf "$WORK"
}

# Helper: run the check with WORK-local overrides so the script uses the test's
# fake package.json and hooks directory, not the real repo's.
run_check() {  # [--fix]
  HOOK_DEPS_HOOKS_DIR="$WORK/hooks" \
  HOOK_DEPS_PKG_JSON="$WORK/package.json" \
  bash "$SCRIPT" "${1:-}"
}

# ── check mode ───────────────────────────────────────────────────────────────

@test "reports ✓ for npx TOOL when tool is in devDependencies" {
  printf "#!/usr/bin/env bash\nnpx oxlint --fix \"\$1\"\n" > "$WORK/hooks/template/fix.sh"
  run run_check
  [ "$status" -eq 0 ]
  [[ "$output" == *"✓"* ]]
  [[ "$output" == *"oxlint"* ]]
}

@test "output includes the pinned version from package.json" {
  printf "#!/usr/bin/env bash\nnpx oxlint --fix \"\$1\"\n" > "$WORK/hooks/template/fix.sh"
  run run_check
  [ "$status" -eq 0 ]
  [[ "$output" == *"^1.64.0"* ]]
}

@test "suggests pnpm exec as the aligned alternative" {
  printf "#!/usr/bin/env bash\nnpx oxlint --fix \"\$1\"\n" > "$WORK/hooks/template/fix.sh"
  run run_check
  [ "$status" -eq 0 ]
  [[ "$output" == *"pnpm exec oxlint"* ]]
}

@test "reports ✗ and exits 1 for npx TOOL when tool is NOT in devDependencies" {
  printf "#!/usr/bin/env bash\nnpx unknown-tool \"\$1\"\n" > "$WORK/hooks/template/check.sh"
  run run_check
  [ "$status" -eq 1 ]
  [[ "$output" == *"✗"* ]]
  [[ "$output" == *"unknown-tool"* ]]
}

@test "ignores npx references in comment lines" {
  printf "#!/usr/bin/env bash\n# npx unknown-tool is an example\necho hello\n" \
    > "$WORK/hooks/template/docs.sh"
  run run_check
  [ "$status" -eq 0 ]
}

@test "ignores npx references inside echo/printf strings" {
  printf "#!/usr/bin/env bash\necho \"use npx unknown-tool to install\"\n" \
    > "$WORK/hooks/template/hint.sh"
  run run_check
  [ "$status" -eq 0 ]
}

@test "exits 0 when no hooks reference any npx tool" {
  printf "#!/usr/bin/env bash\necho hello\n" > "$WORK/hooks/template/noop.sh"
  run run_check
  [ "$status" -eq 0 ]
}

# ── --fix mode ────────────────────────────────────────────────────────────────

@test "--fix rewrites npx TOOL to pnpm exec TOOL when tool is in devDependencies" {
  printf "#!/usr/bin/env bash\nnpx oxlint --fix \"\$1\"\n" > "$WORK/hooks/template/fix.sh"
  run run_check --fix
  [ "$status" -eq 0 ]
  grep -q "pnpm exec oxlint" "$WORK/hooks/template/fix.sh"
  ! grep -q "npx oxlint" "$WORK/hooks/template/fix.sh"
}

@test "--fix output includes aligned indicator" {
  printf "#!/usr/bin/env bash\nnpx oxlint --fix \"\$1\"\n" > "$WORK/hooks/template/fix.sh"
  run run_check --fix
  [ "$status" -eq 0 ]
  [[ "$output" == *"aligned"* ]]
}

@test "--fix does not touch hooks that reference tools not in devDependencies" {
  printf "#!/usr/bin/env bash\nnpx unknown-tool \"\$1\"\n" > "$WORK/hooks/template/keep.sh"
  run run_check --fix
  # Tool not found → gap reported, exits 1, but file should still contain original npx call
  [ "$status" -eq 1 ]
  grep -q "npx unknown-tool" "$WORK/hooks/template/keep.sh"
}

@test "--fix handles npx TOOL@version references — strips version then rewrites" {
  printf "#!/usr/bin/env bash\nnpx oxlint@1.60.0 --fix \"\$1\"\n" \
    > "$WORK/hooks/template/versioned.sh"
  run run_check --fix
  [ "$status" -eq 0 ]
  grep -q "pnpm exec oxlint" "$WORK/hooks/template/versioned.sh"
}
