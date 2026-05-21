import * as Context from 'effect/Context'
import * as Layer from 'effect/Layer'
import type { Effect } from 'effect/Effect'
import type { RespondResult, SendResult, SessionSummary, TenantSummary, Turn } from './chat.ts'
import * as chat from './chat.ts'

export class ChatClient extends Context.Service<
  ChatClient,
  {
    readonly listSessions: Effect<readonly SessionSummary[], string>
    readonly listTenants: Effect<readonly TenantSummary[], string>
    readonly getTurns: (sessionId: string) => Effect<readonly Turn[], string>
    readonly sendMessage: (sessionId: string, goal: string, handleId: string) => Effect<SendResult, string>
    readonly respondToGoal: (sessionId: string, correlationId: string, answer: string) => Effect<RespondResult, string>
    readonly deleteSession: (sessionId: string) => Effect<void, string>
    readonly renameSession: (sessionId: string, title: string) => Effect<void, string>
    readonly createTenant: (id: string, name: string) => Effect<void, string>
    readonly renameTenant: (id: string, name: string) => Effect<void, string>
  }
>()('app/ChatClient') {
  static readonly Live: Layer.Layer<ChatClient> = Layer.succeed(this, {
    createTenant: chat.createTenant,
    deleteSession: chat.deleteSession,
    getTurns: chat.getTurns,
    listSessions: chat.listSessions,
    listTenants: chat.listTenants,
    renameSession: chat.renameSession,
    renameTenant: chat.renameTenant,
    respondToGoal: chat.respondToGoal,
    sendMessage: chat.sendMessage,
  })
}
