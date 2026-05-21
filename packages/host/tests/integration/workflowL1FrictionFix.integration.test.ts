/**
 * Acceptance test for Phase 17.2 — L1 Friction→Fix expressed as a Workflow.
 *
 * Proves the full PAIN-open → archive-with-test-citation path:
 *   1. The L1 workflow definition is structurally valid (validateWorkflow passes).
 *   2. It has typed AUTO / HYBRID / JUDGEMENT steps addressing the audit gaps from
 *      docs/META-LOOPS-AUDIT.md Part 2 (C1, C2, C3/C4, C6, C8, C9).
 *   3. It runs end-to-end via WorkflowRunner, emitting observable trace events.
 *   4. The archive-format validator (C9 AUTO step logic, checkPainArchiveFormat)
 *      detects PAIN closures that lack a test citation.
 *   5. A well-formed closure (with a real test path) passes the validator.
 *
 * Laws touched: L3.4 (workflow emits IdleTick-triggerable trace), §17 (Workflow).
 */
import { Effect, Layer } from 'effect'
import { describe, expect, it, layer } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { checkPainArchiveFormat } from '../../src/checks/PainArchiveChecker.ts'
import { makeL1FrictionFixWorkflow } from '../../src/domain/l1FrictionFixWorkflow.ts'
import { parsePainMd } from '../../src/domain/painParser.ts'
import { validateWorkflow } from '../../src/domain/workflow.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../src/ports/driven/WorkflowStore.ts'

// ── Layer ─────────────────────────────────────────────────────────────────────

const eventStoreLayer = InMemoryEventStore.layer
const workflowStoreLayer = InMemoryWorkflowStore.layer
const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
  Layer.provide(eventStoreLayer),
  Layer.provide(workflowStoreLayer),
  Layer.provide(sandboxLayer),
)

const TestLayer = Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, sandboxLayer)

// ── Structural tests (pure, no Effect context) ────────────────────────────────

describe('L1 workflow structure', () => {
  it('passes validateWorkflow — valid DAG with no duplicate step IDs', () => {
    const wf = makeL1FrictionFixWorkflow()
    expect(validateWorkflow(wf)).toBeNull()
  })

  it('has at least one AUTO, one HYBRID, and one JUDGEMENT step', () => {
    const wf = makeL1FrictionFixWorkflow()
    const types = new Set(wf.steps.map(s => s.type))
    expect(types.has('AUTO')).toBe(true)
    expect(types.has('HYBRID')).toBe(true)
    expect(types.has('JUDGEMENT')).toBe(true)
  })

  it('validate-archive-format is an AUTO step whose command references the archive checker', () => {
    const wf = makeL1FrictionFixWorkflow()
    const step = wf.steps.find(s => s.id === 'validate-archive-format')
    expect(step).toBeDefined()
    expect(step!.type).toBe('AUTO')
    expect(step!.command).toContain('check-pain-archive-format')
  })

  it('surface-unclosed-items is HYBRID and depends on both AUTO steps', () => {
    const wf = makeL1FrictionFixWorkflow()
    const step = wf.steps.find(s => s.id === 'surface-unclosed-items')
    expect(step).toBeDefined()
    expect(step!.type).toBe('HYBRID')
    expect(step!.dependsOn).toContain('validate-archive-format')
    expect(step!.dependsOn).toContain('count-open-pain')
  })

  it('judge-archive-quality is JUDGEMENT with judgeActor=claude', () => {
    const wf = makeL1FrictionFixWorkflow()
    const step = wf.steps.find(s => s.id === 'judge-archive-quality')
    expect(step).toBeDefined()
    expect(step!.type).toBe('JUDGEMENT')
    expect(step!.judgeActor).toBe('claude')
  })
})

// ── PAIN-open path (pure domain, no Effect context) ───────────────────────────

describe('PAIN-open path — parsePainMd', () => {
  it('detects open PAIN items from PAIN.md content', () => {
    const md = [
      '## P99 — Test pain item',
      '',
      '**Severity:** blocks (test)',
      '',
      '**Symptom:** Something is broken.',
      '',
      '**Candidate fix:** Fix it.',
      '',
      '**Acceptance test:** A test that fails before the fix.',
    ].join('\n')
    const items = parsePainMd(md)
    expect(items).toHaveLength(1)
    expect(items[0]!.id).toBe('P99')
    expect(items[0]!.status).toBe('open')
  })
})

// ── Archive-with-test-citation path (pure domain, no Effect context) ──────────

describe('archive-with-test-citation path — checkPainArchiveFormat', () => {
  const alwaysExists = (_p: string) => true
  const neverExists = (_p: string) => false

  it('accepts a closure that cites a real test path', () => {
    const archive = [
      '## P99 — Test pain item',
      '',
      'FIXED 2026-05-21 in abc12345 — test: packages/host/tests/unit/ids.unit.test.ts (P99 green)',
      '',
      '---',
    ].join('\n')
    const violations = checkPainArchiveFormat(archive, alwaysExists)
    expect(violations).toHaveLength(0)
  })

  it('detects a closure that has no test citation (C9 AUTO step catches this)', () => {
    const archive = [
      '## P99 — Test pain item',
      '',
      'FIXED 2026-05-21 in abc12345 — fixed the thing without citing any test',
      '',
      '---',
    ].join('\n')
    const violations = checkPainArchiveFormat(archive, alwaysExists)
    expect(violations).toHaveLength(1)
    expect(violations[0]!.reason).toMatch('missing closure type')
  })

  it('detects a closure whose cited test path does not exist on disk', () => {
    const archive = [
      '## P99 — Test pain item',
      '',
      'FIXED 2026-05-21 in abc12345 — test: packages/host/tests/unit/nonexistent.unit.test.ts (P99 red)',
      '',
      '---',
    ].join('\n')
    const violations = checkPainArchiveFormat(archive, neverExists)
    expect(violations).toHaveLength(1)
    expect(violations[0]!.reason).toMatch('does not exist on disk')
  })
})

// ── End-to-end runner (Effect context) ───────────────────────────────────────

layer(TestLayer)('L1 workflow — end-to-end run via WorkflowRunner', it => {
  it.effect('runs all steps and emits WorkflowRunCompleted event', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      const eventStore = yield* EventStore
      const wf = makeL1FrictionFixWorkflow()
      const runId = 'l1-run-acceptance-001'

      const result = yield* runner.run(wf, runId)
      expect(result.status).toBe('completed')
      expect(result.workflowId).toBe('l1-friction-fix')

      const events = yield* eventStore.query({ storyRef: 'S17' })
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowRunStarted)
      expect(kinds).toContain(EventKind.WorkflowRunCompleted)
      expect(kinds.filter(k => k === EventKind.WorkflowStepCompleted)).toHaveLength(wf.steps.length)
    }),
  )

  it.effect('stores the workflow in WorkflowStore and retrieves it by id', () =>
    Effect.gen(function* () {
      const wfStore = yield* WorkflowStore
      const wf = makeL1FrictionFixWorkflow()
      yield* wfStore.save(wf)
      const retrieved = yield* wfStore.get('l1-friction-fix')
      expect(retrieved._tag).toBe('Some')
      if (retrieved._tag === 'Some') {
        expect(retrieved.value.id).toBe('l1-friction-fix')
        expect(retrieved.value.steps).toHaveLength(wf.steps.length)
      }
    }),
  )
})
