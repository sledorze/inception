# Hook Templates

Drop-in Claude Code hook templates. Copy a file, edit its CONFIGURATION section, wire it into `.claude/settings.json`.

---

## Hooks

### `ban-patterns.sh` — PostToolUse[Edit|Write] + lefthook pre-commit

Enforces a list of banned code patterns with per-rule file-scope filtering.

**When to use:** You want to prevent specific patterns (e.g. `Date.now()`, `console.log`) from being written into source or test files, with immediate feedback every time Claude edits a file.

**Dual-mode:**

- Claude Code PostToolUse: reads `file_path` from stdin JSON, checks the single file just written.
- lefthook pre-commit: scans staged files in `MONITORED_DIR`.

**Configure:** Edit `RULES`, `SRC_GLOB`, `TEST_GLOB`, `MONITORED_DIR`.

---

### `block-suppression-directives.sh` — PreToolUse[Edit|Write]

Blocks inline suppression directive comments (e.g. `eslint-disable`, `@ts-ignore`) from being written into source files.

**When to use:** You want to enforce a policy of fixing violations rather than suppressing them.

**Configure:** Edit `SUPPRESSION_KEYWORDS` and `GUARDED_EXTENSIONS`.

---

### `autofix-on-write.sh` — PostToolUse[Edit|Write]

Runs a configurable auto-fix command immediately after Claude writes a matching file.

**When to use:** You want cosmetic lint violations fixed instantly instead of accumulating until the next commit. Always exits 0 — advisory, not blocking.

**Configure:** Edit `FIX_COMMAND` and `GUARDED_EXTENSIONS`.

---

### `redirect-local-source.sh` — PreToolUse[Read]

When Claude reads a file matching a redirect pattern (e.g. `node_modules/my-lib/`), emits a `[hint]` suggesting the project-local alternative. Never blocks.

**When to use:** Your project vendors a library locally and you want Claude to prefer the local copy (with docs, types, examples) over the installed node_modules copy.

**Configure:** Edit `REDIRECT_PATTERNS`, `EXEMPT_PATTERNS`, `LOCAL_ALTERNATIVE`.

---

## Wiring into `.claude/settings.json`

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "hooks": [
          { "command": ".claude/hooks/template/ban-patterns.sh", "type": "command" },
          { "command": ".claude/hooks/template/autofix-on-write.sh", "type": "command" }
        ],
        "matcher": "Edit|Write"
      }
    ],
    "PreToolUse": [
      {
        "hooks": [{ "command": ".claude/hooks/template/block-suppression-directives.sh", "type": "command" }],
        "matcher": "Edit|Write"
      },
      {
        "hooks": [{ "command": ".claude/hooks/template/redirect-local-source.sh", "type": "command" }],
        "matcher": "Read"
      }
    ]
  }
}
```

Hook types:

- **PreToolUse** — runs before the tool call; exit 1 blocks the call.
- **PostToolUse** — runs after the tool call; exit 1 provides feedback but does not undo the write.

---

## Configuring a hook

Each hook has a clearly delimited CONFIGURATION section at the top:

```bash
# ── CONFIGURATION ────────────────────────────────────────────────────────────
RULES=(
  'Date\.now\(\)|Use Clock.currentTimeMillis instead of Date.now()|src'
)
SRC_GLOB='src/*.ts'
# ── END CONFIGURATION ────────────────────────────────────────────────────────
```

Edit only the variables between the delimiters. The engine below reads them.

---

## Running the tests

```bash
npx bats .claude/hooks/tests/
```

Tests for the lib and templates are in `.claude/hooks/tests/`:

| File                                         | Coverage                          |
| -------------------------------------------- | --------------------------------- |
| `lib-strip-quoted.bats`                      | `lib/strip-quoted.sh` unit tests  |
| `template-ban-patterns.bats`                 | `ban-patterns.sh`                 |
| `template-block-suppression-directives.bats` | `block-suppression-directives.sh` |
| `template-autofix-on-write.bats`             | `autofix-on-write.sh`             |
| `template-redirect-local-source.bats`        | `redirect-local-source.sh`        |

---

## `strip_quoted_pipe` — why content-scanning hooks need it

Hooks that scan file content for banned patterns must strip string literals first. Otherwise a pattern like `Date.now()` inside an error message string:

```ts
throw new Error('Date.now() is forbidden — use Clock')
```

would trigger a false positive. `strip_quoted_pipe` pipes stdin through sed to remove single-quoted, double-quoted, backtick template literal, and `$(...)` command substitution content before the pattern check runs.

**Source it:** `source "$(dirname "$0")/../lib/strip-quoted.sh"`  
**Use it:** `printf '%s' "$content" | strip_quoted_pipe`

The lib file is a sourced helper — running it directly produces no output.
