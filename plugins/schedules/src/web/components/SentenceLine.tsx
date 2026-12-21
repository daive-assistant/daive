import {
  type ActionValue,
  DEFAULT_LATE,
  parseSubjectKey,
  type Refused,
  subjectKey,
  type Text,
  upcoming,
  type Value,
  type When,
  whenText,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, Dialog, Disclosure, Input, Kbd, Select } from "@daive/sdk/ui"
import {
  ActionField,
  causeTextOf,
  hrefOf,
  isConnectionLost,
  pluginRoute,
  useLaunch,
  usePluginActive,
  WhenField,
} from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit, Predicate } from "effect"
import { Clock, Folder, Sparkles, TriangleAlert } from "lucide-react"
import { type RefObject, useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import {
  DOCUMENT_VERSION,
  hintOf,
  NEW_SESSION,
  type ScheduleDocument,
} from "../../shared/document.ts"
import { type KnownAction, nearActionsOf, sentenceOf } from "../../shared/sentence.ts"
import { createScheduleAtom } from "../data/atoms.ts"
import { startLineOf } from "../model/startLine.ts"
import { volumeOf } from "../model/volume.ts"
import { LastWeek, MissedLine } from "./LastWeek.tsx"
import type { ScheduleWorld } from "./world.ts"

/** How many next times the sentence says. */
const NEXT_TIMES = 3

/** The plugin whose editor « Make it an agent » opens, when the project has it. */
const AGENTS = "agents"

/** What I corrected by hand: a piece I set wins over what the sentence says, which stays as typed. */
interface Corrections {
  readonly when?: When
  readonly action?: ActionValue
  /** A workspace id; `null`: none. */
  readonly workspace?: string | null
}

/** The refusal in `cause`, when it is one. */
const refusalOf = (cause: Cause.Cause<unknown>): Refused | null => {
  const error = Cause.squash(cause)
  return Predicate.isTagged(error, "Refused") ? (error as Refused) : null
}

/** The message a new session's inputs carry. */
const messageOf = (inputs: Readonly<Record<string, Value>>): string =>
  typeof inputs.message === "string" ? inputs.message : ""

/** One understood piece: a button that opens what corrects it. */
const Piece = ({
  icon: Icon,
  children,
  missing,
  onOpen,
}: {
  readonly icon: typeof Clock
  readonly children: string
  readonly missing: boolean
  readonly onOpen: () => void
}) => (
  <button
    type="button"
    onClick={onOpen}
    className={`inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-small hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus ${
      missing ? "text-warning" : "text-primary"
    }`}
  >
    <Icon aria-hidden className="size-3.5 shrink-0 text-secondary" />
    <span className="truncate">{children}</span>
  </button>
)

/**
 * The line to write a schedule in a sentence (screen 2): « every weekday at 8, summarize what
 * merged yesterday in api ». Under it, what it understood in three pieces (when, what, where), each
 * a button that opens `WhenField`, `ActionField` or the workspaces: correcting one does not rewrite
 * my sentence. While I type, up to three close actions (`↓` then `↵` takes one: never one taken in
 * silence). Then the next times, how often and how late, and how it starts. `↵` creates it; a
 * one-time moment opens the launch dialog instead, its start « Not before » that time. `Esc`
 * clears it and gives the focus back.
 */
export const SentenceLine = ({
  world,
  text,
  onText,
  inputRef,
  onCreated,
}: {
  readonly world: ScheduleWorld
  readonly text: string
  readonly onText: (text: string) => void
  readonly inputRef: RefObject<HTMLInputElement | null>
  readonly onCreated: (name: string) => void
}) => {
  const t = useT(ScheduleMessages)
  const say = useText()
  const f = useFormatters()
  const launch = useLaunch()
  const agentsActive = usePluginActive(AGENTS)
  const create = useAtomSet(createScheduleAtom, { mode: "promiseExit" })
  const [corrections, setCorrections] = useState<Corrections>({})
  const [near, setNear] = useState(-1)
  const [editing, setEditing] = useState<"when" | "action" | "workspace" | null>(null)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Text | null>(null)

  const launchables: ReadonlyArray<KnownAction> = (world.launchables ?? []).map((one) => ({
    key: subjectKey(one.subject),
    label: say(one.label),
  }))
  const workspaces = world.workspaces ?? []
  const context = { launchables, workspaces, now: world.now, zone: world.zone }
  const read = sentenceOf(text, context)
  const nearby = corrections.action === undefined ? nearActionsOf(text, context) : []

  const when = corrections.when ?? read.when?.when ?? null
  const assumedTime = corrections.when === undefined && read.when?.assumedTime === true
  const action =
    corrections.action?.subject != null ? subjectKey(corrections.action.subject) : read.action
  const inputs = corrections.action?.subject != null ? corrections.action.inputs : read.inputs
  const workspaceId = corrections.workspace !== undefined ? corrections.workspace : read.workspace
  const workspace = workspaces.find((one) => one.id === workspaceId) ?? null
  const launchable = world.launchableOf(action) ?? null
  const kind = world.kindOf(action)
  const label =
    corrections.action?.subject != null && launchable !== null ? say(launchable.label) : read.label
  const start = startLineOf(action, kind, when, world.zone)
  const once = when?._tag === "Once" ? when : null

  const clear = () => {
    onText("")
    setCorrections({})
    setNear(-1)
    setFailure(null)
  }

  const document: ScheduleDocument | null =
    when === null || once !== null || label.trim() === "" || workspace === null
      ? null
      : {
          version: DOCUMENT_VERSION,
          label: label.trim(),
          when,
          action,
          inputs,
          workspace: hintOf(workspace),
        }
  const subject = parseSubjectKey(action)
  const canLaunch = once !== null && subject !== null && launchable !== null && label !== ""
  const canCreate = document !== null && !start.blocks && !pending
  const ready = once !== null ? canLaunch : canCreate

  const submit = async () => {
    if (once !== null) {
      if (!canLaunch || subject === null) return
      launch({
        targets: [],
        subject,
        prefill: {
          inputs,
          workspace: workspace?.id ?? null,
          start: { _tag: "NotBefore", at: once.at },
        },
      })
      clear()
      return
    }
    if (!canCreate || document === null) return
    setPending(true)
    setFailure(null)
    const exit = await create({ payload: { document } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      clear()
      onCreated(exit.value.name)
      return
    }
    const refusal = refusalOf(exit.cause)
    setFailure(
      refusal !== null
        ? refusal.message
        : isConnectionLost(Cause.squash(exit.cause))
          ? ScheduleMessages.text("form.offline")
          : causeTextOf(exit.cause),
    )
  }

  const take = (one: KnownAction) => {
    const picked = parseSubjectKey(one.key)
    if (picked === null) return
    setCorrections((now) => ({ ...now, action: { subject: picked, inputs: {} } }))
    setNear(-1)
  }

  const next =
    when === null || once !== null ? [] : upcoming(when, world.now, NEXT_TIMES, world.zone)
  const late = DEFAULT_LATE
  const typed = text.trim() !== ""
  const kindLabel = (name: string) => {
    const info = world.kinds?.find((one) => one.kind === name)
    return info === undefined ? name : say(info.label)
  }
  const whenWords =
    when === null
      ? t("sentence.noWhen")
      : `${say(whenText(when))}${assumedTime ? ` (${t("sentence.assumed", { time: "09:00" })})` : ""}`
  const actionWords =
    action === NEW_SESSION
      ? messageOf(inputs) === ""
        ? t("sentence.nothingToDo")
        : t("sentence.newSession", { message: messageOf(inputs) })
      : launchable !== null
        ? say(launchable.label)
        : action

  return (
    <section aria-label={t("sentence.label")} className="flex min-w-0 flex-col gap-2">
      <Input
        ref={inputRef}
        size="lg"
        value={text}
        aria-label={t("sentence.label")}
        placeholder={t("sentence.placeholder")}
        autoComplete="off"
        leading={<Clock aria-hidden className="size-4 text-secondary" />}
        trailing={typed ? null : <Kbd>n</Kbd>}
        onChange={(event) => {
          onText(event.target.value)
          setNear(-1)
          setFailure(null)
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && nearby.length > 0) {
            event.preventDefault()
            setNear((at) => Math.min(nearby.length - 1, at + 1))
          } else if (event.key === "ArrowUp" && near >= 0) {
            event.preventDefault()
            setNear((at) => at - 1)
          } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault()
            const picked = nearby[near]
            if (picked !== undefined) take(picked)
            else void submit()
          } else if (event.key === "Escape") {
            event.preventDefault()
            clear()
            event.currentTarget.blur()
          }
        }}
      />
      {!typed ? null : (
        <div className="flex min-w-0 flex-col gap-2 pl-2">
          {nearby.length === 0 ? null : (
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-small">
              <span className="text-secondary">{t("sentence.near")}</span>
              <ul aria-label={t("sentence.near")} className="flex flex-wrap gap-1">
                {nearby.map((one, index) => (
                  <li key={one.key}>
                    <Button
                      size="sm"
                      variant={index === near ? "secondary" : "ghost"}
                      aria-current={index === near ? "true" : undefined}
                      onClick={() => take(one)}
                    >
                      {one.label}
                    </Button>
                  </li>
                ))}
              </ul>
              <span className="text-tertiary">{t("sentence.nearHelp")}</span>
            </div>
          )}
          <fieldset className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <legend className="sr-only">{t("sentence.understood")}</legend>
            <Piece icon={Clock} missing={when === null} onOpen={() => setEditing("when")}>
              {t("sentence.whenPiece", { when: whenWords })}
            </Piece>
            <Piece
              icon={Sparkles}
              missing={action === NEW_SESSION && messageOf(inputs) === ""}
              onOpen={() => setEditing("action")}
            >
              {t("sentence.actionPiece", { action: actionWords })}
            </Piece>
            <Piece
              icon={Folder}
              missing={workspace === null}
              onOpen={() => setEditing("workspace")}
            >
              {workspace === null
                ? t("sentence.noWorkspace")
                : t("sentence.workspacePiece", { workspace: workspace.name })}
            </Piece>
          </fieldset>
          {next.length === 0 ? null : (
            <p className="text-small text-secondary">
              {t("sentence.next", {
                times: next.map((at) => `${f.date(at)}, ${f.time(at)}`).join(" · "),
              })}
            </p>
          )}
          {when === null || once !== null ? null : (
            <p className="text-small text-secondary">
              {say(volumeOf([], when, world.zone).often)}.{" "}
              {late.run === "skip"
                ? t("sentence.lateSkip")
                : late.within === null
                  ? t("sentence.lateAny")
                  : t("sentence.late", { minutes: late.within })}
            </p>
          )}
          {when === null || once !== null ? null : (
            <>
              <MissedLine when={when} late={late} now={world.now} zone={world.zone} />
              <LastWeek when={when} late={late} now={world.now} zone={world.zone} />
            </>
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-3 border-t border-subtle pt-2">
            <p
              className={`min-w-0 flex-1 text-small ${start.blocks ? "text-warning" : "text-secondary"}`}
            >
              <TextView text={start.text} />
              {start.makeAgent === true && agentsActive ? (
                <>
                  {" "}
                  <a
                    className="text-accent hover:underline"
                    href={hrefOf(pluginRoute(AGENTS, "/new"))}
                  >
                    {t("sentence.makeAgent")}
                  </a>
                </>
              ) : null}
            </p>
            <Button variant="ghost" size="sm" shortcut="escape" onClick={clear}>
              {t("sentence.clear")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              shortcut="enter"
              pending={pending}
              disabled={!ready}
              onClick={() => void submit()}
            >
              {once !== null
                ? t("sentence.launchAt", { time: `${f.date(once.at)}, ${f.time(once.at)}` })
                : t("sentence.create")}
            </Button>
          </div>
          {start.notHeld === undefined ? null : (
            <Disclosure title={t("sentence.notHeld")}>
              <p className="text-small text-secondary">
                <TextView text={start.notHeld} />
              </p>
            </Disclosure>
          )}
          {failure === null ? null : (
            <Banner tone="danger" icon={TriangleAlert}>
              <span className="flex flex-col gap-1">
                <span>{t("sentence.notCreated")}</span>
                <TextView text={failure} />
              </span>
            </Banner>
          )}
        </div>
      )}
      <Dialog
        open={editing === "when"}
        onOpenChange={(open) => setEditing(open ? "when" : null)}
        title={t("sentence.pickWhen")}
        footer={
          <Button variant="primary" onClick={() => setEditing(null)}>
            {t("sentence.done")}
          </Button>
        }
      >
        <WhenField
          value={when ?? { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri"], at: ["09:00"] }}
          onChange={(next) => setCorrections((now) => ({ ...now, when: next }))}
          zone={world.zone}
        />
      </Dialog>
      <Dialog
        open={editing === "action"}
        onOpenChange={(open) => setEditing(open ? "action" : null)}
        title={t("sentence.pickAction")}
        footer={
          <Button variant="primary" onClick={() => setEditing(null)}>
            {t("sentence.done")}
          </Button>
        }
      >
        <ActionField
          value={corrections.action ?? { subject: parseSubjectKey(action), inputs }}
          onChange={(next) => setCorrections((now) => ({ ...now, action: next }))}
          launchables={world.launchables}
          failed={false}
          entities={[null]}
          hasEvents
          issues={[]}
          kindLabel={kindLabel}
        />
      </Dialog>
      <Dialog
        open={editing === "workspace"}
        onOpenChange={(open) => setEditing(open ? "workspace" : null)}
        size="sm"
        title={t("sentence.pickWorkspace")}
        footer={
          <Button variant="primary" onClick={() => setEditing(null)}>
            {t("sentence.done")}
          </Button>
        }
      >
        <Select<string>
          aria-label={t("sentence.pickWorkspace")}
          value={workspace?.id ?? null}
          placeholder={t("form.workspaceNone")}
          options={workspaces.map((one) => ({ value: one.id, label: one.name }))}
          onChange={(next) => setCorrections((now) => ({ ...now, workspace: next }))}
        />
      </Dialog>
    </section>
  )
}
