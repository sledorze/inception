// @vitest-environment happy-dom
// Acceptance test for P-judgement-actor-label:
// judgeActor="claude" must render as "Alfred", not "claude".
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { WorkflowStepRow } from './WorkflowStepRow.tsx'
import type { StepView } from './workflowRunView.ts'

const makeStep = (judgeActor: string): StepView => ({
  clues: [],
  judgements: [{ judgeActor, verdict: 'looks good' }],
  startedAt: '2026-01-01T00:00:00.000Z',
  status: 'completed',
  stepId: 'judge-step',
  stepType: 'JUDGEMENT',
})

it('renders judgeActor="claude" as "Alfred"', () => {
  render(<WorkflowStepRow index={0} step={makeStep('claude')} />)
  expect(screen.getAllByText(/Alfred:/).length).toBeGreaterThan(0)
  expect(screen.queryAllByText(/claude:/).length).toBe(0)
})

it('renders judgeActor="alfred" as "Alfred"', () => {
  render(<WorkflowStepRow index={0} step={makeStep('alfred')} />)
  expect(screen.getAllByText(/Alfred:/).length).toBeGreaterThan(0)
})

it('renders judgeActor="georges" as "Georges"', () => {
  render(<WorkflowStepRow index={0} step={makeStep('georges')} />)
  expect(screen.getAllByText(/Georges:/).length).toBeGreaterThan(0)
})
