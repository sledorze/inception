import { DateTime, Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { EventKind } from '../../../domain/events.ts'
import { bootstrapSessionId } from '../../../domain/ids.ts'
import { CurrentCorrelationId, CurrentSessionActor, CurrentTenantId } from '../../../domain/tracing.ts'
import { ContentStore } from '../../../ports/driven/ContentStore.ts'
import { EventStore } from '../../../ports/driven/EventStore.ts'
import { checkPolicy } from './helpers/checkPolicy.ts'
import { emitCorroborator } from './helpers/emitCorroborator.ts'

const encoder = new TextEncoder()

const GenerateReportFailureSchema = Schema.Struct({ message: Schema.String })

export const GenerateReportTool = Tool.make('generate-report', {
  description:
    'Publishes a named analysis report to the back-office. ' +
    'Content is stored in ContentStore under an alfred-reports/<reportName> ref and an AlfredReportPublished event is emitted. ' +
    'Call this once at the end of your analysis with your synthesis paragraph.',
  failure: GenerateReportFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({
    content: Schema.String,
    reportName: Schema.String,
  }),
  success: Schema.Struct({ contentHash: Schema.String, ref: Schema.String }),
})

export const generateReportHandler = Effect.fn('GeorgesToolkit.generateReport')(function* ({
  content,
  reportName,
}: {
  content: string
  reportName: string
}) {
  yield* checkPolicy('generate-report')

  const cs = yield* ContentStore
  const store = yield* EventStore
  const correlationId = yield* CurrentCorrelationId
  const tenantId = yield* CurrentTenantId
  const sessionActor = yield* CurrentSessionActor

  const ref = `alfred-reports/${reportName}`
  const contentHash = yield* cs
    .put(encoder.encode(content))
    .pipe(Effect.mapError(e => ({ message: `ContentStore.put failed: ${String(e.cause)}` })))
  yield* cs
    .refSet(ref, contentHash)
    .pipe(Effect.mapError(e => ({ message: `ContentStore.refSet failed: ${String(e.cause)}` })))

  yield* store
    .append({
      actor: sessionActor,
      correlationId,
      kind: EventKind.AlfredReportPublished,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { contentHash, reportName },
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'S5',
      tenantId,
    })
    .pipe(Effect.orDie)

  yield* emitCorroborator('generate-report', { ref })
  return { contentHash, ref }
})
