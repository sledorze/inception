import type { Tool } from 'effect/unstable/ai'

/**
 * A typed brief: prose text co-located with the exact tools it references.
 *
 * Built via the `brief` tagged template — each interpolated Tool object is
 * added to `tools` and rendered as its name string in `text`.  The brief
 * therefore self-describes the tool surface: you cannot mention a tool in
 * the prose without including its schema, and you cannot include a schema
 * that is not mentioned in the prose.
 *
 * `pick` selects a subset of a handler record keyed by tool name. TypeScript
 * enforces that the source record has every tool the brief declares.
 */
export interface Brief<Tools extends readonly Tool.Any[]> {
  readonly text: string
  readonly tools: Tools
  readonly pick: <All extends Record<Tools[number]['name'], unknown>>(all: All) => Pick<All, Tools[number]['name']>
}

/**
 * Tagged template constructor for type-safe briefs.
 *
 * Usage:
 *   const judgeBrief = brief`
 *     Call ${Pain.listItems} to check existing PAINs.
 *     If loops are unclosed, call ${Pain.openItem}.
 *   `
 * // Brief<readonly [typeof ListPainItemsTool, typeof OpenPainItemTool]>
 *
 * `const` preserves the exact tuple type without widening to Tool.Any[].
 */
export const brief = <const Tools extends readonly Tool.Any[]>(
  strings: TemplateStringsArray,
  ...tools: Tools
): Brief<Tools> => {
  const names = tools.map(t => t.name) as Array<Tools[number]['name']>
  return {
    pick: all => Object.fromEntries(names.map(n => [n, all[n]])) as Pick<typeof all, Tools[number]['name']>,
    text: strings.reduce((acc, str, i) => (i === 0 ? str : acc + tools[i - 1]!.name + str), ''),
    tools,
  }
}
