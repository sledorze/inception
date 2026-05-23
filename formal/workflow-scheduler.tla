------------------------- MODULE workflow_scheduler -------------------------
(**
 * Workflow scheduler (Phase 17 / TODO 17.4 / L0.2 + L2.6).
 *
 * Models the durable workflow runner (`packages/host/src/adapters/driven/
 * EffectWorkflowRunner.ts`). A workflow is a DAG of steps with dependsOn
 * edges; the scheduler executes steps in topological order, emitting trace
 * events at each transition. We abstract per-step work to a non-deterministic
 * choice between completed and failed.
 *
 * Actors:
 *   Host scheduler — starts runs, picks ready steps (deps satisfied), records
 *                    completion / failure, finalises the run.
 *   Operator       — may cancel a running run (cooperative cancellation).
 *
 * Protocol:
 *   1. StartRun(run): idle -> running.
 *   2. StartStep(run, step): pending -> running, gated by AllDepsCompleted.
 *   3. CompleteStep(run, step) | FailStep(run, step): running -> {completed,
 *      failed}.
 *   4. FinishRun(run): all steps completed -> run completed; any step failed
 *      with no remaining ready steps -> run failed.
 *   5. CancelRun(run): running -> cancelled (any time before finish).
 *
 * Safety (Inv):
 *   - BoundedCost: each step transitions through pending -> running ->
 *     {completed, failed} at most once (state is monotone). Combined with a
 *     fixed step set, this bounds total work to |Steps|.
 *   - DependencyRespected: a step is only running/completed/failed if all its
 *     declared dependencies are completed.
 *   - RunTerminalStable: once a run is in a terminal state, it stays there.
 *   - NoFailedRunWithUnfailedSteps: a run can only be "failed" if some step
 *     failed; a run can only be "completed" if every step completed.
 *
 * Liveness (Live):
 *   - Progress: every started run eventually reaches a terminal state
 *     ({completed, failed, cancelled}).
 *
 * Model check:
 *   tlc workflow-scheduler.tla -config workflow-scheduler.cfg -deadlock
 * Expected: no errors; Inv holds; Live holds under fairness.
 *)
EXTENDS FiniteSets, TLC

CONSTANTS
  Runs,       \* set of run ids
  Steps,      \* set of step ids
  DependsOn   \* function: step -> SUBSET Steps (its declared deps)

ASSUME Runs # {}
ASSUME Steps # {}
ASSUME DependsOn \in [Steps -> SUBSET Steps]

\* The DependsOn relation must be a DAG (acyclic). Domain code enforces this
\* in `validateWorkflow`; we mirror it here so the model rejects mis-configured
\* fixtures rather than silently exploring nonsense.
RECURSIVE Reachable(_)
Reachable(s) ==
  LET direct == DependsOn[s]
  IN direct \cup UNION { Reachable(d) : d \in direct }
ASSUME \A s \in Steps : s \notin Reachable(s)

\* Default DAG used by the .cfg model: s1 -> s2 -> s3 (chain). Bound via
\* `CONSTANT DependsOn <- DefaultDependsOn` because TLC's .cfg parser does
\* not accept TLA+ expressions in CONSTANT assignments (record literals OK,
\* IF/THEN/ELSE not OK).
DefaultDependsOn ==
  [s \in Steps |->
     IF s = "s1" THEN {}
     ELSE IF s = "s2" THEN {"s1"}
     ELSE IF s = "s3" THEN {"s2"}
     ELSE {}]

VARIABLES
  runState,   \* run -> "idle" | "running" | "completed" | "failed" | "cancelled"
  stepState   \* <<run, step>> -> "pending" | "running" | "completed" | "failed"

vars == <<runState, stepState>>

RunStates  == {"idle", "running", "completed", "failed", "cancelled"}
StepStates == {"pending", "running", "completed", "failed"}

TerminalRun(r)  == runState[r] \in {"completed", "failed", "cancelled"}
TerminalStep(r, s) == stepState[<<r, s>>] \in {"completed", "failed"}

\* ─── type invariant ─────────────────────────────────────────────────────────

TypeOK ==
  /\ runState  \in [Runs -> RunStates]
  /\ stepState \in [Runs \X Steps -> StepStates]

\* ─── initial state ──────────────────────────────────────────────────────────

Init ==
  /\ runState  = [r \in Runs |-> "idle"]
  /\ stepState = [rs \in Runs \X Steps |-> "pending"]

\* ─── helpers ────────────────────────────────────────────────────────────────

AllDepsCompleted(r, s) ==
  \A d \in DependsOn[s] : stepState[<<r, d>>] = "completed"

AllStepsCompleted(r) ==
  \A s \in Steps : stepState[<<r, s>>] = "completed"

AnyStepFailed(r) ==
  \E s \in Steps : stepState[<<r, s>>] = "failed"

NoStepRunning(r) ==
  \A s \in Steps : stepState[<<r, s>>] # "running"

\* No further work is possible: every step is either terminal, OR pending but
\* unreachable (a dep failed somewhere in its ancestor chain).
NoReadyStep(r) ==
  \A s \in Steps :
    \/ TerminalStep(r, s)
    \/ ~AllDepsCompleted(r, s)

\* ─── transitions ────────────────────────────────────────────────────────────

StartRun(r) ==
  /\ runState[r] = "idle"
  /\ runState' = [runState EXCEPT ![r] = "running"]
  /\ UNCHANGED stepState

StartStep(r, s) ==
  /\ runState[r] = "running"
  /\ stepState[<<r, s>>] = "pending"
  /\ AllDepsCompleted(r, s)
  /\ stepState' = [stepState EXCEPT ![<<r, s>>] = "running"]
  /\ UNCHANGED runState

CompleteStep(r, s) ==
  /\ runState[r] = "running"
  /\ stepState[<<r, s>>] = "running"
  /\ stepState' = [stepState EXCEPT ![<<r, s>>] = "completed"]
  /\ UNCHANGED runState

FailStep(r, s) ==
  /\ runState[r] = "running"
  /\ stepState[<<r, s>>] = "running"
  /\ stepState' = [stepState EXCEPT ![<<r, s>>] = "failed"]
  /\ UNCHANGED runState

FinishRunCompleted(r) ==
  /\ runState[r] = "running"
  /\ AllStepsCompleted(r)
  /\ runState' = [runState EXCEPT ![r] = "completed"]
  /\ UNCHANGED stepState

FinishRunFailed(r) ==
  /\ runState[r] = "running"
  /\ AnyStepFailed(r)
  /\ NoStepRunning(r)
  /\ NoReadyStep(r)
  /\ runState' = [runState EXCEPT ![r] = "failed"]
  /\ UNCHANGED stepState

CancelRun(r) ==
  /\ runState[r] = "running"
  /\ runState' = [runState EXCEPT ![r] = "cancelled"]
  /\ UNCHANGED stepState

Next ==
  \E r \in Runs :
    \/ StartRun(r)
    \/ \E s \in Steps : StartStep(r, s)
    \/ \E s \in Steps : CompleteStep(r, s)
    \/ \E s \in Steps : FailStep(r, s)
    \/ FinishRunCompleted(r)
    \/ FinishRunFailed(r)
    \/ CancelRun(r)

\* ─── fairness ───────────────────────────────────────────────────────────────

\* Weak fairness: the scheduler eventually starts runs, eventually starts
\* enabled steps, eventually completes or fails running steps, and eventually
\* finalises runs whose terminal preconditions hold. Cancellation has no
\* fairness — it is operator-driven.
Fairness ==
  /\ \A r \in Runs : WF_vars(StartRun(r))
  /\ \A r \in Runs, s \in Steps : WF_vars(StartStep(r, s))
  /\ \A r \in Runs, s \in Steps : WF_vars(CompleteStep(r, s) \/ FailStep(r, s))
  /\ \A r \in Runs : WF_vars(FinishRunCompleted(r))
  /\ \A r \in Runs : WF_vars(FinishRunFailed(r))

Spec == Init /\ [][Next]_vars /\ Fairness

\* ─── safety invariants (Inv) ────────────────────────────────────────────────

\* BoundedCost: state is monotone — once a step leaves "pending", it never
\* returns; once it is "completed" or "failed", it never moves again. With a
\* fixed step set, this bounds total per-run work to |Steps| transitions.
StepStateMonotone ==
  [][
    \A rs \in Runs \X Steps :
      LET cur  == stepState[rs]
          nxt  == stepState'[rs]
      IN
        /\ (cur = "running"   => nxt \in {"running", "completed", "failed"})
        /\ (cur = "completed" => nxt = "completed")
        /\ (cur = "failed"    => nxt = "failed")
  ]_vars

DependencyRespected ==
  \A r \in Runs, s \in Steps :
    (stepState[<<r, s>>] \in {"running", "completed", "failed"}) =>
      AllDepsCompleted(r, s)

RunTerminalStable ==
  [][
    \A r \in Runs :
      TerminalRun(r) => (runState'[r] = runState[r])
  ]_vars

NoFailedRunWithoutFailedStep ==
  \A r \in Runs :
    (runState[r] = "failed") => AnyStepFailed(r)

CompletedRunHasAllStepsCompleted ==
  \A r \in Runs :
    (runState[r] = "completed") => AllStepsCompleted(r)

Inv ==
  /\ TypeOK
  /\ DependencyRespected
  /\ NoFailedRunWithoutFailedStep
  /\ CompletedRunHasAllStepsCompleted

\* ─── liveness property (Live) ────────────────────────────────────────────────

\* Progress: every started run eventually reaches a terminal state.
EventuallyTerminal ==
  \A r \in Runs :
    (runState[r] = "running") ~> TerminalRun(r)

Live == EventuallyTerminal

==========================================================================
