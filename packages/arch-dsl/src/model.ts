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
    // e2e tests are black-box — protocol constants belong in @app/shared-api, not host internals (M2)
    ban('^e2e/', '^packages/host/src/adapters/', { name: 'e2e-no-host-adapters' }),
    ban('^e2e/', '^packages/host/src/', { name: 'e2e-no-host-src' }),
  ],

  hexagons: {
    host: {
      entrypoint: { file: 'main.ts', only: 'adapters/driving/http', routes: 'routes' },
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
