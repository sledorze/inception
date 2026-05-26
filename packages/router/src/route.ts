import * as Effect from 'effect/Effect'
import type * as Schema from 'effect/Schema'
import type { Biparser, PrependPrefix, TerminalParser } from './parser.ts'
import { emptyPrintState, int, literal, query, slash, string } from './parser.ts'

/**
 * A Biparser augmented with fluent builder methods for ergonomic route definition.
 *
 * @example route('workflows', 'runs').param('runId').query(FilterSchema)
 */
export type RouteBuilder<A extends Record<string, unknown>, P extends string> = Biparser<A, P> & {
  param<K extends string>(name: K): RouteBuilder<A & Record<K, string>, PrependPrefix<P, `:${K}`>>
  paramInt<K extends string>(name: K): RouteBuilder<A & Record<K, number>, PrependPrefix<P, `:${K}`>>
  query<Q>(schema: Schema.Schema<Q>): TerminalParser<A & Q, P>
}

function makeRouteBuilder<A extends Record<string, unknown>, P extends string>(
  base: Biparser<A, P>,
): RouteBuilder<A, P> {
  return {
    ...base,
    param<K extends string>(name: K): RouteBuilder<A & Record<K, string>, PrependPrefix<P, `:${K}`>> {
      return makeRouteBuilder(base.pipe(slash(string(name)))) as RouteBuilder<
        A & Record<K, string>,
        PrependPrefix<P, `:${K}`>
      >
    },
    paramInt<K extends string>(name: K): RouteBuilder<A & Record<K, number>, PrependPrefix<P, `:${K}`>> {
      return makeRouteBuilder(base.pipe(slash(int(name)))) as RouteBuilder<
        A & Record<K, number>,
        PrependPrefix<P, `:${K}`>
      >
    },
    query<Q>(schema: Schema.Schema<Q>): TerminalParser<A & Q, P> {
      return base.pipe(query(schema))
    },
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const identityBase: Biparser<Record<never, never>, ''> = (() => {
  const bp: Biparser<Record<never, never>, ''> = {
    parse: (segments, _search) => Effect.succeed([{}, segments] as const),
    pattern: '',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pipe: (...fns: any[]) => fns.reduce((v: any, f: any) => f(v), bp),
    print: (_value, state) => Effect.succeed(state),
  }
  return bp
})()

function fromLiterals(segs: readonly string[]): Biparser<Record<never, never>, string> {
  if (segs.length === 0) {
    return identityBase
  }
  const [first, ...rest] = segs as [string, ...string[]]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let result: Biparser<any, any> = literal(first)
  for (const seg of rest) {
    result = result.pipe(slash(literal(seg)))
  }
  return result as Biparser<Record<never, never>, string>
}

/**
 * Zero-arg: identity parser with empty pattern.
 * With segments: chains literals together.
 *
 * @example route()              // pattern ''
 * @example route('workflows')  // pattern 'workflows'
 * @example route('a', 'b')     // pattern 'a/b'
 */
export function route(): RouteBuilder<Record<never, never>, ''>
export function route<A extends string>(a: A): RouteBuilder<Record<never, never>, A>
export function route<A extends string, B extends string>(a: A, b: B): RouteBuilder<Record<never, never>, `${A}/${B}`>
export function route<A extends string, B extends string, C extends string>(
  a: A,
  b: B,
  c: C,
): RouteBuilder<Record<never, never>, `${A}/${B}/${C}`>
export function route<A extends string, B extends string, C extends string, D extends string>(
  a: A,
  b: B,
  c: C,
  d: D,
): RouteBuilder<Record<never, never>, `${A}/${B}/${C}/${D}`>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function route(...segs: string[]): RouteBuilder<any, any> {
  return makeRouteBuilder(fromLiterals(segs))
}

export { emptyPrintState }
