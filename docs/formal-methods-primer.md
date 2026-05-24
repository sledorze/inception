# Formal Verification — What It Is and Why We Use It

**Audience:** engineers who are not formal-methods specialists.  
**Scope:** the technique used in `formal/` to back critical protocol guarantees.

---

## The problem testing cannot solve

A test checks that the code behaves correctly on the inputs you thought to try.
The most dangerous bugs live on inputs you did not think to try — a specific
ordering of concurrent events, a workflow with an unusual dependency graph, a
state reached only after a long sequence of operations.

You can throw more tests at this — property-based testing, fuzzing, load tests —
and you will find more bugs. But you will never exhaust the space. There are
infinitely many possible execution sequences. Tests sample; they do not cover.

Formal verification takes a different approach: instead of sampling, it _reasons_
about all possible executions at once, using mathematical proof.

---

## The three-layer chain we use

```
  Layer 1 — Lean proof          Layer 2 — TS projection       Layer 3 — Conformance test
  ┌──────────────────────┐      ┌────────────────────────┐    ┌──────────────────────────┐
  │ Abstract model of    │  →   │ Same transition logic   │ →  │ Real adapter runs;       │
  │ the protocol in Lean │      │ in TypeScript           │    │ emitted events fed into  │
  │ (state machine +     │      │ (checkTrace function)   │    │ checkTrace; zero         │
  │  theorems proved)    │      │                         │    │ violations expected      │
  └──────────────────────┘      └────────────────────────┘    └──────────────────────────┘
         Covers all                  Same rules, TS              Closes the gap between
         reachable states            vocabulary                  model and real code
```

Each layer on its own is insufficient:

- **Layer 1 alone** — "paper safety." The proof might be about a model that does not
  match what the code actually does.
- **Layer 3 alone** — sampling. You checked a few paths; a bug on the untested path
  survives.
- **All three together** — the invariants hold over every reachable model state, and
  the real adapter's observed traces are consistent with the model.

---

## Layer 1 — The Lean proof in plain language

[Lean 4](https://lean-lang.org/) is a programming language where you write both
**code** and **mathematical proofs** in the same file. The compiler checks the proofs
with the same rigour it uses to type-check code. A proof that compiles is correct —
there is no "trusting the reviewer" step.

We write the protocol as a **state machine**: a set of possible states and a set of
allowed transitions between them. Then we state **invariants** — properties that must
hold in every reachable state — and **prove** them by induction over the transition
relation.

**Induction** here means: we show (a) the property holds in the initial state, and
(b) if the property holds before a transition, it holds after every possible
transition. If both hold, the property holds in every state the machine can ever reach,
no matter how many steps, no matter which path was taken.

This is not sampling. It is a statement about **all paths**.

### Concrete example — the workflow scheduler

The workflow scheduler (`formal/lean/WorkflowScheduler.lean`) proves two properties:

**`dependency_respected`** — if a step is no longer pending (i.e. it has been started,
completed, or failed), then every step it depends on is already completed. In plain
terms: the scheduler never starts a step before its prerequisites are done. This is
proved for every reachable state, not just the ones a test happened to visit.

**`progress_well_founded`** — every scheduler-driven run terminates in a finite number
of steps. This is proved using a _measure_: a number assigned to each state that
strictly decreases with every scheduler transition. If the measure always goes down
and can never go below zero, the scheduler cannot loop forever.

The measure is: `(2 × pending steps) + (1 × running steps) + run weight`. Every
transition decreases this sum. Infinite loops require the sum to stay constant or
grow — which is impossible.

---

## Layer 2 — The TypeScript projection

The Lean proof is about an abstract model. Layer 2 translates the same transition
rules into TypeScript (`packages/host/src/domain/workflowSchedulerSpec/`).

Each transition in the model maps to one function. `applyStepStarted` checks: is the
run in progress? Is this step pending? Are all its dependencies completed? If any
check fails, it emits a `Violation` instead of the next state.

The `checkTrace` function threads a sequence of real events through all these
functions and collects every violation. A conforming trace returns an empty list.

---

## Layer 3 — The conformance test

The integration test (`workflowSchedulerSpecConformance.integration.test.ts`) runs the
real production adapter, harvests the events it emits, and feeds them into
`checkTrace`.

It has two cases:

1. **Positive case** — a real DAG workflow runs to completion; `checkTrace` returns
   zero violations. This proves the adapter speaks the same language as the spec.

2. **Watch-the-guard-fire case** — a synthetic out-of-order event sequence (e.g. a
   step marked completed before it was started) is fed into `checkTrace`. It must
   return at least one violation. This proves the checker is not vacuously passing
   everything.

If the real adapter were to emit events in a sequence that violates the spec — for
example, starting a step whose dependency is not yet completed — the test would fail
with a named violation describing exactly which transition was illegal.

---

## What this technique does not cover

The proof's guarantees are bounded by the model's assumptions. Three things to know:

**Model boundary.** The Lean proof assumes the workflow's dependency graph is acyclic.
If the TypeScript code accepted a cyclic graph without checking, the proof's guarantee
would not apply to that execution. The proof is correct; the model just does not cover
that case. Closing this gap requires either a TypeScript validation that rejects cyclic
graphs (so the model's assumption is always satisfied) or extending the model to cover
cycles.

**Adapter substitution.** The conformance test runs `InMemoryWorkflowRunner`. The
production `EffectWorkflowRunner` (SQLite-backed, durable across restarts) is not
tested against the spec. A bug in the durable adapter that does not exist in the
in-memory one would not be caught. Extending the conformance test to run both adapters
would close this gap.

**Concurrency.** The Lean model is single-threaded. The real scheduler may process
events from multiple concurrent runs. Race conditions between runs are outside the
model.

---

## What experts would add

**Leslie Lamport** (designer of TLA+, Paxos): _"The proof covers the scheduler once
you hand it a correct workflow. Who verifies the workflow is correct before handing it
to the scheduler? The DAG-well-formedness check in Lean is a structural assumption;
make sure the TypeScript code enforces it structurally, not just by convention."_

**Tony Hoare** (CSP, Hoare triples): _"The conformance test fires on one bad trace.
A CSP process would enumerate all illegal prefixes exhaustively. Consider expanding the
bad-trace test to cover the distinct illegality classes: duplicate start, step started
before run, step completed before started, run completed with a pending step."_

**Barbara Liskov** (substitution principle, port contracts): _"The conformance test
proves the in-memory adapter satisfies the spec. The substitution principle requires
the same proof for every adapter bound to the same port. Run the conformance test
parametrised over all bound adapters — in-memory and durable — before claiming the
port contract is satisfied."_

---

## When to use this technique

Per `docs/SPEC.md` §11 and `.claude/rules/formal.md`: any protocol with **more than
two states** or **more than two actors** that is load-bearing for a safety or liveness
property should have a formal spec.

The cost is roughly: two to four hours to write the Lean model and proofs for a simple
protocol (a state machine with 4–6 constructors). The return is permanent: the proof
does not go stale the way a comment does, and `lake build` failing in CI is a hard
gate that a comment is not.

The workflow scheduler proof took longer because of Lean 4 specifics (nested-induction
scope, core vs. Mathlib tactics). A team familiar with Lean 4 would write an
equivalent proof in under two hours.

---

## Files in this codebase

| What                            | Where                                                                                  |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| Lean proof — workflow scheduler | `formal/lean/WorkflowScheduler.lean`                                                   |
| TLA+ proof — promoter handshake | `formal/promoter.tla`                                                                  |
| TS projection — scheduler spec  | `packages/host/src/domain/workflowSchedulerSpec/`                                      |
| Conformance test — scheduler    | `packages/host/tests/integration/workflowSchedulerSpecConformance.integration.test.ts` |
| Authoring rules                 | `.claude/rules/formal.md`                                                              |
| CI wiring                       | `.github/workflows/formal-check.yml`                                                   |
