import { Effect, Random, Schema } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import * as HttpServerResponse from 'effect/unstable/http/HttpServerResponse'
import { jsonOk, parseBody, textErr, withPrincipal, withRole, withTenant } from '../adapters/driving/http/guards.ts'
import { createTenant } from '../application/createTenant.ts'
import { grantTenant, TenantNotFoundTag } from '../application/grantTenant.ts'
import { listTenants } from '../application/helpers/listTenants.ts'
import { renameTenant } from '../application/renameTenant.ts'
import { EventStoreErrorTag } from '../ports/driven/EventStore.ts'

export const listTenantsRoute = HttpRouter.add(
  'GET',
  '/api/tenants',
  withPrincipal('enduser')(principal =>
    Effect.gen(function* () {
      const all = yield* listTenants()
      return jsonOk(all.filter(t => principal.tenantIds.includes(t.id)))
    }),
  ),
)

const CreateTenantBody = Schema.Struct({ id: Schema.optional(Schema.String), name: Schema.String })

export const createTenantRoute = HttpRouter.add(
  'POST',
  '/api/tenants',
  withPrincipal('enduser')(principal =>
    Effect.gen(function* () {
      const body = yield* parseBody(CreateTenantBody)
      if (body === null || body.name.trim() === '') {
        return textErr('missing name', 422)
      }
      const tenantId = body.id ?? (yield* Random.nextUUIDv4)
      yield* createTenant(tenantId, body.name.trim())
      // Grant creator access via application service (P59/P66: emits TenantGranted event).
      // createTenant guarantees the tenant exists so TenantNotFound cannot occur here.
      yield* grantTenant(principal.subject, tenantId)
      return jsonOk({ id: tenantId, name: body.name.trim() })
    }).pipe(
      Effect.catchTag(TenantNotFoundTag, () => Effect.succeed(textErr('server error', 500))),
      Effect.catchTag(EventStoreErrorTag, () => Effect.succeed(textErr('server error', 500))),
    ),
  ),
)

export const renameTenantRoute = HttpRouter.add(
  'PATCH',
  '/api/tenants/:tenantId',
  // P67: use withTenant for entitlement check (consistent with other tenant-scoped routes).
  withTenant('enduser')(
    Effect.gen(function* () {
      const { tenantId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ tenantId: Schema.String }))
      const body = yield* parseBody(Schema.Struct({ name: Schema.String }))
      if (body === null || body.name.trim() === '') {
        return textErr('missing name', 422)
      }
      yield* renameTenant(tenantId, body.name.trim())
      return HttpServerResponse.empty({ status: 204 })
    }).pipe(Effect.catchTag(EventStoreErrorTag, () => Effect.succeed(textErr('server error', 500)))),
  ),
)

// Admin: grant a user access to a tenant. P61: existence guard in grantTenant service.
export const grantTenantRoute = HttpRouter.add(
  'POST',
  '/api/tenants/:tenantId/grant',
  withRole('admin')(
    Effect.gen(function* () {
      const { tenantId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ tenantId: Schema.String }))
      const body = yield* parseBody(Schema.Struct({ subject: Schema.String }))
      if (body === null || body.subject.trim() === '') {
        return textErr('missing subject', 422)
      }
      return yield* grantTenant(body.subject, tenantId).pipe(
        Effect.matchEffect({
          onFailure: err =>
            Effect.succeed(
              err._tag === TenantNotFoundTag ? textErr('tenant not found', 404) : textErr('server error', 500),
            ),
          onSuccess: () => Effect.succeed(HttpServerResponse.empty({ status: 204 })),
        }),
      )
    }),
  ),
)
