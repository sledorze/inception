import * as Schema from 'effect/Schema'
import { prefix, route, toPath, toPathPattern } from '@app/router'

const RunsFilterSchema = Schema.Struct({
  order: Schema.optional(Schema.Literals(['newest', 'oldest'])),
  status: Schema.optional(Schema.Literals(['all', 'running', 'completed', 'failed', 'cancelled'])),
  workflow: Schema.optional(Schema.String),
})
export type RunsFilter = Schema.Schema.Type<typeof RunsFilterSchema>

const workflowRoutes = prefix('workflows', {
  runs: prefix('runs', {
    detail: route().param('runId'),
    index: route().query(RunsFilterSchema),
  }),
})

const observabilityRoutes = prefix('observability', {
  sessions: prefix('sessions', {
    detail: route().param('sessionId'),
  }),
})

const governanceRoutes = prefix('governance', {
  proposals: prefix('proposals', {
    detail: route().param('contentHash'),
  }),
})

const devtoolsRoutes = prefix('devtools', {
  tab: route().param('tool'),
})

export const workflowRunsIndex = workflowRoutes.runs.index
export const workflowRunDetail = workflowRoutes.runs.detail

/** Path strings for react-router's <Route path=...> — derived from parser patterns. */
export const paths = {
  config: '/config',
  dashboard: '/',
  devtools: '/devtools',
  devtoolsTab: toPathPattern(devtoolsRoutes.tab),
  docs: '/docs',
  governance: '/governance',
  observability: '/observability',
  painTags: '/pain/tags',
  proposalDetail: toPathPattern(governanceRoutes.proposals.detail),
  sessionDetail: toPathPattern(observabilityRoutes.sessions.detail),
  workflowRunDetail: toPathPattern(workflowRoutes.runs.detail),
  workflowRunsIndex: toPathPattern(workflowRoutes.runs.index),
  workflows: '/workflows',
} as const

/** Typed URL builders for <Link to=...> and navigate() calls. */
export const href = {
  devtoolsTab: (p: { tool: string }) => toPath(devtoolsRoutes.tab, p),
  proposalDetail: (p: { contentHash: string }) => toPath(governanceRoutes.proposals.detail, p),
  sessionDetail: (p: { sessionId: string }) => toPath(observabilityRoutes.sessions.detail, p),
  workflowRunDetail: (p: { runId: string }) => toPath(workflowRoutes.runs.detail, p),
  workflowRunsIndex: (f: RunsFilter = {}) => toPath(workflowRoutes.runs.index, f),
}
