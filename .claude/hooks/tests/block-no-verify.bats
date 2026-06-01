#!/usr/bin/env bats

HOOK="$BATS_TEST_DIRNAME/../block-no-verify.sh"

# Helpers
bash_input() { printf '{"tool_name":"Bash","tool_input":{"command":"%s"}}' "$1"; }

@test "blocks git push --no-verify" {
  run bash "$HOOK" <<< "$(bash_input 'git push --no-verify')"
  [ "$status" -eq 0 ]
  [[ "$output" == *'"decision":"block"'* ]]
}

@test "blocks git commit --no-verify -m msg" {
  run bash "$HOOK" <<< "$(bash_input 'git commit --no-verify -m msg')"
  [ "$status" -eq 0 ]
  [[ "$output" == *'"decision":"block"'* ]]
}

@test "block response is valid JSON with a reason field" {
  run bash "$HOOK" <<< "$(bash_input 'git push --no-verify')"
  [ "$status" -eq 0 ]
  [[ "$output" == *'"reason":'* ]]
}

@test "allows normal git push" {
  run bash "$HOOK" <<< "$(bash_input 'git push origin main')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "allows git commit without --no-verify" {
  run bash "$HOOK" <<< "$(bash_input 'git commit -m "fix: something"')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "allows empty command" {
  run bash "$HOOK" <<< "$(bash_input '')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "handles malformed JSON gracefully" {
  run bash "$HOOK" <<< "not-json"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "handles missing tool_input gracefully" {
  run bash "$HOOK" <<< '{"tool_name":"Bash"}'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

# ── False-positive guard ───────────────────────────────────────────────────────
# The old grep fired on any command containing the string, even non-git ones.
# These tests ensure the pattern requires `git` to precede --no-verify.

@test "allows echo command with --no-verify in the string argument" {
  run bash "$HOOK" <<< "$(bash_input 'echo "--no-verify is forbidden in this repo"')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "allows grep searching for the --no-verify string in a file" {
  run bash "$HOOK" <<< "$(bash_input "grep -r -- '--no-verify' .")"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "allows cat piped through grep for --no-verify" {
  run bash "$HOOK" <<< "$(bash_input "cat lefthook.yml | grep 'no-verify'")"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "allows git push when --no-verify appears only inside a \$() substitution" {
  run bash "$HOOK" <<< "$(bash_input 'git push $(echo --no-verify)')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "allows git push when --no-verify appears only inside a backtick substitution" {
  run bash "$HOOK" <<< "$(bash_input 'git push `echo --no-verify`')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

# ── Chained command still blocked when git is present ─────────────────────────

@test "blocks git push --no-verify in a chained && command" {
  run bash "$HOOK" <<< "$(bash_input 'git status && git push --no-verify')"
  [ "$status" -eq 0 ]
  [[ "$output" == *'"decision":"block"'* ]]
}

@test "blocks git commit --no-verify even when preceded by env var" {
  run bash "$HOOK" <<< "$(bash_input 'GIT_DIR=.git git commit --no-verify -m msg')"
  [ "$status" -eq 0 ]
  [[ "$output" == *'"decision":"block"'* ]]
}

# ── Commit-message false-positive guard ───────────────────────────────────────
# The git-context fix still matched --no-verify inside quoted message strings.
# These tests verify that quoted content is stripped before pattern matching.

@test "allows git commit with --no-verify inside a single-quoted message" {
  run bash "$HOOK" <<< "$(bash_input "git commit -m 'document the --no-verify flag'")"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "allows git commit with --no-verify inside a double-quoted message" {
  # JSON requires the inner quotes to be escaped — use a raw payload
  local payload='{"tool_name":"Bash","tool_input":{"command":"git commit -m \"explain --no-verify enforcement\""}}'
  run bash "$HOOK" <<< "$payload"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "still blocks git commit --no-verify when the flag is outside quotes" {
  local payload='{"tool_name":"Bash","tool_input":{"command":"git commit --no-verify -m \"clean msg\""}}'
  run bash "$HOOK" <<< "$payload"
  [ "$status" -eq 0 ]
  [[ "$output" == *'"decision":"block"'* ]]
}
