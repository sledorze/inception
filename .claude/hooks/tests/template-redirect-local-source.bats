#!/usr/bin/env bats

HOOK="$BATS_TEST_DIRNAME/../template/redirect-local-source.sh"

read_input() {
  printf '{"tool_name":"Read","tool_input":{"file_path":"%s"}}' "$1"
}

@test "gives hint for a REDIRECT_PATTERNS match" {
  run env \
    REDIRECT_PATTERNS='*/node_modules/my-lib/*' \
    EXEMPT_PATTERNS='*/vendor/my-lib/*' \
    LOCAL_ALTERNATIVE='vendor/my-lib/' \
    bash -c "
      REDIRECT_PATTERNS=('*/node_modules/my-lib/*')
      EXEMPT_PATTERNS=('*/vendor/my-lib/*')
      LOCAL_ALTERNATIVE='vendor/my-lib/'
      bash \"$HOOK\"
    " <<< "$(read_input '/workspace/node_modules/my-lib/src/index.ts')"
  [ "$status" -eq 0 ]
  [[ "$output" == *"[hint]"* ]]
}

@test "hint message mentions LOCAL_ALTERNATIVE" {
  run bash -c "
    REDIRECT_PATTERNS=('*/node_modules/my-lib/*')
    EXEMPT_PATTERNS=('*/vendor/my-lib/*')
    LOCAL_ALTERNATIVE='vendor/my-lib/'
    bash \"$HOOK\"
  " <<< "$(read_input '/workspace/node_modules/my-lib/src/index.ts')"
  [ "$status" -eq 0 ]
  [[ "$output" == *"vendor/my-lib/"* ]]
}

@test "no hint for exempt path" {
  run bash -c "
    REDIRECT_PATTERNS=('*/node_modules/my-lib/*')
    EXEMPT_PATTERNS=('*/vendor/my-lib/*')
    LOCAL_ALTERNATIVE='vendor/my-lib/'
    bash \"$HOOK\"
  " <<< "$(read_input '/workspace/vendor/my-lib/src/index.ts')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "no hint for unrelated path" {
  run bash -c "
    REDIRECT_PATTERNS=('*/node_modules/my-lib/*')
    EXEMPT_PATTERNS=('*/vendor/my-lib/*')
    LOCAL_ALTERNATIVE='vendor/my-lib/'
    bash \"$HOOK\"
  " <<< "$(read_input '/workspace/packages/host/src/foo.ts')"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "no hint for empty file_path" {
  run bash -c "
    REDIRECT_PATTERNS=('*/node_modules/my-lib/*')
    EXEMPT_PATTERNS=('*/vendor/my-lib/*')
    LOCAL_ALTERNATIVE='vendor/my-lib/'
    bash \"$HOOK\"
  " <<< '{"tool_name":"Read","tool_input":{}}'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "malformed JSON is handled gracefully — exits 0" {
  run bash -c "
    REDIRECT_PATTERNS=('*/node_modules/my-lib/*')
    EXEMPT_PATTERNS=('*/vendor/my-lib/*')
    LOCAL_ALTERNATIVE='vendor/my-lib/'
    bash \"$HOOK\"
  " <<< "not-json"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "pnpm virtual store path matches REDIRECT_PATTERNS wildcard" {
  run bash -c "
    REDIRECT_PATTERNS=('*/node_modules/.pnpm/my-lib*')
    EXEMPT_PATTERNS=('*/vendor/my-lib/*')
    LOCAL_ALTERNATIVE='vendor/my-lib/'
    bash \"$HOOK\"
  " <<< "$(read_input '/workspace/node_modules/.pnpm/my-lib@1.0.0/node_modules/my-lib/src/index.ts')"
  [ "$status" -eq 0 ]
  [[ "$output" == *"[hint]"* ]]
}
