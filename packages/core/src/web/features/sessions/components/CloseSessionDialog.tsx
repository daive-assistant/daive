import type { Session, Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Dialog, SkeletonText } from "@daive/sdk/ui"
import {
  type CloseInstead,
  type CloseSessionDialogProps,
  failureTextOf,
  navigate,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useState } from "react"
import { RunsWebMessages, runsKeepingGoingOf, sessionRunsAtom } from "../../runs/index.ts"
import {
  CloseSessionWorktree,
  useSessionWorktree,
  type WorktreeChoice,
} from "../../workspaces/index.ts"
import { closeSessionAtom, sessionsAtom } from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import { closeChoiceOf, sessionTabRoute } from "../model/sessionsModel.ts"
import { StopEverything } from "./session/OverviewSide.tsx"

/**
 * "Close the session?": for a worktree Daive made, keep it or remove it with its
 * branch; Daive refuses the removal when something would be lost, and says why here.
 */
export const CloseSessionDialog = ({
  session,
  open,
  onOpenChange,
  onClose,
  onReview,
  instead,
}: {
  readonly session: Session
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onClose: (worktree: "keep" | "remove") => Promise<Text | null>
  /**
   * "See the changes": shows the session's Changes tab. The session's own page switches
   * its tab; elsewhere, its page opens on that tab.
   */
  readonly onReview?: (() => void) | undefined
  /** Another way out beside closing (a tile's "Remove the tile"). */
  readonly instead?: CloseInstead | undefined
}) => {
  const t = useT(SessionsWebMessages)
  const runsT = useT(RunsWebMessages)
  const [worktree, setWorktree] = useState<WorktreeChoice>("keep")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<Text | null>(null)
  const { asksWorktree } = closeChoiceOf(session)
  // As git says it now: its changed files disable "Remove" with why, before I try.
  const current = useSessionWorktree(session)
  // Closing is refused while Claude answers, and closes the tasks of the background with it:
  // what stops them all is here, as it is in the overview.
  const working =
    session.status === "running" || session.status === "waiting" || (session.background ?? 0) > 0
  // The runs it launched go on without it: their ends have nowhere to go once it is closed.
  const launched = useAtomValue(sessionRunsAtom(session.id))
  const keepGoing = AsyncResult.isSuccess(launched) ? runsKeepingGoingOf(launched.value).length : 0
  const close = async () => {
    if (worktree === "review") {
      onOpenChange(false)
      if (onReview === undefined) navigate(sessionTabRoute(session.id, "changes"))
      else onReview()
      return
    }
    setPending(true)
    const failure = await onClose(worktree)
    setPending(false)
    setError(failure)
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setError(null)
        onOpenChange(next)
      }}
      size="sm"
      title={t("closeTitle", { name: session.title })}
      description={t("closeText")}
      footerStatus={
        error === null ? undefined : (
          <span role="alert" className="text-small text-danger">
            <TextView text={error} />
          </span>
        )
      }
      footer={
        <>
          {instead === undefined ? null : (
            <Button
              variant="secondary"
              onClick={() => {
                onOpenChange(false)
                instead.onChosen()
              }}
            >
              <TextView text={instead.label} />
            </Button>
          )}
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button
            variant={worktree === "remove" ? "danger" : "primary"}
            pending={pending}
            onClick={() => void close()}
          >
            {worktree === "review" ? t("viewChanges") : t("closeConfirm")}
          </Button>
        </>
      }
    >
      {working ? (
        <div className="flex items-start justify-between gap-3" data-testid="close-working">
          <p className="text-small text-secondary">{t("closeWorking")}</p>
          <StopEverything session={session.id} />
        </div>
      ) : null}
      {keepGoing > 0 ? (
        <p className="text-small text-secondary" data-testid="close-runs">
          {runsT("card.close", { count: keepGoing })}
        </p>
      ) : null}
      {asksWorktree && session.worktree !== null ? (
        current === null ? (
          <SkeletonText lines={3} />
        ) : (
          <CloseSessionWorktree worktree={current} value={worktree} onChange={setWorktree} />
        )
      ) : null}
      {instead === undefined ? null : (
        <p className="text-small text-secondary">
          <TextView text={instead.help} />
        </p>
      )}
    </Dialog>
  )
}

/**
 * The close dialog of a session by its id (`Host.CloseSessionDialog`): it runs `CloseSession`
 * itself and closes once done, or once Daive no longer holds the session.
 */
export const HostCloseSessionDialog = ({
  session: id,
  open,
  onOpenChange,
  instead,
}: CloseSessionDialogProps) => {
  const sessions = useAtomValue(sessionsAtom)
  const close = useAtomSet(closeSessionAtom, { mode: "promiseExit" })
  const session = AsyncResult.isSuccess(sessions)
    ? sessions.value.find((one) => one.id === id)
    : undefined
  const gone = AsyncResult.isSuccess(sessions) && session === undefined
  useEffect(() => {
    if (open && gone) onOpenChange(false)
  }, [open, gone, onOpenChange])
  if (session === undefined) return null
  return (
    <CloseSessionDialog
      session={session}
      open={open}
      onOpenChange={onOpenChange}
      instead={instead}
      onClose={async (worktree) => {
        const failure = failureTextOf(await close({ payload: { id, worktree } }))
        if (failure === null) onOpenChange(false)
        return failure
      }}
    />
  )
}
