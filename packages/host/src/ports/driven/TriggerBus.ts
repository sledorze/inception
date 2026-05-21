import type { Effect } from 'effect'
import { Context, Schema } from 'effect'
import type { StoredEvent } from './EventStore.ts'

export const TriggerBusErrorTag = '@app/host/TriggerBusError' as const
export class TriggerBusError extends Schema.TaggedErrorClass<TriggerBusError>()(TriggerBusErrorTag, {
  cause: Schema.Defect,
}) {}

export class TriggerBus extends Context.Service<
  TriggerBus,
  {
    // Find all workflows whose trigger.kind='event' matches event.kind, run each,
    // and return the list of triggered run IDs.
    readonly dispatch: (event: StoredEvent) => Effect.Effect<readonly string[], TriggerBusError>
  }
>()('@app/host/ports/driven/TriggerBus') {}
