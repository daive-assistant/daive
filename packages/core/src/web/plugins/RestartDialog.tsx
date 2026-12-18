import { isUnderWay, worksInBackground } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { ConfirmDialog } from "@daive/sdk/ui"
import { causeTextOf, heldSessionsAtom } from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ShellMessages } from "../messages.ts"
import { restartDaiveAtom, restartDialogAtom } from "./reload.ts"

const describeRefusal = (cause: unknown) => <TextView text={causeTextOf(Cause.fail(cause))} />

/**
 * "Restart Daive?", once for the app: the Plugins page and the palette open it. It says how many
 * sessions work now, which a restart interrupts; confirmed, the `daive` command that watches the
 * server starts it again.
 */
export const RestartDialog = () => {
  const t = useT(ShellMessages)
  const [open, setOpen] = useAtom(restartDialogAtom)
  const sessions = useAtomValue(heldSessionsAtom)
  const restart = useAtomSet(restartDaiveAtom, { mode: "promiseExit" })
  const working = AsyncResult.isSuccess(sessions)
    ? sessions.value.filter((session) => isUnderWay(session.status) || worksInBackground(session))
        .length
    : 0
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title={t("restartTitle")}
      body={t("restartBody", { count: working })}
      confirmLabel={t("restart")}
      tone="danger"
      onConfirm={async () => {
        const exit = await restart({ payload: undefined })
        if (exit._tag === "Failure") throw Cause.squash(exit.cause)
      }}
      describeError={describeRefusal}
    />
  )
}
