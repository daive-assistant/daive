import { type ActionDef, literal, type Value, WORKSPACE_KIND } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Catalog, defineServerPlugin, type RunScope } from "@daive/sdk/server"
import { Effect, Layer, Option, Stream } from "effect"

/**
 * A test plugin for GitLab's functions: the action kind `caller` calls the function `function` on
 * the merge request `target` (GitLab's global id) with the JSON `inputs`, as the code I write does.
 * `asked` asks me before a write; `approved` says I approved its writes beforehand. Its output
 * `result` is what came back, as JSON: `outputs` and the `preview` I said yes to, or `failed`, or
 * `cancelled`.
 *
 * The action `refreshed` reads the merge request `target` again (`stores.refreshRow`) and says, as
 * `result`, whether an instance held it, the values the catalog then resolves it to, and what the
 * store held of it `before` and `after`: its row and the rows it owns.
 */

const definitionOf = (name: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [
    { name: "function", type: "string", label: literal("Function") },
    { name: "target", type: "string", label: literal("Target") },
    { name: "inputs", type: "text", label: literal("Inputs"), required: false },
  ],
  outputs: [{ name: "result", type: "text", label: literal("Result"), description: "JSON." }],
  bindings: [{ kind: WORKSPACE_KIND }],
  effects: "read",
  issues: [],
})

const refreshedDefinition: ActionDef = {
  name: "refreshed",
  label: literal("refreshed"),
  description: literal("refreshed"),
  inputs: [{ name: "target", type: "string", label: literal("Target") }],
  outputs: [{ name: "result", type: "text", label: literal("Result"), description: "JSON." }],
  bindings: [{ kind: WORKSPACE_KIND }],
  effects: "read",
  issues: [],
}

const inputOf = (scope: RunScope, name: string): string => {
  const value = scope.inputs.find((input) => input.name === name)?.value
  return typeof value === "string" ? value : ""
}

const body = (scope: RunScope) =>
  Effect.gen(function* () {
    const inputs = inputOf(scope, "inputs")
    const result = yield* scope
      .call({
        function: inputOf(scope, "function"),
        // `none`: a function that takes no target.
        ...(inputOf(scope, "target") === "none"
          ? {}
          : { target: { kind: "gitlab.merge_request", id: inputOf(scope, "target") } }),
        inputs: inputs === "" ? {} : (JSON.parse(inputs) as Record<string, Value>),
        ...(scope.run.subject.name === "approved" ? { approved: true } : {}),
      })
      .pipe(
        Effect.map((called) => ({
          outputs: Object.fromEntries(
            Object.entries(called.outputs).map(([name, output]) => [name, output.value]),
          ),
          preview: called.preview,
        })),
        Effect.catchTag("OperationFailed", (failed) =>
          Effect.succeed({
            failed: { message: failed.message, reason: failed.reason, partial: failed.partial },
          }),
        ),
        Effect.catchTag("OperationCancelled", () => Effect.succeed({ cancelled: true })),
      )
    yield* scope.output("result", JSON.stringify(result))
  })

const refreshBody = (catalog: Catalog["Service"]) => (scope: RunScope) =>
  Effect.gen(function* () {
    const id = inputOf(scope, "target")
    const stored = Effect.gen(function* () {
      const row = yield* scope.stores.get("gitlab.merge_request", id)
      if (Option.isNone(row)) return null
      const owned = yield* Effect.forEach(["gitlab.discussion", "gitlab.pipeline"], (kind) =>
        scope.stores.rows({ kind, where: { mergeRequest: id } }),
      )
      return { data: row.value.data, owned: owned.flat().map((one) => one.data) }
    }).pipe(Effect.orDie)
    const before = yield* stored
    const held = yield* scope.stores.refreshRow("gitlab.merge_request", id).pipe(Effect.orDie)
    const resolved = yield* catalog.resolve({ kind: "gitlab.merge_request", id }).pipe(
      Effect.map((snapshot) => snapshot.values),
      Effect.catch(() => Effect.succeed(null)),
    )
    yield* scope.output("result", JSON.stringify({ held, resolved, before, after: yield* stored }))
  })

export default defineServerPlugin(definePlugin("caller", {}), {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const catalog = yield* Catalog
      yield* catalog.registerActionKind({
        kind: "caller",
        label: literal("Caller"),
        definitions: Stream.concat(
          Stream.make([...["asked", "approved"].map(definitionOf), refreshedDefinition]),
          Stream.never,
        ),
        start: (scope) =>
          scope.run.subject.name === "refreshed" ? refreshBody(catalog)(scope) : body(scope),
      })
    }),
  ),
})
