import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

export class ParseError extends Schema.TaggedErrorClass<ParseError>()('ParseError', {
  actual: Schema.optional(Schema.String),
  expected: Schema.optional(Schema.String),
  message: Schema.String,
}) {}

export type ParseResult<A> = readonly [A, readonly string[]]

export interface PrintState {
  readonly segments: readonly string[]
  readonly queryParams: URLSearchParams
}

export const emptyPrintState: PrintState = {
  queryParams: new URLSearchParams(),
  segments: [],
}

/**
 * P is the URL pattern string (without leading '/').
 * `pattern` carries a type-level literal that toPathPattern() surfaces as `/${P}`.
 *
 * `PrependPrefix<P, Q>` — the join rule used by slash and prefix:
 *   - '' + 'foo' → 'foo'      (Q non-empty, P empty)
 *   - 'foo' + '' → 'foo'      (P non-empty, Q empty)
 *   - 'foo' + 'bar' → 'foo/bar'
 *   - '' + '' → ''
 */
export type PrependPrefix<P extends string, Q extends string> =
  Q extends '' ? P
  : P extends '' ? Q
  : `${P}/${Q}`

interface PipeMethod<Self> {
  <A>(f: (self: Self) => A): A
  <A, B>(f: (self: Self) => A, g: (a: A) => B): B
  <A, B, C>(f: (self: Self) => A, g: (a: A) => B, h: (b: B) => C): C
  <A, B, C, D>(f: (self: Self) => A, g: (a: A) => B, h: (b: B) => C, i: (c: C) => D): D
}

export interface Biparser<A, P extends string = string> {
  readonly pattern: P
  readonly parse: (segments: readonly string[], search: string) => Effect.Effect<ParseResult<A>, ParseError>
  readonly print: (value: A, state: PrintState) => Effect.Effect<PrintState, ParseError>
  readonly pipe: PipeMethod<Biparser<A, P>>
}

/**
 * A Biparser terminated by `query` — cannot accept further `slash` composition.
 */
export type TerminalParser<A, P extends string = string> = Biparser<A, P> & {
  readonly __terminal: true
  readonly 'Cannot use slash after query — query params must be terminal': true
}

/** Wraps a plain biparser-shaped object and adds the `.pipe()` method. */
function withPipe<A, P extends string>(core: {
  readonly pattern: P
  readonly parse: (segments: readonly string[], search: string) => Effect.Effect<ParseResult<A>, ParseError>
  readonly print: (value: A, state: PrintState) => Effect.Effect<PrintState, ParseError>
}): Biparser<A, P> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result: Biparser<A, P> = { ...core, pipe: (...fns: any[]): any => fns.reduce((v: any, f: any) => f(v), result) }
  return result
}

/**
 * Matches an exact path segment. Contributes no fields to the parsed value.
 *
 * @example literal('workflows').pipe(slash(literal('runs')))  // /workflows/runs
 */
export const literal = <S extends string>(segment: S): Biparser<Record<never, never>, S> =>
  withPipe({
    parse: (segments, _search) => {
      const head = segments[0]
      if (head === segment) {
        return Effect.succeed([{}, segments.slice(1)] as const)
      }
      return Effect.fail(
        new ParseError({
          actual: head,
          expected: segment,
          message: `Expected "${segment}", got "${head ?? '(end)'}"`,
        }),
      )
    },
    pattern: segment,
    print: (_value, state) => Effect.succeed({ ...state, segments: [...state.segments, segment] }),
  })

/**
 * Captures a path segment as a named string field.
 *
 * @example slash(string('runId'))  // /:runId → { runId: "abc" }
 */
export const string = <K extends string>(name: K): Biparser<Record<K, string>, `:${K}`> =>
  withPipe({
    parse: (segments, _search) => {
      const head = segments[0]
      if (head !== undefined) {
        return Effect.succeed([{ [name]: head } as Record<K, string>, segments.slice(1)] as const)
      }
      return Effect.fail(new ParseError({ message: `Expected string segment for "${name}", got end of path` }))
    },
    pattern: `:${name}`,
    print: (value, state) => Effect.succeed({ ...state, segments: [...state.segments, value[name]] }),
  })

/**
 * Captures a path segment as a named integer field.
 *
 * @example slash(int('id'))  // /42 → { id: 42 }
 */
export const int = <K extends string>(name: K): Biparser<Record<K, number>, `:${K}`> =>
  withPipe({
    parse: (segments, _search) => {
      const head = segments[0]
      if (head === undefined) {
        return Effect.fail(new ParseError({ message: `Expected integer segment for "${name}", got end of path` }))
      }
      const n = Number(head)
      if (!Number.isInteger(n)) {
        return Effect.fail(
          new ParseError({
            actual: head,
            expected: 'integer',
            message: `Expected integer for "${name}", got "${head}"`,
          }),
        )
      }
      return Effect.succeed([{ [name]: n } as Record<K, number>, segments.slice(1)] as const)
    },
    pattern: `:${name}`,
    print: (value, state) => Effect.succeed({ ...state, segments: [...state.segments, String(value[name])] }),
  })

interface NotTerminal {
  readonly __terminal?: never
  readonly 'Cannot use slash after query — query params must be terminal'?: never
}

/**
 * Composes two Biparsers sequentially, merging their parsed fields.
 * Uses PrependPrefix so that composing with a zero-pattern base (route()) is transparent.
 *
 * @example literal('users').pipe(slash(int('id')))  // /users/42
 */
export const slash =
  <A extends Record<string, unknown>, PB extends string>(b: Biparser<A, PB>) =>
  <B extends Record<string, unknown>, PA extends string>(
    a: Biparser<B, PA> & NotTerminal,
  ): Biparser<B & A, PrependPrefix<PA, PB>> =>
    withPipe({
      parse: (segments, search) =>
        Effect.flatMap(a.parse(segments, search), ([aVal, rem]) =>
          Effect.map(b.parse(rem, search), ([bVal, rest]) => [{ ...aVal, ...bVal } as B & A, rest] as const),
        ),
      pattern: (a.pattern === '' ? b.pattern
      : b.pattern === '' ? a.pattern
      : `${a.pattern}/${b.pattern}`) as PrependPrefix<PA, PB>,
      print: (value, state) =>
        Effect.flatMap(a.print(value as unknown as B, state), s1 => b.print(value as unknown as A, s1)),
    })

/**
 * Appends query-parameter parsing via an Effect Schema.
 * The resulting TerminalParser cannot be extended with `slash`.
 *
 * @example literal('search').pipe(query(Schema.Struct({ q: Schema.String })))
 */
export const query =
  <A>(schema: Schema.Schema<A>) =>
  <B extends Record<string, unknown>, PA extends string>(
    parser: Biparser<B, PA> & NotTerminal,
  ): TerminalParser<B & A, PA> =>
    ({
      ...withPipe({
        parse: (segments, search) =>
          Effect.flatMap(parser.parse(segments, search), ([bVal, rem]) => {
            const params = Object.fromEntries(new URLSearchParams(search).entries())
            try {
              const aVal = Effect.runSync(Schema.decodeUnknownEffect(schema)(params) as Effect.Effect<A, never, never>)
              return Effect.succeed([{ ...bVal, ...aVal } as B & A, rem] as const)
            } catch (error: unknown) {
              return Effect.fail(new ParseError({ message: error instanceof Error ? error.message : String(error) }))
            }
          }),
        pattern: parser.pattern,
        print: (value, state) =>
          Effect.flatMap(parser.print(value as unknown as B, state), s1 => {
            try {
              const encoded = Effect.runSync(
                Schema.encodeUnknownEffect(schema)(value as unknown as A) as Effect.Effect<unknown, never, never>,
              ) as Record<string, unknown>
              const qs = new URLSearchParams(s1.queryParams)
              for (const [k, v] of Object.entries(encoded)) {
                if (v !== undefined && v !== null) {
                  qs.set(k, String(v))
                }
              }
              return Effect.succeed({ ...s1, queryParams: qs })
            } catch (error: unknown) {
              return Effect.fail(new ParseError({ message: error instanceof Error ? error.message : String(error) }))
            }
          }),
      }),
      'Cannot use slash after query — query params must be terminal': true as const,
      __terminal: true as const,
    }) as unknown as TerminalParser<B & A, PA>
