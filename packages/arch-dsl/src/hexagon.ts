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
import { compileTrustDomain } from './internal/compileTrustDomain.ts'
import { compileWorkspaceRules } from './internal/compileWorkspace.ts'
import { defaultAllowed } from './internal/defaultAllowed.ts'
import type {
  BanRule,
  Forbidden,
  LayeredPackageEntry,
  MutuallyIsolatedRule,
  NoCircularRule,
  PurePackageRule,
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

// ── Entry point ──────────────────────────────────────────────────────────────

export const defineWorkspace = (def: WorkspaceDef) => {
  const allPackages = [...Object.keys(def.hexagons), ...(def.packages ?? [])]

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

  return {
    allowed: defaultAllowed(),
    allowedSeverity: 'error',
    forbidden,
    options: {
      doNotFollow: { path: 'node_modules' },
      moduleSystems: ['es6', 'cjs'],
      reporterOptions: { text: { highlightFocused: true } },
      tsPreCompilationDeps: true,
    },
  }
}
