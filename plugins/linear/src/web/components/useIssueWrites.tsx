import { isTextKey, type Text } from "@daive/sdk/contracts"
import { TextView } from "@daive/sdk/i18n/react"
import { toast } from "@daive/sdk/ui"
import { causeTextOf, navigate } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Undo2 } from "lucide-react"
import { useCallback } from "react"
import { LinearMessages } from "../../messages.ts"
import { type Issue, type IssueChange, PLUGIN_ID } from "../../shared/index.ts"
import { applyAtom, linearAtom } from "../data/linear.ts"
import { doneChanges, inverseOf } from "../model/changes.ts"

/** Where the plugin's settings are: writing is turned on there. */
const SETTINGS_ROUTE = `/settings/plugins/${PLUGIN_ID}`

/** How long `Undo` is offered. */
const UNDO_MS = 10_000

/** A refusal that writing is off: said with the way to the settings, at the gesture only. */
const isOff = (text: Text) => isTextKey(text) && text.key === "linear.write.off"

/** Tells why a write did not go, with the way to the settings when writing is off. */
export const tellRefused = (text: Text): void => {
  toast({
    tone: isOff(text) ? "waiting" : "danger",
    title: <TextView text={text} />,
    ...(isOff(text)
      ? {
          action: {
            label: <TextView text={LinearMessages.text("action.openSettings")} />,
            onClick: () => navigate(SETTINGS_ROUTE),
          },
        }
      : {}),
  })
}

/**
 * My writes on issues: whether an issue may be written now (writing on, its team not read-only),
 * and `apply`, which sends changes at once and says how each ended, with `Undo` for 10 seconds
 * (the inverse changes, through the same gate). Writing off is said when I make the gesture, never
 * before.
 */
export const useIssueWrites = () => {
  const linear = useAtomValue(linearAtom)
  const ready = AsyncResult.isSuccess(linear) && linear.value._tag === "Ready" ? linear.value : null
  const run = useAtomSet(applyAtom, { mode: "promiseExit" })
  const readOnly = ready?.writes.readOnlyTeams ?? []

  /** Refused before anything is sent: writing off, or a team where the key cannot write. */
  const refusalOf = useCallback(
    (issues: ReadonlyArray<Issue>): Text | null => {
      if (ready !== null && !ready.writes.allowed) return LinearMessages.text("write.off")
      const team = issues.find((one) => readOnly.includes(one.team.key))?.team.key
      return team === undefined ? null : LinearMessages.text("write.readOnly", { team })
    },
    [ready, readOnly],
  )

  const send = useCallback(
    async (changes: ReadonlyArray<IssueChange>, said: (count: number) => Text, undo: boolean) => {
      if (changes.length === 0) return
      const exit = await run({ payload: { changes } })
      if (Exit.isFailure(exit)) {
        tellRefused(causeTextOf(exit.cause))
        return
      }
      const results = exit.value
      const done = doneChanges(changes, results)
      const other = results.find((one) => one.outcome !== "done")
      const title =
        other === undefined
          ? said(done.length)
          : changes.length === 1
            ? (other.message ?? LinearMessages.text("write.failed"))
            : LinearMessages.text("write.partly", { done: done.length, all: changes.length })
      toast({
        tone: other === undefined ? "success" : other.outcome === "moved" ? "waiting" : "danger",
        title: <TextView text={title} />,
        ...(other !== undefined && changes.length > 1 && other.message !== null
          ? { content: <TextView text={other.message} /> }
          : {}),
        ...(undo && done.length > 0
          ? {
              durationMs: UNDO_MS,
              icon: Undo2,
              action: {
                label: <TextView text={LinearMessages.text("write.undo")} />,
                onClick: () =>
                  void send(
                    done.map(inverseOf),
                    (count) =>
                      count === done.length
                        ? LinearMessages.text("write.undone")
                        : LinearMessages.text("write.undoFailed"),
                    false,
                  ),
              },
            }
          : {}),
      })
    },
    [run],
  )

  /** Sends `changes` of `issues` now, unless writing refuses them first. */
  const apply = useCallback(
    (
      issues: ReadonlyArray<Issue>,
      changes: ReadonlyArray<IssueChange>,
      said: (count: number) => Text,
    ) => {
      const refused = refusalOf(issues)
      if (refused !== null) {
        tellRefused(refused)
        return
      }
      if (changes.length === 0) {
        toast({ tone: "neutral", title: <TextView text={LinearMessages.text("write.none")} /> })
        return
      }
      void send(changes, said, true)
    },
    [refusalOf, send],
  )

  return { ready, apply, refusalOf }
}
