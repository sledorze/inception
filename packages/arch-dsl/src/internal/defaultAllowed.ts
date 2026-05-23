/**
 * The deny-by-default "allowed" prefix. Each compiled dep-cruiser config
 * extends this with:
 *   - Per-package intra permits (emitted by `defineWorkspace` from the
 *     known package list).
 *   - Cross-package permits declared via `crossPackagePermit`.
 *
 * Anything not matched is denied (subject to `forbidden[]` carve-outs).
 *
 * Deliberately narrow:
 *   - npm + Node built-ins (everyone uses these).
 *   - e2e + scripts are top-level tooling with broad access.
 *
 * Notable removals (PAINs `dep-cruiser-allow-by-default-slippage` +
 * `dep-cruiser-workspace-alias-resolution-gap`):
 *   - The catch-all `^packages/ → ^packages/` permit.
 *   - The `app/backoffice` ↔ `app/backoffice` cross-package permit.
 *   - The broad `dependencyTypes: ['local']` permit. Once tsconfig
 *     path resolution is enabled, `@app/<other-pkg>/...` imports
 *     resolve to local files too — keeping that permit would re-open
 *     the deny-by-default hole. Per-package intra permits replace it.
 */
export const defaultAllowed = (): { comment: string; from: object; to: object }[] => [
  {
    comment:
      'Any workspace file may use Node built-ins or npm dependencies. ' +
      'Narrowed to exclude `@app/*` (workspace aliases) — those must go through ' +
      '`crossPackagePermit` so the deny-by-default contract is preserved.',
    from: {} as object,
    to: { path: '^(?:node_modules/|node:|(?!@app/|packages/)[a-zA-Z@])' },
  },
  {
    comment: 'e2e and scripts are top-level tooling with broad access.',
    from: { path: '^(e2e|scripts)/' },
    to: { path: '^(e2e|scripts|packages)/' },
  },
]
