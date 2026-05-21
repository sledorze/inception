// @vitest-environment happy-dom
import { TooltipProvider } from '@app/design-system/tooltip'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AsyncView } from '../../atoms.ts'

type WorkItem = { id: string; status: string; title: string }

const mockRefresh = vi.fn<() => void>()
let mockView: AsyncView<readonly WorkItem[]> = { _tag: 'Loading', waiting: false }

vi.mock('@effect/atom-react', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    RegistryProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    useAtomRefresh: () => mockRefresh,
    useAtomValue: () => mockView,
  }
})

vi.mock('../../atoms.ts', () => ({
  workAtom: Symbol('workAtom'),
  workView: Symbol('workView'),
}))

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

describe(WorkBoard, () => {
  beforeEach(() => {
    mockRefresh.mockReset()
    mockView = { _tag: 'Loading', waiting: false }
  })

  it('shows "No TODO items" while loading', () => {
    renderWorkBoard()
    expect(screen.getByText('No TODO items loaded.')).toBeInTheDocument()
  })

  it('renders work items when ready', () => {
    mockView = {
      _tag: 'Ready',
      value: [
        { id: 'P1.1', status: 'todo', title: 'First item' },
        { id: 'P1.2', status: 'in-progress', title: 'Second item' },
      ],
      waiting: false,
    }
    renderWorkBoard()
    expect(screen.getByText('P1.1')).toBeInTheDocument()
    expect(screen.getByText('First item')).toBeInTheDocument()
    expect(screen.getByText('in-progress')).toBeInTheDocument()
  })

  it('shows an error message on error state', () => {
    mockView = { _tag: 'Error', message: 'load failed', waiting: false }
    renderWorkBoard()
    expect(screen.getByText('load failed')).toBeInTheDocument()
  })

  it('calls refresh when the Refresh button is clicked', async () => {
    renderWorkBoard()
    await userEvent.click(screen.getByTestId('work-refresh'))
    expect(mockRefresh).toHaveBeenCalledWith(expect.any(Object))
  })
})

function renderWorkBoard() {
  const { WorkBoard: W } = { WorkBoard }
  return render(
    <TooltipProvider>
      <W />
    </TooltipProvider>,
  )
}
