---
paths:
  - 'formal/**'
---

# Formal specs

You are inside `formal/`. Per `docs/SPEC.md` L0.2 + L2.6 + §11:

Every load-bearing protocol has a formal spec here, model-checked or theorem-proven in CI.

## Tool choice — Lean 4 for new specs, TLA+ for incumbents (§13)

New load-bearing specs use **Lean 4** under `formal/lean/`. TLA+ + `tlc` is retained for `formal/promoter.tla` (incumbent) and migrates when next touched. Lean gives parametric theorems; the runtime coupling mechanism is unchanged.

## Scheduled specs

- `formal/promoter.tla` (TODO 1.16) — promoter handshake. Georges proposes → Supervisor evaluates `DelegatedPromotionPolicy` → `Promoted` emitted OR routed to Claude. Properties: **safety** (no two contradictory promotions for the same scope) + **liveness** (every proposal eventually resolves). Lamport-cluster ask. TLA+ / `tlc`.
- `formal/lean/WorkflowScheduler.lean` (TODO 17.4) — workflow-scheduler transition relation; proves `stepState_monotone` (bounded cost) + `runTerminal_stable`. `dependency_respected` + `progress_well_founded` deferred (PAIN `workflow-scheduler-progress-and-dependency-theorems-deferred`). Lean 4.

## Not-yet-scheduled (but mentioned in §11)

- `formal/lean/SandboxBoundary.lean` — what crosses the WASM/WASI boundary; capability attenuation (Miller-cluster ask).
- `formal/lean/DpComposition.lean` — (ε, δ)-DP composition: sequential and adaptive (advanced) bounds (Dwork-cluster ask).

## CI

- **TLA+**: every `.tla` file has a matching `.cfg` and is model-checked with `tlc` (or `apalache` for symbolic). Spec changes without a passing model-check fail CI (L0.2 enforcement).
- **Lean**: `formal/lean/lakefile.toml` declares the library; CI runs `lake build`. `warningAsError` is enabled so `sorry` causes a non-zero exit — unproven theorems fail CI.

Add new specs to `.github/workflows/formal-check.yml` when you create them.

## Human-readable primer

`docs/formal-methods-primer.md` — explains the three-layer chain (Lean proof →
TS projection → conformance test) in plain language for engineers unfamiliar with
formal methods. Read it before writing a new spec; share it when explaining to
stakeholders why a protocol has a `formal/` file.

## When to add a new spec

When you find yourself writing in `docs/SPEC.md` "the protocol is: X happens, then Y, …" and that protocol has more than two states or more than two actors — write it here too. Lamport's discipline: _if you can't write it down precisely, you don't understand it_. The TLA+ / Lean effort catches race / deadlock / liveness bugs that prod will surface in months.

## Authoring tips — TLA+

- Start with state variables + initial state + Next-state relation.
- Express safety as `[]Inv`; liveness as `<>P` or `<>[]P`.
- Use `INSTANCE` to compose sub-protocols.
- Keep one TLA+ module per protocol; one `.cfg` per intended model-check configuration.
- When the spec is too big for `tlc`, factor out a refinement layer or move to `apalache` for symbolic.

## Authoring tips — Lean 4

- State the transition relation as `inductive Trans : State → State → Prop`.
- Safety invariants: `def Inv : State → Prop`; prove `theorem inv_preserved : Trans s s' → Inv s → Inv s'` by `cases` on `Trans`.
- Reachability invariants: lift via `ReachableFrom initialState` (reflexive-transitive closure) and induct on the closure.
- Liveness / termination: well-founded measure on `State` strictly decreasing per non-fairness-excluded constructor.
- One `.lean` file per protocol; namespace under `Inception.<Protocol>`.
- `sorry` is forbidden (CI enforces).

## Coupling to the runtime (mandatory for new specs)

A formal spec that is not exercised against real adapter output is paper safety (AL.5) — regardless of whether it was model-checked by `tlc` or theorem-proven in Lean. Every new spec must ship with:

1. A TS projection of the spec's transition relation in `packages/host/src/domain/<spec>Spec.ts`.
2. An integration test in `packages/host/tests/integration/<spec>Conformance.integration.test.ts` that drives the production adapter, harvests its events, asserts the trace satisfies the projected spec — plus a synthetic bad-trace case that fires the guard.

## Code economy (§2.13)

Formal specs are _also_ code. The same library/DSL discipline applies: shared TLA+ operators or Lean tactics belong in `formal/lib/` or `formal/lean/Lib/` once 3+ specs use them.
