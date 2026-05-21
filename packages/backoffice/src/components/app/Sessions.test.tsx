// @vitest-environment happy-dom
import { TooltipProvider } from '@app/design-system/tooltip'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AsyncView } from '../../atoms.ts'

type SessionSummary = { eventCount: number; goalCount: number; lastActivity: string; sessionId: string }

const mockRefresh = vi.fn<() => void>()
let mockView: AsyncView<readonly SessionSummary[]> = { _tag: 'Loading', waiting: false }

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
  sessionsAtom: Symbol('sessionsAtom'),
  sessionsView: Symbol('sessionsView'),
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

vi.mock('./Patterns.tsx', () => ({ Patterns: () => <div data-testid="patterns-mock" /> }))
vi.mock('./SessionDetail.tsx', () => ({ SessionDetail: () => <div data-testid="session-detail-mock" /> }))

const { Sessions } = await import('./Sessions.tsx')

const renderSessions = () =>
  render(
    <TooltipProvider>
      <MemoryRouter>
        <Sessions />
      </MemoryRouter>
    </TooltipProvider>,
  )

describe(Sessions, () => {
  beforeEach(() => {
    mockRefresh.mockReset()
    mockView = { _tag: 'Loading', waiting: false }
  })

  it('shows "No sessions yet" when the list is empty', () => {
    mockView = { _tag: 'Ready', value: [], waiting: false }
    renderSessions()
    expect(screen.getByText('No sessions yet.')).toBeInTheDocument()
  })

  it('renders a row per session when ready', () => {
    mockView = {
      _tag: 'Ready',
      value: [
        { eventCount: 5, goalCount: 2, lastActivity: '2026-05-19T10:00:00', sessionId: 'sess-abc123456789' },
        { eventCount: 3, goalCount: 1, lastActivity: '2026-05-18T09:00:00', sessionId: 'sess-xyz987654321' },
      ],
      waiting: false,
    }
    renderSessions()
    expect(screen.getByText(/sess-abc123456789/)).toBeInTheDocument()
    expect(screen.getByText(/sess-xyz987654321/)).toBeInTheDocument()
  })

  it('shows an error message on error state', () => {
    mockView = { _tag: 'Error', message: 'fetch failed', waiting: false }
    renderSessions()
    expect(screen.getByText('fetch failed')).toBeInTheDocument()
  })

  it('calls refresh when the Refresh button is clicked', async () => {
    mockView = { _tag: 'Ready', value: [], waiting: false }
    renderSessions()
    await userEvent.click(screen.getByTestId('sessions-refresh'))
    expect(mockRefresh).toHaveBeenCalledWith(expect.any(Object))
  })

  it('disables the Refresh button while waiting', () => {
    mockView = { _tag: 'Ready', value: [], waiting: true }
    renderSessions()
    expect(screen.getByTestId('sessions-refresh')).toBeDisabled()
  })
})
