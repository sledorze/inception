import {
  ban,
  compositionRoot,
  crossPackagePermit,
  defineWorkspace,
  dependsOn,
  layeredPackages,
  mutuallyIsolated,
  noCircular,
  pureLeaf,
  purePackage,
  siblingsIsolated,
  subDomain,
  trustDomain,
} from './hexagon.ts'

export const architecture = defineWorkspace({
  // Deny-by-default cross-package permits. The catch-all
  // `^packages/ → ^packages/` allow in `defaultAllowed.ts` is gone; every
  // cross-package edge must be declared here.
  crossPackagePermits: [
    crossPackagePermit('app', ['design-system', 'shared-api']),
    crossPackagePermit('backoffice', ['design-system', 'shared-api']),
    // Monitor is a separate trust domain — the `trustDomains` entry below
    // forbids it from reaching host adapters/domain. This permit opens
    // the legitimate channel (host ports + application + the composition-
    // root entry point) within those forbidden constraints.
    crossPackagePermit('monitor', ['host']),
  ],

  // Irreducible rules — patterns the layered/hexagon/subDomain primitives
  // can't naturally express. Audited after PAIN
  // `dep-cruiser-allow-by-default-slippage`: rules captured by the DSL are
  // removed (see workspaceRules below for `purePackage('shared-api')`).
  extra: [
    ban('^packages/(app|backoffice)/src/', 'useAsyncFetch', { name: 'no-useAsyncFetch-import' }),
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

    // P-infra-coupling-detection: domain, application, and ports must not import
    // I/O-bound infrastructure (file-system, process-spawning, storage) directly.
    // Those concerns belong exclusively in driven adapters.
    // node:crypto is intentionally excluded — it is pure computation (no I/O) and
    // is already in use across domain/ports/application for hashing/signing.
    // P-infra-coupling-detection: domain, application, and ports must not import
    // I/O-bound infrastructure (file-system, process-spawning, storage) directly.
    // Those concerns belong exclusively in driven adapters.
    // node:crypto is intentionally excluded — it is pure computation (no I/O) and
    // is already in use across domain/ports/application for hashing/signing.
    // Note: dep-cruiser resolves 'node:fs' → 'fs' and 'node:child_process' → 'child_process'.
    ban(String.raw`^packages/host/src/(domain|application|ports)/`, String.raw`^(fs|child_process)$`, {
      name: 'no-infra-import-outside-adapters',
    }),

    // 17.4 — workflow-scheduler spec is a pure leaf coupling
    // `formal/lean/WorkflowScheduler.lean` to runtime. The
    // information-hiding half of this constraint (internals-private) is
    // now expressed via the `subDomain` primitive below; only the
    // pure-leaf restriction lives as a stand-alone ban (it isn't a
    // generic information-hiding pattern — it's specific to this
    // sub-domain's role as a formal-spec coupling).
    ban(
      String.raw`^packages/host/src/domain/workflowSchedulerSpec/`,
      String.raw`^packages/host/src/(application|adapters|ports|runtime)/`,
      { name: 'workflow-scheduler-spec-pure-leaf' },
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

  packages: ['app', 'backoffice', 'design-system', 'shared-api'],

  // Sub-domain information-hiding boundaries (PAIN
  // `dep-cruiser-allow-by-default-slippage`): captures the Parnas pattern
  // previously hand-rolled as `<name>-internals-private` + `<name>-concerns-
  // isolated` ban pairs. Each entry compiles to those rules — see
  // `internal/compileSubDomain.ts`.
  subDomains: [
    // Internals-private only — no concern siblings to isolate.
    subDomain({
      internals: ['state.ts', 'transitions.ts', 'checkTrace.ts'],
      name: 'workflow-scheduler-spec',
      path: 'packages/host/src/domain/workflowSchedulerSpec',
    }),
    // L5 promotion-metrics sub-domain (TODO 17.5). `index.ts` is the only
    // public face; `concerns` cannot cross-import (composition happens in
    // `snapshot.ts`, which is not in the concerns list).
    subDomain({
      concerns: ['capabilityLifecycle.ts', 'workingMethodLifecycle.ts', 'grade.ts'],
      internals: [
        'actors.ts',
        'capabilityLifecycle.ts',
        'correlate.ts',
        'eventLike.ts',
        'grade.ts',
        'snapshot.ts',
        'time.ts',
        'types.ts',
        'workingMethodLifecycle.ts',
      ],
      name: 'promotion',
      path: 'packages/host/src/domain/promotion',
    }),
  ],

  trustDomains: [
    trustDomain('monitor', {
      compositionRoot: 'main.ts',
      mustNotReach: ['^packages/host/src/adapters/', '^packages/host/src/domain/'],
      root: 'packages/monitor/src',
    }),
  ],

  workspaceRules: [
    noCircular(),
    purePackage('design-system'),
    purePackage('shared-api'),
    mutuallyIsolated('app', 'backoffice'),
  ],
})
