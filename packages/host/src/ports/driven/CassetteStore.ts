/**
 * CassetteStore driven port.
 *
 * Abstracts the storage medium for LLM request/response cassettes used by
 * the RecordReplayLlmProvider. The hash key is the stable request fingerprint
 * (model + messages + tools); the value is the raw JSON response string.
 *
 * Adapters: FileSystemCassetteStore (prod), InMemoryCassetteStore (tests).
 */
import type { Effect, Option } from 'effect'
import { Context, Schema } from 'effect'

export class CassetteStoreError extends Schema.TaggedErrorClass<CassetteStoreError>()('@app/host/CassetteStoreError', {
  cause: Schema.Defect,
}) {}

export const CassetteStoreErrorTag = '@app/host/CassetteStoreError' as const

export class CassetteStore extends Context.Service<
  CassetteStore,
  {
    readonly read: (hash: string) => Effect.Effect<Option.Option<string>, CassetteStoreError>
    readonly write: (hash: string, content: string) => Effect.Effect<void, CassetteStoreError>
  }
>()('@app/host/ports/driven/CassetteStore') {}
