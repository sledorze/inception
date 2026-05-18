import {
  circularForbidden,
  compile,
  crossSiblingForbidden,
  entryPointLimitedTo,
  layer,
  mustNotImport,
  pureLeaf,
  raw,
  unitTestsMustNotImport,
  workspaces,
} from './hexagon.ts'

// ── Named layers ──────────────────────────────────────────────────────────────

const domain = layer('^packages/host/src/domain/')
const application = layer('^packages/host/src/application/')
const ports = layer('^packages/host/src/ports/')
const adapters = layer('^packages/host/src/adapters/')
const drivingAdapters = layer('^packages/host/src/adapters/driving/')
const drivenAdapters = layer('^packages/host/src/adapters/driven/')
const runtime = layer('^packages/host/src/runtime/')
const drivingPorts = layer('^packages/host/src/ports/driving/')
const drivenPorts = layer('^packages/host/src/ports/driven/')
const httpAdapters = layer('^packages/host/src/adapters/driving/http/')
const hostNonAdapterSrc = layer('^packages/host/src/(?!adapters/)')
const designSystem = layer('^packages/design-system/')
const appSrc = layer('^packages/app/src/')
const backofficeSrc = layer('^packages/backoffice/src/')

const MAIN_TS = String.raw`^packages/host/src/main\.ts$`
const DRIVEN_PARENT = '^packages/host/src/adapters/driven/'

// ── Architecture definition ───────────────────────────────────────────────────

export const architecture = compile({
  allowed: [
    raw({
      comment: 'Any workspace file may use npm deps or Node built-ins. Specific bans live in forbidden[].',
      from: {},
      to: { path: '^(?:node_modules/|node:|[a-zA-Z@])' },
    }),
    raw({
      comment: 'Relative imports within a package are always allowed.',
      from: { path: '^packages/' },
      to: { dependencyTypes: ['local'] },
    }),
    raw({
      comment: 'Cross-workspace package imports are allowed; forbidden[] carves out denials.',
      from: { path: '^packages/' },
      to: { path: '^packages/' },
    }),
    raw({
      comment: 'App and backoffice internals.',
      from: { path: '^packages/(app|backoffice)/src/' },
      to: { path: '^packages/(app|backoffice)/src/' },
    }),
    raw({
      comment: 'e2e and scripts are top-level tooling with broad access.',
      from: { path: '^(e2e|scripts)/' },
      to: { path: '^(e2e|scripts|packages)/' },
    }),
  ],

  forbidden: [
    // raw() — frontend-specific; no standard layer maps to these UI-layer contracts
    raw({
      comment: 'Components must not import api/ directly — use hooks/ as the mediation layer (P36/P37).',
      from: { path: '^packages/(app|backoffice)/src/components/' },
      name: 'no-frontend-component-api-import',
      severity: 'error' as const,
      to: { path: '^packages/(app|backoffice)/src/api/' },
    }),
    raw({
      comment: 'Frontend components must not import useAsyncFetch — use @effect/atom-react + atoms.ts instead.',
      from: { path: '^packages/(app|backoffice)/src/' },
      name: 'no-useAsyncFetch-import',
      severity: 'error' as const,
      to: { path: 'useAsyncFetch' },
    }),

    mustNotImport(designSystem, workspaces(['app', 'backoffice', 'host']), {
      comment:
        'packages/design-system is a pure leaf — it must not import from app, backoffice, or host. ' +
        'Mirrors host-domain-pure. Component primitives must be dependency-free workspace peers.',
      name: 'design-system-pure',
    }),

    mustNotImport(hostNonAdapterSrc, adapters, {
      comment:
        'L2.14: domain, application, and ports must not import from adapters. ' +
        'Adapters implement ports; callers depend on ports only. ' +
        'Layer composition (runtime wiring) lives in runtime/bind.ts (SPEC §2.14).',
      fromNot: [runtime.path, MAIN_TS],
      name: 'host-no-adapter-import',
    }),

    mustNotImport(drivingAdapters, drivenAdapters, {
      comment:
        'L2.14: Driving adapters (UserGateway, ObservabilityGateway impls) must not ' +
        'import driven adapters (EventStore impl, LlmProvider impl, etc.) directly. ' +
        'Cross-adapter wiring goes through Layer composition at runtime.',
      name: 'host-driving-no-driven-adapter',
    }),

    pureLeaf(domain, [ports, adapters, runtime, application], {
      comment:
        'Domain is a pure leaf: no imports from ports, adapters, runtime, or application. ' +
        'Domain types (schemas, value objects) may be referenced by ports and application — not the reverse.',
      name: 'host-domain-pure',
    }),

    pureLeaf(application, [adapters, runtime], {
      comment:
        'Application services (Effect.gen orchestrations) depend on ports only — never adapters or runtime. ' +
        'This is the impureim sandwich outer shell; adapters are injected at runtime via Layer.',
      name: 'host-application-pure',
    }),

    mustNotImport(ports, adapters, {
      comment: 'Port interfaces declare contracts; they must not import any adapter.',
      name: 'host-ports-no-adapters',
    }),

    crossSiblingForbidden(DRIVEN_PARENT, {
      comment:
        'Driven adapters must not import each other. Parametric on adapters/driven/<name>/. ' +
        'Cross-adapter composition goes through Layer merging at runtime.',
      name: 'host-no-cross-driven-adapter',
    }),

    circularForbidden({
      comment: 'Circular imports violate the Acyclic Dependencies Principle. Error not warn.',
    }),

    unitTestsMustNotImport(adapters, {
      comment:
        'Unit tests must drive the system through ports (Context.Service), ' +
        'not by importing adapter files directly. ' +
        'Only integration tests and protocol tests may reference adapters.',
      name: 'host-unit-tests-no-adapters',
    }),

    entryPointLimitedTo(MAIN_TS, adapters, httpAdapters, {
      comment:
        'main.ts is a thin HTTP entrypoint — it may import adapters only from ' +
        'adapters/driving/http/ (guards + response helpers, P75). All other ' +
        'adapter wiring goes through runtime/bind.ts (SPEC §2.14).',
      name: 'host-main-only-http-guards',
    }),

    mustNotImport(drivenPorts, drivingPorts, {
      comment:
        'Driven ports (Host calls out: EventStore, LlmProvider, …) must not import ' +
        'driving ports (calls in: AuthGateway, ObservabilityGateway). The two port ' +
        'families are independent contracts; coupling them collapses the hexagon.',
      name: 'host-driven-port-no-driving-port',
    }),

    mustNotImport(drivenAdapters, application, {
      comment:
        'Driven adapters implement outbound ports — they must not import application ' +
        'services. Orchestration depends on driven ports, never the reverse (L2.14).',
      name: 'host-driven-adapter-no-application',
    }),

    mustNotImport(appSrc, backofficeSrc, {
      comment:
        'packages/app (end-user chat) must not import packages/backoffice (admin). ' +
        'Shared code goes through @app/shared-api or @app/design-system.',
      name: 'app-no-backoffice',
    }),

    mustNotImport(backofficeSrc, appSrc, {
      comment:
        'packages/backoffice (admin) must not import packages/app (end-user chat). ' +
        'Shared code goes through @app/shared-api or @app/design-system.',
      name: 'backoffice-no-app',
    }),

    mustNotImport(ports, application, {
      comment:
        'Port interfaces are contracts — they must not import application services. ' +
        'Application depends on ports; ports depend only on domain (L2.14).',
      name: 'host-ports-no-application',
    }),
  ],
})
