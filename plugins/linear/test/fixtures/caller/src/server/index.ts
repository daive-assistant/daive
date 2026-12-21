import { type ActionDef, literal, type Value, WORKSPACE_KIND } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Catalog, defineServerPlugin, type RunScope } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"

/**
 * A test plugin for Linear's functions: the action kind `caller` calls the function `function` on
 * the issue `target` (Linear's id; none for a function that takes no target) with the JSON
 * `inputs`, as the code I write does. `asked` asks me before a write; `approved` says I approved
 * its writes beforehand, as an approved script that declares them. Its output `result` is what
 * came back, as JSON: `outputs` and the `preview` I said yes to, or `failed`, or `cancelled`.
 *
 * And two that call nothing, for the runs a test needs many of: `noop`, in a folder, ends at once;
 * `keep`, on an issue, opens a session of its run and ends, the session staying.
 */

const definitionOf = (name: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [
    { name: "function", type: "string", label: literal("Function") },
    { name: "target", type: "string", label: literal("Target"), required: false },
    { name: "inputs", type: "text", label: literal("Inputs"), required: false },
  ],
  outputs: [{ name: "result", type: "text", label: literal("Result"), description: "JSON." }],
  bindings: [{ kind: WORKSPACE_KIND }],
  effects: "read",
  issues: [],
})

/** An action of no input: `noop` in a folder, `keep` on an issue. */
const plainOf = (name: "noop" | "keep"): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings: [{ kind: name === "noop" ? WORKSPACE_KIND : "linear.issue" }],
  effects: "read",
  issues: [],
})

const inputOf = (scope: RunScope, name: string): string => {
  const value = scope.inputs.find((input) => input.name === name)?.value
  return typeof value === "string" ? value : ""
}

const body = (scope: RunScope) =>
  Effect.gen(function* () {
    if (scope.run.subject.name === "noop") return
    if (scope.run.subject.name === "keep") {
      yield* scope.openSession({ title: "Kept", instructions: "Stay." }).pipe(Effect.orDie)
      return
    }
    const inputs = inputOf(scope, "inputs")
    const target = inputOf(scope, "target")
    const result = yield* scope
      .call({
        function: inputOf(scope, "function"),
        ...(target === "" ? {} : { target: { kind: "linear.issue", id: target } }),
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
          Effect.succeed({ failed: { message: failed.message, reason: failed.reason } }),
        ),
        Effect.catchTag("OperationCancelled", () => Effect.succeed({ cancelled: true })),
      )
    yield* scope.output("result", JSON.stringify(result))
  })

export default defineServerPlugin(definePlugin("caller", {}), {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const catalog = yield* Catalog
      yield* catalog.registerActionKind({
        kind: "caller",
        label: literal("Caller"),
        definitions: Stream.concat(
          Stream.make([
            ...["asked", "approved"].map(definitionOf),
            plainOf("noop"),
            plainOf("keep"),
          ]),
          Stream.never,
        ),
        start: body,
      })
    }),
  ),
})
