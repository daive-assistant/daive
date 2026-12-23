import { whenText, workspacesFor } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, Dialog, Field, Select } from "@daive/sdk/ui"
import { causeTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { ShieldQuestionMark } from "lucide-react"
import { useEffect, useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import { runsAnywhere } from "../../shared/actions.ts"
import { NEW_SESSION } from "../../shared/document.ts"
import { workspaceOfEntry } from "../../shared/entry.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { setScheduleHereAtom } from "../data/atoms.ts"
import { labelOf } from "../model/label.ts"
import { startLineOf } from "../model/startLine.ts"
import type { ScheduleWorld } from "./world.ts"

/** The message of a new session: the prompt Claude will get, which I did not write. */
const messageOf = (inputs: Readonly<Record<string, unknown>>): string =>
  typeof inputs.message === "string" ? inputs.message : ""

/**
 * « Turn on … on this machine? »: what a schedule I did not turn on here would run, and when, before
 * it runs here. A new session's whole message in plain text; what holds its runs started alone;
 * that every machine where it is on runs it; how it starts. A folder to pick when none here is its
 * repository. My yes turns it on from now.
 */
export const TurnOnDialog = ({
  entry,
  world,
  onClose,
}: {
  /** The schedule to turn on; `null`: the dialog is closed. */
  readonly entry: ScheduleEntry | null
  readonly world: ScheduleWorld
  readonly onClose: () => void
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const setHere = useAtomSet(setScheduleHereAtom, { mode: "promiseExit" })
  const [picked, setPicked] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [refused, setRefused] = useState<ReturnType<typeof causeTextOf> | null>(null)

  useEffect(() => {
    setPicked(null)
    setRefused(null)
  }, [entry?.name])

  const document = entry?.document ?? null
  const found =
    entry === null || world.workspaces === null ? null : workspaceOfEntry(entry, world.workspaces)
  const workspace = found ?? world.workspaces?.find((one) => one.id === picked) ?? null
  const launchable = document === null ? undefined : world.launchableOf(document.action)
  const anywhere = runsAnywhere(launchable)
  const needsFolder = entry !== null && world.workspaces !== null && found === null && !anywhere
  const start =
    document === null
      ? null
      : startLineOf(document.action, world.kindOf(document.action), document.when, world.zone)

  const turnOn = async () => {
    if (entry === null || pending) return
    if (needsFolder && picked === null) return
    setPending(true)
    setRefused(null)
    const exit = await setHere({
      payload: {
        name: entry.name,
        on: true,
        from: "now",
        ...(needsFolder && picked !== null ? { workspace: picked } : {}),
      },
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setRefused(causeTextOf(exit.cause))
      return
    }
    onClose()
  }

  const where = workspace?.name ?? t("turnOn.noWorkspace")
  const when = document === null ? "" : text(whenText(document.when))
  const action = launchable == null ? (document?.action ?? "") : text(launchable.label)
  return (
    <Dialog
      open={entry !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={entry === null ? "" : t("turnOn.title", { label: labelOf(entry) })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("turnOn.cancel")}
          </Button>
          <Button
            variant="primary"
            pending={pending}
            disabled={needsFolder && picked === null}
            onClick={() => void turnOn()}
          >
            {t("turnOn.confirm")}
          </Button>
        </>
      }
    >
      {document === null ? null : (
        <div className="flex flex-col gap-3 text-body text-primary">
          {document.action === NEW_SESSION ? (
            <>
              <p>{t("turnOn.session", { when, workspace: where })}</p>
              <pre className="whitespace-pre-wrap break-words rounded-lg bg-sunken p-3 font-sans text-body text-primary">
                {messageOf(document.inputs)}
              </pre>
            </>
          ) : (
            <p>
              {anywhere
                ? t("turnOn.runsAnywhere", { when, action })
                : t("turnOn.runs", { when, action, workspace: where })}
            </p>
          )}
          {launchable?.waitsAlone === undefined ? null : (
            <Banner tone="waiting" icon={ShieldQuestionMark}>
              <TextView text={launchable.waitsAlone} />
            </Banner>
          )}
          {!needsFolder ? null : (
            <Field
              label={t("form.workspace")}
              help={t("say.needsFolder", {
                repo: document.workspace?.repo ?? document.workspace?.name ?? "",
              })}
            >
              {(ids) => (
                <Select<string>
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={picked}
                  options={workspacesFor(launchable ?? {}, world.workspaces ?? []).map((one) => ({
                    value: one.id,
                    label: one.name,
                  }))}
                  onChange={setPicked}
                />
              )}
            </Field>
          )}
          <p className="text-secondary">{t("turnOn.everyMachine")}</p>
          {start === null ? null : (
            <p className="text-secondary">
              <TextView text={start.text} />
            </p>
          )}
          {refused === null ? null : (
            <p role="alert" className="text-small text-danger">
              <TextView text={refused} />
            </p>
          )}
        </div>
      )}
    </Dialog>
  )
}
