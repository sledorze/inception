/-
Workflow scheduler — formal model & proofs (TODO 17.4, replaces
`workflow-scheduler.tla`).

Models the durable workflow runner (`packages/host/src/adapters/driven/
EffectWorkflowRunner.ts`). A workflow is a DAG of steps with `dependsOn`
edges; the scheduler executes steps in topological order, emitting trace
events at each transition.

This module proves four theorems about the transition relation, with no
`sorry`:

  • `stepState_monotone`     — step state never regresses, so per-step work is
                                bounded to `pending → running → terminal`.
  • `runTerminal_stable`     — a run in a terminal state stays terminal.
  • `dependency_respected`   — non-pending step ⇒ all `dependsOn` completed.
                                Invariant preservation by induction on
                                `ReachableFrom initialState`.
  • `progress_well_founded`  — every scheduler-driven run terminates in finite
                                steps. Well-founded measure on
                                (runState, Σ stepState weights) strictly
                                decreasing per `SchedulerTrans` constructor.

The Lean theorems prove the relation is *internally* consistent. The
coupling to the TypeScript runtime is in
`packages/host/src/domain/workflowSchedulerSpec/` +
`tests/integration/workflowSchedulerSpecConformance.integration.test.ts` —
without that coupling, the formal layer is paper safety (AL.5).
-/

namespace Inception.WorkflowScheduler

/-! ## State machine -/

inductive RunState where
  | idle
  | running
  | completed
  | failed
  | cancelled
deriving DecidableEq, Repr

inductive StepState where
  | pending
  | running
  | completed
  | failed
deriving DecidableEq, Repr

def StepState.terminal : StepState → Bool
  | .completed | .failed => true
  | _ => false

def RunState.terminal : RunState → Bool
  | .completed | .failed | .cancelled => true
  | _ => false

/-- Rank ordering for the monotonicity proof: `pending < running < {completed, failed}`. -/
def StepState.rank : StepState → Nat
  | .pending   => 0
  | .running   => 1
  | .completed => 2
  | .failed    => 2

/-- A workflow is a DAG of step identifiers with a `dependsOn` function. The
DAG property is captured by passing a topological enumeration `topo`: if every
step's dependencies appear strictly earlier in `topo`, no cycles exist. -/
structure Workflow (Step : Type) [DecidableEq Step] where
  steps : List Step
  dependsOn : Step → List Step
  /-- Each step's dependencies appear strictly earlier in `steps` than the step
  itself. This is a structural witness of the DAG property. -/
  dag_well_formed :
    ∀ s ∈ steps, ∀ d ∈ dependsOn s,
      ∃ i j, steps.get? i = some d ∧ steps.get? j = some s ∧ i < j

/-- Per-step scheduler state. We model a single run; multiple runs are a
straightforward product (the TLA+ spec quantified over Runs; per-run proofs
lift to the product by pointwise reasoning). -/
structure SchedulerState (Step : Type) [DecidableEq Step] where
  runState : RunState
  stepState : Step → StepState

def initialState {Step : Type} [DecidableEq Step] : SchedulerState Step where
  runState := .idle
  stepState := fun _ => .pending

/-- Update `f` at `x` to value `v`; otherwise leave unchanged. -/
def update {α β : Type} [DecidableEq α] (f : α → β) (x : α) (v : β) : α → β :=
  fun y => if y = x then v else f y

@[simp] theorem update_eq {α β : Type} [DecidableEq α]
    (f : α → β) (x : α) (v : β) : update f x v x = v := by
  simp [update]

theorem update_ne {α β : Type} [DecidableEq α]
    {f : α → β} {x y : α} {v : β} (h : y ≠ x) : update f x v y = f y := by
  simp [update, h]

/-! ## Transition relation -/

variable {Step : Type} [DecidableEq Step]

-- Simp lemmas for struct-with field access — needed so `simp only [update_ne ...]`
-- can reduce `{ st with stepState := f }.stepState x` to `f x`.
@[simp] theorem SchedulerState.stepState_update (st : SchedulerState Step)
    (f : Step → StepState) (x : Step) :
    { st with stepState := f }.stepState x = f x := rfl

@[simp] theorem SchedulerState.runState_update (st : SchedulerState Step) (v : RunState) :
    { st with runState := v }.runState = v := rfl

/-- `AllDepsCompleted wf state step` ⇔ every declared dependency of `step` is
in state `completed`. -/
def AllDepsCompleted (wf : Workflow Step) (st : SchedulerState Step) (s : Step) : Prop :=
  ∀ d ∈ wf.dependsOn s, st.stepState d = .completed

inductive Trans (wf : Workflow Step) : SchedulerState Step → SchedulerState Step → Prop
  /-- Start the run: idle → running. -/
  | startRun {st : SchedulerState Step}
      (h : st.runState = .idle) :
      Trans wf st { st with runState := .running }
  /-- Start a step whose deps are all completed: pending → running. -/
  | startStep {st : SchedulerState Step} (s : Step)
      (hRun : st.runState = .running)
      (hPending : st.stepState s = .pending)
      (hDeps : AllDepsCompleted wf st s) :
      Trans wf st { st with stepState := update st.stepState s .running }
  /-- Complete a running step: running → completed. -/
  | completeStep {st : SchedulerState Step} (s : Step)
      (hRun : st.runState = .running)
      (hRunning : st.stepState s = .running) :
      Trans wf st { st with stepState := update st.stepState s .completed }
  /-- Fail a running step: running → failed. -/
  | failStep {st : SchedulerState Step} (s : Step)
      (hRun : st.runState = .running)
      (hRunning : st.stepState s = .running) :
      Trans wf st { st with stepState := update st.stepState s .failed }
  /-- Finish the run successfully when every step completed. -/
  | finishCompleted {st : SchedulerState Step}
      (hRun : st.runState = .running)
      (hAll : ∀ s ∈ wf.steps, st.stepState s = .completed) :
      Trans wf st { st with runState := .completed }
  /-- Finish the run as failed when some step failed and no step is still running. -/
  | finishFailed {st : SchedulerState Step}
      (hRun : st.runState = .running)
      (hSome : ∃ s ∈ wf.steps, st.stepState s = .failed)
      (hNoneRunning : ∀ s ∈ wf.steps, st.stepState s ≠ .running) :
      Trans wf st { st with runState := .failed }
  /-- Operator-driven cancellation. -/
  | cancel {st : SchedulerState Step}
      (hRun : st.runState = .running) :
      Trans wf st { st with runState := .cancelled }

/-! ## Theorem 1 — `stepState_monotone`: step state never regresses

This is the **bounded-cost** invariant. Once a step leaves `pending`, it never
returns; once it reaches `completed` or `failed`, it never changes. Combined
with a finite step set, this bounds per-run work to `|steps|` transitions. -/

theorem stepState_monotone {wf : Workflow Step} {st st' : SchedulerState Step}
    (h : Trans wf st st') (s : Step) :
    (st.stepState s).rank ≤ (st'.stepState s).rank := by
  cases h with
  | startRun => simp [StepState.rank]
  | startStep s' _ hPending _ =>
      by_cases hs : s = s'
      · subst hs
        simp [update, hPending, StepState.rank]
      · simp [update_ne hs]
  | completeStep s' _ hRunning =>
      by_cases hs : s = s'
      · subst hs
        simp [update, hRunning, StepState.rank]
      · simp [update_ne hs]
  | failStep s' _ hRunning =>
      by_cases hs : s = s'
      · subst hs
        simp [update, hRunning, StepState.rank]
      · simp [update_ne hs]
  | finishCompleted => simp
  | finishFailed => simp
  | cancel => simp

/-! ## Theorem 2 — `runTerminal_stable`: terminal runs never change -/

theorem runTerminal_stable {wf : Workflow Step} {st st' : SchedulerState Step}
    (h : Trans wf st st') (hTerm : st.runState.terminal = true) :
    st'.runState = st.runState := by
  cases h with
  | startRun hIdle => simp [hIdle, RunState.terminal] at hTerm
  | startStep _ hRun _ _ => rfl
  | completeStep _ hRun _ => rfl
  | failStep _ hRun _ => rfl
  | finishCompleted hRun _ => simp [hRun, RunState.terminal] at hTerm
  | finishFailed hRun _ _ => simp [hRun, RunState.terminal] at hTerm
  | cancel hRun => simp [hRun, RunState.terminal] at hTerm

/-! ## Reflexive-transitive closure -/

inductive ReachableFrom (wf : Workflow Step) : SchedulerState Step → SchedulerState Step → Prop
  | refl  (st : SchedulerState Step) : ReachableFrom wf st st
  | step  {st st' st'' : SchedulerState Step}
          (h1 : ReachableFrom wf st st')
          (h2 : Trans wf st' st'') :
          ReachableFrom wf st st''

def Reachable (wf : Workflow Step) (st : SchedulerState Step) : Prop :=
  ReachableFrom wf initialState st

/-! ## Theorem 3 — `dependency_respected`

Invariant: any reachable state has the property that every non-pending step
has all its declared dependencies completed.  Proved by induction on the
`ReachableFrom initialState` closure. -/

theorem dependency_respected {wf : Workflow Step} {st : SchedulerState Step}
    (hReach : Reachable wf st) (s : Step) (hNonPending : st.stepState s ≠ .pending) :
    AllDepsCompleted wf st s := by
  unfold Reachable at hReach
  induction hReach with
  | refl => simp [initialState] at hNonPending
  | step _h1 h2 ih =>
    cases h2 with
    | startRun _ => exact ih hNonPending
    | finishCompleted _ _ => exact ih hNonPending
    | finishFailed _ _ _ => exact ih hNonPending
    | cancel _ => exact ih hNonPending
    | startStep t _ hPend hDeps =>
      -- new state: stepState := update prev.stepState t .running
      intro d hd
      -- t cannot appear as a dep: hDeps/IH would give .completed but hPend says .pending
      have hdne : d ≠ t := by
        intro heq
        simp only [heq] at hd
        by_cases hst : s = t
        · exact absurd (hDeps t (hst ▸ hd)) (by rw [hPend]; decide)
        · exact absurd (ih (by simpa [update_ne hst] using hNonPending) t hd)
                       (by rw [hPend]; decide)
      simp [update_ne hdne]
      by_cases hst : s = t
      · exact hDeps d (hst ▸ hd)
      · exact ih (by simpa [update_ne hst] using hNonPending) d hd
    | completeStep t _ hOld =>
      -- new state: stepState := update prev.stepState t .completed
      intro d hd
      by_cases hdt : d = t
      · simp [hdt, update_eq]  -- update ... t .completed t = .completed ✓
      · simp [update_ne hdt]
        by_cases hst : s = t
        · exact ih (by rw [hst, hOld]; decide) d hd
        · exact ih (by simpa [update_ne hst] using hNonPending) d hd
    | failStep t _ hOld =>
      -- new state: stepState := update prev.stepState t .failed
      intro d hd
      have hdne : d ≠ t := by
        intro heq
        simp only [heq] at hd
        by_cases hst : s = t
        · exact absurd (ih (by rw [hst, hOld]; decide) t (hst ▸ hd))
                       (by rw [hOld]; decide)
        · exact absurd (ih (by simpa [update_ne hst] using hNonPending) t hd)
                       (by rw [hOld]; decide)
      simp [update_ne hdne]
      by_cases hst : s = t
      · exact ih (by rw [hst, hOld]; decide) d hd
      · exact ih (by simpa [update_ne hst] using hNonPending) d hd

/-! ## Theorem 4 — `progress_well_founded`

Defines the scheduler-only sub-relation (excluding `cancel`) and a
well-founded measure.  Every scheduler-driven transition strictly decreases
the measure, so any run guided purely by the scheduler terminates. -/

/-- Scheduler-driven transitions — same as `Trans` but with two intentional
differences:
  1. No `cancel` constructor: operator-driven cancellation is excluded so the
     well-founded measure proof only needs to handle autonomous transitions.
  2. `hmem : s ∈ wf.steps` added to `startStep`/`completeStep`/`failStep`:
     without this guard, updating a step outside `wf.steps` leaves the foldl
     measure unchanged, making `progress_well_founded` unprovable.
NOTE: if a new constructor is added to `Trans`, mirror it here (or document
why it is excluded). -/
inductive SchedulerTrans (wf : Workflow Step) :
    SchedulerState Step → SchedulerState Step → Prop
  | startRun {st} (h : st.runState = .idle) :
      SchedulerTrans wf st { st with runState := .running }
  | startStep {st} (s : Step) (hmem : s ∈ wf.steps) (hRun : st.runState = .running)
      (hPending : st.stepState s = .pending) (hDeps : AllDepsCompleted wf st s) :
      SchedulerTrans wf st { st with stepState := update st.stepState s .running }
  | completeStep {st} (s : Step) (hmem : s ∈ wf.steps) (hRun : st.runState = .running)
      (hRunning : st.stepState s = .running) :
      SchedulerTrans wf st { st with stepState := update st.stepState s .completed }
  | failStep {st} (s : Step) (hmem : s ∈ wf.steps) (hRun : st.runState = .running)
      (hRunning : st.stepState s = .running) :
      SchedulerTrans wf st { st with stepState := update st.stepState s .failed }
  | finishCompleted {st} (hRun : st.runState = .running)
      (hAll : ∀ s ∈ wf.steps, st.stepState s = .completed) :
      SchedulerTrans wf st { st with runState := .completed }
  | finishFailed {st} (hRun : st.runState = .running)
      (hSome : ∃ s ∈ wf.steps, st.stepState s = .failed)
      (hNoneRunning : ∀ s ∈ wf.steps, st.stepState s ≠ .running) :
      SchedulerTrans wf st { st with runState := .failed }

def stepWeight : StepState → Nat
  | .pending   => 2
  | .running   => 1
  | .completed => 0
  | .failed    => 0

def runWeight : RunState → Nat
  | .idle      => 2
  | .running   => 1
  | _          => 0

def schedulerMeasure (wf : Workflow Step) (st : SchedulerState Step) : Nat :=
  wf.steps.foldl (fun acc s => acc + stepWeight (st.stepState s)) 0 + runWeight st.runState

-- Helper: foldl with an initial accumulator n equals n + foldl with 0.
-- DecidableEq Step is not needed here (no equality checks on Step values).
omit [DecidableEq Step] in
private theorem foldl_add_assoc (l : List Step) (f : Step → Nat) (n : Nat) :
    l.foldl (fun acc a => acc + f a) n = n + l.foldl (fun acc a => acc + f a) 0 := by
  induction l generalizing n with
  | nil => simp
  | cons hd tl ih =>
    simp only [List.foldl_cons]
    rw [ih (n + f hd), ih (0 + f hd)]
    omega

-- Helper: monotone version — replacing one entry never increases the foldl sum.
-- Top-level (not a `have`) because Lean 4 loses the outer theorem parameter `s`
-- after `subst heq` when a nested `induction tl` runs inside a `have` block.
private theorem foldl_update_le
    (l : List Step) (f : Step → Nat) (s : Step) (v : Nat) (hle : v ≤ f s) :
    l.foldl (fun acc a => acc + if a = s then v else f a) 0 ≤
    l.foldl (fun acc a => acc + f a) 0 := by
  induction l with
  | nil => simp
  | cons hd tl ih =>
    simp only [List.foldl_cons]
    rw [foldl_add_assoc tl (fun a => if a = s then v else f a) (0 + if hd = s then v else f hd)]
    rw [foldl_add_assoc tl f (0 + f hd)]
    by_cases heq : hd = s
    · subst heq; simp only [eq_self_iff_true, if_true]; omega
    · simp only [heq, if_false]; omega

-- Helper: replacing one entry with a strictly smaller value decreases the foldl sum.
private theorem foldl_sum_update_lt
    (l : List Step) (f : Step → Nat) (s : Step) (v : Nat)
    (hmem : s ∈ l) (hlt : v < f s) :
    l.foldl (fun acc a => acc + if a = s then v else f a) 0 <
    l.foldl (fun acc a => acc + f a) 0 := by
  induction l with
  | nil => exact absurd hmem (List.not_mem_nil _)
  | cons hd tl ih =>
    simp only [List.foldl_cons, List.mem_cons] at *
    rw [foldl_add_assoc tl (fun a => if a = s then v else f a) (0 + if hd = s then v else f hd)]
    rw [foldl_add_assoc tl f (0 + f hd)]
    by_cases heq : hd = s
    · have hmono := foldl_update_le tl f s v (Nat.le_of_lt hlt)
      simp only [heq, eq_self_iff_true, if_true]
      omega
    · simp only [heq, if_false]
      cases hmem with
      | inl h => exact absurd h.symm heq
      | inr h =>
        have := ih h
        omega

-- Helper: the foldl sum over the updated function equals the foldl sum with the replacement.
private theorem foldl_update_eq
    (l : List Step) (f : Step → StepState) (s : Step) (v : StepState) :
    l.foldl (fun acc a => acc + stepWeight (update f s v a)) 0 =
    l.foldl (fun acc a => acc + if a = s then stepWeight v else stepWeight (f a)) 0 := by
  have pointwise : ∀ a, stepWeight (update f s v a) = if a = s then stepWeight v else stepWeight (f a) := by
    intro a; simp only [update]
    by_cases ha : a = s
    · rw [if_pos ha, if_pos ha]
    · rw [if_neg ha, if_neg ha]
  -- Generalise the accumulator so the induction hypothesis closes the cons case.
  suffices h : ∀ n, l.foldl (fun acc a => acc + stepWeight (update f s v a)) n =
                    l.foldl (fun acc a => acc + if a = s then stepWeight v else stepWeight (f a)) n from h 0
  induction l with
  | nil => intro n; rfl
  | cons hd tl ih =>
    intro n
    simp only [List.foldl_cons]
    rw [pointwise hd]
    exact ih _

theorem progress_well_founded {wf : Workflow Step} {st st' : SchedulerState Step}
    (h : SchedulerTrans wf st st') :
    schedulerMeasure wf st' < schedulerMeasure wf st := by
  unfold schedulerMeasure
  cases h with
  | startRun hIdle =>
    simp only [SchedulerState.runState]
    rw [hIdle]; simp [runWeight]
  | startStep s hmem _ hPend _ =>
    simp only [SchedulerState.stepState, SchedulerState.runState]
    have hlt : stepWeight StepState.running < stepWeight (st.stepState s) := by
      rw [hPend]; simp [stepWeight]
    have key : wf.steps.foldl (fun acc a => acc + stepWeight (update st.stepState s .running a)) 0 <
               wf.steps.foldl (fun acc a => acc + stepWeight (st.stepState a)) 0 := by
      rw [foldl_update_eq]
      apply foldl_sum_update_lt wf.steps (fun a => stepWeight (st.stepState a)) s (stepWeight .running) hmem hlt
    omega
  | completeStep s hmem _ hRunning =>
    simp only [SchedulerState.stepState, SchedulerState.runState]
    have hlt : stepWeight StepState.completed < stepWeight (st.stepState s) := by
      rw [hRunning]; simp [stepWeight]
    have key : wf.steps.foldl (fun acc a => acc + stepWeight (update st.stepState s .completed a)) 0 <
               wf.steps.foldl (fun acc a => acc + stepWeight (st.stepState a)) 0 := by
      rw [foldl_update_eq]
      apply foldl_sum_update_lt wf.steps (fun a => stepWeight (st.stepState a)) s (stepWeight .completed) hmem hlt
    omega
  | failStep s hmem _ hRunning =>
    simp only [SchedulerState.stepState, SchedulerState.runState]
    have hlt : stepWeight StepState.failed < stepWeight (st.stepState s) := by
      rw [hRunning]; simp [stepWeight]
    have key : wf.steps.foldl (fun acc a => acc + stepWeight (update st.stepState s .failed a)) 0 <
               wf.steps.foldl (fun acc a => acc + stepWeight (st.stepState a)) 0 := by
      rw [foldl_update_eq]
      apply foldl_sum_update_lt wf.steps (fun a => stepWeight (st.stepState a)) s (stepWeight .failed) hmem hlt
    omega
  | finishCompleted hRun _ =>
    simp only [SchedulerState.runState]
    rw [hRun]; simp [runWeight]
  | finishFailed hRun _ _ =>
    simp only [SchedulerState.runState]
    rw [hRun]; simp [runWeight]

end Inception.WorkflowScheduler
