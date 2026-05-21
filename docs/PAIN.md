# PAIN Log — Code-Production Friction

Running record of friction points encountered during development.
Each item has a **severity** (blocks work / slows / annoys), a **symptom**, and a **candidate fix**.
Address these in dedicated review sessions, not inline during feature work.

**Convention:** when an item is fixed, cut it from this file and paste it into `docs/PAIN-archive.md`
in the same commit as the fix. This file holds OPEN items only, severity-sorted.

---

## P84 — L1 workflow AUTO steps use shell-command syntax but `OsProcessSandboxExecutor` executes Node.js

**Severity:** slows (AUTO steps always fail in any environment that uses `OsProcessSandboxExecutor`; the production adapter is effectively broken for the L1 workflow)

**Symptom:** `l1FrictionFixWorkflow.ts` defines two AUTO steps with shell-command values:

- `command: 'pnpm run check-pain-archive-format'`
- `command: 'scripts/loop-health.sh --l1-open-count'`

`OsProcessSandboxExecutor` writes the command string to a temp `.js` file and runs it via `node`. Shell commands are not valid JavaScript — Node.js throws a SyntaxError, exits with code 1, and `runAutoStep` fails with `RunStepError({ detail: 'exit 1', ... })`. Both AUTO steps are dead-on-arrival in production.

`InMemorySandboxExecutor` (used in all current tests) ignores the command and returns `exitCode: 0`, masking the mismatch. The E2E test (`e2e/workflow-trigger.spec.ts`) deliberately does not assert on workflow completion for this reason.

**Candidate fix:** Two viable options:

(a) **Wrap in child_process**: Change the L1 AUTO step `command` values to inline Node.js that spawns a child process, e.g.:

```js
import { execSync } from 'node:child_process'
const r = execSync('pnpm run check-pain-archive-format', { cwd: '/workspaces/inception', encoding: 'utf8' })
process.exit(0)
```

(b) **Shell passthrough in OsProcessSandboxExecutor**: Detect non-`.js` / non-`.mjs` commands and spawn them via `bash -c "..."` instead of `node <scriptPath>`. Simpler for workflow authors, but weakens the Node.js sandbox boundary.

Option (a) preserves the JS-sandbox contract. Option (b) is more ergonomic for workflow authors.

**Acceptance test:** `packages/host/tests/integration/workflowsAdminRoute.integration.test.ts` (already exists) — once the fix lands the test should pass with `OsProcessSandboxExecutor` instead of `InMemorySandboxExecutor`.

---

## P85 — `Sessions.test.tsx` and `WorkBoard.test.tsx` mock atoms via `vi.mock` — should use `RegistryProvider`

**Severity:** annoys (`vi.mock` at module level is fragile, bypasses Effect atom machinery, and can silently pass when the real atom shape diverges from the mock)

**Symptom:** `packages/backoffice/src/components/app/Sessions.test.tsx` and `WorkBoard.test.tsx` use:

```ts
vi.mock('@effect/atom-react', async importOriginal => { ... })
vi.mock('../../atoms.ts', () => ({ ... }))
```

This intercepts the entire atom library and replaces atoms with plain React state, losing all `AsyncResult` typing guarantees. `Workflows.test.tsx` (added in 17.exec.10) shows the correct pattern: `RegistryProvider` with `initialValues` seeds atoms to specific `AsyncResult` states without mocking the library. The tests still run against real Effect atom machinery.

**Candidate fix:** Migrate `Sessions.test.tsx` and `WorkBoard.test.tsx` to the `RegistryProvider` + `initialValues` pattern from `Workflows.test.tsx`. Replace the module-level `vi.mock` blocks with `renderWithValues([[someAtom, AsyncResult.success(data)]])`. Child-component mocks (`./Patterns.tsx`, `./SessionDetail.tsx`) are acceptable as-is — they mock rendering boundaries, not data infrastructure.

**Acceptance test:** After migration, remove `vi.mock('@effect/atom-react', ...)` and `vi.mock('../../atoms.ts', ...)` from both files; all existing tests continue to pass with only `RegistryProvider`-based seeding.

---

## P83 — Backoffice and app components are largely untested

**Severity:** annoys (regressions in UI components land silently; only 3/22 backoffice and 3/12 app components have unit tests)

**Symptom:** `packages/backoffice/src/components/app/` has 22 components; only `Login.test.tsx`, `Sessions.test.tsx`, `WorkBoard.test.tsx` exist. `packages/app/src/components/app/` has 12 components; only `Conversation.test.tsx`, `SessionList.test.tsx`, `TenantSwitcher.test.tsx` exist. The design-system package tests every primitive (`button`, `card`, `collapsible`, `input`, `textarea`, `virtual-list`) but the consuming component layer has no consistent coverage policy. Recent changes to `TurnItem.tsx`, `ComposeBar.tsx`, `ConversationHeader.tsx` shipped without tests.

**Candidate fix:**

- Establish a coverage policy: every component added to `app/` or `backoffice/` needs at minimum one render test covering the primary use-case (non-empty data renders expected elements, empty state renders nothing/placeholder). This mirrors the design-system pattern.
- Add tests for the highest-risk components first: `AgentMd.tsx` (system-prompt editor), `WorkingMethodEdits.tsx` (self-improvement review UI), `Proposals.tsx` (capability proposal list).
- Consider adding a `no-untested-component` enforce-conventions assertion (file-count check like the existing protocol-test pairing check).

**Acceptance test:** A vitest test for each of the three highest-risk components above asserting their primary use-case renders correctly.

---

## P81 — `check-file-structure.ts` has inline logic and no test

**Severity:** annoys (script logic is untestable in isolation; a regression in the component-per-file rule can land silently)

**Symptom:** `packages/host/src/checks/check-file-structure.ts` embeds all validation logic inline — unlike `check-pain-archive-format.ts` (→ `PainArchiveChecker.ts` + `checkPainArchiveFormat.unit.test.ts`) and `check-test-conventions.ts` (→ `TestConventionChecker.ts` + `TestConventionChecker.unit.test.ts`), which both follow the pure-checker-module pattern. No unit or integration test exists for the file-structure rules (single-component-per-file enforcement, `components/ui/` prohibition). The `host-package.md` operating constraint requires every `bin/`-style entry-point to have a corresponding integration test.

**Candidate fix:**

1. Extract the validation logic from `check-file-structure.ts` into a pure `FileStructureChecker.ts` module (same pattern as `PainArchiveChecker.ts`).
2. Write `packages/host/tests/unit/FileStructureChecker.unit.test.ts` covering: single-component file passes; multi-component file flagged; `components/ui/` import flagged.
3. Rewrite `check-file-structure.ts` to be the thin Effect CLI runner (matching `check-test-conventions.ts`).

**Acceptance test:** `FileStructureChecker.unit.test.ts` asserting the three cases above pass.

---

## P77 — No back-office "Data" section: handles, content store, and memory are invisible

**Severity:** annoys (users must ask Georges to inspect available data; operators can't verify what's registered)

**Symptom:** Four stores exist in the Host; only the EventStore is partially browsable. The other
three are invisible to admin users in the back-office:

| Store                     | Port                 | Existing UI                      | Gap                                                             |
| ------------------------- | -------------------- | -------------------------------- | --------------------------------------------------------------- |
| **Handles**               | `DataHandleRegistry` | None                             | Can't list registered handles or inspect schema/redacted-sample |
| **Workspace**             | `WorkspaceMount`     | `ReadWorkspace` in Dev tools     | Hard to discover; no directory listing                          |
| **Memory / ContentStore** | `ContentStore`       | None                             | CAS refs (capabilities, method blobs, snapshots) are invisible  |
| **EventStore**            | `EventStore`         | `/observability` sessions+events | No kind/actor filter; no raw event JSON view                    |

Observed live: after Georges ran fibonacci on `synthetic-001`, the operator had no way to verify
what schema/columns the handle exposes, what named refs exist in the ContentStore, or which workspace
files are currently present — without asking Georges or reading source code.

**Note (L1.3):** Handle and ContentStore routes must NOT expose raw data bytes. `HandleShape`
(`schema` + `redactedSample`) and ContentStore ref names + hashes are safe to show; actual blob
content must stay behind `runScript` (code-over-data wall).

**Candidate fix — new "Data" back-office section (three subsections):**

A. **Handles** (`DataHandleRegistry`)

- Add `list: () => Effect.Effect<readonly string[]>` to `DataHandleRegistry` port + adapters.
- `GET /api/admin/handles` → `[{ id, schema, redactedSample, isAlive }]`.
- `Handles.tsx`: table of handle IDs; click to expand schema + redacted sample as JSON.
- Protocol test update: parametrised `list()` assertion over InMemory + FileBackedRegistry.

B. **Content store refs** (`ContentStore`)

- `GET /api/admin/content-refs` → `refList('')` output mapped to `[{ ref, hash }]`.
- `ContentRefs.tsx`: sortable table; no byte content (L1.3 — hashes only).

C. **Workspace tree** (`WorkspaceMount`)

- Add `list: () => Effect.Effect<readonly string[]>` to `WorkspaceMount` port + adapters.
- `GET /api/admin/workspace` → file list.
- `WorkspaceTree.tsx` in the Data section (or promote existing `ReadWorkspace` into it).

All three routes admin-guarded. No new data exposed — all payloads already derivable from existing
port APIs without touching raw data bytes.

---

## P78 — `loop-health.sh` reports health via gameable proxies and is not wired into any gate

**Severity:** slows (every loop signal is advisory; Pseudo-AUTO failures give false confidence)

**Symptom:** Three measurement failures in `scripts/loop-health.sh`, all confirmed by `docs/META-LOOPS-AUDIT.md` Part 2:

| Loop | Current metric                                                                          | Gameable?                                      | Root cause                                             |
| ---- | --------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------ |
| L2   | `git log --grep="hunt"` substring match                                                 | Yes — any commit with "hunt" in message passes | Wrong granularity: "hunt ran" ≠ "hunt produced output" |
| L3   | `count(*.spec.ts) / count(SPEC-nav rows)` = 40/40 = "100%"                              | Yes — `touch` any `.spec.ts` file              | File presence ≠ assertion content                      |
| All  | `warn` exits 0; script not in `.github/workflows/`, `lefthook.yml`, or `.claude/hooks/` | —                                              | Universal C6 budget failure                            |

**Candidate fix:**

- L2: Structured hunt-log record (JSON frontmatter in hunt commits) + output-channel quality ratio (hooks+patterns vs PAIN-only). `pending` flag in script acknowledges this.
- L3: Replace file-count with Stryker mutation score on `packages/host/tests/laws/` (nightly run already exists; needs to feed `loop-health.sh`).
- C6: Wire `loop-health.sh` into `lefthook.yml` pre-push with per-step policy — AUTO steps fail; HYBRID/JUDGEMENT steps warn only.
- Long-term: Workflow primitive (Phase 17 in `docs/TODO.md`) supersedes `loop-health.sh` entirely; the primitive has built-in fitness measurement and governance.

**Acceptance test:** A vitest test (or inline bash) that: (a) stubs a fake hunt commit with "hunt" in message but no hook/pattern/PAIN output → asserts `loop-health.sh` L2 block emits a signal; (b) stubs a `tests/laws/` directory with 40 empty files → asserts L3 block emits a signal. Requires the structured hunt-log + mutation-score prerequisites.

---

<!-- Hunt log 2026-05-17
Triggers that fired: explicit /hunt invocation + 5 open PAIN items (≥3 threshold)
Hunt start time: 13:58

Candidates:
  1. Target: bridge-zone.md — "Current bridge zones" table lists 3 files and says "when TODO 10.1
     lands", but TODO 10.1 IS done and 4 files are annotated (CliUserGateway.ts missing from table)
     | Heuristic: #6 stale doc | Output channel: .claude/patterns/bridge-zone.md (table fixed)
  2. Target: enforce-conventions.unit.test.ts line 143 — comment says "RED: both assertions fail on
     current code. Remove .fails when green cycle lands." but P41 is already GREEN (it.fails removed)
     | Heuristic: #6 stale doc | Output channel: enforce-conventions.unit.test.ts (comment updated)
  3. Target: bridge-zone.md not in CLAUDE.md "When in doubt" — relevant whenever an agent encounters
     a Promise/async in src/ and needs to know if it's a legitimate bridge; not discoverable without
     browsing patterns/ manually; P46/P47 both hinge on this annotation mechanism
     | Heuristic: #5 pattern absence + #8 context-priming | Output channel: CLAUDE.md (new entry)

Stopped because: 3 candidates surfaced and landed.
All three resolved in one commit. No new PAIN items (these were direct inline fixes).
-->

<!-- Hunt log 2026-05-15 (third pass)
Triggers that fired: explicit /hunt invocation
Hunt start time: 23:45

Candidates:
  1. Target: tsgo-effect-check.sh grep-whole-file policy → every edit to main.ts / SqliteEventStore.ts
     raises false-positive suppression block (pre-existing legitimate directives)
     | Heuristic: #7 asymmetric feedback + #1 detection-stage drift (check became noise, ignored)
     | Output channel: .claude/hooks/tsgo-effect-check.sh (switched to git diff added-lines only)
     | Bonus: SqliteEventStore.ts schemaSyncInEffect:off suppressions replaced with better-sqlite3
       generic typing — suppressions eliminated rather than whitelisted
  2. Target: No .claude/patterns/schema-decode.md — three-way decode API decision (decodeUnknownEffect /
     decodeUnknownResult / decodeUnknownSync) re-derived each session; this session cost 3 typecheck
     cycles to discover the correct API
     | Heuristic: #5 pattern absence
     | Output channel: .claude/patterns/schema-decode.md (new pattern file)
  3. Target: Law test coverage at 28% (13/39 laws) — pnpm loop:health L3 ⚠ signal; L0.x laws
     (including L0.1 "every law has a test") have zero coverage
     | Heuristic: #9 meta-loop health
     | Output channel: docs/PAIN.md (new item P28; fix > 30 min)

Stopped because: 3 candidates surfaced and landed.
All three resolved: hook fixed inline, pattern created, PAIN item filed as P28.
-->

<!-- Hunt log 2026-05-15 (second pass)
Triggers that fired: explicit /hunt invocation
Hunt start time: 17:20

Candidates:
  1. Target: loop-health.sh — grep -c double-output arithmetic errors + [in-progress] blind spot
     | Heuristic: #9 meta-loop + #6 stale | Output channel: scripts/loop-health.sh (fixed inline)
  2. Target: CLAUDE.md rituals reference [todo] only — misses in-progress item 4.3
     | Heuristic: #6 stale doc + #8 priming | Output channel: CLAUDE.md (2 lines updated)
  3. Target: check-test-conventions.ts runs only in CI — test naming violation invisible until PR
     | Heuristic: #1 detection-stage drift | Output channel: lefthook.yml (conventions step at pre-push)

Stopped because: 3 candidates surfaced and mechanized.
All resolved in commit 24a1c979. No open PAIN items added.
-->

<!-- Hunt log 2026-05-15
Triggers that fired: explicit /hunt invocation
Hunt start time: 17:10

Candidates:
  1. Target: oxlint-check.sh PostToolUse uses root config for frontend files → design-system plugin silently skipped at edit time
     | Heuristic: #1 detection-stage drift | Output channel: .claude/hooks/oxlint-check.sh (fixed inline)
  2. Target: session-context.sh grep [todo] misses [in-progress] items → TODO 4.3 invisible to session hook
     | Heuristic: #6/#8 stale doc + priming | Output channel: .claude/hooks/session-context.sh (fixed inline)
  3. Target: design-system rule extension cycle applied 3× with no pattern reference
     | Heuristic: #5 pattern absence | Output channel: .claude/patterns/frontend-design-system.md (new file)

Stopped because: 3 candidates surfaced and mechanized.
All three findings resolved in commit 5030e00c — no open PAIN items added.
-->

<!-- Hunt log 2026-05-17 (second pass)
Triggers that fired: explicit /hunt invocation
Hunt start time: 16:05

Candidates:
  1. Target: session-context.sh — when PAIN.md and TODO.md are both empty the hook emits only
     date/branch/status with no orientation; loop-health L6 warning confirms the gap
     | Heuristic: #8 context-priming | Output channel: .claude/hooks/session-context.sh (fallback line added)
  2. Target: @effect-diagnostics strictEffectProvide:off — caused a two-commit round-trip this
     session (removed in 9fd1ca98, restored in c3233cdf); pattern undocumented; tsgo suppression
     distinct from promise-bridge annotation but absent from bridge-zone.md
     | Heuristic: #5 pattern absence | Output channel: .claude/patterns/bridge-zone.md (new section added)
  3. Target: P44 rate-limit HTTP wiring — unit tests prove rate-limiter logic but the wiring in
     main.ts (IP from HttpServerRequest.remoteAddress, 429 + Retry-After header) has no test coverage;
     review flagged; IP fallback to 'unknown' under a proxy would gate all traffic
     | Heuristic: #1 detection-stage drift | Output channel: docs/PAIN.md (new item P49)

Stopped because: 3 candidates surfaced and landed.
-->

<!-- Hunt log 2026-05-21 (third pass)
Triggers that fired: explicit /hunt invocation + context >70% + 4 open PAIN items
Hunt start time: ~09:50

Candidates:
  1. Target: lefthook.yml commit-msg hook — rejects "Merge branch '...' into ..." messages;
     `git merge origin/main --no-edit` in pre-push leaves MERGE_HEAD because merge commit fails
     conventional check; had to manually write `chore: merge origin/main` this session
     | Heuristic: #2 repeated manual touch-up | Output channel: lefthook.yml (merge commit exemption added)
  2. Target: P82 open but ghost-ts-check (committed in prior hunt) IS the fix; PAIN item
     lingering as open despite acceptance test met (exit 1 in lefthook.yml ghost-ts-check)
     | Heuristic: #6 stale doc | Output channel: docs/PAIN-archive.md (P82 archived)
  3. Target: 22/22 backoffice components and 9/12 app components have no test; design-system
     tests every primitive but consuming component layer has no coverage policy
     | Heuristic: #5 pattern absence | Output channel: docs/PAIN.md (new item P83)

Stopped because: 3 candidates surfaced and landed.
-->

<!-- Hunt log 2026-05-21 (second pass)
Triggers that fired: explicit /hunt invocation + 4 open PAIN items (≥3 threshold)
Hunt start time: 09:30

Candidates:
  1. Target: .claude/rules/frontend.md — no mention of how to make api/ types accessible to
     components; dep-cruiser caught TurnItem→api/chat.ts this session but the atoms.ts re-export
     fix had to be derived; without docs the next agent repeats the violation
     | Heuristic: #5 pattern absence | Output channel: .claude/rules/frontend.md (new section added)
  2. Target: P82 filed but no hook exists — untracked .ts/.tsx files are visible to local typecheck
     but invisible to CI; same-session friction ×2 (P80 committed separately, CI failure from ghost
     MarkdownContent.tsx import); mechanizable as a pre-push git-status check
     | Heuristic: #1 detection-stage drift | Output channel: lefthook.yml (ghost-ts-check step added)
  3. Target: project_phase_status.md memory — says "P77/P78/P79 open" but P79 fixed + P81/P82 added;
     stale state causes wrong orientation in future sessions
     | Heuristic: #6 stale doc | Output channel: memory/project_phase_status.md (updated)

Stopped because: 3 candidates surfaced and landed.
-->

<!-- Hunt log 2026-05-21
Triggers that fired: explicit /hunt invocation
Hunt start time: 08:35

Candidates:
  1. Target: TriggerBus.ts has no tests/protocol/TriggerBus.spec.ts — CLAUDE.md tripwire
     "Port lacks parametrised protocol test → L2.14 + §2.13 violation" not caught by any gate
     | Heuristic: #5 pattern absence + #1 detection-stage drift | Output channel: wrote TriggerBus.spec.ts (5 tests GREEN)
  2. Target: enforce-conventions.unit.test.ts has no check for every-port-has-protocol-test pairing
     — new ports (TriggerBus, future) can land without a spec and nothing fires
     | Heuristic: #1 detection-stage drift | Output channel: added "every driven port has a protocol contract test" suite to enforce-conventions.unit.test.ts
  3. Target: packages/design-system/src/virtual-list.tsx is untracked (not committed) + has no test;
     5 backoffice components already import it; @tanstack/react-virtual dependency declared
     | Heuristic: #5 pattern absence (no virtual-list.test.tsx unlike all other design-system components) | Output channel: docs/PAIN.md (P80)

Stopped because: 3 candidates surfaced and landed.
-->
