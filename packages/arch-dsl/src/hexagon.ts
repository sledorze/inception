/**
 * Public eDSL surface for declaring hexagonal-architecture rules that compile
 * into a dep-cruiser config (`.dependency-cruiser.cjs`). The compile pipeline
 * itself lives under `./internal/` — split by concern (P84):
 *   internal/types.ts            shared shapes
 *   internal/compileHexagon.ts   per-hexagon rules (the big one)
 *   internal/compileWorkspace.ts no-circular / pure-package / mutually-isolated
 *   internal/compileLayers.ts    flat-package layer rules (app, backoffice)
 *   internal/compileTrustDomain  monitor-style out-of-band guards
 *   internal/defaultAllowed.ts   the fixed "allowed" prefix
 *
 * This file is intentionally thin: factories + the `defineWorkspace` entry
 * that orchestrates the compile sub-steps.
 */
import { compileHexagon } from './internal/compileHexagon.ts'
import { compileLayers } from './internal/compileLayers.ts'
import { compileSubDomain } from './internal/compileSubDomain.ts'
import { compileTrustDomain } from './internal/compileTrustDomain.ts'
import { compileWorkspaceRules } from './internal/compileWorkspace.ts'
import { defaultAllowed } from './internal/defaultAllowed.ts'
import type {
  BanRule,
  CrossPackagePermit,
  Forbidden,
  LayeredPackageEntry,
  MutuallyIsolatedRule,
  NoCircularRule,
  PurePackageRule,
  SubDomain,
  TrustDomainEntry,
  WorkspaceDef,
} from './internal/types.ts'

// ── Role factories ───────────────────────────────────────────────────────────

export const pureLeaf = { _role: 'pure-leaf' } as const
export const compositionRoot = { _role: 'composition-root' } as const
export const dependsOn = (...layers: string[]) => ({ _role: 'depends-on' as const, layers })
export const siblingsIsolated = <T extends object>(base: T): T & { _siblingsIsolated: true } => ({
  ...base,
  _siblingsIsolated: true,
})

// ── Workspace rule factories ─────────────────────────────────────────────────

export const noCircular = (): NoCircularRule => ({ _wsKind: 'no-circular' })
export const purePackage = (name: string): PurePackageRule => ({ _wsKind: 'pure-package', name })
export const mutuallyIsolated = (...names: string[]): MutuallyIsolatedRule => ({
  _wsKind: 'mutually-isolated',
  names,
})

export const ban = (
  fromPat: string,
  toPat: string,
  opts: { name: string; comment?: string; exceptFrom?: readonly string[] },
): BanRule => ({
  _wsKind: 'ban',
  comment: opts.comment ?? opts.name,
  exceptFrom: opts.exceptFrom,
  fromPat,
  name: opts.name,
  toPat,
})

// ── Layered-package / trust-domain factories ─────────────────────────────────

export const layeredPackages = (names: string[], def: Omit<LayeredPackageEntry, 'names'>): LayeredPackageEntry => ({
  ...def,
  names,
})

export const trustDomain = (name: string, def: Omit<TrustDomainEntry, 'name'>): TrustDomainEntry => ({ ...def, name })

// ── Deny-by-default permits + sub-domain primitive ──────────────────────────

/**
 * Positive cross-package permit: `from` may import from any of `to`.
 * Deny-by-default (the catch-all `^packages/ → ^packages/` allow was
 * removed — see PAIN `dep-cruiser-allow-by-default-slippage`).
 *
 * Example:
 *   crossPackagePermit('app', ['design-system', 'shared-api'])
 */
export const crossPackagePermit = (
  from: string,
  to: string | readonly string[],
  comment?: string,
): CrossPackagePermit => ({
  _wsKind: 'cross-package-permit',
  comment,
  from,
  to: typeof to === 'string' ? [to] : to,
})

/**
 * Information-hiding boundary for a sub-domain directory. Compiles to:
 *   - `<name>-internals-private`: outside callers can only import
 *     `<path>/index.ts`; `internals` files are private.
 *   - `<name>-concerns-isolated` (when `concerns` is supplied): the listed
 *     concern files cannot cross-import. Composition belongs to the
 *     subdomain's own aggregator.
 *
 * Shared utilities inside the subdomain (anything not in `internals` and
 * not in `concerns`) stay consumable by any concern.
 *
 * Example:
 *   subDomain({
 *     name: 'promotion',
 *     path: 'packages/host/src/domain/promotion',
 *     internals: ['actors.ts', 'time.ts', 'eventLike.ts', 'correlate.ts',
 *                 'types.ts', 'capabilityLifecycle.ts',
 *                 'workingMethodLifecycle.ts', 'grade.ts', 'snapshot.ts'],
 *     concerns: ['capabilityLifecycle.ts', 'workingMethodLifecycle.ts', 'grade.ts'],
 *   })
 */
export const subDomain = (def: Omit<SubDomain, '_wsKind'>): SubDomain => ({ _wsKind: 'sub-domain', ...def })

// ── Entry point ──────────────────────────────────────────────────────────────

export const defineWorkspace = (def: WorkspaceDef) => {
  // Every workspace package surface dep-cruiser scans — hexagons,
  // standalone packages, and trust-domain entries. Used for per-package
  // intra-permits (allowed[]) and workspace-rule emission.
  const allPackages = [
    ...Object.keys(def.hexagons),
    ...(def.packages ?? []),
    ...(def.trustDomains ?? []).map(t => t.name),
  ]

  const forbidden: Forbidden[] = []

  // Extra rules first (they come first in the .cjs — frontend-specific)
  for (const rule of def.extra ?? []) {
    forbidden.push({
      comment: rule.comment,
      from:
        rule.exceptFrom !== undefined && rule.exceptFrom.length > 0 ?
          { path: rule.fromPat, pathNot: rule.exceptFrom as string[] }
        : { path: rule.fromPat },
      name: rule.name,
      severity: 'error',
      to: { path: rule.toPat },
    })
  }

  // Hexagon rules
  for (const [hexName, hexDef] of Object.entries(def.hexagons)) {
    forbidden.push(...compileHexagon(hexName, hexDef))
  }

  // Layered-package rules
  for (const entry of def.layeredPackages ?? []) {
    forbidden.push(...compileLayers(entry))
  }

  // Trust-domain rules
  for (const entry of def.trustDomains ?? []) {
    forbidden.push(...compileTrustDomain(entry))
  }

  // Workspace rules
  forbidden.push(...compileWorkspaceRules(def.workspaceRules, allPackages))

  // Sub-domain information-hiding rules
  for (const sd of def.subDomains ?? []) {
    forbidden.push(...compileSubDomain(sd))
  }

  // Intra-package permits — one per known package. Replaces the broad
  // `dependencyTypes: ['local']` permit that re-opened the deny-by-default
  // hole once tsconfig path resolution was wired (workspace aliases also
  // count as `local` dependencies). Per-package permits use path-based
  // discrimination so cross-package edges must still go through
  // `crossPackagePermits`.
  const intraPermits = allPackages.map(pkg => ({
    comment: `Intra-package imports within @app/${pkg}.`,
    from: { path: `^packages/${pkg}/` },
    to: { path: `^packages/${pkg}/` },
  }))

  // Cross-package permits — positive `allowed[]` entries on top of the
  // narrow defaults from `defaultAllowed()`.
  const crossPermits = (def.crossPackagePermits ?? []).map(p => ({
    comment: p.comment ?? `Cross-package permit: ${p.from} → ${p.to.join(', ')}.`,
    from: { path: `^packages/${p.from}/` },
    to: { path: `^packages/(?:${p.to.join('|')})/` },
  }))

  return {
    allowed: [...defaultAllowed(), ...intraPermits, ...crossPermits],
    allowedSeverity: 'error',
    forbidden,
    options: {
      doNotFollow: { path: 'node_modules' },
      exclude: { path: 'DONOTCOMMIT' },
      moduleSystems: ['es6', 'cjs'],
      reporterOptions: { text: { highlightFocused: true } },
      // PAIN `dep-cruiser-workspace-alias-resolution-gap`: dep-cruiser
      // can't resolve `@app/*` workspace aliases without a paths hint.
      // The root `tsconfig.deps-cruiser.json` exists only for this — it
      // lets cross-package rules actually fire on aliased imports.
      tsConfig: { fileName: 'tsconfig.deps-cruiser.json' },
      tsPreCompilationDeps: true,
    },
  }
}
