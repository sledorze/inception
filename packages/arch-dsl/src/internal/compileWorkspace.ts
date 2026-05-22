/**
 * Compile workspace-scoped rules (no-circular, pure-package, mutually-isolated)
 * into the forbidden list. Each rule maps to one or two dep-cruiser entries.
 */
import type { Forbidden, MutuallyIsolatedRule, PurePackageRule, WorkspaceRule } from './types.ts'

export const compileWorkspaceRules = (rules: WorkspaceRule[], allPackages: string[]): Forbidden[] =>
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
      const { name } = rule satisfies PurePackageRule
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
      const { names } = rule satisfies MutuallyIsolatedRule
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
