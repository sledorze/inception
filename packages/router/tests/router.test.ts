/**
 * TDD spec for the DX-layer additions to @app/router:
 *   - Biparser<A, P>.pattern — type-level URL pattern
 *   - toPathPattern()        — '/' + parser.pattern, literal return type
 *   - route()                — zero-arg identity base + .param() / .query() builder
 *   - prefix(p, ...)         — module/hierarchy combinator
 */
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { describe, expect, it } from 'vitest'

import { ParseError, literal, slash, string, int, query } from '../src/parser.ts'
import { toPath, toPathPattern } from '../src/print.ts'
import { prefix } from '../src/prefix.ts'
import { route } from '../src/route.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (parser: Parameters<typeof toPath<any>>[0], url: string) => {
  const [path, search = ''] = url.split('?')
  const segments = (path ?? '').split('/').filter(Boolean)
  return Effect.runSync(parser.parse(segments, search ? `?${search}` : ''))
}

// ─── pattern on existing combinators ─────────────────────────────────────────

describe('Biparser.pattern', () => {
  it('literal carries its segment as pattern', () => {
    expect(literal('workflows').pattern).toBe('workflows')
  })

  it('string carries :name as pattern', () => {
    expect(string('runId').pattern).toBe(':runId')
  })

  it('int carries :name as pattern', () => {
    expect(int('id').pattern).toBe(':id')
  })

  it('slash joins patterns with /', () => {
    const p = literal('workflows').pipe(slash(literal('runs')))
    expect(p.pattern).toBe('workflows/runs')
  })

  it('slash with string capture appends :name', () => {
    const p = literal('workflows').pipe(slash(literal('runs')), slash(string('runId')))
    expect(p.pattern).toBe('workflows/runs/:runId')
  })

  it('query preserves the left-side pattern', () => {
    const p = literal('search').pipe(query(Schema.Struct({ q: Schema.optional(Schema.String) })))
    expect(p.pattern).toBe('search')
  })
})

// ─── toPathPattern ────────────────────────────────────────────────────────────

describe(toPathPattern, () => {
  it('prepends / to the pattern', () => {
    expect(toPathPattern(literal('workflows'))).toBe('/workflows')
  })

  it('handles multi-segment pattern', () => {
    const p = literal('a').pipe(slash(literal('b')), slash(string('id')))
    expect(toPathPattern(p)).toBe('/a/b/:id')
  })

  it('return type is a literal string type', () => {
    const p = literal('users').pipe(slash(string('id')))
    // This assignment only type-checks if toPathPattern returns the literal type
    const pattern: '/users/:id' = toPathPattern(p)
    expect(pattern).toBe('/users/:id')
  })
})

// ─── route() builder ─────────────────────────────────────────────────────────

describe('route()', () => {
  it('zero-arg route has empty pattern', () => {
    expect(route().pattern).toBe('')
  })

  it('zero-arg route is an identity parser (consumes no segments)', () => {
    const [val, rem] = run(route(), '/a/b')
    expect(val).toEqual({})
    expect(rem).toEqual(['a', 'b'])
  })

  it('zero-arg route prints to /', () => {
    expect(toPath(route(), {})).toBe('/')
  })

  it('route(s) builds a literal chain pattern', () => {
    expect(route('workflows').pattern).toBe('workflows')
    expect(route('workflows', 'runs').pattern).toBe('workflows/runs')
  })

  it('route(s) parses the literal segments', () => {
    const [, rem] = run(route('workflows', 'runs'), '/workflows/runs/abc')
    expect(rem).toEqual(['abc'])
  })

  it('.param() adds a named string capture', () => {
    const p = route('workflows', 'runs').param('runId')
    expect(p.pattern).toBe('workflows/runs/:runId')
    const [val] = run(p, '/workflows/runs/abc')
    expect(val).toEqual({ runId: 'abc' })
    expect(toPath(p, { runId: 'abc' })).toBe('/workflows/runs/abc')
  })

  it('.paramInt() adds a named integer capture', () => {
    const p = route('items').paramInt('id')
    expect(p.pattern).toBe('items/:id')
    const [val] = run(p, '/items/42')
    expect(val).toEqual({ id: 42 })
    expect(toPath(p, { id: 42 })).toBe('/items/42')
  })

  it('.paramInt() fails for non-integer', () => {
    expect(() => run(route('items').paramInt('id'), '/items/abc')).toThrow(ParseError)
  })

  it('.param() on zero-arg route — pattern is just :name (no leading slash)', () => {
    const p = route().param('id')
    expect(p.pattern).toBe(':id')
    const [val] = run(p, '/abc')
    expect(val).toEqual({ id: 'abc' })
  })

  it('.query() terminates with query params', () => {
    const FilterSchema = Schema.Struct({ q: Schema.optional(Schema.String) })
    const p = route('search').query(FilterSchema)
    expect(p.pattern).toBe('search')
    const [val] = run(p, '/search?q=hello')
    expect(val).toMatchObject({ q: 'hello' })
    expect(toPath(p, { q: 'hello' })).toBe('/search?q=hello')
  })

  it('.query() on zero-arg route — pattern stays empty', () => {
    expect(route().query(Schema.Struct({})).pattern).toBe('')
  })

  it('chained .param() calls append each capture', () => {
    const p = route('a').param('b').param('c')
    expect(p.pattern).toBe('a/:b/:c')
    const [val] = run(p, '/a/x/y')
    expect(val).toEqual({ b: 'x', c: 'y' })
  })
})

// ─── prefix() combinator ─────────────────────────────────────────────────────

describe('prefix()', () => {
  it('prepends a prefix to a parser pattern', () => {
    expect(prefix('workflows/runs', string('runId')).pattern).toBe('workflows/runs/:runId')
  })

  it('parses correctly after prefix', () => {
    const [val] = run(prefix('workflows/runs', string('runId')), '/workflows/runs/abc')
    expect(val).toEqual({ runId: 'abc' })
  })

  it('prints correctly after prefix', () => {
    expect(toPath(prefix('workflows/runs', string('runId')), { runId: 'abc' })).toBe('/workflows/runs/abc')
  })

  it('prefix with empty-pattern child (query-only route)', () => {
    const FilterSchema = Schema.Struct({ q: Schema.optional(Schema.String) })
    const p = prefix('search', route().query(FilterSchema))
    expect(p.pattern).toBe('search')
    expect(toPath(p, { q: 'hello' })).toBe('/search?q=hello')
    const [val] = run(p, '/search?q=hello')
    expect(val).toMatchObject({ q: 'hello' })
  })

  it('fails when prefix segment does not match', () => {
    expect(() => run(prefix('a', string('id')), '/b/abc')).toThrow(ParseError)
  })

  it('applies to a flat record of parsers', () => {
    const FilterSchema = Schema.Struct({ q: Schema.optional(Schema.String) })
    const runs = prefix('workflows/runs', {
      detail: string('runId'),
      index: route().query(FilterSchema),
    })
    expect(runs.index.pattern).toBe('workflows/runs')
    expect(runs.detail.pattern).toBe('workflows/runs/:runId')
    const [val] = run(runs.detail, '/workflows/runs/abc')
    expect(val).toEqual({ runId: 'abc' })
  })

  it('supports two levels of nesting', () => {
    const FilterSchema = Schema.Struct({ q: Schema.optional(Schema.String) })
    const routes = prefix('workflows', {
      runs: prefix('runs', {
        detail: route().param('runId'),
        index: route().query(FilterSchema),
      }),
    })
    expect(routes.runs.index.pattern).toBe('workflows/runs')
    expect(routes.runs.detail.pattern).toBe('workflows/runs/:runId')
    const [val] = run(routes.runs.detail, '/workflows/runs/abc')
    expect(val).toEqual({ runId: 'abc' })
    expect(toPath(routes.runs.detail, { runId: 'abc' })).toBe('/workflows/runs/abc')
  })

  it('supports three levels of nesting', () => {
    const routes = prefix('a', {
      b: prefix('b', {
        c: prefix('c', { leaf: route().param('id') }),
      }),
    })
    expect(routes.b.c.leaf.pattern).toBe('a/b/c/:id')
    const [val] = run(routes.b.c.leaf, '/a/b/c/42')
    expect(val).toEqual({ id: '42' })
  })

  it('route().param() inside prefix has correct pattern', () => {
    const routes = prefix('workflows', {
      detail: prefix('runs', route().param('runId')),
    })
    expect(routes.detail.pattern).toBe('workflows/runs/:runId')
  })
})

// ─── toPathPattern literal return type ───────────────────────────────────────

describe('toPathPattern with route() and prefix()', () => {
  it('route().param() produces a literal type', () => {
    const p = route('workflows', 'runs').param('runId')
    const pattern: '/workflows/runs/:runId' = toPathPattern(p)
    expect(pattern).toBe('/workflows/runs/:runId')
  })

  it('prefix() produces a literal type', () => {
    const pattern: '/workflows/runs/:runId' = toPathPattern(prefix('workflows/runs', string('runId')))
    expect(pattern).toBe('/workflows/runs/:runId')
  })
})
