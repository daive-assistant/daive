import { type ActionDef, renderTemplate } from "@daive/sdk/contracts"
import { type Catalog, RunFailed, type SubagentLook, type SubagentSide } from "@daive/sdk/server"
import { Effect } from "effect"
import { AgentMessages } from "../../messages.ts"
import { subagentStandingOf } from "../../shared/subagent.ts"
import type { AgentStore } from "./AgentStore.ts"
import { variablesFor } from "./variables.ts"

/**
 * My agents as subagents of a session (`ActionKind.subagent`). `look` reads the agent as the store
 * holds it, never its file: not offered when it has problems or an input nothing would fill
 * (`subagentStandingOf`); else its label, its description, its model, its effort and its turn
 * limit. `brief` renders its instructions with the inputs read on the session's target, as a run
 * of it would (text written by others fenced by `renderTemplate`). The tools it names do not follow
 * it: a subagent has the tools of its session.
 */
export const subagentSideOf = (
  store: AgentStore["Service"],
  catalog: Catalog["Service"],
): SubagentSide => {
  const documentOf = (def: ActionDef) =>
    Effect.map(store.get(def.name), (entry) =>
      entry === undefined || entry.document === null || entry.issues.length > 0
        ? null
        : entry.document,
    )
  return {
    look: (def) =>
      Effect.map(documentOf(def), (document): SubagentLook | null => {
        if (document === null || subagentStandingOf(document)._tag !== "Offered") return null
        const turns = document.limits?.turns
        return {
          label: document.label.trim() === "" ? document.name : document.label,
          description: document.description,
          ...(document.model === undefined || document.model === ""
            ? {}
            : { model: document.model }),
          ...(document.effort === undefined ? {} : { effort: document.effort }),
          ...(turns === undefined ? {} : { maxTurns: turns }),
        }
      }),
    brief: (def, inputs) =>
      Effect.flatMap(documentOf(def), (document) =>
        document === null
          ? Effect.fail(
              new RunFailed({ message: AgentMessages.text("run.missing", { name: def.name }) }),
            )
          : Effect.map(
              variablesFor(catalog, document),
              (variables) =>
                renderTemplate(document.instructions, inputs, document.inputs, variables).text,
            ),
      ),
  }
}
