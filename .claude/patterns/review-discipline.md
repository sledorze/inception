# Review discipline — recurring trigger questions

Apply on every PR / refactor / fix **before claiming done**. Each question
demands a mechanical witness, not an opinion. Reviews compound: each pass
surfaces a gap the prior pass couldn't see.

These triggers are the source of (and mirror) the corresponding feedback
memories under `~/.claude/projects/-workspaces-inception/memory/`.

## The seven triggers

### 1. Where's the white lie?

Re-read the summary against the diff. Mark any claim true only under a
hidden scope ("CI catches X" when CI config excludes the path; "100%
coverage" when only some modules were measured; "even the flaky tests pass
now" when the flake is unrelated). Either remove the claim or widen the
scope to make it true.

Watchwords: **"even" / "fully" / "all" / "100%" / "always" / "never"** —
flag each and audit.

### 2. Where is this enforced?

For every architectural rule introduced or relied on, name the mechanical
check that fails when the rule is violated. Strength ordering, strongest
first:

1. Type system (compile-time impossible)
2. Custom oxlint rule (editor + pre-commit + CI + fixture)
3. dep-cruiser ban (boundary check)
4. Test (must run in changed-file scope)

If none of the above, the rule is documentation, not enforcement — and
the claim must be downgraded.

### 3. Did I watch the guard fire?

Never trust a new rule by inspection. Inject a synthetic violation (revert
an import, drop a method, flip a condition) and confirm the check rejects
it by **name**. Restore. The probe is the only proof the guard is wired.

A probe that doesn't trigger when expected has nearly always been
mis-targeted (e.g. inserted into a comment block, tree-shaken import) —
fix the probe before concluding the rule is broken.

### 4. Which named principle is this?

"Cleaner" is not a review note. Cite the named principle in the diff
discussion:

- **SOLID** — S/O/L/I/D individually, not as a slogan.
- **Demeter** — talk to immediate collaborators only.
- **Late binding via services** — depend on a service tag, resolve per
  call, not per construction.
- **Low coupling** — depend on the smallest sufficient interface.
- **Feature envy** — move the function to where its data lives.
- **Separation of concerns** — one file = one concern.
- **L2.6 single promoter** — only Claude promotes; other actors propose.

Conflicting principles (e.g. SRP says split / split-on-need says hold)
must be named _both_ and resolved explicitly.

### 5. Was this split on need?

A new file requires:

- ≥2 real consumers, **or**
- 1 consumer + a clarifying domain reason (Liskov substitution point,
  Tier-1 boundary, port).

If neither: inline it. "Just in case" splits create cognitive load that
no future reader recoups. After any refactor, check `pnpm knip` — orphan
exports / unused helpers are pre-fragmentation in disguise.

### 6. What would an outside expert say about the fit with the SPEC?

Beyond local code quality: which load-bearing Law does this touch?
Walk the relevant ones:

- **L0.2** — formal where Tier-1.
- **L0.3** — `Authenticated` event on every login; never the token.
- **L0.5** — Kernel cold.
- **L1.3** — code-over-data wall (only `runScript` touches raw data).
- **L2.4** — coverage ratchet (never lower).
- **L2.6** — single promoter (Claude).
- **L2.14** — hex contracts; protocol test parametrised over adapters.
- **L3.4** — idle budget.
- **L3.7** — Monitor cross-check; `SupervisorDivergence` on disagreement.
- **L3.10** — Tier-1 needs ≥1 enforcement outside Host trust domain.
- **AL.5** — trust by absence (safety claim ⇒ enforcement, not aspiration).
- **AL.7** — adopt/integrate over reinvent.

Where the diff strains a Law: name the strain and the PAIN/TODO that
owns the next pass. Never silently absorb the gap.

Expert clusters worth invoking (per `docs/EXPERTS.md` + plans):

- **Armstrong / Kay / Alexander** — living substrate, hot-swap.
- **Helland / Young / Vernon / Kleppmann** — event sourcing, projections.
- **Cockburn / Martin** — hex + SOLID.
- **Hardy / Bengio** — inviolable kernel, capabilities.
- **Ostrom** — polycentric oversight.
- **Lamport / Hoare / Liskov** — formal protocols; see note below.

**Formal verification standard for critical protocols.** Any protocol touching a
load-bearing Law (L0.2, L1.3, L1.8, L2.6) with >2 states or >2 actors must have
a three-layer guarantee — not just tests:

1. **Lean or TLA+ spec** in `formal/` proving the safety/liveness invariants over
   all reachable states (not just tested paths).
2. **TS projection** of the transition relation in
   `packages/host/src/domain/<spec>Spec.ts`.
3. **Conformance test** in `packages/host/tests/integration/<spec>Conformance.integration.test.ts`
   that drives the real adapter and asserts the emitted trace satisfies the spec —
   plus a synthetic bad-trace case that must fire.

This is how `dependency_respected` and `progress_well_founded` are guaranteed for the
workflow scheduler. See `docs/formal-methods-primer.md` for a plain-language
explanation of the technique and its limits.

### 7. What did this round NOT advance?

Every PAIN closure body, every PR summary, every "done" claim must
include a _Scope of this closure_ / _What's left_ section that names:

- the deferred work,
- the PAIN/TODO id that owns it.

A "fully done" claim with no named deferral is almost always wrong for
non-trivial work. Silent gaps regress invisibly.

**Enforced via `commit-msg` hook** (`review-discipline-deferred-scope`
in `lefthook.yml`): `feat:` and `refactor:` commit messages must contain
one of the markers — `Scope:`, `Deferred:`, `What's left:`, `Out of
scope`, `Not …yet`, `follow-up`, `deferral`. Use `Deferred: none` if the
commit truly leaves nothing. Verified to fire on synthetic violations.

When the same gap reappears unnamed across three PRs, **promote** it
further: add a dep-cruiser rule, a new prescriptive pattern, or
escalate to a PAIN.

## How to use

- **Self-review checklist.** Walk the seven before posting a summary or
  marking a TODO complete. One concrete sentence per trigger.
- **PR description template.** Add `## Review triggers` with one-line
  answers; a `?` or "n/a" is a deferred item.
- **Three-strikes promotion.** Same trigger fires three sessions in a
  row → encode it (hook, lint rule, dep-cruiser ban). The triggers
  themselves are working; the _recurrence_ is the signal that the
  behaviour upstream of them isn't.

## Cross-references

- `~/.claude/projects/-workspaces-inception/memory/feedback_review_triggers.md`
  (umbrella memory; per-trigger atomic memories link from there)
- `.claude/patterns/cycle-hunt.md` — proactive waste scan, run alongside
  the triggers at end of slice/phase.
- `docs/SPEC.md` §3 (Laws) + Appendix A (vocabulary) — the spec lens
  for trigger #6.
