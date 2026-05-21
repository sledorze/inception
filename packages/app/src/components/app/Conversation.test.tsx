// @vitest-environment happy-dom
import { RegistryProvider } from '@effect/atom-react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RespondResult, SendResult, Turn } from '../../hooks/chat.ts'
import { chatClientLayerAtom } from '../../atoms.ts'
import { ChatClient } from '../../api/ChatClient.ts'

const getTurns = vi.fn<(s: string) => Promise<readonly Turn[]>>()
const sendMessage = vi.fn<(s: string, g: string, h: string) => Promise<SendResult>>()
const respondToGoal = vi.fn<(s: string, c: string, a: string) => Promise<RespondResult>>()
const writeText = vi.fn<(text: string) => Promise<void>>()

vi.mock('@app/shared-api', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, copyConversationLink: () => writeText(globalThis.location.href) }
})

const makeTestLayer = () =>
  Layer.succeed(ChatClient, {
    createTenant: () => Effect.succeed(undefined),
    deleteSession: () => Effect.succeed(undefined),
    getTurns: (s: string) => Effect.tryPromise({ catch: String, try: () => getTurns(s) }),
    listSessions: Effect.succeed([] as const),
    listTenants: Effect.succeed([] as const),
    renameSession: () => Effect.succeed(undefined),
    renameTenant: () => Effect.succeed(undefined),
    respondToGoal: (s, c, a) => Effect.tryPromise({ catch: String, try: () => respondToGoal(s, c, a) }),
    sendMessage: (s, g, h) => Effect.tryPromise({ catch: String, try: () => sendMessage(s, g, h) }),
  })

const { Conversation } = await import('./Conversation.tsx')

const renderAt = (sessionId: string) =>
  render(
    <RegistryProvider initialValues={[[chatClientLayerAtom, makeTestLayer()]]}>
      <MemoryRouter initialEntries={[`/sessions/${sessionId}`]}>
        <Routes>
          <Route element={<Conversation />} path="/sessions/:sessionId" />
        </Routes>
      </MemoryRouter>
    </RegistryProvider>,
  )

describe('Conversation', () => {
  beforeEach(() => {
    getTurns.mockReset()
    sendMessage.mockReset()
    respondToGoal.mockReset()
    writeText.mockReset()
    getTurns.mockResolvedValue([])
    writeText.mockResolvedValue(undefined)
  })

  it('hydrates the transcript for the routed :sessionId from the server', async () => {
    getTurns.mockResolvedValue([
      { correlationId: 'c1', goal: 'describe synthetic-001', reply: 'It has 3 columns.', turnIndex: 0 },
    ])
    renderAt('sess-xyz')
    expect(await screen.findByText('describe synthetic-001')).toBeInTheDocument()
    expect(screen.getByTestId('conv-reply-0')).toHaveTextContent('It has 3 columns.')
    expect(screen.getByTestId('conv-session-id')).toHaveTextContent('Session: sess-xyz')
    expect(getTurns).toHaveBeenCalledWith('sess-xyz')
  })

  it('optimistically shows the goal and dispatches sendMessage for this session', async () => {
    let resolveSend: (r: SendResult) => void = () => {}
    sendMessage.mockReturnValue(
      new Promise<SendResult>(res => {
        resolveSend = res
      }),
    )
    renderAt('sess-1')
    await screen.findByTestId('conv-goal')
    await userEvent.type(screen.getByTestId('conv-goal'), 'hello georges')
    await userEvent.click(screen.getByTestId('conv-send'))

    expect(await screen.findByTestId('conv-pending-goal')).toHaveTextContent('hello georges')
    expect(sendMessage).toHaveBeenCalledWith('sess-1', 'hello georges', 'synthetic-001')

    resolveSend({ correlationId: 'c9', sessionId: 'sess-1', text: 'hi' })
    await waitFor(() => expect(screen.queryByTestId('conv-pending-goal')).not.toBeInTheDocument())
  })

  it('surfaces a clarify question from the send response and dispatches the answer', async () => {
    sendMessage.mockResolvedValue({ clarifyQuestion: 'Which dataset?', correlationId: 'c2', sessionId: 'sess-2' })
    respondToGoal.mockResolvedValue({ correlationId: 'c2', sessionId: 'sess-2' })
    renderAt('sess-2')
    await userEvent.type(await screen.findByTestId('conv-goal'), 'analyse it')
    await userEvent.click(screen.getByTestId('conv-send'))
    expect(await screen.findByTestId('conv-clarify-0')).toHaveTextContent('Georges asks: Which dataset?')
    await userEvent.type(screen.getByTestId('conv-clarify-answer'), 'synthetic-001')
    await userEvent.click(screen.getByTestId('conv-clarify-submit'))
    await waitFor(() => expect(respondToGoal).toHaveBeenCalledWith('sess-2', 'c2', 'synthetic-001'))
  })

  it('copies the conversation link when the copy link icon button is clicked', async () => {
    renderAt('sess-copy')
    const btn = await screen.findByTestId('conv-copy-link')
    expect(btn).toHaveAttribute('aria-label', 'Copy conversation link')
    await userEvent.click(btn)
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
  })
})
