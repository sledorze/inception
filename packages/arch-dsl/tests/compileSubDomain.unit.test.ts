/**
 * Unit tests for the `compileSubDomain` primitive.
 *
 * The primitive is the abstraction extracted from the hand-rolled
 * `<name>-internals-private` + `<name>-concerns-isolated` ban pairs in
 * `model.ts` (PR #34 for `workflowSchedulerSpec`, PR #38 for
 * `promotion`). Lock the compiled shape so future tweaks don't silently
 * change the emitted rule shape.
 */
import { describe, expect, it } from 'vitest'
import { compileSubDomain } from '../src/internal/compileSubDomain.ts'

// `describe(compileSubDomain, ...)` (function-reference form, not a string
// literal) is enforced by `vitest/prefer-describe-function-title` in
// `.oxlintrc.json` at repo root. The autofix silently rewrites the
// string form whenever the title matches an in-scope identifier — so
// `describe('compileSubDomain', …)` will not survive `lefthook` pre-commit.
describe(compileSubDomain, () => {
  it('emits an `internals-private` rule scoped to the named files', () => {
    const rules = compileSubDomain({
      _wsKind: 'sub-domain',
      internals: ['state.ts', 'transitions.ts'],
      name: 'foo',
      path: 'packages/host/src/domain/foo',
    })
    expect(rules).toHaveLength(1)
    expect(rules[0]?.name).toBe('foo-internals-private')
    expect(rules[0]?.severity).toBe('error')
    const from = rules[0]?.from as { path: string }
    const to = rules[0]?.to as { path: string }
    expect(from.path).toBe('^(?!packages/host/src/domain/foo/).+')
    expect(to.path).toBe(String.raw`^packages/host/src/domain/foo/(?:state\.ts|transitions\.ts)$`)
  })

  it('emits a `concerns-isolated` rule when concerns are listed', () => {
    const rules = compileSubDomain({
      _wsKind: 'sub-domain',
      concerns: ['a.ts', 'b.ts', 'c.ts'],
      internals: ['a.ts', 'b.ts', 'c.ts', 'leaf.ts'],
      name: 'bar',
      path: 'packages/host/src/domain/bar',
    })
    expect(rules.map(r => r.name)).toEqual(['bar-internals-private', 'bar-concerns-isolated'])
    const concernsRule = rules[1]
    const from = concernsRule?.from as { path: string }
    const to = concernsRule?.to as { path: string }
    expect(from.path).toBe(String.raw`^packages/host/src/domain/bar/(?:a\.ts|b\.ts|c\.ts)$`)
    expect(to.path).toBe(String.raw`^packages/host/src/domain/bar/(?:a\.ts|b\.ts|c\.ts)$`)
  })

  it('omits the concerns rule when fewer than two concerns are given', () => {
    const rules = compileSubDomain({
      _wsKind: 'sub-domain',
      concerns: ['solo.ts'],
      internals: ['solo.ts'],
      name: 'solo',
      path: 'packages/host/src/domain/solo',
    })
    expect(rules.map(r => r.name)).toEqual(['solo-internals-private'])
  })

  it('escapes file extensions so the regex matches literally', () => {
    const rules = compileSubDomain({
      _wsKind: 'sub-domain',
      internals: ['foo.ts'],
      name: 'esc',
      path: 'packages/host/src/domain/esc',
    })
    const to = rules[0]?.to as { path: string }
    expect(to.path).toContain(String.raw`foo\.ts`)
    expect(to.path).not.toContain('foo.ts$')
  })
})
