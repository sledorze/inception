// @vitest-environment happy-dom
import * as AsyncResult from 'effect/unstable/reactivity/AsyncResult'
import { RegistryProvider } from '@effect/atom-react'
import { TooltipProvider } from '@app/design-system/tooltip'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  approveDocumentEditAtom,
  documentEditsAtom,
  idleCycleAtom,
  rejectDocumentEditAtom,
  triggerAlfredAtom,
} from '../../atoms.ts'
import { WorkingMethodEdits } from './WorkingMethodEdits.tsx'

interface DocumentEditEntry {
  readonly contentHash: string
  readonly actor: string
  readonly occurredAt: string
  readonly payload: {
    readonly docPath: string
    readonly rationale: string
    readonly evidenceCorrelationIds: readonly string[]
    readonly content: string
  }
}

const seedAll = (edits: readonly DocumentEditEntry[]): Iterable<readonly [unknown, unknown]> => [
  [documentEditsAtom, AsyncResult.success<readonly DocumentEditEntry[], string>(edits)],
  [approveDocumentEditAtom, AsyncResult.initial<string, string>(false)],
  [rejectDocumentEditAtom, AsyncResult.initial<string, string>(false)],
  [idleCycleAtom, AsyncResult.initial<{ readonly eventId: string }, string>(false)],
  [triggerAlfredAtom, AsyncResult.initial<{ readonly analysisId: string }, string>(false)],
]

const renderEdits = (initialValues: Iterable<readonly [unknown, unknown]>) =>
  render(
    <RegistryProvider
      initialValues={
        initialValues as Iterable<readonly [import('effect/unstable/reactivity/Atom').Atom<unknown>, unknown]>
      }
    >
      <TooltipProvider>
        <WorkingMethodEdits />
      </TooltipProvider>
    </RegistryProvider>,
  )

describe(WorkingMethodEdits, () => {
  it('renders the empty state when there are no pending edits', () => {
    renderEdits(seedAll([]))
    expect(screen.getByText(/No pending working-method edits/u)).toBeInTheDocument()
  })

  it('renders one card per edit when the list is ready', () => {
    renderEdits(
      seedAll([
        {
          actor: 'alfred',
          contentHash: 'h-alpha',
          occurredAt: '2026-05-22T10:00:00Z',
          payload: {
            content: 'edit content alpha',
            docPath: 'docs/agent.md',
            evidenceCorrelationIds: ['corr-1'],
            rationale: 'Alpha rationale',
          },
        },
        {
          actor: 'claude',
          contentHash: 'h-beta',
          occurredAt: '2026-05-22T11:00:00Z',
          payload: {
            content: 'edit content beta',
            docPath: 'CLAUDE.md',
            evidenceCorrelationIds: [],
            rationale: 'Beta rationale',
          },
        },
      ]),
    )
    expect(screen.getByText('docs/agent.md')).toBeInTheDocument()
    expect(screen.getByText('CLAUDE.md')).toBeInTheDocument()
    expect(screen.getByText('Alpha rationale')).toBeInTheDocument()
  })
})
