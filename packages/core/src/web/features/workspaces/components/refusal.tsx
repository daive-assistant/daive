import { issueText, Refused, type Text } from "@daive/sdk/contracts"
import { TextView } from "@daive/sdk/i18n/react"
import { isText } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { Cause, Exit } from "effect"
import type { ReactNode } from "react"

/** Why a call was refused: its sentence, and the sentences it gives per field (`Issue.at`). */
export interface Refusal {
  readonly message: Text
  readonly fields: ReadonlyMap<string, Text>
}

/** The refusal of `exit`, or `null` when it succeeded. Any other failure has no field. */
export const refusalOf = (exit: Exit.Exit<unknown, unknown>): Refusal | null => {
  if (Exit.isSuccess(exit)) return null
  const error = Cause.squash(exit.cause)
  const message = failureTextOf(exit) ?? { literal: String(error) }
  const fields = new Map<string, Text>()
  if (error instanceof Refused) {
    for (const issue of error.issues ?? []) {
      if (issue.at === undefined || fields.has(issue.at)) continue
      fields.set(issue.at, issueText(issue))
    }
  }
  return { message, fields }
}

/** What `ConfirmDialog` shows when `onConfirm` threw the `Text` of a refusal. */
export const describeThrown = (cause: unknown): ReactNode =>
  isText(cause) ? <TextView text={cause} /> : null

/** Why the call that ended with `exit` failed, or `null` when it did not. */
export const failureOf = (exit: Exit.Exit<unknown, unknown>): Text | null =>
  refusalOf(exit)?.message ?? null
