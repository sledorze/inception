// @vitest-environment happy-dom
import * as AsyncResult from 'effect/unstable/reactivity/AsyncResult'
import { RegistryProvider } from '@effect/atom-react'
import { TooltipProvider } from '@app/design-system/tooltip'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { proposalsAtom, promoteProposalAtom } from '../../atoms.ts'
import { Proposals } from './Proposals.tsx'

interface ProposalEntry {
  readonly contentHash: string
  readonly payload: { readonly name?: string; readonly description?: string }
}

const renderProposals = (initialValues: Iterable<readonly [unknown, unknown]> = []) =>
  render(
    <RegistryProvider
      initialValues={
        initialValues as Iterable<readonly [import('effect/unstable/reactivity/Atom').Atom<unknown>, unknown]>
      }
    >
      <TooltipProvider>
        <MemoryRouter>
          <Proposals />
        </MemoryRouter>
      </TooltipProvider>
    </RegistryProvider>,
  )

describe(Proposals, () => {
  it('renders the empty state when the proposal list is empty', () => {
    renderProposals([
      [proposalsAtom, AsyncResult.success<readonly ProposalEntry[], string>([])],
      [promoteProposalAtom, AsyncResult.initial<string, string>(false)],
    ])
    expect(screen.getByText(/No pending proposals/u)).toBeInTheDocument()
  })

  it('renders one card per proposal when the list is ready', () => {
    renderProposals([
      [
        proposalsAtom,
        AsyncResult.success<readonly ProposalEntry[], string>([
          { contentHash: 'h-aaa', payload: { description: 'one', name: 'cap-one' } },
          { contentHash: 'h-bbb', payload: { description: 'two', name: 'cap-two' } },
        ]),
      ],
      [promoteProposalAtom, AsyncResult.initial<string, string>(false)],
    ])
    expect(screen.getByText(/cap-one/u)).toBeInTheDocument()
    expect(screen.getByText(/cap-two/u)).toBeInTheDocument()
  })
})
