import * as Effect from 'effect/Effect'
import type { Biparser } from './parser.ts'
import { emptyPrintState } from './parser.ts'

/**
 * Converts a typed route value to a URL string (path + optional querystring).
 * Runs the Biparser's print function synchronously — valid for in-process navigation.
 *
 * Default omission: use Schema.optional for query fields whose default value should be
 * stripped from the URL. When a field is undefined, the schema encoding omits it.
 */
export function toPath<A>(parser: Biparser<A>, value: A): string {
  const state = Effect.runSync(parser.print(value, emptyPrintState))
  const segs = state.segments.join('/')
  const qs = state.queryParams.toString()
  return `/${segs}${qs ? `?${qs}` : ''}`
}

/**
 * Returns the react-router path pattern for this parser as a literal type.
 * Prepends '/' to `parser.pattern`.
 *
 * @example toPathPattern(literal('users').pipe(slash(string('id'))))  // '/users/:id'
 */
export function toPathPattern<P extends string>(parser: { readonly pattern: P }): `/${P}` {
  return `/${parser.pattern}`
}
