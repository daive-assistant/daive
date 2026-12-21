import { SessionTools } from "@daive/sdk/server"
import { Effect } from "effect"
import { LoopsMessages } from "../../messages.ts"
import { LoopsPlugin } from "../../shared/plugin.ts"
import { LoopRuns } from "./LoopRuns.ts"

/**
 * The session tool `check` (`mcp__daive__loops_check`): given by `SessionSpec.tools` to the session
 * a loop works in, and refused to any other. It runs the loop's check through the same
 * `scope.check` as the round's measure, under the same lock, and answers `{ exit, value, goal,
 * output }`, its output fenced. It is not the round's measure: Daive measures again once the
 * round ended.
 */
export const registerCheckTool = Effect.gen(function* () {
  const tools = yield* SessionTools
  const loops = yield* LoopRuns
  yield* tools.register(LoopsPlugin.tools.check, {
    label: LoopsMessages.text("tool.check"),
    refuse: (call) => loops.refusalFor(call.session),
    handler: (_, call) => loops.measureFor(call.session.run),
  })
})
