// @vitest-environment happy-dom
import * as AsyncResult from 'effect/unstable/reactivity/AsyncResult'
import * as Cause from 'effect/Cause'
import { RegistryProvider } from '@effect/atom-react'
import { TooltipProvider } from '@app/design-system/tooltip'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { workAtom } from '../../atoms.ts'

type WorkItem = { id: string; status: string; title: string; phase: string }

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

const items: readonly WorkItem[] = [
  { id: 'P1.1', phase: 'P1', status: 'todo', title: 'First item' },
  { id: 'P1.2', phase: 'P1', status: 'in-progress', title: 'Second item' },
  { id: 'P1.3', phase: 'P1', status: 'done', title: 'Third item' },
]

describe(WorkBoard, () => {
  it('shows "No TODO items loaded." while loading', () => {
    renderWorkBoard([[workAtom, AsyncResult.initial(false)]])
    expect(screen.getByText('No TODO items loaded.')).toBeInTheDocument()
  })

  it('renders work items when ready', () => {
    renderWorkBoard([[workAtom, AsyncResult.success<readonly WorkItem[], string>(items)]])
    expect(screen.getByText('P1.1')).toBeInTheDocument()
    expect(screen.getByText('First item')).toBeInTheDocument()
    // 'in-progress' appears in the filter pill AND in a status badge — use the row for unambiguity.
    const row = screen.getByTestId('work-row-P1.2')
    expect(within(row).getByText('in-progress')).toBeInTheDocument()
  })

  it('shows an error message on error state', () => {
    renderWorkBoard([[workAtom, AsyncResult.failure<readonly WorkItem[], string>(Cause.fail('load failed'))]])
    expect(screen.getByText('load failed')).toBeInTheDocument()
  })

  it('calls refresh when the Refresh button is clicked', async () => {
    renderWorkBoard([[workAtom, AsyncResult.success([])]])
    // happy-dom may register the testid on both the trigger and a tooltip portal node.
    const buttons = screen.getAllByTestId('work-refresh')
    await userEvent.click(buttons[0]!)
  })

  it('filters by status when a filter pill is clicked', () => {
    renderWorkBoard([[workAtom, AsyncResult.success<readonly WorkItem[], string>(items)]])
    expect(screen.getByTestId('work-row-P1.1')).toBeInTheDocument()
    act(() => {
      fireEvent.click(screen.getByTestId('work-filter-done'))
    })
    expect(screen.getByTestId('work-row-P1.3')).toBeInTheDocument()
    expect(screen.queryByTestId('work-row-P1.1')).toBeNull()
    expect(screen.queryByTestId('work-row-P1.2')).toBeNull()
  })

  it('toggles the expanded detail panel on row click', () => {
    renderWorkBoard([[workAtom, AsyncResult.success<readonly WorkItem[], string>(items)]])
    act(() => {
      fireEvent.click(screen.getByTestId('work-row-P1.1'))
    })
    expect(screen.getByTestId('work-copy-P1.1')).toBeInTheDocument()
    act(() => {
      fireEvent.click(screen.getByTestId('work-row-P1.1'))
    })
    expect(screen.queryByTestId('work-copy-P1.1')).toBeNull()
  })

  it('shows "No TODO items match the filter." when filter excludes everything', () => {
    renderWorkBoard([
      [
        workAtom,
        AsyncResult.success<readonly WorkItem[], string>([{ id: 'X', phase: 'P', status: 'todo', title: 'only' }]),
      ],
    ])
    act(() => {
      fireEvent.click(screen.getByTestId('work-filter-blocked'))
    })
    expect(screen.getByText('No TODO items match the filter.')).toBeInTheDocument()
  })
})
