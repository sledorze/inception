/**
 * Compile a `subDomain` declaration to a pair of forbidden rules:
 *
 *   1. `<name>-internals-private`
 *        Outside callers (anything NOT inside the subdomain's path) cannot
 *        import the listed `internals`. They must go through `<path>/index.ts`.
 *
 *   2. `<name>-concerns-isolated` (when `concerns` is supplied)
 *        The listed concern files cannot import each other. Composition
 *        happens elsewhere (an aggregator inside the subdomain, exempt by
 *        not being in the `concerns` list).
 *
 * The pattern mirrors what `model.ts` previously hand-wrote twice:
 *   - `workflow-scheduler-spec-internals-private` (PR #34 era)
 *   - `promotion-internals-private` + `promotion-concerns-isolated` (PR #38)
 *
 * The duplication that motivated the abstraction was the symptom called out
 * in PAIN `dep-cruiser-allow-by-default-slippage` — without this primitive,
 * each new sub-domain re-derives the same Parnas information-hiding pattern
 * from scratch.
 */
import type { Forbidden, SubDomain } from './types.ts'

const escapeAlternation = (files: readonly string[]): string =>
  files.map(f => f.replaceAll('.', String.raw`\.`)).join('|')

export const compileSubDomain = (sd: SubDomain): Forbidden[] => {
  const rules: Forbidden[] = []
  const pathPrefix = `^${sd.path}/`

  rules.push({
    comment:
      `Outside callers may only import \`${sd.path}/index.ts\`; ${sd.name} ` +
      `internals (${sd.internals.join(', ')}) are private (Parnas information-hiding).`,
    from: { path: `${String.raw`^(?!` + sd.path}/).+` },
    name: `${sd.name}-internals-private`,
    severity: 'error',
    to: { path: `${pathPrefix}(?:${escapeAlternation(sd.internals)})$` },
  })

  if (sd.concerns !== undefined && sd.concerns.length > 1) {
    rules.push({
      comment:
        `${sd.name} concern files (${sd.concerns.join(', ')}) must not import each other — ` +
        `composition happens in the subdomain's aggregator.`,
      from: { path: `${pathPrefix}(?:${escapeAlternation(sd.concerns)})$` },
      name: `${sd.name}-concerns-isolated`,
      severity: 'error',
      to: { path: `${pathPrefix}(?:${escapeAlternation(sd.concerns)})$` },
    })
  }

  return rules
}
