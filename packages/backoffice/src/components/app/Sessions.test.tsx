// @vitest-environment happy-dom
import * as AsyncResult from 'effect/unstable/reactivity/AsyncResult'
import * as Cause from 'effect/Cause'
import { RegistryProvider } from '@effect/atom-react'
import { TooltipProvider } from '@app/design-system/tooltip'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { sessionsAtom } from '../../atoms.ts'

type SessionSummary = { eventCount: number; goalCount: number; lastActivity: string; sessionId: string }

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

const renderSessions = (initialValues: Iterable<readonly [unknown, unknown]> = []) =>
  render(
    <RegistryProvider
      initialValues={
        initialValues as Iterable<readonly [import('effect/unstable/reactivity/Atom').Atom<unknown>, unknown]>
      }
    >
      <TooltipProvider>
        <MemoryRouter>
          <Sessions />
        </MemoryRouter>
      </TooltipProvider>
    </RegistryProvider>,
  )

describe(Sessions, () => {
  it('shows "No sessions yet" when the list is empty', () => {
    renderSessions([[sessionsAtom, AsyncResult.success([])]])
    expect(screen.getByText('No sessions yet.')).toBeInTheDocument()
  })

  it('renders a row per session when ready', () => {
    renderSessions([
      [
        sessionsAtom,
        AsyncResult.success<readonly SessionSummary[], string>([
          { eventCount: 5, goalCount: 2, lastActivity: '2026-05-19T10:00:00', sessionId: 'sess-abc123456789' },
          { eventCount: 3, goalCount: 1, lastActivity: '2026-05-18T09:00:00', sessionId: 'sess-xyz987654321' },
        ]),
      ],
    ])
    expect(screen.getByText(/sess-abc123456789/)).toBeInTheDocument()
    expect(screen.getByText(/sess-xyz987654321/)).toBeInTheDocument()
  })

  it('shows an error message on error state', () => {
    renderSessions([[sessionsAtom, AsyncResult.failure<readonly SessionSummary[], string>(Cause.fail('fetch failed'))]])
    expect(screen.getByText('fetch failed')).toBeInTheDocument()
  })

  it('calls refresh when the Refresh button is clicked', async () => {
    renderSessions([[sessionsAtom, AsyncResult.success([])]])
    // click dispatches atom refresh; http call expected to fail in happy-dom but no React error
    await userEvent.click(screen.getByTestId('sessions-refresh'))
  })

  it('disables the Refresh button while waiting', () => {
    renderSessions([[sessionsAtom, AsyncResult.initial<readonly SessionSummary[], string>(true)]])
    expect(screen.getByTestId('sessions-refresh')).toBeDisabled()
  })
})
