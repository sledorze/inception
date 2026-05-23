/**
 * The deny-by-default "allowed" prefix. Each compiled dep-cruiser config
 * starts from these entries and extends them with positive cross-package
 * permits declared in the DSL via `crossPackagePermit`. Anything not
 * matched is denied (subject to `forbidden[]` carve-outs).
 *
 * Deliberately narrow:
 *   - npm + Node built-ins (everyone uses these).
 *   - Relative imports within a package (intra-package).
 *   - e2e + scripts are top-level tooling with broad access.
 *
 * Notable removals (PAIN `dep-cruiser-allow-by-default-slippage`):
 *   - The catch-all `^packages/ → ^packages/` permit. Cross-package
 *     edges must now be declared explicitly via
 *     `crossPackagePermit('source', ['target', …])`.
 *   - The `app/backoffice` ↔ `app/backoffice` cross-package permit;
 *     `mutuallyIsolated('app', 'backoffice')` already forbids the
 *     cross-direction, and intra-package imports are handled by the
 *     relative-imports permit above.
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
    comment: 'e2e and scripts are top-level tooling with broad access.',
    from: { path: '^(e2e|scripts)/' },
    to: { path: '^(e2e|scripts|packages)/' },
  },
]
