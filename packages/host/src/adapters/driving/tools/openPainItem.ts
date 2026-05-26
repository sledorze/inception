import { Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { AdminQuery } from '../../../ports/driving/AdminQuery.ts'
import { WorkItemGateway } from '../../../ports/driving/WorkItemGateway.ts'
import { checkPolicy } from './helpers/checkPolicy.ts'

export const OpenPainItemTool = Tool.make('open-pain-item', {
  description:
    'Opens a new PAIN item in the EventStore. ' +
    'Idempotent: checks open PAINs first and skips if a PAIN with the same painId is already open. ' +
    'Use this when a JUDGEMENT step surfaces a friction pattern worth tracking.',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({
    body: Schema.String,
    painId: Schema.String,
    severity: Schema.String,
    title: Schema.String,
  }),
  success: Schema.Struct({ painId: Schema.String, skipped: Schema.Boolean }),
})

export const openPainItemHandler = Effect.fn('GeorgesToolkit.openPainItem')(function* ({
  body,
  painId,
  severity,
  title,
}: {
  body: string
  painId: string
  severity: string
  title: string
}) {
  yield* checkPolicy('open-pain-item')

  const adminQuery = yield* AdminQuery
  const existingPains = yield* adminQuery
    .pain()
    .pipe(Effect.mapError(e => ({ message: `AdminQuery.pain failed: ${String(e.cause)}` })))

  if (existingPains.some(p => p.id === painId)) {
    return { painId, skipped: true }
  }

  const gateway = yield* WorkItemGateway
  yield* gateway
    .openPainItem({ body, painId, severity, title })
    .pipe(Effect.mapError(e => ({ message: `WorkItemGateway.openPainItem failed: ${e.reason}` })))

  return { painId, skipped: false }
})
