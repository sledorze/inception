// @vitest-environment happy-dom
import { RegistryProvider } from '@effect/atom-react'
import { TooltipProvider } from '@app/design-system/tooltip'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionSummary } from '../../hooks/chat.ts'
import { chatClientLayerAtom } from '../../atoms.ts'
import { ChatClient } from '../../api/ChatClient.ts'

const sessions: readonly SessionSummary[] = [
  { eventCount: 4, goalCount: 2, lastActivity: '2024-01-02T00:00:03.000Z', sessionId: 'sess-aaaaaaaa-1111' },
  { eventCount: 1, goalCount: 1, lastActivity: '2024-01-01T00:00:01.000Z', sessionId: 'sess-bbbbbbbb-2222' },
]

const listSessions = vi.fn<() => Promise<readonly SessionSummary[]>>(() => Promise.resolve(sessions))

const makeTestLayer = (overrideSessions?: readonly SessionSummary[]) =>
  Layer.succeed(ChatClient, {
    createTenant: () => Effect.succeed(undefined),
    deleteSession: () => Effect.succeed(undefined),
    getTurns: () => Effect.succeed([] as const),
    listSessions: Effect.tryPromise({
      catch: String,
      try: () => (overrideSessions !== undefined ? Promise.resolve(overrideSessions) : listSessions()),
    }),
    listTenants: Effect.succeed([] as const),
    renameSession: () => Effect.succeed(undefined),
    renameTenant: () => Effect.succeed(undefined),
    respondToGoal: () => Effect.succeed({ correlationId: '', sessionId: '' }),
    sendMessage: () => Effect.succeed({ correlationId: '', sessionId: '' }),
  })

const { SessionList } = await import('./SessionList.tsx')

function LocationProbe() {
  return <div data-testid="location">{useLocation().pathname}</div>
}

const renderAt = (path: string, testLayer = makeTestLayer()) =>
  render(
    <RegistryProvider initialValues={[[chatClientLayerAtom, testLayer]]}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<SessionList />} path="/" />
            <Route element={<LocationProbe />} path="/sessions/:sessionId" />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </RegistryProvider>,
  )

describe('SessionList', () => {
  beforeEach(() => {
    listSessions.mockClear()
    listSessions.mockResolvedValue(sessions)
  })

  it('renders a row per server-enumerated session', async () => {
    renderAt('/')
    expect(await screen.findByTestId('session-sess-aaaaaaaa-1111')).toBeInTheDocument()
    expect(screen.getByTestId('session-sess-bbbbbbbb-2222')).toBeInTheDocument()
    expect(screen.getByText('2 goals · 4 events')).toBeInTheDocument()
  })

  it('"New conversation" navigates to a fresh /sessions/<uuid> route', async () => {
    renderAt('/')
    await screen.findByTestId('new-conversation')
    await userEvent.click(screen.getByTestId('new-conversation'))
    expect(screen.getByTestId('location').textContent).toMatch(/^\/sessions\/[0-9a-f-]{36}$/)
  })

  it('clicking a session row deep-links to that session', async () => {
    renderAt('/')
    await userEvent.click(await screen.findByTestId('session-sess-bbbbbbbb-2222'))
    expect(screen.getByTestId('location')).toHaveTextContent('/sessions/sess-bbbbbbbb-2222')
  })

  it('shows the empty-state when there are no sessions', async () => {
    renderAt('/', makeTestLayer([]))
    expect(await screen.findByText('No conversations yet. Start a new one.')).toBeInTheDocument()
  })

  it('renders inferred title when present and sessionId fallback when absent', async () => {
    const mixed: readonly SessionSummary[] = [
      {
        eventCount: 3,
        goalCount: 1,
        lastActivity: '2024-01-02T00:00:03.000Z',
        sessionId: 'sess-titled-0001-aaaa',
        title: 'Synthetic data walkthrough',
      },
      { eventCount: 1, goalCount: 1, lastActivity: '2024-01-01T00:00:01.000Z', sessionId: 'sess-untitled-000bb' },
    ]
    renderAt('/', makeTestLayer(mixed))
    expect(await screen.findByText('Synthetic data walkthrough')).toBeInTheDocument()
    expect(screen.getByText('sess-untitled-000bb…')).toBeInTheDocument()
  })
})
