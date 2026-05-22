/**
 * Back-office "Data" section routes (P77). Each route is a thin
 * decode → application-call → encode pipe — the route layer never reaches
 * past `application/` into a driven port. Application services
 * (listHandles / listContentRefs / listWorkspaceFiles) own the L1.3 contract.
 */
import { Effect } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import { jsonOk, withRole } from '../adapters/driving/http/guards.ts'
import { listContentRefs } from '../application/listContentRefs.ts'
import { listHandles } from '../application/listHandles.ts'
import { listWorkspaceFiles } from '../application/listWorkspaceFiles.ts'

export const adminHandlesRoute = HttpRouter.add(
  'GET',
  '/api/admin/handles',
  withRole('admin')(listHandles().pipe(Effect.map(jsonOk))),
)

export const adminContentRefsRoute = HttpRouter.add(
  'GET',
  '/api/admin/content-refs',
  withRole('admin')(listContentRefs().pipe(Effect.map(jsonOk))),
)

export const adminWorkspaceRoute = HttpRouter.add(
  'GET',
  '/api/admin/workspace',
  withRole('admin')(listWorkspaceFiles().pipe(Effect.map(jsonOk))),
)
