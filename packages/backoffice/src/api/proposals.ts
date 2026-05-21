import * as Effect from 'effect/Effect'
import { getJson } from './auth.ts'

const apiEffect = <T>(fn: () => Promise<T>): Effect.Effect<T, string> =>
  Effect.tryPromise({ catch: e => String(e), try: fn })

export interface Proposal {
  contentHash: string
  occurredAt: string
  payload: {
    name?: string
    description?: string
    code?: string
    tests?: string
    scope?: string
  }
}

export const listProposals: Effect.Effect<readonly Proposal[], string> = apiEffect(() =>
  getJson('/api/proposals', { method: 'GET' }),
)

export const promoteProposal = (id: string): Effect.Effect<{ version: number }, string> =>
  apiEffect(() => getJson(`/api/proposals/${encodeURIComponent(id)}/promote`, { method: 'POST' }))
