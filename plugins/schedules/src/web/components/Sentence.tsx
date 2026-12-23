import { subjectKey, whenText } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, Input } from "@daive/sdk/ui"
import { Clock, CornerDownLeft, Folder, Sparkles, Zap } from "lucide-react"
import { type RefObject, useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import { runsAnywhere } from "../../shared/actions.ts"
import { NEW_SESSION } from "../../shared/document.ts"
import {
  type KnownAction,
  nearActionsOf,
  type Sentence,
  type SentenceContext,
  sentenceOf,
} from "../../shared/sentence.ts"
import type { ScheduleWorld } from "./world.ts"

/** What a sentence is read with, from what the page knows of the core. */
export const useSentenceContext = (world: ScheduleWorld): SentenceContext => {
  const say = useText()
  return {
    launchables: (world.launchables ?? []).map((one) => ({
      key: subjectKey(one.subject),
      label: say(one.label),
    })),
    workspaces: world.workspaces ?? [],
    now: world.now,
    zone: world.zone,
  }
}

/** One thing understood, or still missing: said by its words, never by its colour alone. */
const Piece = ({
  icon: Icon,
  children,
  missing,
}: {
  readonly icon: typeof Clock
  readonly children: string
  readonly missing: boolean
}) => (
  <li
    className={`flex min-w-0 max-w-full items-center gap-1.5 text-small ${missing ? "text-tertiary" : "text-primary"}`}
  >
    <Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" />
    <span className="truncate">{children}</span>
  </li>
)

/**
 * A schedule in a sentence: « every weekday at 8, summarize what merged yesterday in api ». Under
 * it, what it understood while I type, and up to three close actions, never one taken in silence.
 * `↵` hands over what it read: it creates nothing.
 */
export const SentenceField = ({
  world,
  text,
  onText,
  onRead,
  submitLabel,
  inputRef,
}: {
  readonly world: ScheduleWorld
  readonly text: string
  readonly onText: (text: string) => void
  /** What I wrote, read; `text` as I typed it. */
  readonly onRead: (read: Sentence, text: string) => void
  readonly submitLabel: string
  readonly inputRef?: RefObject<HTMLInputElement | null>
}) => {
  const t = useT(ScheduleMessages)
  const say = useText()
  const context = useSentenceContext(world)
  const [taken, setTaken] = useState<KnownAction | null>(null)
  const typed = text.trim() !== ""
  const raw = sentenceOf(text, context)
  const read: Sentence =
    taken === null ? raw : { ...raw, action: taken.key, inputs: {}, label: taken.label }
  const near = taken === null ? nearActionsOf(text, context) : []
  // Said only for what runs in one.
  const workspace = runsAnywhere(world.launchableOf(read.action))
    ? undefined
    : context.workspaces.find((one) => one.id === read.workspace)
  const message = typeof read.inputs.message === "string" ? read.inputs.message : ""
  const named = context.launchables.find((one) => one.key === read.action)
  const submit = () => {
    if (typed) onRead(read, text)
  }
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1">
          <Input
            {...(inputRef === undefined ? {} : { ref: inputRef })}
            size="lg"
            value={text}
            aria-label={t("sentence.label")}
            placeholder={t("sentence.placeholder")}
            autoComplete="off"
            leading={<Sparkles aria-hidden className="size-4 text-accent" />}
            onChange={(event) => {
              onText(event.target.value)
              setTaken(null)
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return
              event.preventDefault()
              submit()
            }}
          />
        </div>
        <Button
          size="lg"
          variant="secondary"
          icon={CornerDownLeft}
          disabled={!typed}
          onClick={submit}
        >
          {submitLabel}
        </Button>
      </div>
      {!typed ? (
        <p className="text-small text-tertiary">{t("sentence.help")}</p>
      ) : (
        <ul className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1">
          <Piece icon={Clock} missing={read.when === null}>
            {read.when === null
              ? t("sentence.noWhen")
              : `${say(whenText(read.when.when))}${
                  read.when.assumedTime ? ` (${t("sentence.assumed", { time: "09:00" })})` : ""
                }`}
          </Piece>
          <Piece icon={Zap} missing={read.action === NEW_SESSION && message === ""}>
            {read.action !== NEW_SESSION
              ? (named?.label ?? read.action)
              : message === ""
                ? t("sentence.nothingToDo")
                : t("sentence.newSession", { message })}
          </Piece>
          {workspace === undefined ? null : (
            <Piece icon={Folder} missing={false}>
              {workspace.name}
            </Piece>
          )}
        </ul>
      )}
      {typed && near.length > 0 ? (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-small text-secondary">
          <span>{t("sentence.near")}</span>
          {near.map((one) => (
            <Button key={one.key} size="sm" variant="secondary" onClick={() => setTaken(one)}>
              {one.label}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
