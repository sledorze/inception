import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { architecture } from './model.ts'

const require = createRequire(import.meta.url)
const real = require('../../.dependency-cruiser.cjs')

try {
  assert.deepStrictEqual(architecture, real)
  console.log('GREEN — eDSL regenerates .dependency-cruiser.cjs exactly')
} catch (error) {
  console.error('RED —', (error as Error).message.slice(0, 1200))
  process.exit(1)
}
