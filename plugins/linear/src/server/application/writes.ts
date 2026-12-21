import type { OperationPreview, Text, Value } from "@daive/sdk/contracts"
import { OperationFailed, type OperationSpec } from "@daive/sdk/server"
import { Effect } from "effect"
import { LinearMessages as M } from "../../messages.ts"
import { ISSUE_KIND, type Issue, PLUGIN_ID } from "../../shared/index.ts"
import type { WriteFailed } from "./writer.ts"

/**
 * What every write of the plugin to Linear holds, whoever calls it (a session's operation, the code
 * I write): refused while writing is off, before any card and again when it runs (a write I
 * approved beforehand shows no card); a preview of exactly what leaves; Linear's refusal said in my
 * words, and `Do not retry` in English for the model. What it sends goes through the one door,
 * the writer (`writer.ts`).
 */

/** Why a write is refused before anything is shown or sent: writing is off in the settings. */
const writesOff = () =>
  new OperationFailed({
    message: M.text("write.off"),
    reason:
      "Daive may not write to Linear: the person turned writing off in the Linear settings. Nothing was sent. Do not retry.",
  })

/** A write of the plugin, but for what every write holds. `E`: its issue, or `null` for a new one. */
export interface WriteSpec<E extends Issue | null> {
  /** Its name in the plugin. */
  readonly id: string
  readonly label: Text
  readonly description: string
  /** It runs on no issue: it makes one. */
  readonly targetless?: boolean
  readonly inputs: OperationSpec<E>["inputs"]
  readonly outputs: OperationSpec<E>["outputs"]
  /**
   * What the card shows of what leaves, besides the write's label and its issue: the text as it
   * leaves (`null` when none), and the other effects. What must hold first is checked here,
   * before the card, and again by `run`.
   */
  readonly preview: (
    issue: E,
    input: Readonly<Record<string, Value>>,
  ) => Effect.Effect<Pick<OperationPreview, "text" | "facts">, OperationFailed>
  /** Default "Send". */
  readonly allow?: Text
  readonly run: OperationSpec<E>["run"]
}

/**
 * `spec` as a write on an issue, `effect: "write"`: its preview and its run each check first that
 * writing is on (`writesAllowed`, read each time: the setting may change while a card waits). The
 * plugin's writes are all made with it.
 */
export const writeFunction = <E extends Issue | null>(
  spec: WriteSpec<E>,
  writesAllowed: Effect.Effect<boolean>,
): OperationSpec<E> => {
  const allowed = Effect.flatMap(writesAllowed, (on) =>
    on ? Effect.void : Effect.fail(writesOff()),
  )
  return {
    id: spec.id,
    kind: "issue",
    ...(spec.targetless === true ? { targetless: true } : {}),
    label: spec.label,
    description: spec.description,
    inputs: spec.inputs,
    outputs: spec.outputs,
    effect: "write",
    trust: "own",
    confirm: {
      preview: (issue, input) =>
        Effect.gen(function* () {
          yield* allowed
          const shown = yield* spec.preview(issue, input)
          return {
            operation: `${PLUGIN_ID}.${spec.id}`,
            label: spec.label,
            target: issue === null ? null : { kind: ISSUE_KIND, id: issue.id, label: issue.key },
            text: shown.text,
            facts: shown.facts,
          } satisfies OperationPreview
        }),
      ...(spec.allow === undefined ? {} : { allow: spec.allow }),
    },
    run: (issue, input) => Effect.andThen(allowed, spec.run(issue, input)),
  }
}

/**
 * A write the writer did not make, or whose end is not known, as an operation's failure: the
 * model is told never to send it again as it is.
 */
export const operationFailedOf = (failed: WriteFailed): OperationFailed =>
  new OperationFailed({
    message: failed.message,
    reason: failed.reason.includes("Do not retry")
      ? failed.reason
      : `${failed.reason} Do not retry.`,
  })
