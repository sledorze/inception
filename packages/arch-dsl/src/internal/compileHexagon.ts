/**
 * Compile a single `HexDef` into the forbidden rule list dep-cruiser consumes.
 * The compiler walks each top-level layer; leaf layers (`pureLeaf`,
 * `compositionRoot`, `dependsOn`) emit a single rule, layer groups (`ports`,
 * `adapters`) emit per-sub-layer rules, and the top-level `entrypoint`,
 * `flatSiblings`, and `unitTests` configurations contribute additional rules.
 */
import { isRole, p } from './types.ts'
import type { Forbidden, HexDef, LayerRole } from './types.ts'

// Adapter sub-layer no-application rule — kept separate so compileHexagon
// stays within the tsgo max-depth budget.
const compileAdapterNoApplication = (
  hexName: string,
  topNames: string[],
  layers: Record<string, unknown>,
  paths: Record<string, string>,
  layerName: string,
  subName: string,
  fullPath: string,
  subRole: LayerRole,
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

export const compileHexagon = (hexName: string, hex: HexDef): Forbidden[] => {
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
      const role = layerDef as LayerRole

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
      const group = layerDef as Record<string, LayerRole & { _siblingsIsolated?: boolean }>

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
