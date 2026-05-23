/**
 * Acceptance test placeholder for PAIN
 * `workflow-tier1-formal-spec-link-check-missing`.
 *
 * When a workflow's steps touch a Tier-1 surface (a port / event listed as
 * Tier-1 in `docs/SPEC.md` §3 or the Kernel manifest), CI must reject a
 * registration that lacks a paired `formal/<workflowId>.tla` spec.
 *
 * The PAIN body specifies the failing assertion this file will carry once a
 * real Tier-1-touching workflow exists in the codebase. Until then the
 * mechanism cannot be exercised without an artificial fixture, so the test
 * is parked here as `it.todo` rather than as a `.fails` test (which would
 * silently flip on any unrelated breakage of the check site).
 *
 * Closure path:
 *   1. The first workflow that touches a Tier-1 surface lands.
 *   2. `application/checkTier1WorkflowsHaveFormalSpecs.ts` is implemented.
 *   3. This file's `it.todo` becomes the red→green acceptance test cited in
 *      `close-pain-item` with `testPath = <this file>`.
 */
import { describe, it } from '@effect/vitest'

describe('checkTier1WorkflowsHaveFormalSpecs (deferred)', () => {
  it.todo('rejects a workflow whose step touches a Tier-1 port/event with no formal/<id>.tla spec')
})
