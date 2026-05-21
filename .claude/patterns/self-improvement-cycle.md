# Pattern: S4 Self-improvement cycle

**Enforced by:** `domain/workingMethodPolicy.ts` (pure domain gate) + L2.8 cooldown check in `GeorgesToolkit.ts`  
**Laws:** L2.8 (Cooldown) · L3.4 (Bounded Idle Productivity) · AL.3 (no prompt-only enforcement)  
**Story:** S4 — "Georges notices a recurring friction and proposes a change to his own operating context."

---

## What this cycle is

During idle windows Georges may read recent traces and propose edits to working-method documents
(`agent.md`). Claude reviews the proposals in the back-office and approves or rejects them.
Approval writes the new content to the workspace; rejection triggers a 24-hour cooldown on
re-proposing the same `docPath`.

This cycle is **separate from the Capability Proposal cycle** (S2):

| Dimension       | Working-method edit (S4)                  | Capability proposal (S2)              |
| --------------- | ----------------------------------------- | ------------------------------------- |
| Artefact        | Document (`agent.md`)                     | Code (manifest + tests)               |
| Event kind      | `WorkingMethodEditProposed`               | `ProposalSubmitted`                   |
| Approval effect | `AgentMdAmended` + workspace write        | `Promoted` + tool registered          |
| Cooldown        | 24 h per `docPath` after rejection (L2.8) | Not separately enforced at this layer |
| Allowed paths   | `Schema.Literal('agent.md')` (whitelist)  | Any capability manifest               |

**Why separate?** Evans: document edits and code proposals are different domain concepts. Conflating
them would make the policy gate ambiguous and the event log unreadable.

---

## Cycle flow

```
POST /api/admin/idle
  → triggerIdleCycle (emits IdleTick, L3.4)
  → submitGoal(idleGoal, sessionId)
      → Georges receives idle brief
      → Georges calls read-traces (limit=20) — payload-stripped per L1.3
      → Georges calls propose-working-method-edit(docPath, content, rationale)
          → policy gate (domain, pure, AL.3)
          → cooldown check (EventStore query, L2.8)
          → emit WorkingMethodEditProposed
          → emit corroborator event (Host)

Claude opens back-office → WorkingMethodEdits tab
  → GET /api/document-edits  (listPendingDocumentEdits)
  → POST /api/document-edits/:id/approve  (approveDocumentEdit)
      → workspace.write(docPath, newContent)
      → emit AgentMdAmended { proposalId, prevHash, newHash }
  OR
  → POST /api/document-edits/:id/reject   (rejectDocumentEdit)
      → emit WorkingMethodEditRejected { proposalId, reason }
      → L2.8 cooldown: next propose-working-method-edit on same docPath
        within WORKING_METHOD_COOLDOWN_MS (24 h) → rejected with CooldownActive
```

---

## Key design decisions

### 1. Policy gate is pure domain, not Effect

`checkWorkingMethodEditPolicy` in `domain/workingMethodPolicy.ts` is a plain function
(`(old: string, new: string) => string | null`). No Effects, no async.

**Why:** AL.3 (no prompt-only enforcement). Making the check pure and synchronous means:

- It cannot be bypassed by promise rejection or Effect failure
- It can be unit-tested without any runtime
- False positives are fine (Claude can approve anyway); false negatives must be zero

### 2. Allowed-path whitelist is type-level

`WorkingMethodAllowedPath = Schema.Literal('agent.md')` — any other `docPath` is rejected at
Schema decode time, before the policy check runs. To add a new document class, extend the union:
`Schema.Literal('agent.md', 'tools.yaml')`. Do not add free-text path validation.

### 3. Cooldown is event-query based, not timer-based

The 24-hour cooldown (L2.8) is enforced by querying `WorkingMethodEditRejected` events for
the same `docPath` within `WORKING_METHOD_COOLDOWN_MS`. There is no in-memory state; the
cooldown survives server restarts and works correctly across tenants.

`WORKING_METHOD_COOLDOWN_MS` is exported from `domain/workingMethodPolicy.ts` so tests can
reference it without importing application code (layering invariant).

### 4. Corroborator emission

`read-traces` and `propose-working-method-edit` both call `emitCorroborator` in `GeorgesToolkit.ts`
after execution. This keeps L1.8 satisfied: every Georges claim has a matching Host event on the
same `correlationId`.

### 5. `listPendingDocumentEdits` uses event-sourced projection

`reviewDocumentEdits.ts::listPendingDocumentEdits` queries all events, collects `proposalId` values
from `WorkingMethodEditRejected` + `AgentMdAmended` events into a `Set<string>`, then filters for
`WorkingMethodEditProposed` events whose `contentHash` is not in the decided set.
No separate pending-edits table. Add new decision event kinds to the `decided` collector when
extending the review lifecycle.

---

## Adding a new allowed document type

1. Extend `WorkingMethodAllowedPath` in `domain/workingMethodPolicy.ts`:
   ```ts
   export const WorkingMethodAllowedPath = Schema.Literal('agent.md', 'tools.yaml')
   ```
2. Review `SAFETY_KEYWORDS` — do the current keywords make sense for the new document class?
3. Update `agent.md` system prompt to brief Georges on the new path.
4. Add a `L2.8.spec.ts` test case for the new path (cooldown must cover it).

---

## Test coverage

| File                                                        | What it covers                                  |
| ----------------------------------------------------------- | ----------------------------------------------- |
| `tests/unit/workingMethodPolicy.unit.test.ts`               | Pure policy gate + SAFETY_KEYWORDS (11 tests)   |
| `tests/laws/L2.8.spec.ts`                                   | Structural cooldown (4 tests, not aspirational) |
| `tests/laws/L3.4.spec.ts`                                   | IdleTick emission (structural)                  |
| `tests/integration/reviewDocumentEdits.integration.test.ts` | list / approve / reject routes (7 tests)        |
