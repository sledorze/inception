import { Effect, FileSystem, Path, Schema } from 'effect'
import { ChildProcessSpawner } from 'effect/unstable/process/ChildProcessSpawner'
import { Tool } from 'effect/unstable/ai'
import { runScriptInTempDir } from '../../runScriptInTempDir.ts'
import type { ToolHandlerDeps } from './helpers/deps.ts'

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

class CapabilityRunError extends Schema.TaggedErrorClass<CapabilityRunError>()('@app/host/CapabilityRunError', {
  cause: Schema.Defect,
}) {}

export const CallCapabilityTool = Tool.make('call-capability', {
  description:
    'Calls a previously promoted capability by name. The capability code runs in a sandboxed Node.js process and returns its stdout (up to 512 chars). Only promoted capabilities appear in list-tools.',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({ name: Schema.String, role: Schema.String }),
  success: Schema.Struct({ exitCode: Schema.Number, output: Schema.String }),
})

export const makeCallCapabilityHandler = (
  deps: Pick<ToolHandlerDeps, 'checkPolicy' | 'capabilityRegistry' | 'fs' | 'path' | 'spawner' | 'emitCorroborator'>,
) => {
  const runCapabilityCode = (code: string) =>
    runScriptInTempDir({ code, filename: 'capability.js', prefix: 'capability-', timeout: 10_000 }).pipe(
      Effect.mapError(e => new CapabilityRunError({ cause: e })),
      Effect.provideService(FileSystem.FileSystem, deps.fs),
      Effect.provideService(Path.Path, deps.path),
      Effect.provideService(ChildProcessSpawner, deps.spawner),
    )

  return Effect.fn('GeorgesToolkit.callCapability')(function* ({ name, role }: { name: string; role: string }) {
    yield* deps.checkPolicy('call-capability')
    const caps = yield* deps.capabilityRegistry
      .list()
      .pipe(Effect.mapError(e => ({ message: `capability registry error: ${String(e.cause)}` })))
    const cap = caps.find(c => c.name === name)
    if (cap === undefined) {
      return yield* Effect.fail({ message: `capability '${name}' not found in registry` })
    }
    const stdout = yield* runCapabilityCode(cap.code).pipe(
      Effect.mapError(e => ({ message: `capability execution failed: ${String(e)}` })),
    )
    const exitCode = 0
    const output = stdout.slice(0, 512)
    yield* deps.emitCorroborator('call-capability', { capabilityName: name, exitCode, role })
    return { exitCode, output }
  })
}
