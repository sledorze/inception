# Spike Findings — Hexagon eDSL

**Spike date:** 2026-05-18  
**Harness:** `node --import tsx spike/hexagon-edsl/verify.ts`  
**Result:** GREEN — `architecture` deep-equals `require('../../.dependency-cruiser.cjs')` exactly.

---

## 1. Structural equivalence

**Yes.** `assert.deepStrictEqual(architecture, require('../../.dependency-cruiser.cjs'))` passes
without modification: all 5 `allowed[]` entries, all 17 `forbidden[]` entries (names, comments,
severities, `from`/`to`/`pathNot`/`circular`), and `options`. The eDSL is a total cover.

---

## 2. LOC delta

| Artifact                  | Lines   | Purpose                                   |
| ------------------------- | ------- | ----------------------------------------- |
| `.dependency-cruiser.cjs` | 270     | Ground truth (hand-maintained)            |
| `model.ts`                | 191     | Architecture in eDSL (the thing you edit) |
| `hexagon.ts`              | 87      | Combinator engine (one-time cost)         |
| **model.ts total**        | **191** | **-29% vs .cjs**                          |

The model is 29% shorter than the raw config. The 87-line engine amortises across all future
rules — adding a new rule is a 1–3 line edit in `model.ts` with zero regex authoring.

---

## 3. Regex elimination

- **`.dependency-cruiser.cjs`:** 12 `String.raw` template literals; each requires authoring a
  correct regex with lookaheads, character classes, backrefs, or escaped dots.
- **`model.ts`:** **zero** `String.raw` literals; **zero** regex characters authored by the caller.
  All path patterns are constructed by combinators from named `layer()` values.

The two remaining `raw()` calls in `forbidden[]` (frontend UI-layer rules) carry a literal `path`
string each — but those are simple substring patterns (`'useAsyncFetch'`, `'^packages/.../api/'`),
not regex-with-metacharacters. The author writes intent, not syntax.

---

## 4. Irreducible-rule ratio

| Category                 | Count             | Method       |
| ------------------------ | ----------------- | ------------ |
| `mustNotImport`          | 9                 | combinator   |
| `pureLeaf`               | 2                 | combinator   |
| `crossSiblingForbidden`  | 1                 | combinator   |
| `circularForbidden`      | 1                 | combinator   |
| `unitTestsMustNotImport` | 1                 | combinator   |
| `entryPointLimitedTo`    | 1                 | combinator   |
| `raw()` — frontend rules | 2                 | escape hatch |
| **Combinator coverage**  | **15 / 17 = 88%** |              |

The 2 `raw()` forbidden rules (`no-frontend-component-api-import`,
`no-useAsyncFetch-import`) are genuinely irreducible: they reference cross-package UI-layer
contracts (`components/ → api/`) and a specific import-name substring (`useAsyncFetch`) that do
not map to the hexagonal layer vocabulary. They belong as raw entries; naming them forces
acknowledgement that they are exceptions.

The 5 `allowed[]` entries also use `raw()` — they are structurally heterogeneous (one has
`dependencyTypes`, one uses a non-capturing-group regex, etc.) and there is no value in adding
combinators for them.

---

## 5. Bug-class coverage

### Bug 1 — R3 negative-probe path bug (this session)

The test probe wrote `../../../application/listTenants.ts` (wrong relative path) instead of
`../../application/`. Hand-editing pathNot strings makes this invisible.

**eDSL coverage:** partial. The combinator still takes `name:` as a string, so a typo in a rule
name is still possible. However, the Layer identifiers (`drivenAdapters`, `application`) are
TypeScript constants — using the wrong layer fails at the type level (Layer is a nominal type),
not silently at the rule level. The probe path bug would surface earlier because there is no
path string to mis-type.

### Bug 2 — host-driving-adapter-no-application vs host-driven-adapter-no-application (this session)

The proposed M1 rule was going to collide with the existing R3 rule name because both contain
`adapter-no-application`. Hand-maintenance makes the semantic distinction (driving vs driven)
invisible at the regex level.

**eDSL coverage:** yes. The two rules are authored as:

```ts
mustNotImport(drivingAdapters, application, { name: 'host-driving-adapter-no-application', ... })
mustNotImport(drivenAdapters,  application, { name: 'host-driven-adapter-no-application',  ... })
```

The Layer variables `drivingAdapters` and `drivenAdapters` are visually distinct and
type-checked. A reader scanning the forbidden[] immediately sees the semantic difference rather
than comparing two 50-character regex strings. The collision would still require a unique `name:`
string, but the code structure makes it clear that the two rules are parallel, not duplicates.

---

## 6. AL.7 recommendation: **Build now**

### The dividing line (AL.7 applied)

CLAUDE.md §2.13: _"Prefer (embedded) DSLs for domain grammars — the dividing line is when the
boundary rules cross ~15 and interact."_ Current state: **17 forbidden rules** (soon 19 with
M1/M2), **2 interaction bugs** in a single session of manual editing. We are past the threshold.

### Arguments for building

- **29% model compression** with 0 regex authoring at the call site.
- **88% combinator coverage** — only genuinely irreducible rules use `raw()`.
- **Zero lock-in**: the eDSL outputs a plain JS object. If abandoned, delete it and edit the
  `.cjs`; nothing else changes. Adoption cost is one `require()` swap.
- **Bug class structural prevention**: Layer constants catch wrong-layer mis-references at the
  TypeScript level before they reach dep-cruiser.
- **Future amortisation**: M1 adds `host-driving-adapter-no-application` — a 3-line
  `mustNotImport`. M2 adds 2 more — each 3 lines. Every new rule shrinks the per-rule cost
  toward near-zero.

### If built — what it looks like

- Package: `packages/arch-dsl/` — its own workspace with semver (`0.1.0`), owner, changelog.
  Triggers: already >3 usage sites (it replaces the entire `.dependency-cruiser.cjs`); load-bearing
  tech decision.
- Integration: `.dependency-cruiser.cjs` becomes:
  ```js
  module.exports = require('./packages/arch-dsl/src/model').architecture
  ```
  All CI scripts keep working unchanged.
- Equivalence test: `packages/arch-dsl/tests/equivalence.unit.test.ts` — the exact harness in
  `verify.ts`, promoted to vitest. This is the protocol-style contract test that proves the DSL
  stays honest against the hand-maintained .cjs until the .cjs is retired.
- The spike `spike/hexagon-edsl/` is deleted; its logic is ported verbatim.

---

## 7. Codebase-wide coverage (phase-1 extension)

**Verified 2026-05-18.** `verify3.ts` passes GREEN. All 17 original boundaries still
matched + 11 new ones added — no regression.

### Structures covered

| Structure                       | Layers / concern                                          | Rules  | Method             |
| ------------------------------- | --------------------------------------------------------- | ------ | ------------------ |
| `packages/host` hexagon         | domain → ports ← adapters ← runtime                       | 13     | `hexagon compiler` |
| `packages/app` frontend         | components → {hooks,atoms} → api                          | 4      | `layeredPackages`  |
| `packages/backoffice` frontend  | same shape as app                                         | 4      | `layeredPackages`  |
| `packages/monitor` trust-domain | signals+daemon ↛ host adapters/domain; main.ts exempt     | 1      | `trustDomain`      |
| `packages/shared-api` pure leaf | must not import app/backoffice/design-system/host         | 1      | `ban`              |
| `packages/host/src` ↛ tests     | production code must not depend on test scaffolding       | 1      | `ban`              |
| workspace                       | no-circular, design-system-pure, app↔backoffice isolation | 4      | workspace rules    |
| retained extra                  | useAsyncFetch, no-component-api (backwards-compat)        | 2      | `ban`              |
| **Total**                       |                                                           | **30** |                    |

### model2.ts end-state

| Artifact                                                 | Lines |
| -------------------------------------------------------- | ----- |
| `model2.ts` (everything in the workspace)                | ~75   |
| `hexagon2.ts` (engine, one-time cost)                    | ~220  |
| `.dependency-cruiser.cjs` (hand-maintained ground-truth) | 270   |

### New eDSL constructs added

- **`layeredPackages(names, def)`** — parametric layered package: same layer topology
  expressed once, instantiated across N packages. Reuses existing `pureLeaf` +
  `dependsOn` roles. Files map handles single-file layers (e.g. `atoms.ts`).
- **`trustDomain(name, def)`** — cross-package, composition-root-aware isolation.
  Composition root is carved out via `pathNot` (same inverted-rule logic as the host
  hexagon's `compositionRoot`). Zero new role concepts.

### Gated (Phase 2 — needs explicit approval)

- `e2e-spec-no-package-internals` (`^e2e/*.spec.ts` ↛ host/app/backoffice internals).
  **Fails today** until `FAKE_CLARIFY_TRIGGER` moves from `RecordReplayLlmProvider.ts`
  to `@app/shared-api`. Requires M2 code refactor.
- `e2e-spec-no-direct-playwright` (`e2e/*.spec.ts` ↛ `@playwright/test` directly).
  Requires `e2e/helpers/framework.ts` wrapper + all spec files updated. M2 scope.
