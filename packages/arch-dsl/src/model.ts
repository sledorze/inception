import {
  ban,
  compositionRoot,
  defineWorkspace,
  dependsOn,
  layeredPackages,
  mutuallyIsolated,
  noCircular,
  pureLeaf,
  purePackage,
  siblingsIsolated,
  trustDomain,
} from './hexagon.ts'

export const architecture = defineWorkspace({
  // Irreducible rules — no hexagonal abstraction maps cleanly to these
  extra: [
    // Retained for broad-alternation coverage; narrower per-pkg rules are also generated
    ban('^packages/(app|backoffice)/src/components/', '^packages/(app|backoffice)/src/api/', {
      name: 'no-frontend-component-api-import',
    }),
    ban('^packages/(app|backoffice)/src/', 'useAsyncFetch', { name: 'no-useAsyncFetch-import' }),
    ban('^packages/shared-api/', '^packages/(app|backoffice|design-system|host)/', { name: 'shared-api-pure' }),
    ban('^packages/host/src/', '^packages/host/tests/', { name: 'host-src-no-tests' }),

    // P77/P86: routes must go through the application layer — never reach into a
    // driven port directly (skip-the-application leak). New routes (routes/data.ts
    // is the model) follow this from day 1; legacy routes are exempted until they
    // migrate via the L1.4 / tenants application work. New routes get NO exemption.
    ban('^packages/host/src/routes/', '^packages/host/src/ports/driven/', {
      exceptFrom: [
        String.raw`^packages/host/src/routes/admin\.ts$`,
        String.raw`^packages/host/src/routes/goals\.ts$`,
        String.raw`^packages/host/src/routes/sessions\.ts$`,
        String.raw`^packages/host/src/routes/settings\.ts$`,
        String.raw`^packages/host/src/routes/tenants\.ts$`,
        String.raw`^packages/host/src/routes/working-method\.ts$`,
      ],
      name: 'host-routes-no-driven-ports',
    }),
    // e2e tests are black-box — protocol constants belong in @app/shared-api, not host internals (M2)
    ban('^e2e/', '^packages/host/src/adapters/', { name: 'e2e-no-host-adapters' }),
    ban('^e2e/', '^packages/host/src/', { name: 'e2e-no-host-src' }),

    // Phase 18 live-tier substrate — low-coupling-via-services invariants.
    //
    // ProjectedToolRegistry is the registry-side adapter: it must depend on the
    // `ToolBindingProjection` *service*, never on the EventStore directly.
    // Reaching past the projection would re-couple the registry to events and
    // defeat the seam that lets us swap projection strategies / stub in tests.
    ban(
      String.raw`^packages/host/src/adapters/driven/ProjectedToolRegistry\.ts$`,
      String.raw`^packages/host/src/ports/driven/EventStore\.ts$`,
      { name: 'projected-tool-registry-no-eventstore' },
    ),
    // StaticToolBindingProjection is the event-free implementation by design.
    // If a future change starts pulling event-shaped data into it, the right
    // move is to use EventSourcedToolBindingProjection instead — not to weaken
    // the static one. This rule keeps that intent honest.
    ban(
      String.raw`^packages/host/src/adapters/driven/StaticToolBindingProjection\.ts$`,
      String.raw`^packages/host/src/ports/driven/EventStore\.ts$`,
      { name: 'static-tool-binding-projection-no-eventstore' },
    ),
    // The shared registry factory operates on plain `ToolEntry` data. It must
    // stay free of service tags so any future projection (whatever its data
    // source) can hand it a reader without dragging in extra dependencies.
    ban(
      String.raw`^packages/host/src/adapters/driven/helpers/makeToolRegistry\.ts$`,
      String.raw`^packages/host/src/ports/driven/(?!ToolRegistry\.ts$)`,
      { name: 'make-tool-registry-pure' },
    ),

    // 17.4 — workflow-scheduler spec is a pure leaf coupling
    // `formal/lean/WorkflowScheduler.lean` to runtime. Three rules:
    //
    // 1. Pure-leaf: spec internals depend only on sibling domain modules. No
    //    application / adapters / ports / runtime imports.
    ban(
      String.raw`^packages/host/src/domain/workflowSchedulerSpec/`,
      String.raw`^packages/host/src/(application|adapters|ports|runtime)/`,
      { name: 'workflow-scheduler-spec-pure-leaf' },
    ),
    // 2. Encapsulation: outside callers (any `src/` path NOT inside the
    //    spec's own directory) may only import `workflowSchedulerSpec/
    //    index.ts`; internals (`state.ts`, `transitions.ts`, `checkTrace.ts`)
    //    are private. Information-Hiding (Parnas).
    //
    //    Scope limitation: dep-cruise only scans `packages/host/src/` (see
    //    package.json `deps:check`), so this rule enforces the boundary
    //    against other `src/` modules. The black-box-testing convention
    //    (tests reach only `index.ts`, never internals) is audited at
    //    review time, not by dep-cruise.
    ban(
      String.raw`^(?!packages/host/src/domain/workflowSchedulerSpec/).+`,
      String.raw`^packages/host/src/domain/workflowSchedulerSpec/(state|transitions|checkTrace)\.ts$`,
      { name: 'workflow-scheduler-spec-internals-private' },
    ),

    // 17.5 — `domain/promotion/` is the L5 promotion-metrics sub-domain.
    // Same Parnas information-hiding boundary as the workflow-scheduler
    // spec: outside callers go through `index.ts`; internals are private.
    ban(
      String.raw`^(?!packages/host/src/domain/promotion/).+`,
      String.raw`^packages/host/src/domain/promotion/(?!index\.ts$).+\.ts$`,
      { name: 'promotion-internals-private' },
    ),
    // 17.5 — concern isolation inside `domain/promotion/`. The three
    // top-level "concern" modules each own one slice of the snapshot and
    // must not import each other:
    //   - capabilityLifecycle.ts  (capability proposal counts + age)
    //   - workingMethodLifecycle.ts (per-actor WME breakdown)
    //   - grade.ts                (verdict policy)
    // Composition happens in `snapshot.ts` (which is allowed to import
    // both lifecycle modules). Shared primitives — `actors.ts`,
    // `time.ts`, `eventLike.ts`, `correlate.ts`, `types.ts` — are leaf
    // utilities consumed by any concern.
    ban(
      String.raw`^packages/host/src/domain/promotion/(capabilityLifecycle|workingMethodLifecycle|grade)\.ts$`,
      String.raw`^packages/host/src/domain/promotion/(capabilityLifecycle|workingMethodLifecycle|grade)\.ts$`,
      { name: 'promotion-concerns-isolated' },
    ),
  ],

  hexagons: {
    host: {
      entrypoint: { file: 'main.ts', only: 'adapters/driving/http', routes: 'routes' },
      // P86 fractal-hex sub-case c: GeorgesToolkit handlers are split into one
      // file per tool under `adapters/driving/tools/`. Siblings must not
      // cross-import — shared code lives in `tools/helpers/`.
      flatSiblings: [
        { name: 'tools', path: 'adapters/driving/tools' },
        // P86 sub-case d (sagas): application services are flat-file siblings
        // that must not cross-import. The example from the body is
        // `submitGoal` calling `respondToGoal` directly — composition belongs
        // in the route layer or in `application/helpers/` (sub-directory,
        // exempt by construction from the flat-sibling pattern).
        { name: 'application', path: 'application' },
      ],
      layers: {
        adapters: {
          driven: siblingsIsolated(dependsOn('ports')),
          driving: dependsOn('ports'),
        },
        application: dependsOn('ports'),
        domain: pureLeaf,
        ports: {
          driven: pureLeaf,
          driving: pureLeaf,
        },
        runtime: compositionRoot,
      },
      root: 'packages/host/src',
      unitTests: { neverImport: 'adapters' },
    },
  },

  layeredPackages: [
    layeredPackages(['app', 'backoffice'], {
      files: { atoms: 'atoms.ts' },
      layers: {
        api: pureLeaf,
        atoms: dependsOn('api', 'hooks'), // atoms.ts imports hooks/ facade as well as api/ directly
        components: dependsOn('hooks', 'atoms'),
        hooks: dependsOn('api'),
      },
      root: 'packages/{name}/src',
    }),
  ],

  packages: ['app', 'backoffice', 'design-system'],

  trustDomains: [
    trustDomain('monitor', {
      compositionRoot: 'main.ts',
      mustNotReach: ['^packages/host/src/adapters/', '^packages/host/src/domain/'],
      root: 'packages/monitor/src',
    }),
  ],

  workspaceRules: [noCircular(), purePackage('design-system'), mutuallyIsolated('app', 'backoffice')],
})
