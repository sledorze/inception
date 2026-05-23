---
paths:
  - 'formal/**'
---

# Formal specs

You are inside `formal/`. Per `docs/SPEC.md` L0.2 + L2.6 + §11:

Every load-bearing protocol has a formal spec here, model-checked in CI.

## Tool choice — Lean 4 for new specs, TLA+ for incumbents (§13)

New load-bearing specs use **Lean 4** under `formal/lean/`. TLA+ + `tlc` is retained for `formal/promoter.tla` (incumbent) and migrates when next touched. Rationale: Lean theorems hold parametrically (over any model size, not just a finite instantiation) and pair naturally with the executable projection in `packages/host/src/domain/<spec>.ts`. Model-checking alone is paper safety (AL.5) — the spec is only load-bearing once coupled to the runtime via trace-conformance.

## Scheduled specs

- `formal/promoter.tla` (TODO 1.16) — promoter handshake; TLA+ / `tlc`.
- `formal/lean/WorkflowScheduler.lean` (TODO 17.4) — workflow-scheduler transition relation; proves `stepState_monotone` (bounded cost) + `runTerminal_stable`. `dependency_respected` + `progress_well_founded` deferred (PAIN `workflow-scheduler-progress-and-dependency-theorems-deferred`).

## Not-yet-scheduled (but mentioned in §11)

- `formal/lean/SandboxBoundary.lean` — WASM/WASI capability attenuation (Miller-cluster).
- `formal/lean/DpComposition.lean` — (ε, δ)-DP sequential + advanced composition (Dwork-cluster).

## CI

`.github/workflows/formal-check.yml` runs:

- **TLA+** job — each `.tla` (matched with `.cfg`) model-checked by `tlc`.
- **Lean** job — `lake build` in `formal/lean/`. `sorry` is not allowed; CI fails if any theorem is unproven.

Spec changes without a passing build fail CI (L0.2 enforcement). When adding a new spec, register it in `formal-check.yml`.

## When to add a new spec

When you find yourself writing in `docs/SPEC.md` "the protocol is: X happens, then Y, …" and that protocol has more than two states or more than two actors — write it here too. Lamport's discipline: _if you can't write it down precisely, you don't understand it_.

## Authoring tips — Lean

- State the transition relation as an `inductive Trans : State → State → Prop`.
- Express safety invariants as `def Inv : State → Prop` and prove `theorem inv_preserved : Trans s s' → Inv s → Inv s'` by `cases` on `Trans`.
- For reachability invariants, lift via `ReachableFrom initialState` (reflexive-transitive closure) and induction on the closure.
- For liveness / termination, define a well-founded measure on `State` and prove strict decrease per non-fairness-excluded constructor.
- One `.lean` file per protocol; namespace under `Inception.<Protocol>`.

## Authoring tips — TLA+ (incumbent)

- Start with state variables + initial state + Next-state relation.
- Express safety as `[]Inv`; liveness as `<>P` or `<>[]P`.
- Use `INSTANCE` to compose sub-protocols.

## Coupling to the runtime (mandatory for new specs)

A formal spec that is not exercised against real adapter output is paper safety (AL.5). Every new spec must ship with:

1. A TS projection of the spec's transition relation in `packages/host/src/domain/<spec>Spec.ts`.
2. An integration test in `packages/host/tests/integration/<spec>Conformance.integration.test.ts` that drives the production adapter, harvests its events, and asserts the trace satisfies the projected spec — plus a synthetic bad-trace case that fires the guard.

## Code economy (§2.13)

Formal specs are _also_ code. Shared Lean tactics / TLA+ operators (logging, set operations, sequence helpers) belong in `formal/lean/Lib/` or `formal/lib/` once 3+ specs use them.
