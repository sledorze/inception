/**
 * Application service: archive a PAIN item as a typed event (S18).
 *
 * Emits PainItemArchived to EventStore and removes the item from docs/PAIN.md
 * (which is maintained as a file view of open items).
 * On 'fixed' closures, the cited testPath must exist on disk at the time of closure.
 * The full body is stored in ContentStore (CAS) and the bodyRef hash goes in the event.
 */
import { DateTime, Effect, FileSystem, Schema } from 'effect'
import type { PainItemArchivedPayload } from '../domain/events.ts'
import { EventKind } from '../domain/events.ts'
import { bootstrapSessionId } from '../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../domain/tracing.ts'
import { removePainBlock } from '../domain/workItemHelpers.ts'
import { ContentStore } from '../ports/driven/ContentStore.ts'
import { EventStore } from '../ports/driven/EventStore.ts'

type PainSeverity = Schema.Schema.Type<typeof PainItemArchivedPayload>['severity']
type PainClosureType = Schema.Schema.Type<typeof PainItemArchivedPayload>['closureType']

export interface ClosePainItemInput {
  readonly painId: string // 'P<number>' — e.g. 'P87'
  readonly severity: PainSeverity
  readonly closureType: PainClosureType
  readonly commitRef: string
  readonly testPath: string | null
  readonly body: string // full PAIN entry text; stored in ContentStore
  readonly repoRoot: string // absolute workspace root; used to resolve testPath
}

const PainItemClosureErrorTag = '@app/host/PainItemClosureError' as const
export class PainItemClosureError extends Schema.TaggedErrorClass<PainItemClosureError>()(PainItemClosureErrorTag, {
  reason: Schema.String,
}) {}

export const closePainItem = Effect.fn('Application.closePainItem')(function* (input: ClosePainItemInput) {
  if (input.closureType === 'fixed') {
    if (input.testPath === null) {
      return yield* new PainItemClosureError({ reason: "closureType 'fixed' requires a non-null testPath" })
    }
    const fs = yield* FileSystem.FileSystem
    const absPath = `${input.repoRoot}/${input.testPath}`
    const exists = yield* fs.exists(absPath).pipe(Effect.orDie)
    if (!exists) {
      return yield* new PainItemClosureError({ reason: `cited testPath does not exist on disk: ${input.testPath}` })
    }
  }

  const contentStore = yield* ContentStore
  const bodyRef = yield* contentStore.put(new TextEncoder().encode(input.body)).pipe(Effect.orDie)

  const store = yield* EventStore
  const correlationId = yield* CurrentCorrelationId
  const tenantId = yield* CurrentTenantId

  yield* store
    .append({
      actor: 'claude',
      correlationId,
      kind: EventKind.PainItemArchived,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: {
        bodyRef,
        closureType: input.closureType,
        commitRef: input.commitRef,
        painId: input.painId,
        severity: input.severity,
        testPath: input.testPath,
      },
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'PAIN',
      tenantId,
    })
    .pipe(Effect.orDie)

  // Remove the item block from PAIN.md (file is maintained as a view of open items).
  const fs = yield* FileSystem.FileSystem
  const painMdPath = `${input.repoRoot}/docs/PAIN.md`
  const content = yield* fs.readFileString(painMdPath).pipe(Effect.orDie)
  const updated = removePainBlock(content, input.painId)
  if (updated !== content) {
    yield* fs.writeFileString(painMdPath, updated).pipe(Effect.orDie)
  }
})
