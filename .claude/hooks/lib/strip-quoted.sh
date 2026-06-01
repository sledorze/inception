#!/usr/bin/env bash
# Shared utility: strip quoted/substituted content from stdin.
# Source this file: source "$(dirname "$0")/lib/strip-quoted.sh"
# Then: printf '%s' "$str" | strip_quoted_pipe

strip_quoted_pipe() {
  sed "s/'[^']*'//g" | sed 's/"[^"]*"//g' | sed 's/`[^`]*`//g' | sed 's/\$([^)]*)//g'
}
