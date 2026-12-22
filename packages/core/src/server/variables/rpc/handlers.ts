import { VariableRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { VariableStore } from "../application/VariableStore.ts"

/** `VariableRpcs`: each handler hands over to its service. */
export const VariableHandlers = VariableRpcs.toLayer(
  Effect.gen(function* () {
    const store = yield* VariableStore
    return {
      WatchVariables: () => store.entries,
      SaveVariable: ({ document, previous, base }) => store.save(document, previous, base),
      DeleteVariable: ({ name }) => store.remove(name),
      ApproveVariable: ({ name, base }) => store.approve(name, base),
    }
  }),
)
