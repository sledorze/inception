interface Layer {
  readonly path: string
}

export const layer = (path: string): Layer => ({ path })

export const workspaces = (names: readonly string[]): Layer => layer(`^packages/(${names.join('|')})/`)

export const raw = <T>(entry: T): T => entry

export const mustNotImport = (
  from: Layer,
  to: Layer,
  opts: { name: string; comment: string; fromNot?: readonly string[]; toNot?: readonly string[] },
) => {
  const fromObj: Record<string, unknown> = { path: from.path }
  if (opts.fromNot !== undefined) {
    fromObj['pathNot'] = [...opts.fromNot]
  }
  const toObj: Record<string, unknown> = { path: to.path }
  if (opts.toNot !== undefined) {
    toObj['pathNot'] = [...opts.toNot]
  }
  return { comment: opts.comment, from: fromObj, name: opts.name, severity: 'error' as const, to: toObj }
}

export const pureLeaf = (from: Layer, targets: readonly Layer[], opts: { name: string; comment: string }) => ({
  comment: opts.comment,
  from: { path: from.path },
  name: opts.name,
  severity: 'error' as const,
  to: { path: targets.map(t => t.path) },
})

export const crossSiblingForbidden = (parentPath: string, opts: { name: string; comment: string }) => ({
  comment: opts.comment,
  from: { path: `${parentPath}([^/]+)/` },
  name: opts.name,
  severity: 'error' as const,
  to: {
    path: `${parentPath}[^/]+/`,
    pathNot: [`${parentPath}$1/`],
  },
})

export const circularForbidden = (opts: { comment: string }) => ({
  comment: opts.comment,
  from: {},
  name: 'no-circular',
  severity: 'error' as const,
  to: { circular: true },
})

export const unitTestsMustNotImport = (to: Layer, opts: { name: string; comment: string }) => ({
  comment: opts.comment,
  from: { path: [String.raw`\.unit\.test\.ts$`] },
  name: opts.name,
  severity: 'error' as const,
  to: { path: to.path },
})

export const entryPointLimitedTo = (
  filePath: string,
  allAdapters: Layer,
  allowedSubpath: Layer,
  opts: { name: string; comment: string },
) => ({
  comment: opts.comment,
  from: { path: filePath },
  name: opts.name,
  severity: 'error' as const,
  to: {
    path: allAdapters.path,
    pathNot: [allowedSubpath.path],
  },
})

export const compile = (def: { allowed: unknown[]; forbidden: unknown[] }) => ({
  allowed: def.allowed,
  allowedSeverity: 'error',
  forbidden: def.forbidden,
  options: {
    doNotFollow: { path: 'node_modules' },
    moduleSystems: ['es6', 'cjs'],
    reporterOptions: { text: { highlightFocused: true } },
    tsPreCompilationDeps: true,
  },
})
