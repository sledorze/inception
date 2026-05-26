import * as Atom from 'effect/unstable/reactivity/Atom'
import * as AsyncResult from 'effect/unstable/reactivity/AsyncResult'
import * as Cause from 'effect/Cause'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import {
  approveDocumentEdit,
  definePainTag,
  getAlfredReport,
  getDoc,
  getPainTags,
  getTodoItemDetail,
  listAlfredReports,
  listDocumentEdits,
  listWorkflowRuns,
  listWorkflows,
  rejectDocumentEdit,
  triggerAlfred,
  triggerIdleCycle,
  triggerWorkflow,
} from './api/admin.ts'
export type {
  AlfredReportSummary,
  PainItem,
  PainTag,
  WorkflowRunResult,
  WorkflowRunSummary,
  WorkflowSummary,
} from './api/admin.ts'
import { fromDomEvent, querySelectorOffsets } from './platform/domAtoms.ts'
import { getMetrics, getPain, getPatterns, getSessionEvents, getSessions, getWork } from './hooks/admin.ts'
import { listProposals, promoteProposal } from './hooks/proposals.ts'

export type AsyncView<T> =
  | { readonly _tag: 'Loading'; readonly waiting: boolean }
  | { readonly _tag: 'Error'; readonly message: string; readonly waiting: boolean }
  | { readonly _tag: 'Ready'; readonly value: T; readonly waiting: boolean }

const toView = <T>(result: AsyncResult.AsyncResult<T, string>): AsyncView<T> =>
  AsyncResult.match(result, {
    onFailure: r => ({ _tag: 'Error' as const, message: String(Cause.squash(r.cause)), waiting: r.waiting }),
    onInitial: r => ({ _tag: 'Loading' as const, waiting: r.waiting }),
    onSuccess: r => ({ _tag: 'Ready' as const, value: r.value, waiting: r.waiting }),
  })

export const metricsAtom = Atom.make(getMetrics)
export const painAtom = Atom.make(getPain)
export const painTagsAtom = Atom.withReactivity(['pain-tags'])(Atom.make(getPainTags))
export const patternsAtom = Atom.make(getPatterns)
export const sessionsAtom = Atom.make(getSessions)
export const workAtom = Atom.make(getWork)

export const metricsView = Atom.map(metricsAtom, toView)
export const painView = Atom.map(painAtom, toView)
export const painTagsView = Atom.map(painTagsAtom, toView)
export const patternsView = Atom.map(patternsAtom, toView)
export const sessionsView = Atom.map(sessionsAtom, toView)
export const workView = Atom.map(workAtom, toView)

export const sessionEventsAtom = Atom.family((sessionId: string) => Atom.make(getSessionEvents(sessionId)))
export const sessionEventsView = Atom.family((sessionId: string) => Atom.map(sessionEventsAtom(sessionId), toView))

// ── Proposals — read pair + dispatch atom (decoupled via Reactivity key-bus) ──

// Read atom subscribes to the "proposals" topic: self-refreshes when any
// mutation publishes to that key — publisher and subscriber share only the
// string "proposals", no direct import of each other.
export const proposalsAtom = Atom.withReactivity(['proposals'])(Atom.make(listProposals))
export const proposalsView = Atom.map(proposalsAtom, toView) // AsyncView<readonly Proposal[]>

// AtomRuntime<never> — shares defaultMemoMap with Atom.withReactivity so the
// Reactivity service instance is the same; invalidation from reactivityKeys
// reaches the withReactivity subscription on proposalsAtom.
const atomRuntime = Atom.runtime(Layer.empty)

// Dispatch atom: AtomRuntime.fn with reactivityKeys publishes "proposals" on
// success. Default = takeLatest (interrupt-prior run on re-dispatch —
// stale-write race structurally eliminated).
export const promoteProposalAtom = atomRuntime.fn(
  (id: string) => promoteProposal(id).pipe(Effect.map(({ version }) => `Promoted → registry v${version}`)),
  { reactivityKeys: ['proposals'] },
)
export const promoteProposalView = Atom.map(promoteProposalAtom, toView) // AsyncView<string>

// ── Document edits (S4) ──────────────────────────────────────────────────────

export const documentEditsAtom = Atom.withReactivity(['document-edits'])(Atom.make(listDocumentEdits))
export const documentEditsView = Atom.map(documentEditsAtom, toView)

export const approveDocumentEditAtom = atomRuntime.fn((proposalId: string) => approveDocumentEdit(proposalId), {
  reactivityKeys: ['document-edits'],
})

export const rejectDocumentEditAtom = atomRuntime.fn(
  ([proposalId, reason]: [string, string?]) => rejectDocumentEdit(proposalId, reason),
  { reactivityKeys: ['document-edits'] },
)

export const approveDocumentEditView = Atom.map(approveDocumentEditAtom, toView)
export const rejectDocumentEditView = Atom.map(rejectDocumentEditAtom, toView)

export const idleCycleAtom = atomRuntime.fn(() => triggerIdleCycle, {})
export const idleCycleView = Atom.map(idleCycleAtom, toView)

// ── Alfred Coach (S5) ────────────────────────────────────────────────────────

export const triggerAlfredAtom = atomRuntime.fn((hint: string | undefined) => triggerAlfred(hint), {
  reactivityKeys: ['document-edits', 'alfred-reports'],
})
export const triggerAlfredView = Atom.map(triggerAlfredAtom, toView)

// ── Alfred reports (17.2b) ───────────────────────────────────────────────────

export const alfredReportsAtom = Atom.withReactivity(['alfred-reports'])(Atom.make(listAlfredReports))
export const alfredReportsView = Atom.map(alfredReportsAtom, toView)

const alfredReportDetailAtom = Atom.family((name: string) => Atom.make(getAlfredReport(name)))
export const alfredReportDetailView = Atom.family((name: string) => Atom.map(alfredReportDetailAtom(name), toView))

// ── TODO detail (17.9) ───────────────────────────────────────────────────────

const todoItemDetailAtom = Atom.family((id: string) => Atom.make(getTodoItemDetail(id)))
export const todoItemDetailView = Atom.family((id: string) => Atom.map(todoItemDetailAtom(id), toView))

// ── Docs viewer ──────────────────────────────────────────────────────────────

const docAtom = Atom.family((name: string) => Atom.make(getDoc(name)))
export const docView = Atom.family((name: string) => Atom.map(docAtom(name), toView))

// ── Docs scroll atoms ────────────────────────────────────────────────────────

// Scroll container element — set by DocPanel via a ref callback.
export const docScrollEl = Atom.family((_name: string) => Atom.make<HTMLElement | null>(null))

// { scrollTop, clientHeight } updated on every scroll event.
const docScrollState = Atom.family((name: string) =>
  fromDomEvent(docScrollEl(name), 'scroll', el => ({
    clientHeight: el.clientHeight,
    scrollTop: el.scrollTop,
  })),
)

// Heading positions snapshotted after a RAF whenever the element or doc changes.
const docHeadingOffsets = Atom.family((name: string) =>
  querySelectorOffsets(docScrollEl(name), 'h1[id],h2[id],h3[id],h4[id]', docView(name)),
)

// Active heading — pure derived computation; write path for click-navigation.
export const docActiveHeading = Atom.family((name: string) =>
  Atom.writable<string | null, string | null>(
    get => {
      const scroll = get(docScrollState(name))
      const tops = get(docHeadingOffsets(name))
      if (scroll === null || tops.length === 0) {
        return null
      }
      const threshold = scroll.scrollTop + scroll.clientHeight * 0.25
      let active = tops[0]!.id
      for (const entry of tops) {
        if (entry.top <= threshold) {
          active = entry.id
        } else {
          break
        }
      }
      return active
    },
    (ctx, value) => {
      ctx.setSelf(value)
    },
  ),
)

// ── Workflows (S17) ──────────────────────────────────────────────────────────

export const workflowsAtom = Atom.withReactivity(['workflow-runs'])(Atom.make(listWorkflows))
export const workflowsView = Atom.map(workflowsAtom, toView)

export const workflowRunsAtom = Atom.withReactivity(['workflow-runs'])(Atom.make(listWorkflowRuns))
export const workflowRunsView = Atom.map(workflowRunsAtom, toView)

export const triggerWorkflowAtom = atomRuntime.fn((workflowId: string) => triggerWorkflow(workflowId), {
  reactivityKeys: ['workflow-runs'],
})
export const triggerWorkflowView = Atom.map(triggerWorkflowAtom, toView)

// ── PAIN tags ────────────────────────────────────────────────────────────────

export const definePainTagAtom = atomRuntime.fn(
  (tag: { tagId: string; name: string; color: string; meaning: string }) =>
    definePainTag(tag).pipe(Effect.map(r => r.tagId)),
  { reactivityKeys: ['pain-tags'] },
)
