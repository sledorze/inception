/**
 * Alfred reports routes (17.2b). Read-only — Alfred writes reports via the
 * `generate-report` tool; the back-office reads them through these endpoints.
 */
import { Effect, Schema } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import { jsonErr, jsonOk, withRole } from '../adapters/driving/http/guards.ts'
import { AlfredReportNotFoundTag, getAlfredReport } from '../application/getAlfredReport.ts'
import type { AlfredReportNotFound } from '../application/getAlfredReport.ts'
import { listAlfredReports } from '../application/listAlfredReports.ts'

export const adminListAlfredReportsRoute = HttpRouter.add(
  'GET',
  '/api/admin/alfred/reports',
  withRole('admin')(listAlfredReports().pipe(Effect.map(jsonOk))),
)

export const adminGetAlfredReportRoute = HttpRouter.add(
  'GET',
  '/api/admin/alfred/reports/:name',
  withRole('admin')(
    Effect.gen(function* () {
      const { name } = yield* HttpRouter.schemaPathParams(Schema.Struct({ name: Schema.String }))
      return yield* getAlfredReport(name).pipe(
        Effect.map(jsonOk),
        Effect.catchTag(AlfredReportNotFoundTag, (e: AlfredReportNotFound) =>
          Effect.succeed(jsonErr(`Report not found: ${e.ref}`, 404)),
        ),
      )
    }),
  ),
)
