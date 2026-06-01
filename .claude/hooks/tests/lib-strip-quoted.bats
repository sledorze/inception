#!/usr/bin/env bats

LIB="$BATS_TEST_DIRNAME/../lib/strip-quoted.sh"

# Source the lib and make strip_quoted_pipe available in each test via a helper.
strip_input() {
  bash -c "source \"$LIB\" && printf '%s' \"\$1\" | strip_quoted_pipe" -- "$1"
}

@test "strips single-quoted content" {
  result=$(strip_input "foo 'hello world' bar")
  [[ "$result" == "foo  bar" ]]
}

@test "strips double-quoted content" {
  result=$(strip_input 'foo "hello world" bar')
  [[ "$result" == "foo  bar" ]]
}

@test "strips backtick content" {
  result=$(strip_input 'foo `hello world` bar')
  [[ "$result" == "foo  bar" ]]
}

@test "strips dollar-paren substitution content" {
  result=$(strip_input 'foo $(cmd --flag) bar')
  [[ "$result" == "foo  bar" ]]
}

@test "text outside quotes is preserved" {
  result=$(strip_input 'Date.now() is forbidden')
  [[ "$result" == "Date.now() is forbidden" ]]
}

@test "multiple quote styles in same string — all stripped" {
  result=$(strip_input "a 'sq' b \"dq\" c \`bt\` d \$(sub) e")
  [[ "$result" == "a  b  c  d  e" ]]
}

@test "flag inside single-quoted string is stripped" {
  result=$(strip_input "git commit -m 'explain --no-verify'")
  [[ "$result" == "git commit -m " ]]
}

@test "pattern inside double-quoted string is stripped" {
  result=$(strip_input 'const msg = "Date.now() is banned"')
  [[ "$result" == "const msg = " ]]
}

@test "empty input produces empty output" {
  result=$(strip_input "")
  [[ "$result" == "" ]]
}

@test "content outside dollar-paren remains after stripping substitution" {
  result=$(strip_input 'before $(inner content) after')
  [[ "$result" == "before  after" ]]
}

@test "adjacent quoted segments are all stripped" {
  result=$(strip_input "'a''b''c'")
  [[ "$result" == "" ]]
}

@test "live pattern remains when it is not inside any quote" {
  result=$(strip_input "const x = Date.now();")
  [[ "$result" == "const x = Date.now();" ]]
}
