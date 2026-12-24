import { Catalog, Crafts, problemsForModel } from "@daive/sdk/server"
import { Effect, Layer, Option, Stream } from "effect"
import { environmentIssues } from "../../shared/issues.ts"
import { agentRoute } from "../domain/agent.ts"
import { AgentStore } from "./AgentStore.ts"
import { DOCUMENT_REFERENCE } from "./Author.ts"

/** My agents, given to Dave: their files are written like any of the project's. */
export const AgentCraft = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* AgentStore
    const catalog = yield* Catalog
    yield* (yield* Crafts).register({
      name: "agent",
      description:
        "A job given to Claude Code with written instructions, launched on a target (a merge request, an issue, a workspace), by hand, by an automation or as a step of a workflow. The right thing when the work needs reading, judgment or code.",
      folder: store.folder,
      files: "<name>.json",
      reference: Effect.succeed(DOCUMENT_REFERENCE),
      list: Effect.gen(function* () {
        yield* store.refresh
        const now = Option.getOrNull(yield* Stream.runHead(catalog.changes))
        return (yield* store.current).map(({ name, document, issues }) => ({
          name,
          label: document?.label.trim() || name,
          ...(document === null ? {} : { description: document.description }),
          problems: problemsForModel([
            ...issues,
            ...(document === null || now === null ? [] : environmentIssues(document, now)),
          ]),
          route: agentRoute(name),
        }))
      }),
      remove: store.remove,
    })
  }),
)
