/**
 * Acceptance test for `scripts/loop-health.sh` severity policy (P78 / 17.7a).
 *
 * The script tags each loop-health signal with one of three severities:
 *   AUTO       — objective; red exits 1 (pre-push fails).
 *   HYBRID     — partly judgement; red warns; exit 0.
 *   JUDGEMENT  — informational; never fails.
 *
 * The contract these tests pin:
 *   1. A run on the current clean repo exits 0.
 *   2. Replacing one AUTO `pass` with an `auto_fail` injection causes exit 1.
 *   3. Replacing one HYBRID `pass` with a `hybrid_red` injection still exits 0.
 *
 * Mutations are applied to a copy of the script in a tmp dir so the working
 * tree is untouched. Each case copies the script into the tmp dir together
 * with its sibling helpers (so `node packages/host/bin/session-summary.mjs`
 * still resolves via the unchanged repo paths the script references).
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterAll, beforeAll, describe, expect, it } from '@effect/vitest'

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const SCRIPT_PATH = join(REPO_ROOT, 'scripts', 'loop-health.sh')

let TMP: string
beforeAll(() => {
  TMP = join(tmpdir(), `loop-health-${Date.now()}`)
  mkdirSync(TMP, { recursive: true })
})
afterAll(() => {
  rmSync(TMP, { force: true, recursive: true })
})

const runMutated = (mutate: (src: string) => string): { exitCode: number; stdout: string } => {
  const original = readFileSync(SCRIPT_PATH, 'utf8')
  const mutated = mutate(original)
  const mutatedPath = join(TMP, `loop-health-${Date.now()}-${Math.random().toString(36).slice(2)}.sh`)
  writeFileSync(mutatedPath, mutated)
  const result = spawnSync('bash', [mutatedPath], { cwd: REPO_ROOT, encoding: 'utf8' })
  return { exitCode: result.status ?? -1, stdout: (result.stdout ?? '') + (result.stderr ?? '') }
}

describe('loop-health.sh — severity policy (P78 / 17.7a)', () => {
  it('current repo: AUTO clean → exit 0', () => {
    const result = spawnSync('bash', [SCRIPT_PATH], { cwd: REPO_ROOT, encoding: 'utf8' })
    expect(result.status).toBe(0)
  })

  it('injected AUTO red signal → exit 1 (pre-push gate fails)', () => {
    const { exitCode, stdout } = runMutated(src =>
      // Mutate whichever PAIN-backlog branch is active for the current backlog
      // (auto_fail > 4, hybrid_red > 2, pass AUTO otherwise) so the test is
      // robust to the live PAIN count.
      src.replace(
        /(?:auto_fail|hybrid_red|pass AUTO) "PAIN backlog: \$PAIN_OPEN open[^"]*"/gu,
        'auto_fail "TEST INJECTION: simulated AUTO failure"',
      ),
    )
    expect(exitCode).toBe(1)
    expect(stdout).toContain('[AUTO] TEST INJECTION')
    expect(stdout).toContain('AUTO red — pre-push fails')
  })

  it('injected HYBRID red signal → exit 0 (warning only)', () => {
    const { exitCode, stdout } = runMutated(src =>
      src.replace(
        /pass HYBRID "Last hunt: \$\{DAYS_AGO\} days ago \(\$\{LAST_HUNT_DATE\}\)"/u,
        'hybrid_red "TEST INJECTION: simulated HYBRID warning"',
      ),
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain('[HYBRID] TEST INJECTION')
    expect(stdout).toContain('HYBRID/JUDGEMENT signals')
  })
})
