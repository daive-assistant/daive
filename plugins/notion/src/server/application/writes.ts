import type { OperationPreview, Text, Value } from "@daive/sdk/contracts"
import { OperationFailed, type OperationSpec } from "@daive/sdk/server"
import { Effect } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import { PAGE, PAGE_KIND, PLUGIN_ID, pageLabelOf } from "../../shared/index.ts"
import type { HeldPage } from "./sources.ts"
import type { WriteFailed, Writer } from "./writer.ts"

/**
 * What every write Claude proposes to Notion holds: refused before any card, and again when it
 * runs, while writing is off or for a page that is not shown; a card of exactly what leaves; and
 * the refusal in my words, with `Do not retry` in English for the model. What it sends goes
 * through the one door, the writer.
 */

/** What Claude reads when it proposes to write to a page I have not shown. */
export const NOT_SHOWN = "The person has not shown this page. Ask them to open it in Daive."

/** Why a write is refused before anything is shown or sent: writing is off in the settings. */
const writesOff = () =>
  new OperationFailed({
    message: M.text("write.off"),
    reason:
      "Daive may not write to Notion: the person has not allowed it in the Notion settings. Nothing was written. Do not retry.",
  })

/** A write of the plugin, but for what every write holds. `E`: its page, or `null` for a new one. */
export interface WriteSpec<E extends HeldPage | null> {
  /** Its name in the plugin. */
  readonly id: string
  readonly label: Text
  readonly description: string
  /** It runs on no page: it makes one, and checks itself that its parent is one it may write to. */
  readonly targetless?: boolean
  readonly inputs: OperationSpec<E>["inputs"]
  readonly outputs: OperationSpec<E>["outputs"]
  /**
   * What the card shows of what leaves, besides the write's label and its page: the text as it
   * leaves (`null` when none), and the other effects. What must hold first is checked here, before
   * the card, and again by `run`.
   */
  readonly preview: (
    page: E,
    input: Readonly<Record<string, Value>>,
  ) => Effect.Effect<Pick<OperationPreview, "text" | "facts">, OperationFailed>
  readonly run: OperationSpec<E>["run"]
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

/**
 * `spec` as a write on a page, `effect: "write"`: its preview and its run each check first that
 * writing is on and that its page is shown, read each time. The plugin's operations that write
 * are all made with it.
 */
export const writeFunction = <E extends HeldPage | null>(
  spec: WriteSpec<E>,
  writer: Writer,
): OperationSpec<E> => {
  const allowed = (page: E) =>
    Effect.gen(function* () {
      if (!(yield* writer.allowed)) return yield* writesOff()
      if (page !== null) {
        yield* Effect.mapError(writer.mayWrite(page.page.id), operationFailedOf)
      }
    })
  return {
    id: spec.id,
    kind: PAGE,
    ...(spec.targetless === true ? { targetless: true } : {}),
    label: spec.label,
    description: spec.description,
    inputs: spec.inputs,
    outputs: spec.outputs,
    effect: "write",
    trust: "own",
    confirm: {
      preview: (page, input) =>
        Effect.gen(function* () {
          yield* allowed(page)
          const shown = yield* spec.preview(page, input)
          return {
            operation: `${PLUGIN_ID}.${spec.id}`,
            label: spec.label,
            target:
              page === null
                ? null
                : { kind: PAGE_KIND, id: page.page.id, label: pageLabelOf(page.page) },
            text: shown.text,
            facts: shown.facts,
          } satisfies OperationPreview
        }),
      allow: M.text("write.allow"),
    },
    run: (page, input) => Effect.andThen(allowed(page), spec.run(page, input)),
  }
}
