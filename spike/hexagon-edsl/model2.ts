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
} from './hexagon2.ts'

export const architecture = defineWorkspace({
  hexagons: {
    host: {
      entrypoint: { file: 'main.ts', only: 'adapters/driving/http' },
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
        atoms: dependsOn('api'),
        components: dependsOn('hooks', 'atoms'),
        hooks: dependsOn('api'),
      },
      root: 'packages/{name}/src',
    }),
  ],

  trustDomains: [
    trustDomain('monitor', {
      compositionRoot: 'main.ts',
      mustNotReach: ['^packages/host/src/adapters/', '^packages/host/src/domain/'],
      root: 'packages/monitor/src',
    }),
  ],

  packages: ['app', 'backoffice', 'design-system'],

  workspaceRules: [noCircular(), purePackage('design-system'), mutuallyIsolated('app', 'backoffice')],

  // Irreducible rules — no hexagonal abstraction maps cleanly to these
  extra: [
    // Retained for compatibility with verify2 (semantically covered by app/backoffice-components-pure)
    ban('^packages/(app|backoffice)/src/components/', '^packages/(app|backoffice)/src/api/', {
      name: 'no-frontend-component-api-import',
    }),
    ban('^packages/(app|backoffice)/src/', 'useAsyncFetch', { name: 'no-useAsyncFetch-import' }),
    ban('^packages/shared-api/', '^packages/(app|backoffice|design-system|host)/', { name: 'shared-api-pure' }),
    ban('^packages/host/src/', '^packages/host/tests/', { name: 'host-src-no-tests' }),
  ],
})
