import { pipe } from 'effect'
import * as Schema from 'effect/Schema'
import { literal, slash, string, query, toPath } from '@app/router'

const RunsFilterSchema = Schema.Struct({
  order: Schema.optional(Schema.Literals(['newest', 'oldest'])),
  status: Schema.optional(Schema.Literals(['all', 'running', 'completed', 'failed', 'cancelled'])),
  workflow: Schema.optional(Schema.String),
})
export type RunsFilter = Schema.Schema.Type<typeof RunsFilterSchema>

export const workflowRunsIndex = pipe(literal('workflows'), slash(literal('runs')), query(RunsFilterSchema))
export const workflowRunDetail = pipe(literal('workflows'), slash(literal('runs')), slash(string('runId')))
export const sessionDetail = pipe(literal('observability'), slash(literal('sessions')), slash(string('sessionId')))
export const proposalDetail = pipe(literal('governance'), slash(literal('proposals')), slash(string('contentHash')))
export const devtoolsTab = pipe(literal('devtools'), slash(string('tool')))

/** Path strings for react-router's <Route path=...> — single source of truth. */
export const paths = {
  config: '/config',
  dashboard: '/',
  devtools: '/devtools',
  devtoolsTab: '/devtools/:tool',
  docs: '/docs',
  governance: '/governance',
  observability: '/observability',
  painTags: '/pain/tags',
  proposalDetail: '/governance/proposals/:contentHash',
  sessionDetail: '/observability/sessions/:sessionId',
  workflowRunDetail: '/workflows/runs/:runId',
  workflowRunsIndex: '/workflows/runs',
  workflows: '/workflows',
} as const

/** Typed URL builders for <Link to=...> and navigate() calls. */
export const href = {
  devtoolsTab: (p: { tool: string }) => toPath(devtoolsTab, p),
  proposalDetail: (p: { contentHash: string }) => toPath(proposalDetail, p),
  sessionDetail: (p: { sessionId: string }) => toPath(sessionDetail, p),
  workflowRunDetail: (p: { runId: string }) => toPath(workflowRunDetail, p),
  workflowRunsIndex: (f: RunsFilter = {}) => toPath(workflowRunsIndex, f),
}
