import type { Biparser, PrependPrefix } from './parser.ts'
import { literal, slash } from './parser.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyBiparser = Biparser<any, any>

// Interface (not type alias) to allow the circular self-reference.
interface RouteRecord {
  readonly [key: string]: AnyBiparser | RouteRecord
}

type PrefixChild<P extends string, C> =
  C extends Biparser<infer A, infer Q> ? Biparser<A, PrependPrefix<P, Q>>
  : C extends RouteRecord ? PrefixAll<P, C>
  : never

type PrefixAll<P extends string, C extends RouteRecord> = {
  [K in keyof C]: PrefixChild<P, C[K]>
}

function isBiparser(x: AnyBiparser | RouteRecord): x is AnyBiparser {
  return typeof (x as AnyBiparser).parse === 'function'
}

function prefixParser<P extends string, A extends Record<string, unknown>, Q extends string>(
  p: P,
  child: Biparser<A, Q>,
): Biparser<A, PrependPrefix<P, Q>> {
  return makeLiteralChain(p).pipe(slash(child)) as Biparser<A, PrependPrefix<P, Q>>
}

function makeLiteralChain(p: string): AnyBiparser {
  const [first, ...rest] = p.split('/') as [string, ...string[]]
  return rest.reduce<AnyBiparser>((acc, seg) => acc.pipe(slash(literal(seg))), literal(first))
}

function prefixOne<P extends string, C extends AnyBiparser | RouteRecord>(p: P, child: C): PrefixChild<P, C> {
  if (isBiparser(child)) {
    return prefixParser(p, child) as PrefixChild<P, C>
  }
  const result: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(child as RouteRecord)) {
    result[k] = prefixOne(p, v as AnyBiparser | RouteRecord)
  }
  return result as PrefixChild<P, C>
}

/**
 * Prepends a URL prefix to a single Biparser or a flat/nested record of Biparsers.
 *
 * @example prefix('workflows/runs', string('runId'))
 * @example prefix('workflows', { runs: prefix('runs', { detail: route().param('runId') }) })
 */
export function prefix<P extends string, A extends Record<string, unknown>, Q extends string>(
  p: P,
  child: Biparser<A, Q>,
): Biparser<A, PrependPrefix<P, Q>>
export function prefix<P extends string, C extends RouteRecord>(p: P, children: C): PrefixAll<P, C>
export function prefix<P extends string>(
  p: P,
  child: AnyBiparser | RouteRecord,
): AnyBiparser | Record<string, unknown> {
  return prefixOne(p, child)
}
