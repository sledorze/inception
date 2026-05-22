import { Effect, Option, Schema } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import * as HttpServerRequest from 'effect/unstable/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/unstable/http/HttpServerResponse'
import { jsonOk, parseBody, textErr } from '../adapters/driving/http/guards.ts'
import { login } from '../application/login.ts'
import { makeLoginRateLimiter } from '../application/loginRateLimiter.ts'
import { InvalidCredentialsTag } from '../ports/driving/AuthGateway.ts'

const LoginBody = Schema.Struct({ password: Schema.String, username: Schema.String })

// Per-IP login rate limiter: 10 failures per 60-second window → 429 (P44).
const loginRateLimiter = makeLoginRateLimiter()

export const loginRoute = HttpRouter.add(
  'POST',
  '/api/login',
  Effect.gen(function* () {
    const req = yield* HttpServerRequest.HttpServerRequest
    const ip = Option.getOrElse(req.remoteAddress, () => 'unknown')

    if (loginRateLimiter.check(ip)) {
      return HttpServerResponse.text('too many requests', { headers: { 'Retry-After': '60' }, status: 429 })
    }

    const body = yield* parseBody(LoginBody)
    if (body === null) {
      return textErr('missing username or password', 422)
    }
    return yield* login(body.username, body.password).pipe(
      Effect.matchEffect({
        onFailure: err =>
          Effect.sync(() => {
            if (err._tag === InvalidCredentialsTag) {
              loginRateLimiter.recordFailure(ip)
              return textErr('invalid credentials', 401)
            }
            return textErr('server error', 500)
          }),
        onSuccess: session =>
          Effect.sync(() => {
            loginRateLimiter.recordSuccess(ip)
            return jsonOk(session)
          }),
      }),
    )
  }),
)
