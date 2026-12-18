import type { OperationPreview, RemoteFailed, Text, Value } from "@daive/sdk/contracts"
import { OperationFailed, type OperationSpec, type RemoteError } from "@daive/sdk/server"
import { Effect } from "effect"
import { GitLabMessages } from "../../messages.ts"
import { MERGE_REQUEST_KIND, PLUGIN_ID } from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import type { MergeRequestRow } from "../domain/rows.ts"

/**
 * What every write of the plugin to GitLab holds, whoever calls it (a session's operation, the
 * code I write): refused while writes are off, before any card and again when it runs (a write I
 * approved beforehand shows no card); a preview of exactly what leaves; GitLab's refusal said in my
 * words. What it sends goes through the one door, `GitLab.write`.
 */

/** Why a write is refused before anything is shown or sent: writes are off in the settings. */
const writesOff = () =>
  new OperationFailed({
    message: GitLabMessages.text("write.off"),
    reason:
      "Daive may not write on GitLab: the person turned writes off in the GitLab settings. Nothing was sent.",
  })

/** A write of the plugin, but for what every write holds. */
export interface WriteSpec {
  /** Its name in the plugin. */
  readonly id: string
  readonly label: Text
  readonly description: string
  readonly inputs: OperationSpec<MergeRequestRow>["inputs"]
  readonly outputs: OperationSpec<MergeRequestRow>["outputs"]
  /**
   * What the card shows of what leaves, besides the write's label and its merge request: the
   * text as it leaves (`null` when none), and the other effects. What must hold first is checked
   * here, before the card, and again by `run`.
   */
  readonly preview: (
    row: MergeRequestRow,
    input: Readonly<Record<string, Value>>,
  ) => Effect.Effect<Pick<OperationPreview, "text" | "facts">, OperationFailed>
  /** Default "Send". */
  readonly allow?: Text
  readonly run: OperationSpec<MergeRequestRow>["run"]
}

/**
 * `spec` as a write on a merge request, `effect: "write"`: its preview and its run each check
 * first that writes are on (`writesAllowed`, read each time: the setting may change while a card
 * waits). The plugin's writes are all made with it.
 */
export const writeFunction = (
  spec: WriteSpec,
  writesAllowed: Effect.Effect<boolean>,
): OperationSpec<MergeRequestRow> => {
  const allowed = Effect.flatMap(writesAllowed, (on) =>
    on ? Effect.void : Effect.fail(writesOff()),
  )
  return {
    id: spec.id,
    kind: "merge_request",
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
          const mr = row.mergeRequest
          return {
            operation: `${PLUGIN_ID}.${spec.id}`,
            label: spec.label,
            target: { kind: MERGE_REQUEST_KIND, id: mr.id, label: referenceOf(mr) },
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
 * What GitLab did not take, in my words and in English for the code or the model that called:
 * `taken` says what may have happened when GitLab did not answer, failed on its side (5xx) or gave
 * an answer that does not read ("the comment may have been posted"), `refusal` what a 400, a 409
 * or a 422 means for this write. Never the token, never a header, never what GitLab answered.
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
          ? "GitLab is not configured in Daive."
          : `GitLab could not be read (${error.reason}). Nothing was sent.`,
    }
  }
  switch (error.reason) {
    case "unreachable":
      return {
        message: GitLabMessages.text("write.unanswered"),
        reason: `GitLab did not answer: ${taken}. Check the merge request before calling again.`,
      }
    case "limited":
      // A limit takes nothing: the request was not taken, or never left.
      return {
        message: GitLabMessages.text("write.limited"),
        reason: "GitLab limits the requests for now. Nothing was sent.",
      }
    case "refused":
      return {
        message: GitLabMessages.text("write.refused"),
        reason: "GitLab refuses the token.",
      }
    case "forbidden":
      return {
        message: GitLabMessages.text("write.forbidden"),
        reason:
          "GitLab does not let the token do this: it needs the `api` scope, and the person the rights to do it on the project.",
      }
    case "missing":
      return {
        message: GitLabMessages.text("read.missing"),
        reason: "GitLab does not know this merge request, or the token cannot see it.",
      }
    case "unexpected":
      // GitLab answered, and what it said does not read: the write may well have been taken.
      return {
        message: GitLabMessages.text("write.uncertain"),
        reason: `GitLab's answer${error.status === null ? "" : ` (${error.status})`} could not be read: ${taken}. Check the merge request before calling again.`,
      }
    default:
      if (error.status === 400 || error.status === 409 || error.status === 422) return refusal
      // A failure on GitLab's side may come after the write was kept.
      return error.status !== null && error.status >= 500
        ? {
            message: GitLabMessages.text("write.uncertain"),
            reason: `GitLab answered with an error ${error.status}: ${taken}. Check the merge request before calling again.`,
          }
        : {
            message: GitLabMessages.text("write.failed"),
            reason: `GitLab answered with an error${error.status === null ? "" : ` ${error.status}`}. Nothing was changed.`,
          }
  }
}

/** A read made before a write that failed: nothing was sent. */
export const checkFailedOf = (error: RemoteError | RemoteFailed): OperationFailed => {
  if (error._tag === "RemoteFailed") {
    return new OperationFailed({
      message: error.message,
      reason: `GitLab could not be read (${error.reason}). Nothing was sent.`,
    })
  }
  return new OperationFailed({
    message:
      error.reason === "missing"
        ? GitLabMessages.text("read.missing")
        : error.reason === "refused"
          ? GitLabMessages.text("write.refused")
          : GitLabMessages.text("write.unread"),
    reason:
      error.reason === "missing"
        ? "GitLab does not know this merge request, or the token cannot see it. Nothing was sent."
        : `GitLab could not be read before writing (${error.reason}). Nothing was sent.`,
  })
}
