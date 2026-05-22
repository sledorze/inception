import { Layer } from 'effect'
import { Effect } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import * as HttpServerResponse from 'effect/unstable/http/HttpServerResponse'
import * as HttpStaticServer from 'effect/unstable/http/HttpStaticServer'
import { textErr } from '../adapters/driving/http/guards.ts'

// URL-based path avoids node:path import (P24).
const DIST = new URL('../../../app/dist', import.meta.url).pathname

export const healthRoute = HttpRouter.add('GET', '/health', Effect.succeed(HttpServerResponse.text('ok')))

// Closed leak — GET /events is replaced by guarded /api/admin/trace.
export const closedLeakRoute = HttpRouter.add('GET', '/events', Effect.succeed(textErr('not found', 404)))

// SPA static files — spa:true means unmatched paths serve index.html (refresh works).
// HttpStaticServer.layer adds GET /* to the router directly.
// Fallback to a 503 if the frontend hasn't been built yet (PlatformError → caught → fallback).
export const spaRoute = HttpStaticServer.layer({ root: DIST, spa: true }).pipe(
  Layer.catchTag('PlatformError', () =>
    HttpRouter.add('GET', '/*', Effect.succeed(textErr('app not built — run pnpm build:app in packages/app', 503))),
  ),
)
