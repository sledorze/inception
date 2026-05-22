import { Effect, Schema } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import { jsonOk, parseBody, withRole } from '../adapters/driving/http/guards.ts'
import { registerCapability } from '../application/registerCapability.ts'
import {
  approveDocumentEdit,
  listPendingDocumentEdits,
  rejectDocumentEdit,
} from '../application/reviewDocumentEdits.ts'
import { listPendingProposals, promoteProposal } from '../application/reviewProposals.ts'

export const listProposalsRoute = HttpRouter.add(
  'GET',
  '/api/proposals',
  withRole('admin')(
    Effect.gen(function* () {
      const proposals = yield* listPendingProposals
      return jsonOk(proposals)
    }),
  ),
)

export const promoteProposalRoute = HttpRouter.add(
  'POST',
  '/api/proposals/:proposalId/promote',
  withRole('admin')(
    Effect.gen(function* () {
      const { proposalId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ proposalId: Schema.String }))
      yield* promoteProposal(proposalId, undefined)
      const version = yield* registerCapability(proposalId)
      return jsonOk({ version })
    }),
  ),
)

// ─── S4: Working-method document edit review routes ───────────────────────────

export const listDocumentEditsRoute = HttpRouter.add(
  'GET',
  '/api/document-edits',
  withRole('admin')(Effect.map(listPendingDocumentEdits, jsonOk)),
)

const ApproveRejectBody = Schema.Struct({ reason: Schema.optionalKey(Schema.String) })

export const approveDocumentEditRoute = HttpRouter.add(
  'POST',
  '/api/document-edits/:proposalId/approve',
  withRole('admin')(
    Effect.gen(function* () {
      const { proposalId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ proposalId: Schema.String }))
      const result = yield* approveDocumentEdit(proposalId)
      return jsonOk(result)
    }),
  ),
)

export const rejectDocumentEditRoute = HttpRouter.add(
  'POST',
  '/api/document-edits/:proposalId/reject',
  withRole('admin')(
    Effect.gen(function* () {
      const { proposalId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ proposalId: Schema.String }))
      const body = yield* parseBody(ApproveRejectBody)
      yield* rejectDocumentEdit(proposalId, body?.reason ?? 'rejected by admin')
      return jsonOk({ status: 'rejected' })
    }),
  ),
)
