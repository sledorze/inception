/**
 * Acceptance test for PAIN `stryker-misses-new-adapters`.
 *
 * Mutation testing must enforce a score on driven + driving adapters,
 * not only on `application/**`. Without this, new adapters ship with
 * zero mutation coverage and the L2.14 protocol-contract guarantee
 * (Liskov by test, not by intent) silently regresses.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const configPath = resolve(__dirname, '../../../../stryker.config.json')

interface StrykerConfig {
  readonly mutate: ReadonlyArray<string>
}

const config = JSON.parse(readFileSync(configPath, 'utf8')) as StrykerConfig

describe('stryker.config.json — mutate globs', () => {
  it('covers packages/host/src/application/**', () => {
    expect(config.mutate.some(g => g.includes('packages/host/src/application'))).toBe(true)
  })

  it('covers packages/host/src/adapters/** (PAIN stryker-misses-new-adapters)', () => {
    expect(config.mutate.some(g => g.includes('packages/host/src/adapters'))).toBe(true)
  })
})
