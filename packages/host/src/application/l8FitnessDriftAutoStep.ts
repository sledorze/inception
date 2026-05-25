/**
 * L8 R9 fitness-drift AUTO step — bound effect for `host:l8-fitness-drift-check`.
 *
 * Runs `checkFitnessDrift` (§3.5 R9) for each L1–L7 coached workflow ID.
 * Fails with `HostStepError` when any workflow's successRate ↔ georgesAcceptanceRate
 * Pearson correlation falls below 0.5. Vacuously passes until acceptance-rate data
 * flows in (georgesAcceptanceRate defaults to 0; zero-variance series → correlation=null
 * → no drift declared per `checkFitnessDrift` semantics).
 *
 * Wired in `bind.ts` under `L8_FITNESS_DRIFT_KEY`.
 */
import { Effect } from 'effect'
import { checkFitnessDrift } from './helpers/checkFitnessDrift.ts'
import type { EventStore } from '../ports/driven/EventStore.ts'
import type { FitnessLedger } from '../ports/driven/FitnessLedger.ts'
import { HostStepError } from '../ports/driven/HostStepRegistry.ts'

const COACHED_WORKFLOW_IDS = [
  'l1-friction-fix',
  'l2-cycle-hunt',
  'l3-assessment-frame',
  'l4-supervisor-monitor',
  'l5-capability-promotion',
  'l6-session-context',
  'l7-breakdown-strategy',
] as const

export const L8_FITNESS_DRIFT_KEY = 'host:l8-fitness-drift-check' as const

export const l8FitnessDriftAutoStep: Effect.Effect<void, HostStepError, FitnessLedger | EventStore> = Effect.gen(
  function* () {
    const drifted: string[] = []
    for (const workflowId of COACHED_WORKFLOW_IDS) {
      const result = yield* checkFitnessDrift({ workflowId }).pipe(Effect.orDie)
      if (result.drifted) {
        drifted.push(workflowId)
      }
    }
    if (drifted.length > 0) {
      return yield* new HostStepError({
        detail: `R9 fitness drift in ${drifted.length} workflow(s): ${drifted.join(', ')}`,
        key: L8_FITNESS_DRIFT_KEY,
      })
    }
  },
)
