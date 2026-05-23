/**
 * RED acceptance test for PAIN `dep-cruiser-allow-by-default-slippage`.
 *
 * Asserts the architecture model is deny-by-default: the compiled
 * `allowed[]` list must contain no catch-all permit that turns the
 * config into allow-by-default-with-opt-out.
 *
 * Today this test fails because `internal/defaultAllowed.ts` ships
 *   { from: { path: '^packages/' }, to: { path: '^packages/' } }
 * — a blanket permit that lets every cross-package import through.
 * Forbidden rules then carve out denials, which is the slippage the
 * PAIN captures.
 *
 * GREEN target: the only entries in `allowed[]` are
 *   - npm/Node built-ins
 *   - intra-package relative imports
 *   - explicit cross-package permits declared via the DSL (none today;
 *     `layeredPackages` / `hexagon.layers` express what IS allowed).
 *
 * Close-PAIN proof: this file is the cited `testPath` — must fail before
 * the refactor and pass after.
 */
import { describe, expect, it } from 'vitest'
import { architecture } from '../src/model.ts'

type AllowedEntry = (typeof architecture.allowed)[number]

const isObjectEmpty = (o: unknown): boolean =>
  o !== null && typeof o === 'object' && Object.keys(o as object).length === 0

const fromCoversAllPackages = (entry: AllowedEntry): boolean => {
  const from = entry.from as { path?: string | readonly string[] } | undefined
  if (from === undefined || isObjectEmpty(from)) {
    return true
  }
  const path = from.path
  if (path === undefined) {
    return true
  }
  const paths = Array.isArray(path) ? (path as readonly string[]) : [path as string]
  return paths.some(p => p === '^packages/' || p === '^packages/(.+)' || p === '.*' || p === '^.*')
}

const toCoversAllPackages = (entry: AllowedEntry): boolean => {
  const to = entry.to as { path?: string | readonly string[]; dependencyTypes?: readonly string[] } | undefined
  if (to === undefined) {
    return false
  }
  // dependencyTypes-only restrictions are not path catch-alls — they
  // permit a *kind* (local, npm, …) regardless of target path. The
  // intra-package relative-imports rule uses this shape; it is NOT the
  // catch-all the PAIN flagged.
  if (to.path === undefined && to.dependencyTypes !== undefined) {
    return false
  }
  if (isObjectEmpty(to) || to.path === undefined) {
    return true
  }
  const paths = Array.isArray(to.path) ? (to.path as readonly string[]) : [to.path as string]
  return paths.some(p => p === '^packages/' || p === '^packages/(.+)')
}

describe('arch-DSL deny-by-default discipline', () => {
  it('no catch-all "any package → any package" permit in allowed[]', () => {
    const catchAll = architecture.allowed.filter(e => fromCoversAllPackages(e) && toCoversAllPackages(e))
    // PAIN `dep-cruiser-allow-by-default-slippage`: this test was RED on
    // `main` because `defaultAllowed.ts` shipped
    //   { from: { path: '^packages/' }, to: { path: '^packages/' } }
    // — a blanket permit that turned dep-cruiser into allow-by-default.
    // After the refactor the catch-all is gone; specific cross-package
    // edges must be declared via `crossPackagePermit('source', […])` in
    // the DSL, compiled into narrowed `from: ^packages/<source>/` permits.
    expect(catchAll, `catch-all allow rules: ${JSON.stringify(catchAll, null, 2)}`).toEqual([])
  })

  it('no fully-empty `from: {}` permit targets a workspace path', () => {
    const wildcardSource = architecture.allowed.filter(e => isObjectEmpty(e.from))
    for (const entry of wildcardSource) {
      const to = entry.to as { path?: string }
      const toPath = String(to.path ?? '')
      expect(toPath, `entry with from:{} must not target a workspace path: ${JSON.stringify(entry)}`).not.toMatch(
        /^\^?packages\//u,
      )
    }
  })

  it('every cross-package permit uses a path-narrowed `from`', () => {
    // Any positive cross-package permit (anything that targets `^packages/...`)
    // must declare its source — otherwise the rule is still permissive.
    const crossPackagePermits = architecture.allowed.filter(e => {
      const to = e.to as { path?: string }
      return typeof to.path === 'string' && /\^packages\//u.test(to.path)
    })
    for (const entry of crossPackagePermits) {
      const from = entry.from as { path?: string }
      expect(from.path, `cross-package permit must narrow its source: ${JSON.stringify(entry)}`).toMatch(
        /^\^packages\/[A-Za-z@-]/u,
      )
    }
  })
})
