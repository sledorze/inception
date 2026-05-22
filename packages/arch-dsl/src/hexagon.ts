// ── Role types ────────────────────────────────────────────────────────────────
export const pureLeaf = { _role: 'pure-leaf' } as const
export const compositionRoot = { _role: 'composition-root' } as const
export const dependsOn = (...layers: string[]) => ({ _role: 'depends-on' as const, layers })
export const siblingsIsolated = <T extends object>(base: T): T & { _siblingsIsolated: true } => ({
  ...base,
  _siblingsIsolated: true,
})

// ── Workspace rule factories ───────────────────────────────────────────────────
export const noCircular = () => ({ _wsKind: 'no-circular' as const })
export const purePackage = (name: string) => ({ _wsKind: 'pure-package' as const, name })
export const mutuallyIsolated = (...names: string[]) => ({ _wsKind: 'mutually-isolated' as const, names })
export const ban = (
  fromPat: string,
  toPat: string,
  opts: { name: string; comment?: string; exceptFrom?: readonly string[] },
) => ({
  _wsKind: 'ban' as const,
  comment: opts.comment ?? opts.name,
  exceptFrom: opts.exceptFrom,
  fromPat,
  name: opts.name,
  toPat,
})

// ── Layered-package factories ─────────────────────────────────────────────────
interface LayerRole {
  _role: string
  layers?: string[]
}
interface LayeredPackageEntry {
  names: string[]
  root: string // 'packages/{name}/src'; {name} is substituted per package
  files?: Record<string, string> // layer key → single-file override (e.g. { atoms: 'atoms.ts' })
  layers: Record<string, LayerRole>
}
interface TrustDomainEntry {
  name: string
  root: string
  compositionRoot: string // filename; may import the mustNotReach set
  mustNotReach: string[] // forbidden to-path patterns
}

export const layeredPackages = (names: string[], def: Omit<LayeredPackageEntry, 'names'>): LayeredPackageEntry => ({
  ...def,
  names,
})

export const trustDomain = (name: string, def: Omit<TrustDomainEntry, 'name'>): TrustDomainEntry => ({ ...def, name })

// ── Helpers ───────────────────────────────────────────────────────────────────
const p = (root: string, ...subs: string[]) => `^${root}/${subs.join('/')}/`
const isRole = (d: unknown): d is { _role: string } => typeof d === 'object' && d !== null && '_role' in d

// ── Types ─────────────────────────────────────────────────────────────────────
interface Forbidden {
  comment: string
  from: object
  name: string
  severity: 'error'
  to: object
}
interface HexDef {
  root: string
  layers: Record<string, unknown>
  entrypoint?: { file: string; only: string; routes?: string }
  unitTests?: { neverImport: string }
  // Mini-hex sub-folders that need flat-sibling isolation (P86 fractal-hex):
  // each entry generates a `${hexName}-no-cross-${name}` rule barring `<path>/X.ts`
  // from importing `<path>/Y.ts`. Shared code goes under `<path>/<subdir>/`.
  flatSiblings?: { name: string; path: string }[]
}
interface WorkspaceDef {
  hexagons: Record<string, HexDef>
  packages?: string[]
  layeredPackages?: LayeredPackageEntry[]
  trustDomains?: TrustDomainEntry[]
  workspaceRules: ReturnType<typeof noCircular | typeof purePackage | typeof mutuallyIsolated>[]
  extra?: ReturnType<typeof ban>[]
}

// ── Adapter sub-layer no-application rule (extracted to stay within max-depth) ─
const compileAdapterNoApplication = (
  hexName: string,
  topNames: string[],
  layers: Record<string, unknown>,
  paths: Record<string, string>,
  layerName: string,
  subName: string,
  fullPath: string,
  subRole: { _role: string; layers?: string[] },
): Forbidden[] => {
  const allowed = new Set([...(subRole.layers ?? []), 'domain'])
  const compRoots = new Set(
    topNames.filter(n => isRole(layers[n]) && (layers[n] as { _role: string })._role === 'composition-root'),
  )
  const targets = topNames
    .filter(n => !allowed.has(n) && n !== layerName && !compRoots.has(n))
    .map(n => paths[n] as string)
  if (targets.length === 0) {
    return []
  }
  const dir = subName === 'driven' ? 'Driven' : 'Driving'
  return [
    {
      comment: `${dir} adapters implement ports — must not import application services or the composition root.`,
      from: { path: fullPath },
      name: `${hexName}-${subName}-adapter-no-application`,
      severity: 'error',
      to: { path: targets.length === 1 ? (targets[0] as string) : targets },
    },
  ]
}

// ── Hexagon compiler ──────────────────────────────────────────────────────────
const compileHexagon = (hexName: string, hex: HexDef): Forbidden[] => {
  const { root, layers } = hex
  const forbidden: Forbidden[] = []

  // Build layer path map: 'domain' → '^root/domain/', 'ports.driving' → '^root/ports/driving/'
  const paths: Record<string, string> = {}
  for (const [name, def] of Object.entries(layers)) {
    paths[name] = p(root, name)
    if (!isRole(def)) {
      for (const sub of Object.keys(def as object)) {
        paths[`${name}.${sub}`] = p(root, name, sub)
      }
    }
  }

  const topNames = Object.keys(layers)

  for (const [layerName, layerDef] of Object.entries(layers)) {
    if (isRole(layerDef)) {
      // ── Leaf layer ──────────────────────────────────────────────────────────
      const role = layerDef as { _role: string; layers?: string[] }

      if (role._role === 'composition-root') {
        // Inverted rule: everything in hexagon EXCEPT adapters/runtime/main.ts (and routes/ if declared) can't import adapters
        const entryExempt: string[] = [`^${root}/${layerName}/`, `^${root}/main\\.ts$`]
        if (hex.entrypoint?.routes !== undefined) {
          entryExempt.push(`^${root}/${hex.entrypoint.routes}/`)
        }
        forbidden.push({
          comment: `Only ${layerName} (composition root) may import adapters — all other ${hexName} layers depend on ports (L2.14).`,
          from: {
            path: `^${root}/(?!adapters/)`,
            pathNot: entryExempt,
          },
          name: `${hexName}-no-adapter-import`,
          severity: 'error',
          to: { path: paths['adapters'] as string },
        })
      } else if (role._role === 'pure-leaf') {
        // Forbidden: all other top-level layers
        const targets = topNames.filter(n => n !== layerName).map(n => paths[n] as string)
        forbidden.push({
          comment: `${layerName} is a pure leaf — imports nothing from the ${hexName} hexagon (L2.14).`,
          from: { path: paths[layerName] as string },
          name: `${hexName}-${layerName}-pure`,
          severity: 'error',
          to: { path: targets },
        })
      } else if (role._role === 'depends-on') {
        // Forbidden: top-level layers that are not declared deps and not domain
        const allowed = new Set([...(role.layers ?? []), 'domain', layerName])
        const targets = topNames.filter(n => !allowed.has(n)).map(n => paths[n] as string)
        if (targets.length > 0) {
          forbidden.push({
            comment: `${layerName} depends on ${role.layers?.join(', ')} only — never adapters or runtime (L2.14).`,
            from: { path: paths[layerName] as string },
            name: `${hexName}-${layerName}-pure`,
            severity: 'error',
            to: { path: targets.length === 1 ? (targets[0] as string) : targets },
          })
        }
      }
    } else {
      // ── Layer group ─────────────────────────────────────────────────────────
      const group = layerDef as Record<string, { _role: string; layers?: string[]; _siblingsIsolated?: boolean }>

      // Port direction: driven never imports driving (ports only — adapters use separate cross-direction rule)
      if (layerName === 'ports' && 'driven' in group && 'driving' in group) {
        const s = layerName.replace(/s$/u, '')
        forbidden.push({
          comment: `Driven ${layerName} (outbound contracts) must not import driving ${layerName} (inbound contracts).`,
          from: { path: paths[`${layerName}.driven`] as string },
          name: `${hexName}-driven-${s}-no-driving-${s}`,
          severity: 'error',
          to: { path: paths[`${layerName}.driving`] as string },
        })
      }

      // Adapter cross-direction: driving never imports driven
      if (layerName === 'adapters' && 'driving' in group && 'driven' in group) {
        forbidden.push({
          comment: `Driving adapters must not import driven adapters — cross-adapter wiring belongs in the composition root.`,
          from: { path: paths['adapters.driving'] as string },
          name: `${hexName}-driving-no-driven-adapter`,
          severity: 'error',
          to: { path: paths['adapters.driven'] as string },
        })
      }

      // Per-sub-layer rules
      for (const [subName, subRole] of Object.entries(group)) {
        const fullPath = paths[`${layerName}.${subName}`] as string

        // dependsOn → no-application for driven and driving adapters
        if (
          subRole._role === 'depends-on' &&
          layerName === 'adapters' &&
          (subName === 'driven' || subName === 'driving')
        ) {
          forbidden.push(
            ...compileAdapterNoApplication(hexName, topNames, layers, paths, layerName, subName, fullPath, subRole),
          )
        }

        // siblingsIsolated → cross-sibling rule ($1 backref); parent is the sub-layer dir.
        // Emits two variants — directory siblings and flat .ts file siblings — so the rule
        // fires regardless of whether the layer is organised as folders or flat files.
        // Files in a sub-directory of the layer (e.g. `helpers/`) are not "siblings" and
        // are not caught by either variant. (P86 fractal-hex, driven-adapter mini-hex.)
        if (subRole._siblingsIsolated) {
          const parentPath = paths[`${layerName}.${subName}`] as string
          forbidden.push(
            {
              comment: `${layerName}.${subName} siblings must not import each other — compose through the composition root.`,
              from: { path: `${parentPath}([^/]+)/` },
              name: `${hexName}-no-cross-${subName}-adapter`,
              severity: 'error',
              to: { path: `${parentPath}[^/]+/`, pathNot: [`${parentPath}$1/`] },
            },
            {
              comment: `${layerName}.${subName} flat-file siblings must not import each other — extract shared code to a sub-directory (e.g. helpers/).`,
              from: { path: `${parentPath}([^/]+)\\.ts$` },
              name: `${hexName}-no-cross-${subName}-adapter-files`,
              severity: 'error',
              to: { path: `${parentPath}[^/]+\\.ts$`, pathNot: [`${parentPath}$1\\.ts$`] },
            },
          )
        }
      }

      // ports group-level: can't import adapters or application
      if (layerName === 'ports') {
        forbidden.push(
          {
            comment: `Port interfaces declare contracts — must not import any adapter (L2.14).`,
            from: { path: paths['ports'] as string },
            name: `${hexName}-ports-no-adapters`,
            severity: 'error',
            to: { path: paths['adapters'] as string },
          },
          {
            comment: `Port interfaces declare contracts — must not import application services (L2.14).`,
            from: { path: paths['ports'] as string },
            name: `${hexName}-ports-no-application`,
            severity: 'error',
            to: { path: paths['application'] as string },
          },
        )
      }
    }
  }

  // Entrypoint rule
  if (hex.entrypoint) {
    const { file, only, routes } = hex.entrypoint
    const filePath = `^${root}/${file.replace('.', String.raw`\.`)}$`
    const fromPath = routes === undefined ? filePath : [filePath, `^${root}/${routes}/`]
    forbidden.push({
      comment: `${file}${routes === undefined ? '' : ` and ${routes}/`} are the HTTP entrypoint — may only import adapters from ${only} (L2.14).`,
      from: { path: fromPath },
      name: `${hexName}-main-only-${only.split('/').at(-1)}-guards`,
      severity: 'error',
      to: { path: paths['adapters'] as string, pathNot: [`^${root}/${only}/`] },
    })

    // Sibling-isolation for flat route files: routes/X.ts may not import routes/Y.ts.
    // Cross-route composition belongs in main.ts (the entrypoint), not in a peer route.
    // P86 fractal-hex enforcement, sub-case (a) — routes mini-hex.
    if (routes !== undefined) {
      const routePrefix = `^${root}/${routes}/`
      forbidden.push({
        comment: `${routes}/ siblings must not import each other — compose through main.ts (P86 fractal-hex, routes mini-hex).`,
        from: { path: `${routePrefix}([^/]+)\\.ts$` },
        name: `${hexName}-no-cross-${routes}`,
        severity: 'error',
        to: { path: `${routePrefix}[^/]+\\.ts$`, pathNot: [`${routePrefix}$1\\.ts$`] },
      })
    }
  }

  // Mini-hex flat-sibling isolation for sub-folders (P86 fractal-hex).
  // For each declared `flatSiblings` entry, emit a cross-sibling ban using the
  // same backref pattern as routes/. Files in a sub-directory of the path
  // (e.g. `helpers/`) are not flat siblings and are not caught.
  if (hex.flatSiblings) {
    for (const { name, path: subPath } of hex.flatSiblings) {
      const parentPath = `^${root}/${subPath}/`
      forbidden.push({
        comment: `${subPath}/ siblings must not import each other — compose through the parent (P86 fractal-hex, ${name} mini-hex).`,
        from: { path: `${parentPath}([^/]+)\\.ts$` },
        name: `${hexName}-no-cross-${name}`,
        severity: 'error',
        to: { path: `${parentPath}[^/]+\\.ts$`, pathNot: [`${parentPath}$1\\.ts$`] },
      })
    }
  }

  // Unit-test isolation
  if (hex.unitTests) {
    const { neverImport } = hex.unitTests
    forbidden.push({
      comment: `Unit tests must drive through ports — not import ${neverImport} directly.`,
      from: { path: [String.raw`\.unit\.test\.ts$`] },
      name: `${hexName}-unit-tests-no-${neverImport}`,
      severity: 'error',
      to: { path: paths[neverImport] as string },
    })
  }

  return forbidden
}

// ── Workspace rule compiler ───────────────────────────────────────────────────
const compileWorkspaceRules = (rules: WorkspaceDef['workspaceRules'], allPackages: string[]): Forbidden[] =>
  rules.flatMap(rule => {
    if (rule._wsKind === 'no-circular') {
      return [
        {
          comment: 'Circular imports violate the Acyclic Dependencies Principle.',
          from: {} as object,
          name: 'no-circular',
          severity: 'error' as const,
          to: { circular: true },
        },
      ]
    }

    if (rule._wsKind === 'pure-package') {
      const { name } = rule as ReturnType<typeof purePackage>
      const others = allPackages.filter(n => n !== name).toSorted()
      return [
        {
          comment: `packages/${name} is a pure leaf — must not import sibling workspace packages.`,
          from: { path: `^packages/${name}/` },
          name: `${name}-pure`,
          severity: 'error' as const,
          to: { path: `^packages/(${others.join('|')})/` },
        },
      ]
    }

    if (rule._wsKind === 'mutually-isolated') {
      const { names } = rule as ReturnType<typeof mutuallyIsolated>
      return names.flatMap((a, i) =>
        names.slice(i + 1).flatMap(b => [
          {
            comment: `packages/${a} (end-user) must not import packages/${b} (admin).`,
            from: { path: `^packages/${a}/src/` },
            name: `${a}-no-${b}`,
            severity: 'error' as const,
            to: { path: `^packages/${b}/src/` },
          },
          {
            comment: `packages/${b} (admin) must not import packages/${a} (end-user).`,
            from: { path: `^packages/${b}/src/` },
            name: `${b}-no-${a}`,
            severity: 'error' as const,
            to: { path: `^packages/${a}/src/` },
          },
        ]),
      )
    }
    return []
  })

// ── Fixed allowed rules (workspace conventions) ───────────────────────────────
const defaultAllowed = () => [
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

// ── Layered-package compiler ──────────────────────────────────────────────────
const compileLayers = (entry: LayeredPackageEntry): Forbidden[] => {
  const { names, root: rootTemplate, layers, files = {} } = entry
  const layerNames = Object.keys(layers)
  const forbidden: Forbidden[] = []

  for (const pkgName of names) {
    const root = rootTemplate.replace('{name}', pkgName)
    const paths: Record<string, string> = {}
    for (const ln of layerNames) {
      const fileOverride = files[ln]
      paths[ln] = fileOverride ? `^${root}/${fileOverride.replace('.', String.raw`\.`)}$` : `^${root}/${ln}/`
    }

    for (const [layerName, role] of Object.entries(layers)) {
      let targets: string[]
      if (role._role === 'pure-leaf') {
        targets = layerNames.filter(n => n !== layerName).map(n => paths[n] as string)
      } else if (role._role === 'depends-on') {
        const allowed = new Set([...(role.layers ?? []), layerName])
        targets = layerNames.filter(n => !allowed.has(n)).map(n => paths[n] as string)
      } else {
        continue
      }
      if (targets.length === 0) {
        continue
      }
      forbidden.push({
        comment: `${pkgName}/${layerName} must not import above its layer.`,
        from: { path: paths[layerName] as string },
        name: `${pkgName}-${layerName}-pure`,
        severity: 'error',
        to: { path: targets.length === 1 ? (targets[0] as string) : targets },
      })
    }
  }
  return forbidden
}

// ── Trust-domain compiler ─────────────────────────────────────────────────────
const compileTrustDomain = (entry: TrustDomainEntry): Forbidden[] => {
  const { name, root, compositionRoot: crFile, mustNotReach } = entry
  return [
    {
      comment: `${name} is a separate trust domain — only ${crFile} (composition root) may reach host adapters/domain.`,
      from: {
        path: `^${root}/`,
        pathNot: [`^${root}/${crFile.replace('.', String.raw`\.`)}$`],
      },
      name: `${name}-trust-domain`,
      severity: 'error',
      to: { path: mustNotReach.length === 1 ? (mustNotReach[0] as string) : mustNotReach },
    },
  ]
}

// ── Entry point ───────────────────────────────────────────────────────────────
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
