# PAIN Log — Code-Production Friction

Running record of friction points encountered during development.
Each item has a **severity** (blocks work / slows / annoys), a **symptom**, and a **candidate fix**.
Address these in dedicated review sessions, not inline during feature work.

**Convention:** when an item is fixed, cut it from this file and paste it into `docs/PAIN-archive.md`
in the same commit as the fix. This file holds OPEN items only, severity-sorted.

---

## P86 — No fractal-hex enforcement (sub-hex inside tools, routes, adapter siblings, test layers)

**Severity:** slows (hexagonal rules apply at the package level but recur at every scale below — currently invisible to dep-cruiser; subtle coupling lands without a gate)

**Symptom:** The repo's hex model in `packages/arch-dsl/src/model.ts` covers the _package_-level layers (domain / ports / application / adapters / runtime) but each of those layers contains its own mini-hexagon whose boundaries are unenforced:

| Mini-hex                                                                                                          | Today's silent failure                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ~~**Each route** under `src/routes/` ([[P84]] split)~~ — ENFORCED                                                 | ~~Sibling-route imports allowed~~ — `host-no-cross-routes` dep-cruiser rule (arch-dsl `entrypoint.routes` → backref pathNot); test `tests/arch-dsl.unit.test.ts` — "P86 sub-case a"                                                                                                                                                |
| **GeorgesToolkit tool handlers** (`adapters/driving/GeorgesToolkit.ts` ~550 lines hosts 30+ handlers in one file) | Once split per handler, nothing prevents one handler importing another's internals instead of going through the toolkit registry                                                                                                                                                                                                   |
| ~~**Driven adapter siblings**~~ — ENFORCED                                                                        | ~~`SqliteEventStore` could `import` from `FileBackedHandle` instead of going through a port~~ — `host-no-cross-driven-adapter-files` dep-cruiser rule (arch-dsl `siblingsIsolated` extended with flat-file variant); shared code must live under `adapters/driven/helpers/`; test `tests/arch-dsl.unit.test.ts` — "P86 sub-case b" |
| **Application services**                                                                                          | `submitGoal` calling `respondToGoal` directly bypasses the route-layer composition; should be banned except for explicit "saga"-tagged services                                                                                                                                                                                    |
| ~~**Test layer pyramid**~~ — ENFORCED                                                                             | ~~laws/protocol/integration/unit can cross-import~~ — `TestPyramidChecker` + `check-test-pyramid.ts` (lint + lefthook); test `packages/host/tests/unit/TestPyramidChecker.unit.test.ts`. Shared code allowed in `tests/helpers/` and `tests/fixtures/`.                                                                            |
| **Skip-the-application leak**                                                                                     | `routes/goals.ts` queries `EventStore` directly; routes should be "decode → call application → encode" only, not reach driven ports                                                                                                                                                                                                |

The arch-dsl already has the vocabulary (`pureLeaf`, `siblingsIsolated`, `dependsOn`); it just isn't applied at the sub-hex scale.

**Candidate fix:**

1. Extend `arch-dsl` with a `subHex(parent, members)` primitive that auto-generates: (a) no member imports a sibling, (b) all members may import from a declared `via` port set, (c) entry points to the sub-hex are explicit.
2. Apply `subHex` to: `routes/*`, `application/*` (with a `saga` exemption list), `adapters/driven/*`, `adapters/driving/*` (excluding the `http/` shared helpers), and tests by friction tier (laws > protocol > integration > unit, dependencies only flow up the gradient).
3. Add a "skip-the-application" rule: `routes/*` may not import `ports/driven/*` directly; an explicit allowlist for routes that legitimately need raw EventStore access (only `replay`, `events`, `flag` should remain after migration).
4. Split `GeorgesToolkit.ts` ([[P84]] outlier) into one file per tool; apply `subHex` to enforce the sibling isolation immediately.

**Acceptance test:** A unit test against the arch-dsl model with a fixture where (b) `application/georgesA.ts` imports `application/georgesB.ts` (neither tagged saga) → violation, (c) `routes/foo.ts` imports `ports/driven/EventStore.ts` without allowlist → violation. Sub-case (a) — routes sibling isolation — landed 2026-05-22 via `host-no-cross-routes` rule; sub-case (b) — driven adapter flat-file siblings — landed 2026-05-22 via `host-no-cross-driven-adapter-files` rule (shared code extracted to `adapters/driven/helpers/`); remaining mini-hexes (GeorgesToolkit handlers, application sagas, skip-the-application) are still open. Sub-case (test pyramid) — laws/protocol/integration/unit mutual isolation — landed 2026-05-22 via `TestPyramidChecker`.

---

## P84 — Five files exceed the modularity threshold and likely host multiple concerns

**Severity:** slows (each oversized file is a high-probability AI-context tax + a hidden splittable concern boundary; tightening import-rights is blocked until these split)

**Symptom:** Remaining outliers (lines):

- `packages/host/tests/unit/oxlint-rules.unit.test.ts` — 619
- `packages/host/src/adapters/driving/GeorgesToolkit.ts` — 550
- `packages/arch-dsl/src/hexagon.ts` — 455
- `packages/host/src/domain/events.ts` — 373 (borderline; ratchet target)

(`main.ts` 963 → 161 — split into `src/routes/*.ts` by concern; covered by [[P85]] gate, exemption removed.)

The next tier (300–350) is a watchlist: `EventStore.spec.ts`, `StdioMcpObservabilityAdapter.ts`, `L2.8.spec.ts`, `DataHandle.spec.ts`. Each of these is a candidate for splitting once [[P85]]'s rule lands.

**Candidate fix:** Continue per-outlier splits (vertical strategic refactor per `.claude/patterns/breakdown-strategy.md`); for each split, add a dependency-cruiser rule that narrows the new modules' allowed importers. Take one file per ratchet step so each split is reviewable in isolation.

**Acceptance test:** `pnpm lint` at the final threshold (400) reports zero `max-file-lines` violations across the repo (or each remaining one carries a justified `// oxlint-disable` reason).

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

<!-- Hunt log 2026-05-21 (fourth pass)
Triggers that fired: explicit /hunt invocation + end of Phase 17.exec slice + 6 PAIN items open (≥3 threshold)
Hunt start time: ~11:45

Candidates:
  1. Target: dep-boundary.md missing "adapter-shared-helper" pattern — this session runStep.ts was
     placed in application/ (wrong) and caught by deps-check at commit time; had to re-derive the
     siblingsIsolated regex semantics from arch-dsl source before finding the correct location
     | Heuristic: #5 pattern absence | Output channel: .claude/patterns/dep-boundary.md (new section added)
  2. Target: project_phase_status.md memory — showed Phase 17.2 / 4 PAIN items; actual state is
     Phase 17.exec complete / 5 PAIN items (P85 just closed)
     | Heuristic: #6 stale doc | Output channel: memory/project_phase_status.md (updated)
  3. Target: P85 (vi.mock→RegistryProvider) — same pattern applied this session in Workflows.test.tsx;
     applying it twice in one session without mechanizing it first; Sessions.test.tsx + WorkBoard.test.tsx
     migrated and P85 archived; PAIN backlog 6→5
     | Heuristic: #2 repeated manual touch-up | Output channel: Sessions.test.tsx + WorkBoard.test.tsx + PAIN-archive.md

Stopped because: 3 candidates surfaced and landed.
-->

<!-- Hunt log 2026-05-21 (fifth pass)
Triggers that fired: explicit /hunt invocation + 5 open PAIN items (≥3 threshold)
Hunt start time: ~session-start

Candidates:
  1. Target: 3 source files with stale "TODO X.XX" comments referencing done items —
     FileBackedHandle.ts:19 (TODO 1.19 done as DpFileBackedHandle.ts), GitContentStore.ts:2 (TODO 1.22 done),
     OsProcessSandboxExecutor.ts:5 (TODO 1.8 done) — reader infers work is pending when it shipped
     | Heuristic: #6 stale doc | Output channel: inline comment fixes in all 3 files
  2. Target: alfred-coach.md has no guidance for applying the composition override to Workflow JUDGEMENT
     steps (TODO 17.exec.4b) — agent must re-derive the pattern from alfredLayer.ts + bind.ts without
     a documented recipe; the LlmProvider + GeorgesToolkit wiring into workflowRunnerLayer is non-obvious
     | Heuristic: #5 pattern absence | Output channel: .claude/patterns/alfred-coach.md (new section 6 added)
  3. Target: validateWorkflow does not detect shell-syntax commands in AUTO steps — P84's root cause
     (shell commands in l1FrictionFixWorkflow.ts) is caught at execution time (SyntaxError in Node.js
     child process) when it could be caught at store-save time (InMemoryWorkflowStore.save);
     InMemorySandboxExecutor masks the gap in all current tests
     | Heuristic: #1 detection-stage drift | Output channel: docs/PAIN.md (new item P86)

Stopped because: 3 candidates surfaced and landed.
-->
