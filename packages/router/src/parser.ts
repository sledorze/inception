import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'

export class ParseError extends Schema.TaggedErrorClass<ParseError>()('ParseError', {
  actual: Schema.optional(Schema.String),
  expected: Schema.optional(Schema.String),
  message: Schema.String,
}) {}

export type ParseResult<A> = readonly [A, readonly string[]]

interface PrintState {
  readonly segments: readonly string[]
  readonly queryParams: URLSearchParams
}

export const emptyPrintState: PrintState = {
  queryParams: new URLSearchParams(),
  segments: [],
}

export interface Biparser<A> {
  readonly parse: (segments: readonly string[], search: string) => Effect.Effect<ParseResult<A>, ParseError>
  readonly print: (value: A, state: PrintState) => Effect.Effect<PrintState, ParseError>
}

/**
 * A Biparser that has been terminated by `query` and cannot accept further `slash` composition.
 * The branded properties produce a compile-time error if you try to use `slash` after `query`.
 */
export type TerminalParser<A> = Biparser<A> & {
  readonly __terminal: true
  readonly 'Cannot use slash after query — query params must be terminal': true
}

/**
 * Matches an exact path segment. Contributes no fields to the parsed value.
 *
 * @example pipe(literal('workflows'), slash(literal('runs')))  // /workflows/runs
 */
export const literal = (segment: string): Biparser<Record<never, never>> => ({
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
  print: (_value, state) => Effect.succeed({ ...state, segments: [...state.segments, segment] }),
})

/**
 * Captures a path segment as a named string field.
 *
 * @example slash(string('runId'))  // /abc → { runId: "abc" }
 */
export const string = <K extends string>(name: K): Biparser<Record<K, string>> => ({
  parse: (segments, _search) => {
    const head = segments[0]
    if (head !== undefined) {
      return Effect.succeed([{ [name]: head } as Record<K, string>, segments.slice(1)] as const)
    }
    return Effect.fail(new ParseError({ message: `Expected string segment for "${name}", got end of path` }))
  },
  print: (value, state) => {
    const seg = value[name]
    return Effect.succeed({ ...state, segments: [...state.segments, seg] })
  },
})

/**
 * Captures a path segment as a named integer field. Fails for non-integer strings.
 *
 * @example slash(int('id'))  // /42 → { id: 42 }
 */
export const int = <K extends string>(name: K): Biparser<Record<K, number>> => ({
  parse: (segments, _search) => {
    const head = segments[0]
    if (head === undefined) {
      return Effect.fail(new ParseError({ message: `Expected integer segment for "${name}", got end of path` }))
    }
    const n = Number(head)
    if (!Number.isInteger(n)) {
      return Effect.fail(
        new ParseError({ actual: head, expected: 'integer', message: `Expected integer for "${name}", got "${head}"` }),
      )
    }
    return Effect.succeed([{ [name]: n } as Record<K, number>, segments.slice(1)] as const)
  },
  print: (value, state) => {
    const n = value[name]
    return Effect.succeed({ ...state, segments: [...state.segments, String(n)] })
  },
})

interface NotTerminal {
  readonly __terminal?: never
  readonly 'Cannot use slash after query — query params must be terminal'?: never
}

/**
 * Composes two Biparsers sequentially, merging their parsed fields.
 * Cannot be called on a TerminalParser (type error prevents slash-after-query).
 *
 * @example pipe(literal('users'), slash(int('id')))  // /users/42
 */
export const slash =
  <A extends Record<string, unknown>>(b: Biparser<A>) =>
  <B extends Record<string, unknown>>(a: Biparser<B> & NotTerminal): Biparser<B & A> => ({
    parse: (segments, search) =>
      Effect.flatMap(a.parse(segments, search), ([aVal, rem]) =>
        Effect.map(b.parse(rem, search), ([bVal, rest]) => [{ ...aVal, ...bVal } as B & A, rest] as const),
      ),
    print: (value, state) =>
      Effect.flatMap(a.print(value as unknown as B, state), s1 => b.print(value as unknown as A, s1)),
  })

/**
 * Appends query-parameter parsing to a Biparser using an Effect Schema.
 * The resulting TerminalParser cannot be extended with `slash`.
 *
 * On decode failure, the SchemaIssue is converted to a ParseError carrying the
 * human-readable formatted message (via Issue.toString / defaultFormatter).
 *
 * @example
 *   pipe(literal('search'), query(Schema.Struct({ q: Schema.String })))
 */
export const query =
  <A>(schema: Schema.Schema<A>) =>
  <B extends Record<string, unknown>>(parser: Biparser<B> & NotTerminal): TerminalParser<B & A> => {
    const tp: TerminalParser<B & A> = {
      'Cannot use slash after query — query params must be terminal': true,
      __terminal: true,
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
    }
    return tp
  }
