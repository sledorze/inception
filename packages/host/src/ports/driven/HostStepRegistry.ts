/**
 * Registry of host-trusted Effects that `runStep`'s AUTO branch can dispatch
 * to instead of the sandbox.
 *
 * Meta-loop AUTO checks (L2 recency, L5 promotion-rate, …) need access to
 * git history and the event store — capabilities the Wasmtime sandbox by
 * design does not grant. This registry is the narrow seam where a workflow
 * AUTO step opts into host-trusted execution: the workflow step's `command`
 * field carries a registry key (prefix `host:`); the registry looks it up
 * and yields a typed Effect.
 *
 * Tests stub specific keys; production wires the full set in `bind.ts`.
 */
import type { Effect } from 'effect'
import { Context, Schema } from 'effect'

export const HostStepKeyPrefix = 'host:' as const

export const HostStepErrorTag = '@app/host/HostStepError' as const
export class HostStepError extends Schema.TaggedErrorClass<HostStepError>()(HostStepErrorTag, {
  detail: Schema.String,
  key: Schema.String,
}) {}

export class HostStepRegistry extends Context.Service<
  HostStepRegistry,
  {
    /**
     * Look up the host-trusted Effect bound to `key`. Returns `undefined`
     * when `key` does not match a registered entry; caller falls back to
     * sandbox.
     */
    readonly resolve: (key: string) => Effect.Effect<void, HostStepError> | undefined
  }
>()('@app/host/ports/driven/HostStepRegistry') {}
