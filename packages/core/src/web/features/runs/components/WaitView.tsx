import {
  type AskWait,
  type ConfirmWait,
  isWaitForMe,
  type KindWait,
  type LimitWait,
  type RunSummary,
  textOf,
  type Wait,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Button, SchemaFields, SkeletonText, StatusBadge, toast } from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import {
  failureTextOf,
  hrefOf,
  inputFieldsOf,
  PluginBoundary,
  runAtom,
  runMarkOf,
  SessionLink,
  StateMark,
  useActionLooks,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, Check, Quote } from "lucide-react"
import { type KeyboardEvent, useState } from "react"
import { answerSettling, markAnswerSent, OperationPreviewView } from "../../sessions/index.ts"
import { answerWaitAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { runRoute } from "../model/runsModel.ts"
import { askDefaultsOf, askValuesOf, choiceOfKey } from "./askFields.ts"

/** How deep the waits of a step's steps are shown in place, before only a link leads there. */
const DEPTH_SHOWN = 3

/** Past a day away, the time of a reset shows its date too. */
const DAY_MS = 24 * 3_600_000

/**
 * A write of the run that waits for my yes (`Wait.Confirm`): what leaves, as it will leave, and my
 * two answers, in the operation's own words when it has some, `Mod+Enter` from inside it sending
 * it. Nothing else: never "always allow".
 * That the run read outside text is its header's badge.
 */
export const ConfirmWaitView = ({
  run,
  wait,
  onAnswered,
}: {
  readonly run: Pick<RunSummary, "id">
  readonly wait: ConfirmWait
  /** Hears my answer once it went through. */
  readonly onAnswered?: ((allow: boolean) => void) | undefined
}) => {
  const t = useT(RunsWebMessages)
  const text = useText()
  const answer = useAtomSet(answerWaitAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState<"allow" | "deny" | null>(null)
  const reply = async (allow: boolean) => {
    setPending(allow ? "allow" : "deny")
    markAnswerSent()
    const exit = await answer({
      payload: { run: run.id, wait: wait.id, answer: { _tag: "Confirm", allow } },
    })
    setPending(null)
    const failed = failureTextOf(exit)
    if (failed === null) onAnswered?.(allow)
    toast(
      failed === null
        ? {
            tone: allow ? "success" : "neutral",
            title: t(allow ? "confirmSent" : "confirmCancelled"),
          }
        : { tone: "danger", title: <TextView text={failed} /> },
    )
  }
  // `Mod+Enter` sends it, as on a request's card: not held down, nor right after an answer.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return
    event.preventDefault()
    if (event.repeat || answerSettling() || pending !== null) return
    void reply(true)
  }
  return (
    <section
      data-testid="run-confirm"
      aria-label={text(wait.preview.label)}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex w-full min-w-0 flex-col gap-2 outline-hidden"
    >
      <span className="font-medium text-primary">
        <TextView text={wait.preview.label} />
      </span>
      <OperationPreviewView preview={wait.preview} />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="success-solid"
          size="sm"
          icon={Check}
          shortcut="Mod+Enter"
          pending={pending === "allow"}
          disabled={pending !== null}
          onClick={() => void reply(true)}
        >
          {wait.allow === null ? t("confirmSend") : <TextView text={wait.allow} />}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          pending={pending === "deny"}
          disabled={pending !== null}
          onClick={() => void reply(false)}
        >
          {wait.deny === null ? t("confirmCancel") : <TextView text={wait.deny} />}
        </Button>
      </div>
    </section>
  )
}

/** Whether the key event comes from a field, where a digit is typed, not a choice. */
const fromField = (target: EventTarget): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

/**
 * A question of the run (`Wait.Ask`): its title, what it shows (Markdown, said as written by
 * others when it was), its fields and its choices, `1` … `9` picking one from inside the card.
 * Answered through `AnswerWait`; a question I answered waits for its run to take it.
 */
export const AskWaitView = ({
  run,
  wait,
  compact = false,
  onAnswered,
}: {
  readonly run: Pick<RunSummary, "id">
  readonly wait: AskWait
  readonly compact?: boolean
  /** Hears my answer once it went through. */
  readonly onAnswered?: (() => void) | undefined
}) => {
  const t = useT(RunsWebMessages)
  const text = useText()
  const answer = useAtomSet(answerWaitAtom, { mode: "promiseExit" })
  const [values, setValues] = useState<Readonly<Record<string, unknown>>>(() =>
    askDefaultsOf(wait.form),
  )
  const [pending, setPending] = useState<string | null>(null)
  const fields = inputFieldsOf(wait.form.fields)
  const reply = async (choice: string) => {
    if (pending !== null || answerSettling()) return
    setPending(choice)
    markAnswerSent()
    const exit = await answer({
      payload: {
        run: run.id,
        wait: wait.id,
        answer: { _tag: "Ask", choice, values: askValuesOf(wait.form, values) },
      },
    })
    setPending(null)
    const failed = failureTextOf(exit)
    if (failed === null) onAnswered?.()
    toast(
      failed === null
        ? { tone: "success", title: t("confirmSent") }
        : { tone: "danger", title: <TextView text={failed} /> },
    )
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey || fromField(event.target)) return
    const choice = choiceOfKey(wait.form, event.key)
    if (choice === null) return
    event.preventDefault()
    if (event.repeat) return
    void reply(choice)
  }
  const show = wait.form.show
  return (
    <section
      data-testid="run-ask"
      aria-label={text(wait.form.title)}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={`flex w-full min-w-0 flex-col outline-hidden ${compact ? "gap-2" : "gap-3"}`}
    >
      <span className="font-medium text-primary">
        <TextView text={wait.form.title} />
      </span>
      {wait.answer !== null ? (
        <span role="status" className="text-small text-secondary">
          {t("ask.answered")}
        </span>
      ) : (
        <>
          {show === null ? null : (
            <div className="flex min-w-0 flex-col gap-1.5">
              {show.trust === "own" ? null : (
                <StatusBadge
                  tone="neutral"
                  icon={Quote}
                  label={t(show.trust === "team" ? "ask.team" : "ask.outside")}
                  hint={t("ask.trustHint")}
                />
              )}
              <div className="min-w-0">
                <Markdown
                  source={textOf(show.value)}
                  variant={compact ? "compact" : "conversation"}
                />
              </div>
            </div>
          )}
          {fields.length === 0 ? null : (
            <SchemaFields
              fields={fields}
              values={values}
              onChange={(name, value) => setValues((before) => ({ ...before, [name]: value }))}
            />
          )}
          <div className="flex flex-wrap gap-2">
            {wait.form.choices.map((choice, index) => (
              <Button
                key={choice.name}
                variant={index === 0 ? "primary" : "secondary"}
                size="sm"
                shortcut={index < 9 ? String(index + 1) : undefined}
                showShortcut={index < 9}
                pending={pending === choice.name}
                disabled={pending !== null}
                onClick={() => void reply(choice.name)}
              >
                <TextView text={choice.label} />
              </Button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

/**
 * A wait the run's action kind owns (`Wait.Kind`): its kind's `WaitCard` when its look has one,
 * else the wait's reason, and when the kind expects it to end by itself.
 */
export const KindWaitView = ({
  run,
  wait,
}: {
  readonly run: RunSummary
  readonly wait: KindWait
}) => {
  const t = useT(RunsWebMessages)
  const f = useFormatters()
  const look = useActionLooks().get(run.subject.kind)
  const Card = look?.value.WaitCard
  if (look === undefined || Card === undefined) {
    return (
      <span className="flex flex-wrap items-center gap-x-2">
        <TextView text={wait.reason} />
        {wait.until === null ? null : (
          <span className="text-small text-secondary">
            {t("waitingUntil")} · {f.dateTime(wait.until)}
          </span>
        )}
      </span>
    )
  }
  return (
    <PluginBoundary plugin={look.plugin}>
      <Card run={run} wait={wait} />
    </PluginBoundary>
  )
}

/**
 * A step that waits for me (`Wait.Child`): its reason, a link to the step, and what the step waits
 * for, answered here as on its own page.
 */
const ChildWaitView = ({
  wait,
  depth,
}: {
  readonly wait: Extract<Wait, { readonly _tag: "Child" }>
  readonly depth: number
}) => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(runAtom(wait.run))
  const child = AsyncResult.isSuccess(result) ? result.value : null
  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      <span className="flex flex-wrap items-center gap-2">
        {child === null ? null : <StateMark {...runMarkOf(child)} iconOnly />}
        <TextView text={wait.reason} />
        <a
          href={hrefOf(runRoute(wait.run))}
          className="inline-flex items-center gap-1 text-small font-medium text-link hover:underline"
        >
          {t("waitingChild")}
          <ArrowUpRight aria-hidden className="size-3.5" />
        </a>
      </span>
      {depth >= DEPTH_SHOWN ? null : AsyncResult.isInitial(result) ? (
        <span role="status" aria-label={t("childLoading")}>
          <SkeletonText lines={1} />
        </span>
      ) : child === null ? (
        <span className="text-small text-danger">{t("childLoadFailed")}</span>
      ) : (
        <div className="border-l border-default pl-3">
          <WaitList run={child} depth={depth + 1} />
        </div>
      )}
    </div>
  )
}

/** One wait of a run, answered in place when it can be. */
export const WaitView = ({
  run,
  wait,
  depth = 0,
  onAnswered,
}: {
  readonly run: RunSummary
  readonly wait: Wait
  readonly depth?: number
  /** Hears my answer to a write that waits for my yes, once it went through. */
  readonly onAnswered?: ((allow: boolean) => void) | undefined
}) => {
  const t = useT(RunsWebMessages)
  switch (wait._tag) {
    case "Confirm":
      return <ConfirmWaitView run={run} wait={wait} onAnswered={onAnswered} />
    case "Ask":
      return <AskWaitView run={run} wait={wait} onAnswered={() => onAnswered?.(true)} />
    case "Kind":
      return <KindWaitView run={run} wait={wait} />
    case "Child":
      return <ChildWaitView wait={wait} depth={depth} />
    case "Reply":
      return (
        <span className="flex flex-wrap items-center gap-2">
          <TextView text={wait.reason} />
          <SessionLink session={wait.session} />
        </span>
      )
    case "Session":
      return (
        <span className="flex flex-wrap items-center gap-2">
          {t("waitingSession")}
          <SessionLink session={wait.session} />
        </span>
      )
    case "Limit":
      return <LimitWaitView wait={wait} />
  }
}

/** A linked session's turn waits for Claude's usage limit: it goes on by itself, at its time. */
const LimitWaitView = ({ wait }: { readonly wait: LimitWait }) => {
  const t = useT(RunsWebMessages)
  const f = useFormatters()
  const time = wait.until - Date.now() > DAY_MS ? f.dateTime(wait.until) : f.time(wait.until)
  return (
    <span className="flex flex-wrap items-center gap-2 text-secondary">
      {t("waitingLimit", { time })}
      <SessionLink session={wait.session} />
    </span>
  )
}

/**
 * The waits of a run, each answered in place: on its page the run's own; under a step that waits
 * for me, the step's that ask me something.
 */
export const WaitList = ({
  run,
  depth = 0,
}: {
  readonly run: RunSummary
  readonly depth?: number
}) => {
  const waits = depth === 0 ? run.waits : run.waits.filter(isWaitForMe)
  if (waits.length === 0) return null
  return (
    <ul className="flex flex-col gap-2">
      {waits.map((wait) => (
        <li key={wait.id} className="flex min-w-0 flex-wrap items-center gap-2">
          <WaitView run={run} wait={wait} depth={depth} />
        </li>
      ))}
    </ul>
  )
}
