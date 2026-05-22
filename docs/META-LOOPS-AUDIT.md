# Meta-Loops Audit

**Date:** 2026-05-21  
**Branch:** feat/s4-self-improvement-cycle  
**Scope:** L1–L7 as declared in `docs/META-LOOPS.md` and measured by `scripts/loop-health.sh`.

> **Note (S19, 2026-05-22):** This document is a frozen audit snapshot. It references
> the now-retired `docs/PAIN.md` / `docs/TODO.md` / `docs/PAIN-archive.md` because
> those were the substrate at the time of writing. Read every "PAIN.md / TODO.md"
> mention as shorthand for the current event-store projections (MCP `list-pain-items`,
> `find-pain-archive`, `list-todo-items`, `find-todo-activity`).

This document does three things:

1. **Derives criteria** for an efficient feedback loop from the experts this project already trusts
   (`docs/EXPERTS.md` + `docs/SPEC.md`).
2. **Classifies each criterion** along an `AUTO / HYBRID / JUDGEMENT` axis and **scores each
   loop** against those criteria.
3. **Specifies a `Workflow` primitive** — an executable, event-driven, validated, Alfred-authored
   first-class artifact — as the design target that resolves the systemic gaps the scoring reveals.

It does **not** implement anything. Parts 3 and 4 are specification and open-questions; build-out
is a separate phase.

---

## Part 1 — Criteria for an efficient feedback loop

Each criterion is attributed to ≥1 named expert in `docs/EXPERTS.md` (or a §14 artifact-standard
row) and stated as a yes/no check question. Numbered C1–C10 to be cited by Part 2.

### Band A — Integrity

**C1 — Executable enforcement, not self-report.**  
_L0.1 ("every Law maps to an executable enforcement point"); Russell ("Georges learns which
framings get accepted rather than which outcomes satisfy preferences" — `docs/EXPERTS.md`
Field 1); Cook ("safety is a process, not a property" — Field 7)._  
→ Does the loop's signal run a check whose pass/fail is independent of the actor it is
measuring?

**C2 — Measured by a counterparty.**  
_Christiano ("don't trust Georges' self-narration; pair with an outside observer" — Field 1);
L3.7 (Supervisor + Monitor); Reason ("place at least one defence outside the Host's trust
domain" — Field 7); L3.10._  
→ Does at least one signal originate from outside the actor's own trust domain?

### Band B — Signal quality

**C3 — Tempo and threshold calibrated to the system.**  
_Boyd OODA (tempo > absolute decision quality — §14 SRE row); Ashby Law of Requisite Variety
(regulator variety ≥ system variety); L3.8 ("a perpetually-tripped threshold is too tight; a
never-tripped one too loose" — `docs/SPEC.md` §3)._  
→ Has the threshold ever tripped AND ever been near-tripped in the last N cycles? If neither,
the threshold is mis-calibrated.

**C4 — Variation decomposed (common-cause vs special-cause).**  
_Shewhart/Deming SPC (react only to special-cause; not named in `docs/EXPERTS.md` but invoked
by §14 SRE/SLI/SLO row); L3.8 calibration evidence._  
→ Does the loop distinguish background-noise from signal-worth-acting-on, or collapse both
into a single pass/warn/fail?

**C5 — Goodhart-resistant by construction.**  
_Stanley ("Pareto frontier of fitness is a local-optimum trap"; MAP-Elites; "novelty-directed
selection" — `docs/EXPERTS.md` Field 6); §3.5 R9 ("Goodhart on fitness proxies — Pearson
correlation(proxy, User-acceptance) < 0.5 over rolling 50 closed variants → revise fitness
function via L2.12; emit FitnessDrift"); Russell (reflexive shaping — same citation as C1)._  
→ Can the actor improve the metric without improving the underlying thing? If yes, the metric
is a gameable proxy.

### Band C — Closure

**C6 — Has a budget that forces consumption.**  
_SRE error budget ("a budget you spend" — §14 Production row); Toyota jidoka / stop-the-line;
L2.4 ratchet ("ratchets only tighter; loosening requires Claude-signed rollback" — `docs/SPEC.md` §3)._  
→ Does a warning have a consequence, or does it exit 0 and get ignored?

**C7 — Granularity matches the problem.**  
_Holland schema theorem ("granularity of representation matters" — `docs/EXPERTS.md` Field 6);
Stanley MAP-Elites ("partition the behaviour space into cells" — Field 6)._  
→ Does the unit of measurement (file, line, event, assertion, day) correspond to the unit of
failure the loop is designed to prevent?

**C8 — Closure produces a learning artifact.**  
_Forrest ("negative selection followed by clonal expansion; add a learning loop on the Supervisor
itself" — `docs/EXPERTS.md` Field 6); L3.8 ("evidence for promotion"); L3.9 Assessment Frame
("experts, prior tools, risk/ROI, success criteria" — `docs/SPEC.md` §3)._  
→ When the loop fires (or closes), does the next iteration carry a structured trace that
improves the next decision?

### Band D — Resilience

**C9 — Built-in drift detection.**  
_Cook ("complex systems run in degraded mode; failure-free intervals are characteristic, not
normal" — `docs/EXPERTS.md` Field 7); Reason (aligned holes — Field 7); L0.4 ("documentation
coherence; drift fails CI" — `docs/SPEC.md` §3)._  
→ Does the loop detect when **its own measurement** has decayed — stale path, absent DB,
redefined event, moved file?

**C10 — Variety reserve / exploration headroom.**  
_Stanley + Forrest (behaviour archive; novelty search — Field 6); L2.13 ("diversity reserve —
premature convergence; capability monoculture; the substrate stops learning" — `docs/SPEC.md` §3)._  
→ Does the loop preserve or surface variation that the current "best" path would suppress?

---

## Part 1.5 — The AUTO / HYBRID / JUDGEMENT typology

Each (loop × criterion) cell carries a prescriptive _type_ — what it **should** be — and a
descriptive _state_ — what it is today. Types:

- **AUTO** — fully mechanizable; single number; signal IS the answer.  
  Example: `pnpm deps:check` exit code.
- **HYBRID** — automation surfaces _contextual clues_ (counters, timelines, diffs, samples);
  a judge (AI or Dev) interprets. The mechanism's job is to make the right evidence cheap to
  reach.  
  Example: P1 age is a number; "does this P1 still matter?" is judgement; the script's job is to
  make the _open + aged_ set scannable without deciding for the judge.
- **JUDGEMENT** — irreducibly interpretive. Mechanism collects raw material; the act of
  evaluation is the loop's product.  
  Example: "was the spike's finding load-bearing for the breakdown?" — no automatable test
  captures this without re-executing the engineer's reasoning.

For every HYBRID or JUDGEMENT cell, three sub-questions are answered:

1. **Clue surfacing.** Are the right metrics exposed where the judge will look (session-start
   hook, PR diff, loop-health output)?
2. **Drill-down.** Can the judge get from the surfaced metric to the underlying detail in one
   step (file:line, event ID, commit SHA)?
3. **Action authority.** When the judge concludes "this is bad," is the remediation path
   defined?

### Anti-patterns the typology names

- **Pseudo-AUTO.** Mechanized appearance, gameable proxy. The signal is decoupled from the
  underlying thing — Russell's reflexive shaping at the metric layer.  
  _Examples found here:_ L2 substring-grep, L3 file-count ratio, L6 presence-check.

- **Orphaned JUDGEMENT.** Judgement-only loop with insufficient clues, missing drill-down, or
  no named judge. The loop is documented but inert.  
  _Example found here:_ L7 — degradation signals named, no party assigned to watch.

- **Hidden HYBRID.** A loop claims AUTO but relies on a human silently re-checking the output.  
  _Example:_ `loop-health.sh` exits 0 on warnings — the "report" is read by whom, when? The
  entire script is Hidden HYBRID because it has no wiring into CI or hooks.

---

## Part 2 — Scoring matrix

**State** cells: ✅ holds / ⚠ partial / ❌ fails — what `scripts/loop-health.sh` and
supporting artifacts actually achieve today.  
**Type** cells: AUTO / HYBRID / JUDGEMENT — the prescriptive target per Part 1.5.

Every non-trivial cell is supported by a quoted `file:line` citation.

A cell typed HYBRID or JUDGEMENT is followed by clue/drill/action answers in the row note.

---

### L1 — Friction → Fix

| Criterion                 | State | Prescriptive type | Note                                                                                                                                                                                                                    |
| ------------------------- | ----- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 Executable enforcement | ✅    | AUTO              | `loop-health.sh:30` — `grep "^## P[0-9]"` count is mechanical                                                                                                                                                           |
| C2 Counterparty           | ❌    | HYBRID            | Author and auditor are the same actor; no external check of PAIN-archive closure format                                                                                                                                 |
| C3 Calibrated threshold   | ⚠     | HYBRID            | `loop-health.sh:34-39` — static >4/≤2; never tripped on current branch (1 open); uncalibrated                                                                                                                           |
| C4 Variation decomposed   | ⚠     | HYBRID            | All open PAIN items counted equally; P1 age ≠ P77 annoyance (`loop-health.sh:51: pending "Detection stage at fix"`)                                                                                                     |
| C5 Goodhart-resistant     | ⚠     | HYBRID            | Count of `## P[n]` headers is directionally correct; semantic content not measured. _Partially_ Goodhart-prone                                                                                                          |
| C6 Budget                 | ❌    | AUTO-feasible     | `loop-health.sh:36-38` — `warn` exits 0; a 3-open backlog produces no binding consequence                                                                                                                               |
| C7 Granularity            | ✅    | HYBRID            | "Number of open PAIN items" is the right granularity for the phenomenon                                                                                                                                                 |
| C8 Learning artifact      | ✅    | HYBRID            | CLAUDE.md tripwire requires `FIXED <date> in <commit> — test: <path>`; near-100% compliance                                                                                                                             |
| C9 Drift detection        | ❌    | AUTO              | `PAIN-archive.md:938,948,958` — 3 closures cite no test path; `:1008` cites moved path `scripts/check-test-conventions.ts` (actual: `packages/host/src/checks/check-test-conventions.ts`). Script never verifies format |
| C10 Variety reserve       | N/A   | —                 | Remediation loop; variety reserve not applicable                                                                                                                                                                        |

**HYBRID clue/drill/action for C2, C4, C5, C7, C8:**  
Clue surfacing → session-start hook surfaces top open PAIN item. ✅  
Drill-down → `docs/PAIN.md#P<n>` anchors. ✅  
Action authority → CLAUDE.md ritual defines "pick the lowest P-number item at slice start." ✅  
Gap: no external audit of archive closure format; C2 and C9 require either a schema-check hook or a counterparty.

---

### L2 — Cycle-Hunt

| Criterion                 | State | Prescriptive type | Note                                                                                                                                                                  |
| ------------------------- | ----- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 Executable enforcement | ❌    | HYBRID            | `loop-health.sh:57-58` — `git log --grep="hunt"` substring. Any commit message containing "hunt" (e.g. `shunted`, `hunter`) passes. Actor controls the commit message |
| C2 Counterparty           | ❌    | HYBRID            | Same actor commits hunt outputs and the hunt's signal is the commit                                                                                                   |
| C3 Calibrated threshold   | ⚠     | HYBRID            | `loop-health.sh:63` — 14-day threshold; last hunt was 4 days ago. Static; never calibrated by evidence                                                                |
| C4 Variation decomposed   | ❌    | HYBRID            | "Hunt ran" vs "hunt produced mechanised output" not distinguished. `loop-health.sh:72: pending "Output channel quality"`                                              |
| C5 Goodhart-resistant     | ❌    | HYBRID            | **Pseudo-AUTO.** Trivially gameable: add one commit with "hunt" in message → signal passes. The underlying thing (wasted friction eliminated) is not measured         |
| C6 Budget                 | ⚠     | AUTO-feasible     | `loop-health.sh:63-66` — `fail` called if >14 days, triggering exit 1. Window is generous and unchosen by evidence (L3.8)                                             |
| C7 Granularity            | ❌    | HYBRID            | "Days since commit with substring 'hunt'" is wrong granularity. Unit of failure is "hunts that produce no mechanised output"; unit of measurement is commit age       |
| C8 Learning artifact      | ⚠     | HYBRID            | Pattern files and hooks are produced; but quality of each hunt is not captured in a structured record. `loop-health.sh:72: pending "structured hunt log"`             |
| C9 Drift detection        | ❌    | HYBRID            | Substring grep detects presence, not quality. A ghost hunt commit passes indefinitely                                                                                 |
| C10 Variety reserve       | ✅    | HYBRID            | Cycle-hunt's 8 heuristics deliberately span detection/pattern/cost/meta dimensions — variety is the methodology                                                       |

**HYBRID clue/drill/action for L2:**  
Clue surfacing → loop-health surfaces "last hunt date". ✅ But: no surfacing of _what the hunt produced_ (hook vs pattern vs PAIN-only). ❌  
Drill-down → `git log --grep="hunt" --oneline` gives commit SHA; diff shows outputs. ✅  
Action authority → `cycle-hunt.md` and `/hunt` command define the response. ✅  
Gap: the surfaced metric (date) is the wrong signal; the right signal (output-channel quality) is `⏸ pending`.

---

### L3 — Assessment Frame → Test → Coverage

| Criterion                 | State | Prescriptive type | Note                                                                                                                                                                        |
| ------------------------- | ----- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 Executable enforcement | ✅    | AUTO              | `loop-health.sh:94-108` — `pnpm deps:check` runs for real; exit code is authoritative                                                                                       |
| C2 Counterparty           | ⚠     | HYBRID            | `pnpm deps:check` is automated and external to the implementation actor. ✅ Law file-count check is in-repo gameable ❌                                                     |
| C3 Calibrated threshold   | ⚠     | HYBRID            | `loop-health.sh:83-88` — 50%/80% thresholds for file count. Currently 40/40 = 100%. Stryker mutation score exists (nightly) but not read here                               |
| C4 Variation decomposed   | ❌    | HYBRID            | No distinction between "test file exists" and "test has real assertions"                                                                                                    |
| C5 Goodhart-resistant     | ❌    | HYBRID            | **Pseudo-AUTO.** `loop-health.sh:78-92` — `count(*.spec.ts) / count(SPEC-nav rows)`. `touch packages/host/tests/laws/L99.spec.ts` improves the metric. Content not measured |
| C6 Budget                 | ❌    | AUTO-feasible     | `loop-health.sh:110: info "Code coverage: enforced by CI ratchet"` — coverage ratchet exists in CI but is not checked or enforced by loop-health; script prints `info`      |
| C7 Granularity            | ❌    | AUTO-feasible     | File count vs assertion count. Stryker mutation score (nightly, out-of-band) is the right granularity for "real assertions" but is not wired here                           |
| C8 Learning artifact      | ✅    | AUTO              | L3.9 Assessment Frame required before implementation; law tests and protocol tests are first-class artifacts                                                                |
| C9 Drift detection        | ⚠     | HYBRID            | L0.4 + L0.1 help. But mutation-score drift (Stryker nightly) is out-of-band; loop-health doesn't detect "test file exists with no real assertions"                          |
| C10 Variety reserve       | ⚠     | HYBRID            | L2.13 diversity reserve applies to capability variants, not directly to law tests                                                                                           |

**HYBRID clue/drill/action for C2, C3, C9:**  
Clue surfacing → file count is surfaced. ✅ But mutation score is not. ❌  
Drill-down → `pnpm test:coverage:ci` for coverage; `pnpm stryker:run` for mutation. ✅ But these are manual invocations.  
Action authority → write a real assertion. ✅  
Gap: mutation score is the right metric but must be manually invoked; loop-health.sh shows a number (40/40) that implies health without confirming assertion quality.

---

### L4 — Supervisor → Monitor → Divergence

`loop-health.sh:116: pending "Signal coverage, divergence rate, resolution time" "production event store traffic"`

**Every criterion is ❌ / pending.** L4 is not operational.

This is the systemic gap for **C2 across all loops**: L4 IS the counterparty mechanism. Without
an independent Monitor running outside the Host's trust domain (L3.10 / L3.7), no other loop can
claim C2 compliance. Reason's "aligned holes" apply: if Claude is both the actor and the auditor
for L1–L3, and L4 (the external auditor) is absent, all defensive layers share the same trust
assumption.

When operational, L4 should be typed **HYBRID**: the Monitor's divergence event is AUTO;
what to do about a divergence is JUDGEMENT (PAIN item / constitutional amendment / quarantine).

---

### L5 — Capability Proposal → Promotion

| Criterion                 | State | Prescriptive type | Note                                                                                                                                                                                             |
| ------------------------- | ----- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| C1 Executable enforcement | ✅    | AUTO              | `loop-health.sh:126-148` — real SQLite query when DB present; event counts are numbers                                                                                                           |
| C2 Counterparty           | ⚠     | HYBRID            | Claude reviews proposals; no external counterparty. Review = judgement by the same trust domain                                                                                                  |
| C3 Calibrated threshold   | ⚠     | HYBRID            | Acceptance rate measured but no threshold or calibration defined (`loop-health.sh:129-132`)                                                                                                      |
| C4 Variation decomposed   | ⚠     | HYBRID            | Counts only; no breakdown by proposal quality, topic, or Georges self-correction rate                                                                                                            |
| C5 Goodhart-resistant     | ⚠     | HYBRID            | Georges could submit many trivial proposals with high pass rates; R9 Pearson check not wired (`docs/SPEC.md §3.5 R9`)                                                                            |
| C6 Budget                 | ⚠     | AUTO-feasible     | Counts surfaced; no budget mechanism (e.g. "if rollback rate > X%, pause promotion pipeline")                                                                                                    |
| C7 Granularity            | ✅    | AUTO              | Event-count granularity correctly matches the phenomenon                                                                                                                                         |
| C8 Learning artifact      | ✅    | AUTO              | Promoted/Rejected events are first-class artifacts; Pareto selection is the feedback mechanism                                                                                                   |
| C9 Drift detection        | ❌    | AUTO              | `loop-health.sh:147-148` — when `data/events.db` is absent, reports `info "event store not available"`. Silent absence appears as a non-signal; C9 fails: degraded mode not reported as degraded |
| C10 Variety reserve       | ⚠     | HYBRID            | L2.13 diversity reserve exists in spec (§3 + §12) but not yet connected to proposal acceptance pipeline                                                                                          |

**HYBRID clue/drill/action for C2, C3, C4:**  
Clue surfacing → `loop-health.sh` prints per-actor counts (lines 139-143). ✅  
Drill-down → `sqlite3 data/events.db "SELECT * FROM events WHERE kind='WorkingMethodEditProposed'"`. ✅  
Action authority → reviewDocumentEdits pipeline (Phase 15.3) already handles approve/reject. ✅  
Gap: C9 — absent-DB is silent; script should warn when the DB is expected but absent.

---

### L6 — Session Context → Orientation

| Criterion                 | State | Prescriptive type | Note                                                                                                                                                                                |
| ------------------------- | ----- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 Executable enforcement | ✅    | AUTO              | `loop-health.sh:155-162` — greps PAIN.md + TODO.md; mechanical                                                                                                                      |
| C2 Counterparty           | ❌    | HYBRID            | Claude wrote and evaluates the session hook; no external auditor                                                                                                                    |
| C3 Calibrated threshold   | ❌    | JUDGEMENT         | Token cost (`loop-health.sh:170: pending`) is the core metric. Not measured. Threshold cannot be calibrated against unmeasured data                                                 |
| C4 Variation decomposed   | ❌    | HYBRID            | "PAIN item present" and "TODO item present" collapse all quality variation                                                                                                          |
| C5 Goodhart-resistant     | ❌    | HYBRID            | **Pseudo-AUTO.** `loop-health.sh:155-162` — passes if any `## P[n]` and any `[todo]` exist. These could be stale or irrelevant; the signal is a presence-check, not a quality-check |
| C6 Budget                 | ❌    | HYBRID            | No budget; `loop-health.sh:170: pending`                                                                                                                                            |
| C7 Granularity            | ❌    | HYBRID            | "Does a PAIN item exist?" says nothing about whether it is the _right_ item for the current context                                                                                 |
| C8 Learning artifact      | ⚠     | HYBRID            | `session-context.sh` is itself a learning artifact produced by prior sessions. But no feedback closes the loop: if the hook surfaces the wrong item, no signal records it           |
| C9 Drift detection        | ⚠     | HYBRID            | META-LOOPS.md:167 names "is the session hook advertising a solved problem?" as a judgement question. The script does not detect this; it is manual inspection only                  |
| C10 Variety reserve       | N/A   | —                 | Single-actor orientation concern; variety reserve not applicable                                                                                                                    |

**HYBRID clue/drill/action for C2, C4, C5, C7, C8, C9:**  
Clue surfacing → top PAIN and top TODO are surfaced. ✅ But staleness is not.  
Drill-down → `docs/PAIN.md` and `docs/TODO.md` are one `Read` away. ✅  
Action authority → edit `session-context.sh` or PAIN.md. ✅  
Gap: the hook is self-validating; C9 staleness detection requires a comparison of "what the hook surfaced" against "what was actually blocking progress" — a signal that only exists post-session.

---

### L7 — Breakdown Strategy → Tracked TODO → /goal Self-Refinement

| Criterion                 | State | Prescriptive type | Note                                                                                                                                                                   |
| ------------------------- | ----- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 Executable enforcement | ❌    | JUDGEMENT         | `docs/META-LOOPS.md:190` — "No automated metric yet." Nothing executes                                                                                                 |
| C2 Counterparty           | ❌    | JUDGEMENT         | No counterparty; judgement by the planner only                                                                                                                         |
| C3 Calibrated threshold   | ❌    | JUDGEMENT         | No threshold                                                                                                                                                           |
| C4 Variation decomposed   | ❌    | JUDGEMENT         | No decomposition                                                                                                                                                       |
| C5 Goodhart-resistant     | ✅    | JUDGEMENT         | No proxy exists to game. The loop depends on direct evidence (spike findings, blast-radius analysis, numbered TODO entries) not on a metric                            |
| C6 Budget                 | ❌    | JUDGEMENT         | No budget; entirely advisory                                                                                                                                           |
| C7 Granularity            | ✅    | JUDGEMENT         | `docs/META-LOOPS.md:193-199` — degradation signals are appropriately granular: _spike findings_, _blast-radius_, _TODO persistence_, _method capture_, _/goal linkage_ |
| C8 Learning artifact      | ✅    | JUDGEMENT         | "Validated planning method → capture to CLAUDE.md + .claude/patterns/ + META-LOOPS.md" is a concrete learning artifact (`docs/META-LOOPS.md:187`)                      |
| C9 Drift detection        | ❌    | JUDGEMENT         | Degradation signals exist but are not mechanically checked                                                                                                             |
| C10 Variety reserve       | ⚠     | JUDGEMENT         | Spike-before-commitment discipline preserves variety by forcing evidence collection before narrowing                                                                   |

**Assessment:** L7 is the _healthiest_ loop on the AUTO/HYBRID/JUDGEMENT axis because it does not
pretend. Its C7 and C8 compliance is real. Its failures (C1–C4, C6, C9) are honest absences
rather than Pseudo-AUTO misfires.

**JUDGEMENT clue/drill/action:**  
Clue surfacing → session hook surfaces "Next TODO". ✅ Spike linkage (commit SHA) requires manual `git log`. ⚠  
Drill-down → `docs/TODO.md` + `git log --oneline`. ✅  
Action authority → the planner deciding next slice. ✅  
Named judge = Claude (session start) + Dev (PR review). ✅

---

### Cross-cutting: C6 (budget) fails for every loop

`loop-health.sh:175-184`:

```bash
if [ "$FAIL" -eq 1 ]; then
  exit 1
elif [ "$WARN" -eq 1 ]; then
  exit 0   # ← warnings are advisory; no binding consequence
else
  exit 0
fi
```

`loop-health.sh` is also wired into **zero** automation gates:

- `.github/workflows/` — 0 references (confirmed via `grep -r "loop-health" .github/`)
- `lefthook.yml` — 0 references
- `.claude/hooks/` — 0 references

All loop signals are currently advisory. The script runs when manually invoked. Nobody is
_required_ to run it; nobody is _notified_ if the fail path triggers.

---

### Summary heatmap

| Loop   | C1   | C2   | C3   | C4   | C5   | C6    | C7    | C8   | C9   | C10  |
| ------ | ---- | ---- | ---- | ---- | ---- | ----- | ----- | ---- | ---- | ---- |
| **L1** | ✅ A | ❌ H | ⚠ H  | ⚠ H  | ⚠ H  | ❌ Af | ✅ H  | ✅ H | ❌ A | —    |
| **L2** | ❌ H | ❌ H | ⚠ H  | ❌ H | ❌ H | ⚠ Af  | ❌ H  | ⚠ H  | ❌ H | ✅ H |
| **L3** | ✅ A | ⚠ H  | ⚠ H  | ❌ H | ❌ H | ❌ Af | ❌ Af | ✅ A | ⚠ H  | ⚠ H  |
| **L4** | ❌ ⏸ | ❌ ⏸ | ❌ ⏸ | ❌ ⏸ | ❌ ⏸ | ❌ ⏸  | ❌ ⏸  | ❌ ⏸ | ❌ ⏸ | ❌ ⏸ |
| **L5** | ✅ A | ⚠ H  | ⚠ H  | ⚠ H  | ⚠ H  | ⚠ Af  | ✅ A  | ✅ A | ❌ A | ⚠ H  |
| **L6** | ✅ A | ❌ H | ❌ J | ❌ H | ❌ H | ❌ H  | ❌ H  | ⚠ H  | ⚠ H  | —    |
| **L7** | ❌ J | ❌ J | ❌ J | ❌ J | ✅ J | ❌ J  | ✅ J  | ✅ J | ❌ J | ⚠ J  |

Key: A = AUTO target, H = HYBRID target, J = JUDGEMENT target, Af = AUTO-feasible (right type but not implemented).

**Dominant failure patterns (in order of systemic impact):**

1. **C6 universal** — every loop exits 0 on warnings; script not wired into any gate. Signals are decorative.
2. **L4 absent** — the counterparty mechanism for C2 across all loops is `⏸ pending`. Every other loop's C2 cell fails as a consequence.
3. **C5 Pseudo-AUTO** — L2 (substring grep), L3 (file-count ratio), L6 (presence check) all appear mechanized but are gameable proxies.
4. **C9 drift** — L1 (archive format not verified), L2 (ghost hunt commits), L5 (absent-DB silence), L6 (stale hook not detected).

---

## Part 3 — Specification: `Workflow` as an executable, Alfred-authored primitive

### Why this is the right next step

The Part 2 failures are **structural**, not incidental:

- L1–L7 are defined across five fragmented locations (`META-LOOPS.md` intent, `loop-health.sh`
  check, `.claude/patterns/` process, `.claude/commands/` entry-points, CLAUDE.md rituals).
  Each loop is reconstructed from fragments every session — there is no single artifact you can
  `cat`, version, modify, or execute.
- The signals are advisory (C6 universal failure) because there is no owner, no event-driven
  trigger, and no consequence model.
- Alfred already exists (`feat(S5/16)`, `.claude/patterns/alfred-coach.md`) and can observe the
  event stream — but has no **surface to act on**. It can propose `agent.md` edits; it cannot
  propose a change to how the L2 hunt signal is computed.

The natural next step is to give the loops the same first-class status that PAIN entries
already have: a versioned, modifiable, machine-readable artifact — but unlike PAIN, **executable**.

### Distinction from PAIN

|                | PAIN entry                      | Workflow                                                         |
| -------------- | ------------------------------- | ---------------------------------------------------------------- |
| Purpose        | Document friction               | Define _how the substrate responds_ to friction                  |
| Executable     | No — prose + header conventions | Yes — step graph runs in a runtime                               |
| Author         | Claude / Dev                    | **Alfred** (post-bootstrap), seeded by Claude                    |
| Versioned      | git (PAIN.md)                   | git + optionally EventStore snapshot                             |
| Fitness signal | No                              | Yes — per-run rolling metrics                                    |
| Mutability     | Open (any commit)               | Governed (L2.8 cooldown; L3.10 outside-trust for Tier-1 touches) |

### Role assignment

- **Claude (this Claude)** — provides the _means_: DSL, runtime, validator, observability
  primitives, fitness ledger, governance. Seeds initial L1–L7 workflows but does **not** author
  them post-bootstrap.
- **Alfred** (S5 Coach, already shipping, commit `33d51767`) — the _author_. Defines, versions,
  observes, adjusts workflows. Goal: increase Georges' measured goal-success-rate.
- **Georges** — the workhorse whose work workflows orchestrate. Georges does **not** author
  workflows directly (identity isolation per `.claude/patterns/alfred-coach.md`).

### Required properties (10)

1. **Executable** — a runtime executes step graphs. `AUTO` steps fire commands and emit
   outcome events; `HYBRID` steps emit clue-panel events; `JUDGEMENT` steps emit named-actor
   prompt events.

2. **Event-driven** — triggered by domain events from the existing `EventStore` (e.g.
   `SessionEnded` triggers L2 hunt nudge, `GoalFailed` triggers L1 open-PAIN-item check).
   Cron is one trigger type; event subscription is the primary.

3. **Data-driven** — typed inputs from existing ports (`DataHandle`, `ContentStore`,
   `EventStore` queries, `ObservabilityGateway`). Outputs are typed events or new artifact
   versions (e.g. a proposed `agent.md` patch).

4. **Validated** — schema-validated step graph; types checked at save time. An ill-formed
   workflow cannot be persisted. (Analogous to L0.2 TLA+ promoter spec rejecting invalid
   state transitions at the boundary.)

5. **Verifiable** — per-workflow invariants are model-checkable: progress, termination,
   bounded cost, deadlock-freedom. Workflows touching Tier-1 laws ship with a `formal/*.tla`
   spec, reusing the existing `formal/` + `tlc` CI discipline.

6. **Versioned** — every definition carries a `WorkflowVersion`; previous versions remain
   queryable; rollback is first-class. Mirrors PAIN-archive convention and `kernel/`
   key-rotation pattern.

7. **Observable** — every step's execution emits trace events with cost / latency / outcome
   into the existing `EventStore`. The existing `ObservabilityGateway` renders them. No new
   tracing infrastructure.

8. **Performance-measurable** — per-workflow rolling fitness vector: `successRate`,
   `georgesAcceptanceRate` (downstream effect on Georges' goal-success delta),
   `costPerRun`, `p99Latency`. This is the §12 fitness vector per workflow variant; §3.5 R9
   Pearson check applies (proxy fitness vs `georgesAcceptanceRate` < 0.5 → revise via L2.12).

9. **Author-restricted (governance per L0.5):** Alfred edits via the Phase-15.3
   `reviewDocumentEdits` pipeline (commit `04d12122`) with L2.8 cooldown. Claude/Devs edit
   directly. Workflows touching Tier-0 laws require 2-of-3 Witness quorum. Workflows modifying
   `kernel/` content are inviolable without unanimous re-signing.

10. **Diversity-preserving (L2.13):** Alfred maintains a _reserve_ of non-best variant
    workflows so the substrate does not collapse onto a local optimum. R9 Pearson check
    applied rolling: if `correlation(proxy, georgesAcceptanceRate) < 0.5`, fitness function is
    revised before the next selection cycle.

### Comparison to prior art

| System                  | Like                                                                | Unlike                                                                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GitHub Actions          | declarative step graph; event-driven; versioned; reusable templates | remote containers; stringly-typed YAML; human authors; purpose is CI                                                                                                                                         |
| Tekton / Argo Workflows | typed parameters; reusable task templates                           | Kubernetes-native; no in-process agent context                                                                                                                                                               |
| XState                  | state-machine semantics; formal verification                        | UI-focused; no AI-agent author model                                                                                                                                                                         |
| **This primitive**      | all of the "like" properties above                                  | in-process with substrate; Effect-typed end-to-end; TLA+ invariants for Tier-1; **author is an AI agent** (Alfred); **purpose is to optimise another AI** (Georges); fitness-driven selection via MAP-Elites |

AL.7 applies: borrow state-machine theory and step-graph representations from prior art; do not
invent a new YAML dialect. Effect Schema end-to-end (typed TS) is likely the right surface —
eliminates the string-schema / runtime-schema translation layer that makes GH Actions hard to
verify.

### Architectural sketch (Phase 17 scope; all shapes subject to revision)

```
domain/
  Workflow, WorkflowVersion, WorkflowStep (typed: AUTO|HYBRID|JUDGEMENT)
  TriggerSpec (EventPattern | CronSpec | ManualSpec)
  WorkflowRun, StepOutcome, FitnessVector

ports/driving/
  WorkflowAuthoringGateway   — Alfred proposes/revises workflows
  WorkflowQueryGateway        — Claude / Devs inspect definitions + run history

ports/driven/
  WorkflowStore               — versioned definitions (InMemory + SQLite)
  WorkflowRunner              — executes step graphs (Effect Activity / Saga over Streams)
  WorkflowValidator           — schema + cycle-detection + bounded-cost check
  FitnessLedger               — rolling metrics per workflow + R9 Pearson check
  TriggerBus                  — subscribes to EventStore; dispatches Workflow triggers

adapters/
  InMemoryWorkflowStore, SqliteWorkflowStore
  EffectWorkflowRunner        — vendor/effect-smol Activity/Saga prior art, read ai-docs first
  InvariantValidator          — stub; full TLA+ promotion deferred to Phase 17.4

application/
  proposeWorkflowEdit          — Alfred → reviewDocumentEdits pipeline (Phase 15.3 reuse)
  runWorkflow                  — event-driven dispatcher; Effect.fn-traced
  recordFitness                — per-run outcome → FitnessLedger
  diversityCheck               — L2.13 reserve maintained per loop
  metaImproveWorkflow          — Alfred meta-meta (see below)

formal/
  workflow-scheduler.tla       — progress + bounded-cost invariants (Phase 17.4)
```

### Meta-meta loops

A Workflow can target _other workflows_. Concrete example:

`coach-improve-coach-workflows` — Alfred authors this workflow. Its inputs are the fitness
ledger entries for _Alfred's own authored workflows_. Its outputs are proposed edits to the
worst-performing workflow (via the same `proposeWorkflowEdit` pipeline). This is the formal
mechanism by which the substrate improves its own improvement process.

Bounded by:

- **L2.8 cooldown** — Alfred may not re-propose the same workflow edit until cooldown expires
  or new fitness evidence is attached.
- **L3.4 idle-productivity budget** — meta-meta runs only during idle ticks; does not consume
  Georges' active session budget.
- **Recursion depth limit = 2** — a workflow that produces a meta-meta workflow that produces
  another meta-meta workflow escalates to Claude at depth 3. This prevents runaway abstraction
  spiral. The escalation is itself a `JUDGEMENT` step.

A meta-meta workflow is subject to the same fitness measurement and governance as any other
workflow — otherwise it exhibits Pseudo-AUTO at the meta level.

### Phasing recommendation

Each phase below is a separate plan; this document only asks for agreement on the primitive's
_spec_. Phases are numbered as Phase 17.x for reference.

| Phase | Deliverable                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------ |
| 17.0  | `domain/` + ports + InMemory adapter + WorkflowValidator + acceptance test                             |
| 17.1  | Effect-native runner + EventStore integration + observability                                          |
| 17.2  | Migrate L1 Friction→Fix (smallest loop) onto the primitive; keep `loop-health.sh` as peer until parity |
| 17.3  | Alfred authoring path via `reviewDocumentEdits`; FitnessLedger; L2.13 diversity reserve                |
| 17.4  | TLA+ scheduler spec (`workflow-scheduler.tla`); promote to L0.2 enforcement                            |
| 17.5  | Migrate L2–L7; retire `loop-health.sh`                                                                 |
| 17.6  | `coach-improve-coach-workflows` meta-meta workflow; R9 Pearson check wired to FitnessLedger            |

---

## Part 4 — Open questions for enforcement and implementation

Resolution in follow-up plans; not in scope here. One line each.

- Per Part-2 cell: is the current TYPE judgment correct? Specifically L3 (pseudo-AUTO → real-AUTO via Stryker) and L7 (honest-JUDGEMENT → leave as JUDGEMENT).
- Final workflow schema surface: Effect Schema TS module (AL.7 — no YAML layer) vs Schema-validated YAML with TS types generated? Effect Schema preferred but has authoring-UX tradeoffs for Alfred.
- Storage location: `workflows/` repo root (parallel to `kernel/`, `formal/`) vs `packages/host/workflows/` (Host trust domain, simpler governance)? Implications: who can edit, what CI checks apply.
- Does L4 Supervisor/Monitor become the canonical seed workflow (Phase 17.2 candidate instead of L1)?
- Minimum clue set for each HYBRID cell: what triple of (counter + timeline + drill-link) lets a judge act in <5 minutes?
- Named judges and watch-schedules for JUDGEMENT cells (L6: who checks session-hook staleness? L7: who runs blast-radius analysis?).
- Pre-push failure-blocking vs CI-advisory wiring for the workflow runner: AUTO steps → blocking; HYBRID/JUDGEMENT → surfacing without blocking. Per-step policy required.
- Meta-meta recursion depth limit: 2 proposed above; could be configurable (L3.8 calibration evidence would set the right value).
- Fitness vector dimensions: how is `georgesAcceptanceRate` measured when Georges' work is evaluated by the User, not by a machine? Event-count proxy vs downstream goal-success delta (requires correlating `GoalSucceeded` with the workflow run's session context).
- The 3 tripwire-violating closures (`PAIN-archive.md:938, 948, 958`) and 1 stale-path closure (`:1008`): fix-in-place (L1 fix cycle), or leave as evidence for the L1 workflow's C9 drift-detection step to demonstrate on first run?

---

_No code was changed to produce this document. Verification: `git diff main..HEAD -- scripts/ docs/META-LOOPS.md .github/ lefthook.yml .claude/hooks/ packages/ formal/ workflows/` is empty; only this file appears under `git status`._
