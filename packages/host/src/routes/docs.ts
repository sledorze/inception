import { Effect, FileSystem, Schema } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import { jsonOk, textErr, withRole } from '../adapters/driving/http/guards.ts'

const DOCS_ROOT = `${import.meta.dirname}/../../../../docs`

const ALLOWED_DOCS: Record<string, string> = {
  experts: 'EXPERTS.md',
  'formal-primer': 'formal-methods-primer.md',
  'meta-loops': 'META-LOOPS.md',
  spec: 'SPEC.md',
  'spec-nav': 'SPEC-nav.md',
}

export const adminGetDocRoute = HttpRouter.add(
  'GET',
  '/api/admin/docs/:name',
  withRole('admin')(
    Effect.gen(function* () {
      const { name } = yield* HttpRouter.schemaPathParams(Schema.Struct({ name: Schema.String }))
      const file = ALLOWED_DOCS[name]
      if (file === undefined) {
        return yield* textErr(404, 'Not found')
      }
      const fs = yield* FileSystem.FileSystem
      const content = yield* fs.readFileString(`${DOCS_ROOT}/${file}`).pipe(
        Effect.mapError(e => String(e)),
        Effect.catchAll(() => Effect.succeed('')),
      )
      return jsonOk({ content, name })
    }),
  ),
)
