/**
 * Compile a `LayeredPackageEntry` into per-layer "pure" forbidden rules.
 * Used by the frontend packages (app, backoffice) where each layer is a
 * flat directory inside a single package, rather than a hexagonal whole.
 */
import type { Forbidden, LayeredPackageEntry } from './types.ts'

export const compileLayers = (entry: LayeredPackageEntry): Forbidden[] => {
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
