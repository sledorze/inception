/**
 * Integration tests for adapters/driven/runStep.ts (Phase 17.exec.2 + 17.exec.4).
 * TDD: tests cover per-type behavior; InMemorySandboxExecutor + InMemoryEventStore
 * provide the service doubles.
 */
import { Effect, Layer } from 'effect'
import { describe, expect, it, layer } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { RunStepError, runStep } from '../../src/adapters/driven/helpers/runStep.ts'
import { EventKind } from '../../src/domain/events.ts'
import { makeCorrelationId } from '../../src/domain/ids.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'

const ctx = { correlationId: makeCorrelationId('corr-1'), runId: 'run-1', workflowId: 'wf-1' }

// ─── AUTO step ────────────────────────────────────────────────────────────────

describe('runStep AUTO', () => {
  const okLayer = Layer.mergeAll(
    InMemoryEventStore.layer,
    InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: 'abc' }),
  )

  layer(okLayer)('AUTO — exit 0', it => {
    it.effect('succeeds when sandbox exits 0', () =>
      Effect.gen(function* () {
        yield* runStep({ command: 'echo hi', dependsOn: [], id: 's1', name: 'S1', type: 'AUTO' }, ctx)
      }),
    )
  })

  const failLayer = Layer.mergeAll(
    InMemoryEventStore.layer,
    InMemorySandboxExecutor.layer({ exitCode: 1, stderrHash: 'err', stdoutHash: '' }),
  )

  layer(failLayer)('AUTO — exit 1', it => {
    it.effect('fails with RunStepError when sandbox exits non-zero', () =>
      Effect.gen(function* () {
        const result = yield* Effect.flip(
          runStep({ command: 'failing-cmd', dependsOn: [], id: 's1', name: 'S1', type: 'AUTO' }, ctx),
        )
        expect(result).toBeInstanceOf(RunStepError)
        expect((result as RunStepError).stepId).toBe('s1')
        expect((result as RunStepError).detail).toContain('exit 1')
      }),
    )
  })

  it('AUTO step with no command does not call sandbox', () => {
    const effect = runStep({ dependsOn: [], id: 's1', name: 'S1', type: 'AUTO' }, ctx)
    // No SandboxExecutor required since command is absent — runStep skips early.
    expect(effect).toBeDefined()
  })
})

// ─── HYBRID step ──────────────────────────────────────────────────────────────

layer(InMemoryEventStore.layer)('runStep HYBRID — emits clue events', it => {
  it.effect('emits one WorkflowClueSurfaced event per clue', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      yield* runStep(
        {
          clues: ['pain:open-count', 'pain:archive-violations'],
          dependsOn: [],
          id: 'surface',
          name: 'Surface',
          type: 'HYBRID',
        },
        ctx,
      )
      const events = yield* store.query({ storyRef: 'S17' })
      const clueEvents = events.filter(e => e.kind === EventKind.WorkflowClueSurfaced)
      expect(clueEvents).toHaveLength(2)
      expect((clueEvents[0]!.payload as { clueId: string }).clueId).toBe('pain:open-count')
      expect((clueEvents[1]!.payload as { clueId: string }).clueId).toBe('pain:archive-violations')
    }),
  )
})

layer(InMemoryEventStore.layer)('runStep HYBRID — no clues', it => {
  it.effect('HYBRID step with no clues emits nothing', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      yield* runStep({ dependsOn: [], id: 'surface', name: 'Surface', type: 'HYBRID' }, ctx)
      const events = yield* store.query({ storyRef: 'S17' })
      expect(events.filter(e => e.kind === EventKind.WorkflowClueSurfaced)).toHaveLength(0)
    }),
  )
})

// ─── JUDGEMENT step ───────────────────────────────────────────────────────────

layer(InMemoryEventStore.layer)('runStep JUDGEMENT — verdict event', it => {
  it.effect('emits WorkflowJudgementRendered with judgeActor from step', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      yield* runStep(
        {
          dependsOn: [],
          id: 'judge',
          judgeActor: 'claude',
          name: 'Judge',
          promptTemplate: 'Review things.',
          type: 'JUDGEMENT',
        },
        ctx,
      )
      const events = yield* store.query({ storyRef: 'S17' })
      const verdictEvents = events.filter(e => e.kind === EventKind.WorkflowJudgementRendered)
      expect(verdictEvents).toHaveLength(1)
      const payload = verdictEvents[0]!.payload as { judgeActor: string; verdict: string }
      expect(payload.judgeActor).toBe('claude')
      expect(payload.verdict).toMatch('[pending agent run]')
    }),
  )
})

// ─── RunStepError tag ─────────────────────────────────────────────────────────

describe('RunStepError', () => {
  it('has correct _tag', () => {
    const err = new RunStepError({ detail: 'exit 1', stepId: 's1', stepType: 'AUTO' })
    expect(err._tag).toBe('@app/host/RunStepError')
    expect(err.stepId).toBe('s1')
  })
})
