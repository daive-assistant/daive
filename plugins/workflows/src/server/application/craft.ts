import { type CatalogSnapshot, namedSchemasOf } from "@daive/sdk/contracts"
import { Catalog, Crafts, problemsForModel } from "@daive/sdk/server"
import { Effect, Layer, Option, Stream } from "effect"
import { adviceOf } from "../../shared/check.ts"
import { followDocument } from "../../shared/document.ts"
import { WorkflowsPlugin } from "../../shared/plugin.ts"
import { WORKFLOW_REFERENCE } from "./Author.ts"
import { WorkflowFiles } from "./WorkflowFiles.ts"
import { WriteApprovals } from "./WriteApprovals.ts"

const { find_actions, find_references } = WorkflowsPlugin.tools

/** My workflows, given to Dave. The writes one lets go are approved by me alone, as after a pull. */
export const WorkflowCraft = Layer.effectDiscard(
  Effect.gen(function* () {
    const files = yield* WorkflowFiles
    const approvals = yield* WriteApprovals
    const catalog = yield* Catalog
    const defs = Effect.andThen(
      files.refresh,
      Effect.map(Stream.runHead(files.defs), (all) => Option.getOrElse(all, () => [])),
    )
    yield* (yield* Crafts).register({
      name: "workflow",
      description:
        "Several agents, scripts and functions in order, with conditions, loops, steps at once and questions to the person, whose values flow from one step to the next. The right thing when a job has more than one step.",
      folder: files.folder,
      files: "<name>.json",
      reference: Effect.succeed(
        `${WORKFLOW_REFERENCE}\n\nCall ${find_actions.fullName} for the actions, functions and events a step may name, and ${find_references.fullName}, with the workflow's name and a step's id, before you write a reference in it.`,
      ),
      tools: [find_actions.fullName, find_references.fullName],
      list: Effect.gen(function* () {
        return yield* Effect.forEach(yield* defs, ({ entry: { name, document, issues } }) =>
          Effect.gen(function* () {
            const allowed =
              document === null ? new Set<string>() : yield* approvals.allowed(name, document)
            const waits = (document?.writes ?? []).some((write) => !allowed.has(write))
            return {
              name,
              label: document?.label.trim() || name,
              ...(document?.description === undefined ? {} : { description: document.description }),
              problems: problemsForModel(issues),
              ...(waits
                ? {
                    waits:
                      "The person approves the writes it lets go without asking, on its page: until then each asks.",
                  }
                : {}),
              route: `/p/${WorkflowsPlugin.id}/w/${encodeURIComponent(name)}`,
            }
          }),
        )
      }),
      check: (name) =>
        Effect.gen(function* () {
          const document = (yield* defs).find((one) => one.entry.name === name)?.entry.document
          const now: CatalogSnapshot | null = Option.getOrNull(
            yield* Stream.runHead(catalog.changes),
          )
          if (document == null || now === null) return { advice: [] }
          const advice = adviceOf(followDocument(document, namedSchemasOf(now)), now)
          return {
            advice: advice.map(({ step, text }) => ({
              step,
              ...("key" in text ? { code: text.key, ...text.params } : { message: text.literal }),
            })),
          }
        }),
      remove: files.remove,
    })
  }),
)
