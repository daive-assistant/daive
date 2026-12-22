import { OUTPUT_LIMITS, type OutputSpec, outputsSize, Refused } from "@daive/sdk/contracts"
import { Context, Deferred, Effect, Layer } from "effect"
import { TemplatesMessages } from "../../messages.ts"
import { outputsOf } from "../../shared/issues.ts"
import type { FormAnswer } from "../../shared/template.ts"

/** A run that waits for my answer. */
interface Waiting {
  /** What its form declares; none for a page. */
  readonly outputs: ReadonlyArray<OutputSpec>
  readonly answered: Deferred.Deferred<FormAnswer>
}

/**
 * The runs of forms and pages that wait for me, and my answers. A form's outputs are checked here,
 * whatever its code says: a wrong one is refused with its issues, and the run waits on.
 */
export class Forms extends Context.Service<
  Forms,
  {
    /**
     * My answer to the run `run`, once it comes; a page declares no output. `announced` tells the
     * run waits for me, once an answer would be taken.
     */
    readonly wait: (
      run: string,
      outputs: ReadonlyArray<OutputSpec>,
      announced: Effect.Effect<void>,
    ) => Effect.Effect<FormAnswer>
    readonly answer: (run: string, answer: FormAnswer) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-templates/Forms") {
  static readonly layer = Layer.sync(Forms, () => {
    const waiting = new Map<string, Waiting>()
    return Forms.of({
      wait: Effect.fn("templates.Forms.wait")(function* (run, outputs, announced) {
        const answered = yield* Deferred.make<FormAnswer>()
        return yield* Effect.acquireUseRelease(
          Effect.sync(() => waiting.set(run, { outputs, answered })),
          () => Effect.andThen(announced, Deferred.await(answered)),
          () => Effect.sync(() => waiting.delete(run)),
        )
      }),
      answer: Effect.fn("templates.Forms.answer")(function* (run, answer) {
        const held = waiting.get(run)
        if (held === undefined) {
          return yield* new Refused({ message: TemplatesMessages.text("refused.notWaiting") })
        }
        if (answer._tag === "Error") {
          yield* Deferred.succeed(held.answered, answer)
          return
        }
        const { outputs, issues } = outputsOf(held.outputs, answer.outputs)
        if (issues.length > 0) {
          return yield* new Refused({
            message: TemplatesMessages.text("refused.outputs"),
            issues,
          })
        }
        if (outputsSize(outputs) > OUTPUT_LIMITS.json) {
          return yield* new Refused({ message: TemplatesMessages.text("refused.outputsTooLarge") })
        }
        yield* Deferred.succeed(held.answered, { _tag: "Success", outputs })
      }),
    })
  })
}
