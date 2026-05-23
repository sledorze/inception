/**
 * Acceptance test for PAIN `monitor-typecheck-not-green`.
 *
 * The root `pnpm typecheck` command must include every package that defines
 * a `tsconfig.json` — otherwise red typecheck regressions in an excluded
 * package go undetected by both the local pre-push gate and CI.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../../../package.json'), 'utf8')) as {
  readonly scripts: { readonly typecheck: string }
}

const REQUIRED_PROJECTS = [
  'packages/host/tsconfig.json',
  'packages/app/tsconfig.json',
  'packages/backoffice/tsconfig.json',
  'packages/monitor/tsconfig.json',
] as const

describe('root `pnpm typecheck` command', () => {
  for (const project of REQUIRED_PROJECTS) {
    it(`includes ${project}`, () => {
      expect(pkg.scripts.typecheck).toContain(project)
    })
  }
})
