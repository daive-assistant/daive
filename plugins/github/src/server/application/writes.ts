import type { OperationPreview, RemoteFailed, Text, Value } from "@daive/sdk/contracts"
import { OperationFailed, type OperationSpec, type RemoteError } from "@daive/sdk/server"
import { Effect } from "effect"
import { GitHubMessages } from "../../messages.ts"
import { PLUGIN_ID } from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import { type ItemRow, type Subject, subjectOfRow } from "../domain/rows.ts"

/**
 * What every write of the plugin to GitHub holds, whoever calls it (a session's operation, the
 * code I write): refused while writes are off, before any card and again when it runs (a write I
 * approved beforehand shows no card); a preview of exactly what leaves; GitHub's refusal said in my
 * words. What it sends goes through the one door, `GitHub.write`.
 */

/** Why a write is refused before anything is shown or sent: writes are off in the settings. */
const writesOff = () =>
  new OperationFailed({
    message: GitHubMessages.text("write.off"),
    reason:
      "Daive may not write on GitHub: the person turned writes off in the GitHub settings. Nothing was sent.",
  })

/** A write of the plugin, but for what every write holds. */
export interface WriteSpec<R extends ItemRow> {
  /** Its name in the plugin. */
  readonly id: string
  /** What it writes on. */
  readonly kind: Subject["kind"]
  readonly label: Text
  readonly description: string
  readonly inputs: OperationSpec<R>["inputs"]
  readonly outputs: OperationSpec<R>["outputs"]
  /**
   * What the card shows of what leaves, besides the write's label and what it is on: the
   * text as it leaves (`null` when none), and the other effects. What must hold first is checked
   * here, before the card, and again by `run`.
   */
  readonly preview: (
    row: R,
    input: Readonly<Record<string, Value>>,
  ) => Effect.Effect<Pick<OperationPreview, "text" | "facts">, OperationFailed>
  /** Default "Send". */
  readonly allow?: Text
  readonly run: OperationSpec<R>["run"]
}

/**
 * `spec` as a write, `effect: "write"`: its preview and its run each check first that writes are on
 * (`writesAllowed`, read each time: the setting may change while a card waits). The plugin's writes
 * are all made with it.
 */
export const writeFunction = <R extends ItemRow>(
  spec: WriteSpec<R>,
  writesAllowed: Effect.Effect<boolean>,
): OperationSpec<R> => {
  const allowed = Effect.flatMap(writesAllowed, (on) =>
    on ? Effect.void : Effect.fail(writesOff()),
  )
  return {
    id: spec.id,
    kind: spec.kind,
    label: spec.label,
    description: spec.description,
    inputs: spec.inputs,
    outputs: spec.outputs,
    effect: "write",
    trust: "own",
    confirm: {
      preview: (row, input) =>
        Effect.gen(function* () {
          yield* allowed
          const shown = yield* spec.preview(row, input)
          const subject = subjectOfRow(row)
          return {
            operation: `${PLUGIN_ID}.${spec.id}`,
            label: spec.label,
            target: {
              kind: `${PLUGIN_ID}.${subject.kind}`,
              id: subject.id,
              label: referenceOf(subject),
            },
            text: shown.text,
            facts: shown.facts,
          } satisfies OperationPreview
        }),
      ...(spec.allow === undefined ? {} : { allow: spec.allow }),
    },
    run: (row, input) => Effect.andThen(allowed, spec.run(row, input)),
  }
}

/** A write refused before anything left: my words, and the reason in English. */
export const refused = (message: Text, reason: string) => new OperationFailed({ message, reason })

/**
 * What GitHub did not take, in my words and in English for the code or the model that called:
 * `taken` says what may have happened when GitHub did not answer, failed on its side (5xx) or gave
 * an answer that does not read ("the comment may have been posted"), `refusal` what a 409
 * or a 422 means for this write. Never the token, never a header, never what GitHub answered.
 */
export const writeFailedOf = (
  error: RemoteError | RemoteFailed,
  taken: string,
  refusal: { readonly message: Text; readonly reason: string },
): { readonly message: Text; readonly reason: string } => {
  if (error._tag === "RemoteFailed") {
    return {
      message: error.message,
      reason:
        error.reason === "notConfigured"
          ? "GitHub is not configured in Daive."
          : `GitHub could not be read (${error.reason}). Nothing was sent.`,
    }
  }
  switch (error.reason) {
    case "unreachable":
      return {
        message: GitHubMessages.text("write.unanswered"),
        reason: `GitHub did not answer: ${taken}. Check it on GitHub before calling again.`,
      }
    case "limited":
      // A limit takes nothing: the request was not taken, or never left.
      return {
        message: GitHubMessages.text("write.limited"),
        reason: "GitHub limits the requests for now. Nothing was sent.",
      }
    case "refused":
      return {
        message: GitHubMessages.text("write.refused"),
        reason: "GitHub refuses the token.",
      }
    case "forbidden":
      return {
        message: GitHubMessages.text("write.forbidden"),
        reason:
          "GitHub does not let the token do this: it needs the `repo` scope (or, fine-grained, write access to pull requests and issues), and the person the rights to do it on the repository.",
      }
    case "missing":
      return {
        message: GitHubMessages.text("read.missing"),
        reason: "GitHub does not know it, or the token cannot see it.",
      }
    case "unexpected":
      // GitHub answered, and what it said does not read: the write may well have been taken.
      return {
        message: GitHubMessages.text("write.uncertain"),
        reason: `GitHub's answer${error.status === null ? "" : ` (${error.status})`} could not be read: ${taken}. Check it on GitHub before calling again.`,
      }
    default:
      if (error.status === 409 || error.status === 422) return refusal
      // A failure on GitHub's side may come after the write was kept.
      return error.status !== null && error.status >= 500
        ? {
            message: GitHubMessages.text("write.uncertain"),
            reason: `GitHub answered with an error ${error.status}: ${taken}. Check it on GitHub before calling again.`,
          }
        : {
            message: GitHubMessages.text("write.failed"),
            reason: `GitHub answered with an error${error.status === null ? "" : ` ${error.status}`}. Nothing was changed.`,
          }
  }
}

/** A read made before a write that failed: nothing was sent. */
export const checkFailedOf = (error: RemoteError | RemoteFailed): OperationFailed => {
  if (error._tag === "RemoteFailed") {
    return new OperationFailed({
      message: error.message,
      reason: `GitHub could not be read (${error.reason}). Nothing was sent.`,
    })
  }
  return new OperationFailed({
    message:
      error.reason === "missing"
        ? GitHubMessages.text("read.missing")
        : error.reason === "refused"
          ? GitHubMessages.text("write.refused")
          : GitHubMessages.text("write.unread"),
    reason:
      error.reason === "missing"
        ? "GitHub does not know it, or the token cannot see it. Nothing was sent."
        : `GitHub could not be read before writing (${error.reason}). Nothing was sent.`,
  })
}
