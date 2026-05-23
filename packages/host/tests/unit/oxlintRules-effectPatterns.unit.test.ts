/**
 * P84 split (2/5) of the original `oxlint-rules.unit.test.ts`:
 * the `effect-patterns/*` rule family — date/clock, runPromise-in-tests,
 * effect-gen-without-vitest, inline-correlation-id, async-in-src,
 * raw-promise, try-catch-in-src.
 */
import { afterAll, beforeAll, describe, expect, it } from '@effect/vitest'
import { setupOxlintFixtures, type OxlintFixtures } from '../helpers/oxlintFixtures.ts'

let fx: OxlintFixtures
beforeAll(() => {
  fx = setupOxlintFixtures('effectPatterns')
})
afterAll(() => {
  fx.cleanup()
})

// ── effect-patterns/no-date-clock ────────────────────────────────────────────

const dateClockCases: { desc: string; expectError: boolean; expectMsg?: string; path: string; src: string }[] = [
  {
    desc: 'Date.now() in src/ → error',
    expectError: true,
    expectMsg: 'Clock',
    path: 'packages/host/src/adapters/driven/probe_date.ts',
    src: `const _x = Date.now()\n`,
  },
  {
    desc: 'new Date() in src/ → error',
    expectError: true,
    expectMsg: 'Clock',
    path: 'packages/host/src/adapters/driven/probe_newdate.ts',
    src: `const _x = new Date()\n`,
  },
  {
    desc: 'new Date(ms) in src/ → allowed',
    expectError: false,
    path: 'packages/host/src/adapters/driven/probe_newdate_ok.ts',
    src: `declare const ms: number\nconst _x = new Date(ms).toISOString()\n`,
  },
  {
    desc: 'Date.now() in tests/ → error',
    expectError: true,
    expectMsg: 'Clock',
    path: 'packages/host/tests/unit/probe_date.ts',
    src: `const _x = Date.now()\n`,
  },
  {
    desc: 'new Date() in tests/ → error',
    expectError: true,
    expectMsg: 'Clock',
    path: 'packages/host/tests/unit/probe_newdate_tests.ts',
    src: `const _x = new Date()\n`,
  },
  {
    desc: 'new Date() in exempted oxlint-rules test file → allowed',
    expectError: false,
    path: 'packages/host/tests/unit/oxlintRules-effectPatterns.unit.test.ts',
    src: `const _x = new Date()\n`,
  },
]

describe('effect-patterns/no-date-clock — Date.now / new Date', () => {
  it.each(dateClockCases)('$desc', ({ path, src, expectError, expectMsg }) => {
    const { exitCode, stdout } = fx.lint(path, src)
    expect(exitCode).toBe(expectError ? 1 : 0)
    if (expectMsg !== undefined) {
      expect(stdout).toContain(expectMsg)
    }
  })
})

// ── effect-patterns/no-runpromise-in-tests ───────────────────────────────────

const runPromiseCases: { desc: string; expectError: boolean; path: string }[] = [
  {
    desc: 'errors on Effect.runPromise in tests/',
    expectError: true,
    path: 'packages/host/tests/unit/probe_runpromise.ts',
  },
  {
    desc: 'allows Effect.runPromise in src/',
    expectError: false,
    path: 'packages/host/src/adapters/driven/probe_runpromise.ts',
  },
]

const RUNPROMISE_SRC = `import { Effect } from 'effect'\nEffect.runPromise(Effect.void)\n`

describe('effect-patterns/no-runpromise-in-tests — Effect.runPromise', () => {
  it.each(runPromiseCases)('$desc', ({ path, expectError }) => {
    const { exitCode, stdout } = fx.lint(path, RUNPROMISE_SRC)
    expect(exitCode).toBe(expectError ? 1 : 0)
    if (expectError) {
      expect(stdout).toContain('runPromise')
      expect(stdout).toContain('it.effect')
    }
  })
})

// ── effect-patterns/no-effect-gen-without-vitest ─────────────────────────────

describe('effect-patterns/no-effect-gen-without-vitest — Effect.gen in tests', () => {
  it('errors when Effect.gen used without @effect/vitest import', () => {
    const { exitCode, stdout } = fx.lint(
      'packages/host/tests/unit/probe_gen_novitest.ts',
      [
        `import { Effect } from 'effect'`,
        `import { describe, it } from 'vitest'`,
        `describe('x', () => {`,
        `  it('y', () => { Effect.gen(function*() { yield* Effect.void }) })`,
        `})`,
        ``,
      ].join('\n'),
    )
    expect(exitCode).toBe(1)
    expect(stdout).toContain('@effect/vitest')
  })

  it('allows Effect.gen when @effect/vitest is imported', () => {
    const { exitCode } = fx.lint(
      'packages/host/tests/unit/probe_gen_vitest.ts',
      [
        `import { Effect } from 'effect'`,
        `import { it } from '@effect/vitest'`,
        `it.effect('y', () => Effect.gen(function*() { yield* Effect.void }))`,
        ``,
      ].join('\n'),
    )
    expect(exitCode).toBe(0)
  })

  it('allows Effect.gen when runPromise bridge is used (ManagedRuntime pattern)', () => {
    const { exitCode } = fx.lint(
      'packages/host/tests/unit/probe_gen_bridge.ts',
      [
        `import { Effect, ManagedRuntime, Layer } from 'effect'`,
        `import { describe, it } from 'vitest'`,
        `const rt = ManagedRuntime.make(Layer.empty)`,
        `const run = <A>(e: Effect.Effect<A>) => rt.runPromise(e)`,
        `describe('x', () => {`,
        `  it('y', async () => { await run(Effect.gen(function*() { yield* Effect.void })) })`,
        `})`,
        ``,
      ].join('\n'),
    )
    expect(exitCode).toBe(0)
  })

  it('does NOT fire on Effect.gen in src/', () => {
    const { exitCode } = fx.lint(
      'packages/host/src/adapters/driven/probe_gen.ts',
      `import { Effect } from 'effect'\nconst _x = Effect.gen(function*() { yield* Effect.void })\n`,
    )
    expect(exitCode).toBe(0)
  })
})

// ── effect-patterns/no-inline-correlation-id ─────────────────────────────────

const correlationIdCases: { desc: string; expectError: boolean; path: string; src: string }[] = [
  {
    desc: 'errors on correlationId: randomUUID() in src/',
    expectError: true,
    path: 'packages/host/src/adapters/driven/probe_corr.ts',
    src: `import { randomUUID } from 'node:crypto'\nconst _e = { correlationId: randomUUID(), kind: 'X' }\n`,
  },
  {
    desc: 'allows correlationId = randomUUID() variable assignment',
    expectError: false,
    path: 'packages/host/src/application/probe_submitgoal.ts',
    src: `import { randomUUID } from 'node:crypto'\nexport const correlationId = randomUUID()\n`,
  },
  {
    desc: 'allows correlationId: someOtherId (not randomUUID)',
    expectError: false,
    path: 'packages/host/src/adapters/driven/probe_corr_ok.ts',
    src: `declare const id: string\nconst _e = { correlationId: id, kind: 'X' }\n`,
  },
]

describe('effect-patterns/no-inline-correlation-id — correlationId: randomUUID()', () => {
  it.each(correlationIdCases)('$desc', ({ path, src, expectError }) => {
    const { exitCode, stdout } = fx.lint(path, src)
    expect(exitCode).toBe(expectError ? 1 : 0)
    if (expectError) {
      expect(stdout).toContain('correlationId')
      expect(stdout).toContain('CurrentCorrelationId')
    }
  })
})

// ── effect-patterns/no-async-in-src (P35) ────────────────────────────────────

describe('effect-patterns/no-async-in-src (P35) — async keyword banned in host/src/', () => {
  it('async function declaration in src/ → error', () => {
    const { exitCode, stdout } = fx.lint(
      'packages/host/src/application/probe_async_fn.ts',
      `async function foo(): Promise<void> { await Promise.resolve() }\n`,
    )
    expect(exitCode).not.toBe(0)
    expect(stdout).toContain('no-async-in-src')
  })

  it('async arrow in src/ → error', () => {
    const { exitCode, stdout } = fx.lint(
      'packages/host/src/application/probe_async_arrow.ts',
      `const bar = async (): Promise<string> => 'ok'\n`,
    )
    expect(exitCode).not.toBe(0)
    expect(stdout).toContain('no-async-in-src')
  })
})

// ── P46 GREEN — no-async-in-src: AwaitExpression visitor (TODO 10.9) ─────────

describe('effect-patterns/no-async-in-src — top-level await (P46)', () => {
  it('flags await at module scope in src/', () => {
    const { exitCode, stdout } = fx.lint(
      'packages/host/src/application/probe_toplevel_await.ts',
      `import { Effect } from 'effect'\nawait Effect.runPromise(Effect.void)\n`,
    )
    expect(exitCode).not.toBe(0)
    expect(stdout).toContain('no-async-in-src')
  })
})

// ── P46 GREEN — no-raw-promise: .then visitor + bypass hardening (TODO 10.9) ─

describe('effect-patterns/no-raw-promise — .then chaining (P46)', () => {
  it('flags .then( chaining on a promise in src/', () => {
    const { exitCode, stdout } = fx.lint(
      'packages/host/src/application/probe_promise_then.ts',
      `declare const p: Promise<void>\nconst _r = p.then(() => {})\n`,
    )
    expect(exitCode).not.toBe(0)
    expect(stdout).toContain('no-raw-promise')
  })

  it('bypass marker embedded in a string literal must not silence the rule', () => {
    const { exitCode } = fx.lint(
      'packages/host/src/application/probe_bypass_string.ts',
      `const _s = '// promise-bridge: intentional'\ndeclare const p: Promise<void>\nconst _r = p.then(() => {})\n`,
    )
    // A string literal containing the marker does not start the line with //,
    // so the line-start check correctly refuses the bypass.
    expect(exitCode).not.toBe(0)
  })
})

// ── effect-patterns/no-try-catch-in-src (P39) ────────────────────────────────

describe('effect-patterns/no-try-catch-in-src (P39) — try/catch banned in host/src/', () => {
  it('try/catch block in src/ → error', () => {
    const { exitCode, stdout } = fx.lint(
      'packages/host/src/application/probe_try_catch.ts',
      `function probe(x: unknown): boolean { try { return !!x } catch { return false } }\n`,
    )
    expect(exitCode).not.toBe(0)
    expect(stdout).toContain('no-try-catch-in-src')
  })

  it('try/catch-with-binding in src/ → error', () => {
    const { exitCode, stdout } = fx.lint(
      'packages/host/src/application/probe_try_catch_binding.ts',
      `function probe(): void { try { throw new Error() } catch (e) { console.error(e) } }\n`,
    )
    expect(exitCode).not.toBe(0)
    expect(stdout).toContain('no-try-catch-in-src')
  })
})
