/**
 * Internal types and primitives shared across the arch-dsl compiler.
 * Public eDSL surface lives in `../hexagon.ts`; this module is implementation
 * detail (the `internal/` directory name signals it).
 */

// ── Forbidden rule shape ─────────────────────────────────────────────────────

export interface Forbidden {
  comment: string
  from: object
  name: string
  severity: 'error'
  to: object
}

// ── Role descriptors ─────────────────────────────────────────────────────────

export interface LayerRole {
  _role: string
  layers?: string[]
}

// ── Hexagon definitions ──────────────────────────────────────────────────────

export interface HexDef {
  root: string
  layers: Record<string, unknown>
  entrypoint?: { file: string; only: string; routes?: string }
  unitTests?: { neverImport: string }
  // Mini-hex sub-folders that need flat-sibling isolation (P86 fractal-hex):
  // each entry generates a `${hexName}-no-cross-${name}` rule barring `<path>/X.ts`
  // from importing `<path>/Y.ts`. Shared code goes under `<path>/<subdir>/`.
  flatSiblings?: { name: string; path: string }[]
}

// ── Layered-package definitions ──────────────────────────────────────────────

export interface LayeredPackageEntry {
  names: string[]
  root: string // 'packages/{name}/src'; {name} is substituted per package
  files?: Record<string, string> // layer key → single-file override
  layers: Record<string, LayerRole>
}

// ── Trust-domain definitions ─────────────────────────────────────────────────

export interface TrustDomainEntry {
  name: string
  root: string
  compositionRoot: string // filename; may import the mustNotReach set
  mustNotReach: string[] // forbidden to-path patterns
}

// ── Workspace rule descriptors (return shapes of the public factories) ──────

export interface NoCircularRule {
  _wsKind: 'no-circular'
}
export interface PurePackageRule {
  _wsKind: 'pure-package'
  name: string
}
export interface MutuallyIsolatedRule {
  _wsKind: 'mutually-isolated'
  names: string[]
}
export type WorkspaceRule = NoCircularRule | PurePackageRule | MutuallyIsolatedRule

export interface BanRule {
  _wsKind: 'ban'
  comment: string
  exceptFrom?: readonly string[]
  fromPat: string
  name: string
  toPat: string
}

// ── Workspace ────────────────────────────────────────────────────────────────

export interface WorkspaceDef {
  hexagons: Record<string, HexDef>
  packages?: string[]
  layeredPackages?: LayeredPackageEntry[]
  trustDomains?: TrustDomainEntry[]
  workspaceRules: WorkspaceRule[]
  extra?: BanRule[]
}

// ── Shared helpers ───────────────────────────────────────────────────────────

export const p = (root: string, ...subs: string[]): string => `^${root}/${subs.join('/')}/`

export const isRole = (d: unknown): d is { _role: string } => typeof d === 'object' && d !== null && '_role' in d
