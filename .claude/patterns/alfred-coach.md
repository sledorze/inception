# Pattern: Alfred Coach actor (S5)

**Laws:** L2.8 (Cooldown, per-actor) · AL.3 (no prompt-only enforcement) · L1.4 (Traceability)  
**Story:** S5 — "An independent Coach reads Georges' traces and proposes working-method edits from an outside perspective."

Related: `.claude/patterns/self-improvement-cycle.md` (S4 — the cycle Alfred's proposals land in)

---

## What Alfred is

Alfred is an in-substrate Coach actor with the **same blast radius as S4-self-coach** (read-traces +
propose-working-method-edit only) but with an **independent perspective** — a separate system
prompt (`alfred.md`), a separate session identity (`actor:'alfred'`), and a restricted PolicyGate
enforced structurally (AL.3). Proposals land in the same S4 review queue; approval/rejection/
cooldown machinery is shared verbatim.

| Dimension     | S4 (Georges self-coach)                            | S5 (Alfred Coach)                                  |
| ------------- | -------------------------------------------------- | -------------------------------------------------- |
| Trigger       | Idle cycle via `/api/admin/idle`                   | Admin button via `/api/admin/alfred/analyze`       |
| Identity      | `actor:'georges'`                                  | `actor:'alfred'`                                   |
| System prompt | `bootstrap/agent.md`                               | `bootstrap/alfred.md`                              |
| Tool surface  | All registered tools (PolicyGate = Georges policy) | `read-traces` + `propose-working-method-edit` only |
| Review queue  | Same `WorkingMethodEditProposed` events            | Same — actor field distinguishes origin            |
| Cooldown      | Per `(docPath, 'georges')`                         | Per `(docPath, 'alfred')` — independent            |

---

## Trigger flow (event-driven, no blocking LLM HTTP)

```
POST /api/admin/alfred/analyze  { hint?: string }
  → mint analysisId, sessionId='alfred-<analysisId>'
  → store.append(AlfredAnalysisRequested { analysisId, sessionId, hint })
  → Effect.forkDetach(alfredDaemon)          ← returns HTTP 202 immediately
  → return { analysisId, sessionId }

alfredDaemon (runs under alfredOverrideLayer):
  → store.append(AlfredAnalysisStarted)
  → read alfred.md
  → build AgentBrief { role:'coach', agentMd: alfred.md }
  → runAgentLoop(toolkit, brief)
      → Alfred calls read-traces → ...
      → Alfred calls propose-working-method-edit → WorkingMethodEditProposed (actor:'alfred')
  → count WorkingMethodEditProposed events in correlationId
  → store.append(AlfredAnalysisCompleted { proposalCount, durationMs })

on error:
  → Cause.findErrorOption → extract message only (no stack trace — P76 pattern)
  → store.append(AlfredAnalysisFailed { error, detail })
```

A late UI consumer (refresh, reconnect) re-derives the same status from `AlfredAnalysis*` events.
No in-flight HTTP state to lose.

---

## Key design decisions

### 1. Restricted PolicyGate is structural, not prompt-based (AL.3)

Alfred cannot call `run-code` or any other tool even if prompted. The enforcement is:

- `alfredLayer.ts` rebuilds `GeorgesToolkitLive` with `InMemoryPolicyGate.layer(['read-traces', 'propose-working-method-edit'])`.
- `checkPolicy` inside the toolkit handler captures the gate **at build time** (`const policyGate = yield* PolicyGate`), so the restricted gate is baked in for Alfred's instance.
- `alfredOverrideLayer` = restricted toolkit layer + `Layer.succeed(CurrentSessionActor, 'alfred')`.
- The daemon fiber picks up the toolkit INSIDE `Effect.provide(alfredOverrideLayer)`:

```ts
yield *
  Effect.forkDetach(
    Effect.gen(function* () {
      const alfredToolkit = yield* GeorgesToolkit // restricted instance
      yield* makeRunAlfredAnalysis(alfredToolkit)(input)
    }).pipe(Effect.provide(alfredOverrideLayer), Effect.orDie),
  )
```

Why rebuild the toolkit instead of forking a separate one? GeorgesToolkit already has all
the policy-gate wiring, corroborator emission (L1.8), and trace-reading logic. Restricting
via PolicyGate is a one-line override; writing a parallel toolkit would duplicate that
machinery and diverge over time.

### 2. Per-actor cooldown (L2.8)

`propose-working-method-edit` in `GeorgesToolkit.ts` reads `yield* CurrentSessionActor`
(`Context.Reference<AgentActor>`, defaults to `'georges'`). The cooldown query filters on
`(docPath, actor)`:

```ts
const sessionActor = yield * CurrentSessionActor
// ...
const recentRejection = storedEvents.findLast(
  e =>
    e.kind === 'WorkingMethodEditRejected' &&
    e.payload.docPath === docPath &&
    e.actor === sessionActor && // ← per-actor isolation
    e.occurredAt > cutoff,
)
```

Consequence: Georges rejected on `agent.md` does NOT cool Alfred, and vice versa.
Georges' 24h self-improvement cooldown and Alfred's independent coaching cycle are fully
decoupled. Tests in `tests/laws/L2.8.spec.ts` cover both partitions.

### 3. CurrentSessionActor propagates automatically

Because `alfredOverrideLayer` provides `CurrentSessionActor = 'alfred'`, every
`store.append` call inside the agent loop (including corroborator events from
`emitCorroborator`) inherits `actor:'alfred'`. No plumbing change needed in shared code.

### 4. Error scrubbing (P76 pattern)

`onError` in `makeRunAlfredAnalysis` uses `Cause.findErrorOption` to extract just the
error message, not `Cause.pretty`. This prevents raw stack traces leaking into
`AlfredAnalysisFailed.error`.

### 5. alfred.md is human-authored and read-only (v1)

Alfred has no S4-equivalent self-edit cycle on his own prompt. `alfred.md` lives in
`packages/host/src/bootstrap/alfred.md` and is loaded by `readAlfredMd` (parallel to
`readAgentMd`). This bounds the recursion. If Alfred-edits-alfred becomes a desired
story, it gets its own SPEC entry and a separate phase.

---

## Identity in the event log

`Actor` union: `'user' | 'georges' | 'host' | 'claude' | 'supervisor' | 'monitor' | 'witness' | 'alfred'`

All Alfred-initiated events carry `actor:'alfred'`. The `Observability → Sessions`
filter and loop-health L5 breakdown are both actor-aware, so the S4 (Georges self-coach)
health signal is never contaminated by Alfred's activity.

---

## Test coverage

| File                                                                            | What it covers                                        |
| ------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `tests/laws/L2.8.spec.ts`                                                       | Per-actor cooldown isolation (3 new test cases)       |
| `tests/integration/alfredAnalysis.integration.test.ts`                          | AlfredAnalysisStarted + AlfredAnalysisCompleted chain |
| `tests/unit/alfredPolicy.unit.test.ts` _(add when restricting beyond 2 actors)_ | Restricted gate denies all non-Alfred tools           |
