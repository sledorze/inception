import { DateTime, Effect, FileSystem } from 'effect'
import { EventKind } from '../domain/events.ts'
import { bootstrapSessionId } from '../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../domain/tracing.ts'
import { toEventSeverity } from '../domain/workItemHelpers.ts'
import { ContentStore } from '../ports/driven/ContentStore.ts'
import { EventStore } from '../ports/driven/EventStore.ts'

export interface OpenPainItemInput {
  readonly painId: string // 'P89'
  readonly severity: string // 'slows' | 'blocks' | 'annoys' (human label from PAIN.md)
  readonly title: string
  readonly body: string // full PAIN.md block text (## heading + prose)
  readonly repoRoot: string
}

export const openPainItem = Effect.fn('Application.openPainItem')(function* (input: OpenPainItemInput) {
  const contentStore = yield* ContentStore
  const bodyRef = yield* contentStore.put(new TextEncoder().encode(input.body)).pipe(Effect.orDie)

  const store = yield* EventStore
  const correlationId = yield* CurrentCorrelationId
  const tenantId = yield* CurrentTenantId

  yield* store
    .append({
      actor: 'claude',
      correlationId,
      kind: EventKind.PainItemOpened,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: {
        bodyRef,
        painId: input.painId,
        severity: toEventSeverity(input.severity),
        title: input.title,
      },
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'PAIN',
      tenantId,
    })
    .pipe(Effect.orDie)

  // Append block to PAIN.md (maintains file as a view of open items).
  const fs = yield* FileSystem.FileSystem
  const painMdPath = `${input.repoRoot}/docs/PAIN.md`
  const current = yield* fs.readFileString(painMdPath).pipe(Effect.orDie)
  const block = input.body.startsWith('## ') ? input.body : `## ${input.painId} — ${input.title}\n\n${input.body}`
  const separator = current.trimEnd().endsWith('---') ? '\n\n' : '\n\n---\n\n'
  yield* fs.writeFileString(painMdPath, `${current.trimEnd()}${separator}${block.trimEnd()}\n`).pipe(Effect.orDie)

  return { bodyRef, painId: input.painId }
})
