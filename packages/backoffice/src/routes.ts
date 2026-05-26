import { pipe } from 'effect'
import * as Schema from 'effect/Schema'
import { literal, slash, string, query, toPath } from '@app/router'

export const RunsFilterSchema = Schema.Struct({
  order: Schema.optional(Schema.Literals(['newest', 'oldest'])),
  status: Schema.optional(Schema.Literals(['all', 'running', 'completed', 'failed', 'cancelled'])),
  workflow: Schema.optional(Schema.String),
})
export type RunsFilter = Schema.Schema.Type<typeof RunsFilterSchema>

export const workflowRunsIndex = pipe(literal('workflows'), slash(literal('runs')), query(RunsFilterSchema))

export const workflowRunDetail = pipe(literal('workflows'), slash(literal('runs')), slash(string('runId')))

/** Path strings for react-router's <Route path=...> — single source of truth. */
export const paths = {
  workflowRunDetail: '/workflows/runs/:runId',
  workflowRunsIndex: '/workflows/runs',
} as const

/** Typed URL builders for <Link to=...> and navigate() calls. */
export const href = {
  workflowRunDetail: (p: { runId: string }) => toPath(workflowRunDetail, p),
  workflowRunsIndex: (f: RunsFilter = {}) => toPath(workflowRunsIndex, f),
}
