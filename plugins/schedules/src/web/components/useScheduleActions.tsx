import { useT } from "@daive/sdk/i18n/react"
import { Button, ConfirmDialog, Dialog, type MenuEntry, Switch } from "@daive/sdk/ui"
import { causeTextOf, dryRunRuleAtom, hrefOf, useHost, useLaunch } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { CirclePause, Copy, FlaskConical, Trash2 } from "lucide-react"
import { type ReactNode, useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import { newRoute, PLUGIN_ID } from "../../shared/routes.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { deleteScheduleAtom, setScheduleHereAtom } from "../data/atoms.ts"
import { labelOf } from "../model/label.ts"
import { usePauseMenu } from "./PauseMenu.tsx"
import { TurnOnDialog } from "./TurnOnDialog.tsx"
import type { ScheduleWorld } from "./world.ts"

/** What I can do with one schedule, the same from its row and from its page. */
export interface ScheduleActions {
  /** Launches it now, the dialog prefilled: the launch is mine, not its rule's. `null`: it cannot. */
  readonly runNow: (() => void) | null
  /** Opens its pause's choices; `null` while it does not run here. */
  readonly pause: (() => void) | null
  readonly resume: () => void
  /** Asks me, with what it runs, before it is on here. */
  readonly turnOn: () => void
  /** Deletes its file, or forgets it when the file is gone: always after my yes. */
  readonly remove: () => void
  /** On here or not. On asks me first; off is at once. */
  readonly onHere: ReactNode
  readonly menu: ReadonlyArray<MenuEntry>
  /** Its dialogs, closed until one of the above opens them. */
  readonly dialogs: ReactNode
}

/** The gestures on `entry`. Only a click of mine turns it on here, and through a dialog. */
export const useScheduleActions = (
  entry: ScheduleEntry,
  world: ScheduleWorld,
  /** Its file was deleted, or it was forgotten. */
  onRemoved?: () => void,
): ScheduleActions => {
  const t = useT(ScheduleMessages)
  const host = useHost()
  const launch = useLaunch()
  const setHere = useAtomSet(setScheduleHereAtom, { mode: "promiseExit" })
  const remove = useAtomSet(deleteScheduleAtom, { mode: "promiseExit" })
  const dryRunAgain = useAtomSet(dryRunRuleAtom, { mode: "promiseExit" })
  const [turningOn, setTurningOn] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [pending, setPending] = useState(false)

  const { document, here } = entry
  const label = labelOf(entry)
  const on = here?.on === true
  const gone = entry.state === "gone"
  const rule = world.contextOf(entry).rule ?? null

  /** `effect` done; a failure is told in a toast. */
  const tell = async (effect: Promise<Exit.Exit<unknown, unknown>>) => {
    const exit = await effect
    if (Exit.isFailure(exit)) {
      host.toast({
        tone: "danger",
        title: ScheduleMessages.text("change.failed"),
        body: causeTextOf(exit.cause),
      })
    }
    return Exit.isSuccess(exit)
  }
  const setFrom = async (next: boolean, from: "now" | number | null) => {
    setPending(true)
    await tell(setHere({ payload: { name: entry.name, on: next, from } }))
    setPending(false)
  }
  const removeIt = async () => {
    setRemoving(false)
    const base = gone ? "" : entry.digest
    if (await tell(remove({ payload: { name: entry.name, base, forget: gone } }))) onRemoved?.()
  }

  const pause = usePauseMenu({
    label,
    now: world.now,
    onPause: (from) => void setFrom(true, from),
  })
  const canPause = on && document !== null
  const input = world.launchInputOf(entry)

  const menu: ReadonlyArray<MenuEntry> = [
    ...(canPause
      ? [{ key: "pause", label: t("menu.pause"), icon: CirclePause, items: pause.items }]
      : []),
    ...(rule !== null && rule.standing !== "shadow" && world.kindOf(document?.action ?? "")?.dryRuns
      ? [
          {
            key: "dryRun",
            label: t("menu.dryRunAgain"),
            icon: FlaskConical,
            onSelect: () =>
              void tell(dryRunAgain({ payload: { owner: PLUGIN_ID, rule: entry.name } })),
          },
        ]
      : []),
    ...(document === null
      ? []
      : [
          {
            key: "duplicate",
            label: t("menu.duplicate"),
            icon: Copy,
            href: hrefOf(newRoute({ from: entry.name })),
          },
          { type: "separator" as const, key: "end" },
        ]),
    {
      key: "delete",
      label: t(gone ? "menu.forget" : "menu.delete"),
      icon: Trash2,
      tone: "danger",
      onSelect: () => setRemoving(true),
    },
  ]

  return {
    runNow: input === null ? null : () => launch(input),
    pause: canPause ? pause.choose : null,
    resume: () => void setFrom(true, "now"),
    turnOn: () => setTurningOn(true),
    remove: () => setRemoving(true),
    onHere: (
      <Switch
        checked={on}
        pending={pending}
        disabled={!on && document === null}
        label={t("row.onHere", { label })}
        labelHidden
        onChange={(next) => (next ? setTurningOn(true) : void setFrom(false, "now"))}
      />
    ),
    menu,
    dialogs: (
      <>
        {pause.dialog}
        <TurnOnDialog
          entry={turningOn ? entry : null}
          world={world}
          onClose={() => setTurningOn(false)}
        />
        <RemoveDialog
          open={removing}
          onOpenChange={setRemoving}
          entry={entry}
          label={label}
          onTurnOff={() => {
            setRemoving(false)
            void setFrom(false, "now")
          }}
          onRemove={() => void removeIt()}
        />
      </>
    ),
  }
}

/**
 * Delete: a file in git goes for everyone at their next pull, so turning it off here is offered
 * first, and is the default; a file out of git is deleted once I confirm. A schedule whose file
 * is gone already is forgotten.
 */
const RemoveDialog = ({
  open,
  onOpenChange,
  entry,
  label,
  onTurnOff,
  onRemove,
}: {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly entry: ScheduleEntry
  readonly label: string
  readonly onTurnOff: () => void
  readonly onRemove: () => void
}) => {
  const t = useT(ScheduleMessages)
  const { name } = entry
  if (entry.state === "gone") {
    return (
      <ConfirmDialog
        open={open}
        onOpenChange={onOpenChange}
        title={t("forget.title", { name })}
        body={t("forget.body")}
        confirmLabel={t("forget.confirm")}
        tone="danger"
        onConfirm={onRemove}
      />
    )
  }
  if (entry.inGit !== true || entry.here?.on !== true) {
    return (
      <ConfirmDialog
        open={open}
        onOpenChange={onOpenChange}
        title={t("delete.title", { label })}
        body={t(entry.inGit === true ? "delete.inGitOff" : "delete.plain", { name })}
        confirmLabel={t("delete.file")}
        tone="danger"
        onConfirm={onRemove}
      />
    )
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={t("delete.title", { label })}
      footer={
        <>
          <Button variant="danger" onClick={onRemove}>
            {t("delete.file")}
          </Button>
          <Button variant="primary" autoFocus onClick={onTurnOff}>
            {t("delete.turnOff")}
          </Button>
        </>
      }
    >
      <p className="text-body text-primary">{t("delete.inGit", { name })}</p>
    </Dialog>
  )
}
