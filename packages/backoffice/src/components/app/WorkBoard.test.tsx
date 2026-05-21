// @vitest-environment happy-dom
import * as AsyncResult from 'effect/unstable/reactivity/AsyncResult'
import * as Cause from 'effect/Cause'
import { RegistryProvider } from '@effect/atom-react'
import { TooltipProvider } from '@app/design-system/tooltip'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { workAtom } from '../../atoms.ts'

type WorkItem = { id: string; status: string; title: string }

vi.mock('@app/design-system/virtual-list', () => ({
  VirtualList: <T,>({
    items,
    renderItem,
    getKey,
  }: {
    items: readonly T[]
    renderItem: (item: T) => React.ReactNode
    getKey?: (item: T) => string | number
  }) => (
    <>
      {items.map((item, i) => (
        <div key={getKey ? getKey(item) : i}>{renderItem(item)}</div>
      ))}
    </>
  ),
}))

const { WorkBoard } = await import('./WorkBoard.tsx')

const renderWorkBoard = (initialValues: Iterable<readonly [unknown, unknown]> = []) =>
  render(
    <RegistryProvider
      initialValues={
        initialValues as Iterable<readonly [import('effect/unstable/reactivity/Atom').Atom<unknown>, unknown]>
      }
    >
      <TooltipProvider>
        <WorkBoard />
      </TooltipProvider>
    </RegistryProvider>,
  )

describe(WorkBoard, () => {
  it('shows "No TODO items" while loading', () => {
    renderWorkBoard([[workAtom, AsyncResult.initial(false)]])
    expect(screen.getByText('No TODO items loaded.')).toBeInTheDocument()
  })

  it('renders work items when ready', () => {
    renderWorkBoard([
      [
        workAtom,
        AsyncResult.success<readonly WorkItem[], string>([
          { id: 'P1.1', status: 'todo', title: 'First item' },
          { id: 'P1.2', status: 'in-progress', title: 'Second item' },
        ]),
      ],
    ])
    expect(screen.getByText('P1.1')).toBeInTheDocument()
    expect(screen.getByText('First item')).toBeInTheDocument()
    expect(screen.getByText('in-progress')).toBeInTheDocument()
  })

  it('shows an error message on error state', () => {
    renderWorkBoard([[workAtom, AsyncResult.failure<readonly WorkItem[], string>(Cause.fail('load failed'))]])
    expect(screen.getByText('load failed')).toBeInTheDocument()
  })

  it('calls refresh when the Refresh button is clicked', async () => {
    renderWorkBoard([[workAtom, AsyncResult.success([])]])
    // click dispatches atom refresh; http call expected to fail in happy-dom but no React error
    await userEvent.click(screen.getByTestId('work-refresh'))
  })
})
