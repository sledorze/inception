/**
 * The fixed "allowed" prefix every compiled dep-cruiser config inherits.
 * These entries let through workspace-internal imports and node/npm deps;
 * the compiler then layers `forbidden[]` carve-outs on top.
 */
export const defaultAllowed = (): { comment: string; from: object; to: object }[] => [
  {
    comment: 'Any workspace file may use npm deps or Node built-ins.',
    from: {} as object,
    to: { path: '^(?:node_modules/|node:|[a-zA-Z@])' },
  },
  {
    comment: 'Relative imports within a package are always allowed.',
    from: { path: '^packages/' },
    to: { dependencyTypes: ['local'] },
  },
  {
    comment: 'Cross-workspace package imports are allowed; forbidden[] carves out denials.',
    from: { path: '^packages/' },
    to: { path: '^packages/' },
  },
  {
    comment: 'App and backoffice internals.',
    from: { path: '^packages/(app|backoffice)/src/' },
    to: { path: '^packages/(app|backoffice)/src/' },
  },
  {
    comment: 'e2e and scripts are top-level tooling with broad access.',
    from: { path: '^(e2e|scripts)/' },
    to: { path: '^(e2e|scripts|packages)/' },
  },
]
