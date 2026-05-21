import * as Atom from 'effect/unstable/reactivity/Atom'
import * as AsyncResult from 'effect/unstable/reactivity/AsyncResult'
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import type * as Layer from 'effect/Layer'
import * as Reactivity from 'effect/unstable/reactivity/Reactivity'
import { copyConversationLink, getTenantId } from './api/auth.ts'
import { ChatClient } from './api/ChatClient.ts'
export { ChatClient } from './api/ChatClient.ts'
export type { Turn, SessionSummary } from './api/chat.ts'

export type AsyncView<T> =
  | { readonly _tag: 'Loading'; readonly waiting: boolean }
  | { readonly _tag: 'Error'; readonly message: string; readonly waiting: boolean }
  | { readonly _tag: 'Ready'; readonly value: T; readonly waiting: boolean }

const toView = <T>(result: AsyncResult.AsyncResult<T, string>): AsyncView<T> =>
  AsyncResult.match(result, {
    onFailure: r => ({ _tag: 'Error' as const, message: String(Cause.squash(r.cause)), waiting: r.waiting }),
    onInitial: r => ({ _tag: 'Loading' as const, waiting: r.waiting }),
    onSuccess: r => ({ _tag: 'Ready' as const, value: r.value, waiting: r.waiting }),
  })

// ── DI seam — tests override this atom via RegistryProvider.initialValues ────
export const chatClientLayerAtom = Atom.make(ChatClient.Live as Layer.Layer<ChatClient, never, never>)

// Runtime reads its layer from chatClientLayerAtom so tests can inject a stub.
const atomRuntime = Atom.runtime(get => get(chatClientLayerAtom))

// ── Current tenant (writable — updated by App.tsx on tenant:changed events) ──
export const currentTenantAtom = Atom.make(getTenantId() ?? 'default')

// Topic keys for the decoupled Reactivity key-bus.
const turnsKey = (sessionId: string) => `turns:${sessionId}`
const sessionsKey = (tenantId: string) => `sessions:${tenantId}`

// ── Tenants ───────────────────────────────────────────────────────────────────
export const tenantsAtom = Atom.withReactivity(['tenants'])(atomRuntime.atom(ChatClient.use(c => c.listTenants)))
export const tenantsView = Atom.map(tenantsAtom, toView)

// ── Sessions — family keyed by tenantId ───────────────────────────────────────
export const sessionsAtomFamily = Atom.family((_tenantId: string) =>
  Atom.withReactivity([sessionsKey(_tenantId)])(atomRuntime.atom(ChatClient.use(c => c.listSessions))),
)
const sessionsViewFamily = Atom.family((tenantId: string) => Atom.map(sessionsAtomFamily(tenantId), toView))
export const sessionsView = sessionsViewFamily

// ── Turns — family keyed by sessionId ────────────────────────────────────────
const turnsAtom = Atom.family((sessionId: string) =>
  Atom.withReactivity([turnsKey(sessionId)])(atomRuntime.atom(ChatClient.use(c => c.getTurns(sessionId)))),
)
export const turnsView = Atom.family((sessionId: string) => Atom.map(turnsAtom(sessionId), toView))

// ── Action atoms ──────────────────────────────────────────────────────────────
export const sendGoalAtom = atomRuntime.fn(
  ({ goal, handleId, sessionId }: { sessionId: string; goal: string; handleId: string }) =>
    Effect.gen(function* () {
      const tenantId = getTenantId() ?? 'default'
      const client = yield* ChatClient
      const result = yield* client.sendMessage(sessionId, goal, handleId)
      yield* Reactivity.invalidate([turnsKey(sessionId), sessionsKey(tenantId)])
      return result
    }),
)
export const sendGoalView = Atom.map(sendGoalAtom, toView)

export const respondAtom = atomRuntime.fn(
  ({ answer, correlationId, sessionId }: { sessionId: string; correlationId: string; answer: string }) =>
    Effect.gen(function* () {
      const tenantId = getTenantId() ?? 'default'
      const client = yield* ChatClient
      const result = yield* client.respondToGoal(sessionId, correlationId, answer)
      yield* Reactivity.invalidate([turnsKey(sessionId), sessionsKey(tenantId)])
      return result
    }),
)
export const respondView = Atom.map(respondAtom, toView)

export const deleteSessionAtom = atomRuntime.fn(({ sessionId }: { sessionId: string }) =>
  Effect.gen(function* () {
    const tenantId = getTenantId() ?? 'default'
    const client = yield* ChatClient
    yield* client.deleteSession(sessionId)
    yield* Reactivity.invalidate([sessionsKey(tenantId), turnsKey(sessionId)])
    return { sessionId }
  }),
)
export const deleteSessionView = Atom.map(deleteSessionAtom, toView)

export const renameSessionAtom = atomRuntime.fn(({ sessionId, title }: { sessionId: string; title: string }) =>
  Effect.gen(function* () {
    const tenantId = getTenantId() ?? 'default'
    const client = yield* ChatClient
    yield* client.renameSession(sessionId, title)
    yield* Reactivity.invalidate([sessionsKey(tenantId)])
  }),
)
const renameSessionView = Atom.map(renameSessionAtom, toView)

export const createTenantAtom = atomRuntime.fn(({ id, name }: { id: string; name: string }) =>
  Effect.gen(function* () {
    const client = yield* ChatClient
    yield* client.createTenant(id, name)
    yield* Reactivity.invalidate(['tenants'])
  }),
)
export const createTenantView = Atom.map(createTenantAtom, toView)

export const renameTenantAtom = atomRuntime.fn(({ id, name }: { id: string; name: string }) =>
  Effect.gen(function* () {
    const client = yield* ChatClient
    yield* client.renameTenant(id, name)
    yield* Reactivity.invalidate(['tenants'])
  }),
)

// copyConversationLink is a browser platform API — bridged from @app/shared-api.
export const copyLinkAtom = atomRuntime.fn(() =>
  Effect.tryPromise({ catch: e => String(e), try: () => copyConversationLink() }),
)
