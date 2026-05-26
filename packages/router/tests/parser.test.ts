import { pipe } from 'effect'
import * as Effect from 'effect/Effect'
import * as Schema from 'effect/Schema'
import { describe, expect, it } from 'vitest'
import { literal, slash, string, int, query, ParseError } from '../src/parser.ts'
import { toPath } from '../src/print.ts'

// ─── helpers ──────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const parse = (parser: Parameters<typeof toPath<any>>[0], url: string) => {
  const [path, search = ''] = url.split('?')
  const segments = (path ?? '').split('/').filter(Boolean)
  return Effect.runSync(parser.parse(segments, search ? `?${search}` : ''))
}

// ─── literal ──────────────────────────────────────────────────────────────────

describe(literal, () => {
  it('matches an exact segment', () => {
    const p = literal('workflows')
    const [val, rem] = parse(p, '/workflows')
    expect(val).toEqual({})
    expect(rem).toEqual([])
  })

  it('fails on mismatch', () => {
    const p = literal('workflows')
    expect(() => parse(p, '/runs')).toThrow(ParseError)
  })

  it('round-trips', () => {
    const p = literal('workflows')
    expect(toPath(p, {})).toBe('/workflows')
  })
})

// ─── string ───────────────────────────────────────────────────────────────────

describe(string, () => {
  it('captures a segment by name', () => {
    const p = string('runId')
    const [val, rem] = parse(p, '/abc-123')
    expect(val).toEqual({ runId: 'abc-123' })
    expect(rem).toEqual([])
  })

  it('round-trips', () => {
    const p = string('runId')
    expect(toPath(p, { runId: 'my-run' })).toBe('/my-run')
  })
})

// ─── int ──────────────────────────────────────────────────────────────────────

describe(int, () => {
  it('captures an integer segment', () => {
    const p = int('id')
    const [val] = parse(p, '/42')
    expect(val).toEqual({ id: 42 })
  })

  it('fails on non-integer', () => {
    const p = int('id')
    expect(() => parse(p, '/abc')).toThrow(ParseError)
  })

  it('round-trips', () => {
    const p = int('id')
    expect(toPath(p, { id: 7 })).toBe('/7')
  })
})

// ─── slash ────────────────────────────────────────────────────────────────────

describe(slash, () => {
  it('composes two parsers', () => {
    const p = pipe(literal('users'), slash(int('id')))
    const [val, rem] = parse(p, '/users/42')
    expect(val).toEqual({ id: 42 })
    expect(rem).toEqual([])
  })

  it('round-trips composed parser', () => {
    const p = pipe(literal('users'), slash(int('id')))
    expect(toPath(p, { id: 99 })).toBe('/users/99')
  })
})

// ─── query ────────────────────────────────────────────────────────────────────

const FilterSchema = Schema.Struct({
  order: Schema.optional(Schema.Literals(['newest', 'oldest'])),
  status: Schema.optional(Schema.Literals(['all', 'running', 'failed'])),
})

const searchRoute = pipe(literal('search'), query(FilterSchema))

describe(query, () => {
  it('decodes query params via schema', () => {
    const [val] = parse(searchRoute, '/search?status=failed&order=newest')
    expect(val).toMatchObject({ order: 'newest', status: 'failed' })
  })

  it('falls back for missing optional keys', () => {
    const [val] = parse(searchRoute, '/search')
    expect(val).toMatchObject({})
  })

  it('fails for invalid literal value', () => {
    expect(() => parse(searchRoute, '/search?status=bogus')).toThrow(ParseError)
  })

  it('round-trips with all fields', () => {
    const path = toPath(searchRoute, { order: 'newest', status: 'failed' })
    const [val] = parse(searchRoute, path)
    expect(val).toMatchObject({ order: 'newest', status: 'failed' })
  })

  it('omits undefined fields from URL', () => {
    const path = toPath(searchRoute, { order: 'oldest', status: undefined })
    expect(path).not.toContain('status')
    expect(path).toContain('order=oldest')
  })
})

// ─── workflowRunsIndex round-trip ─────────────────────────────────────────────

const RunsFilterSchema = Schema.Struct({
  order: Schema.optional(Schema.Literals(['newest', 'oldest'])),
  status: Schema.optional(Schema.Literals(['all', 'running', 'completed', 'failed', 'cancelled'])),
  workflow: Schema.optional(Schema.String),
})

const workflowRunsIndex = pipe(literal('workflows'), slash(literal('runs')), query(RunsFilterSchema))
const workflowRunDetail = pipe(literal('workflows'), slash(literal('runs')), slash(string('runId')))

describe('workflowRunsIndex round-trip', () => {
  const cases = [
    {},
    { status: 'failed' as const },
    { order: 'oldest' as const, status: 'completed' as const, workflow: 'l1-friction-fix' },
    { order: 'newest' as const, status: 'running' as const },
  ]

  for (const value of cases) {
    it(`round-trips ${JSON.stringify(value)}`, () => {
      const path = toPath(workflowRunsIndex, value)
      const [decoded] = parse(workflowRunsIndex, path)
      // only compare defined keys
      for (const [k, v] of Object.entries(value)) {
        expect(decoded).toHaveProperty(k, v)
      }
    })
  }
})

describe('workflowRunDetail round-trip', () => {
  const cases = [{ runId: 'abc-123' }, { runId: 'run_2024_xyz' }]

  for (const value of cases) {
    it(`round-trips ${JSON.stringify(value)}`, () => {
      const path = toPath(workflowRunDetail, value)
      const [decoded] = parse(workflowRunDetail, path)
      expect(decoded).toEqual(value)
    })
  }
})
