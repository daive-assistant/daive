import type { AttentionItem, Run, Text } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Textarea, toast } from "@daive/sdk/ui"
import { connectionLostAtom, failureTextOf, hrefOf, runAtom, sessionAtom } from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, Clock, Play, Send } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react"
import { ClashCard } from "../../radar/index.ts"
import { ApprovalView, movesOf, resumeRunAtom, WaitView } from "../../runs/index.ts"
import {
  answerSettling,
  composerTextAtom,
  markAnswerSent,
  RequestInPlace,
  sendToSessionAtom,
} from "../../sessions/index.ts"
import { DeskWebMessages } from "../messages.ts"
import { type SnoozeChoice, snoozeChoiceOf, snoozeChoices } from "../model/snooze.ts"

/** What a card does to its line: it was answered, or its "done" is asked. */
export interface DeskCardActions {
  /** My answer went through: the desk moves on (`afterAnswer`). */
  readonly onAnswered: (id: string) => void
  /** Dismiss, mark read or hide (`DoneAttention`). */
  readonly onDone: (id: string) => void
  /** Its menu of snoozes shows (`s`). */
  readonly snoozing: boolean
  /** Shows or hides that menu. */
  readonly onSnoozing: (on: boolean) => void
  /** I chose when it comes back (`SnoozeAttention`): the desk moves on once it went through. */
  readonly onSnooze: (id: string, until: number) => void
  /** Its page is about to open: the desk keeps its way back, the overlay closes. */
  readonly onOpenPage?: ((item: AttentionItem) => void) | undefined
}

/** What a session's line says it is about: its id, else `null`. */
const sessionOf = (item: AttentionItem): string | null =>
  item.source._tag === "Session"
    ? item.source.id
    : item.source._tag === "Request"
      ? item.source.session
      : null

/**
 * Where the focus goes when a line opens: the first choice of a question, else the card itself
 * (`Mod+Enter` and the digits work only inside it), else the body of the line. Never a field: what
 * I type must not land in it unasked.
 */
const focusInto = (body: HTMLElement | null) => {
  if (body === null) return
  const target =
    body.querySelector<HTMLElement>("fieldset button") ??
    body.querySelector<HTMLElement>("[tabindex='-1']") ??
    body
  target.focus({ preventScroll: true })
}

/** A request of a session: its card, as the session's page draws it. */
const RequestBody = ({
  item,
  session,
  request,
  onAnswered,
}: {
  readonly item: AttentionItem
  readonly session: string
  readonly request: string
  readonly onAnswered: (id: string) => void
}) => {
  const held = useAtomValue(sessionAtom(session))
  const asked = held?.pending.find((one) => one.id === request)
  if (asked === undefined) return null
  return <RequestInPlace session={session} request={asked} onAnswered={() => onAnswered(item.id)} />
}

/** A run's line: one of its waits answered here, or what can be done to it once broken. */
const RunBody = ({
  item,
  id,
  wait,
  onAnswered,
}: {
  readonly item: AttentionItem
  readonly id: string
  readonly wait: string | null
  readonly onAnswered: (id: string) => void
}) => {
  const t = useT(DeskWebMessages)
  const result = useAtomValue(runAtom(id))
  if (AsyncResult.isInitial(result)) return null
  if (!AsyncResult.isSuccess(result)) {
    return <p className="text-small text-danger">{t("runGone")}</p>
  }
  const run = result.value
  const waiting = wait === null ? undefined : run.waits.find((one) => one.id === wait)
  if (waiting !== undefined) {
    return <WaitView run={run} wait={waiting} onAnswered={() => onAnswered(item.id)} />
  }
  if (item.group === "approve") {
    return <ApprovalView run={run} onApproved={() => onAnswered(item.id)} />
  }
  if (item.group === "broken") return <ResumeRun run={run} onResumed={() => onAnswered(item.id)} />
  return item.group === "answer" ? (
    <p className="text-small text-secondary">{t("runWaits")}</p>
  ) : null
}

/** "Resume" on a run a restart cut, when it can go on. */
const ResumeRun = ({ run, onResumed }: { readonly run: Run; readonly onResumed: () => void }) => {
  const t = useT(DeskWebMessages)
  const resume = useAtomSet(resumeRunAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<Text | null>(null)
  if (!movesOf(run).resume) return null
  const go = async () => {
    setPending(true)
    markAnswerSent()
    const failure = failureTextOf(await resume({ payload: { id: run.id } }))
    setPending(false)
    setError(failure)
    if (failure === null) {
      toast({ tone: "success", title: t("resumed") })
      onResumed()
    }
  }
  return (
    <Actions error={error}>
      <Button variant="primary" size="sm" icon={Play} pending={pending} onClick={() => void go()}>
        {t("resume")}
      </Button>
    </Actions>
  )
}

/**
 * A session's own line: broken, "Resume" sends it "continue"; done, its last words (lost after a
 * restart) and my reply, written in the session's composer.
 */
const SessionBody = ({
  item,
  session,
  onAnswered,
}: {
  readonly item: AttentionItem
  readonly session: string
  readonly onAnswered: (id: string) => void
}) => {
  const t = useT(DeskWebMessages)
  const text = useText()
  const held = useAtomValue(sessionAtom(session))
  const send = useAtomSet(sendToSessionAtom, { mode: "promiseExit" })
  const [reply, setReply] = useAtom(composerTextAtom(session))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<Text | null>(null)
  const sendText = async (message: string) => {
    if (message.trim() === "") return
    setPending(true)
    markAnswerSent()
    const failure = failureTextOf(await send({ payload: { id: session, text: message } }))
    setPending(false)
    setError(failure)
    if (failure === null) {
      if (message === reply) setReply("")
      onAnswered(item.id)
    }
  }
  if (item.group === "broken") {
    return (
      <Actions error={error}>
        <Button
          variant="primary"
          size="sm"
          icon={Play}
          pending={pending}
          onClick={() => void sendText("continue")}
        >
          {t("resume")}
        </Button>
      </Actions>
    )
  }
  const words = held?.lastWords ?? null
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return
    event.preventDefault()
    if (event.repeat || answerSettling() || pending) return
    void sendText(reply)
  }
  return (
    <div className="flex flex-col gap-2">
      {words === null ? null : (
        <section aria-label={t("lastWords")} className="flex flex-col gap-1">
          {/* Claude's words as plain text: never markup. */}
          <p className="line-clamp-6 whitespace-pre-wrap text-small text-primary">{words}</p>
        </section>
      )}
      <Textarea
        aria-label={t("replyLabel", { title: text(item.title) })}
        placeholder={t("reply")}
        value={reply}
        onChange={(event) => setReply(event.target.value)}
        onKeyDown={onKeyDown}
        autosize={{ minRows: 1, maxRows: 6 }}
      />
      <Actions error={error}>
        <Button
          variant="primary"
          size="sm"
          icon={Send}
          shortcut="Mod+Enter"
          pending={pending}
          disabled={reply.trim() === ""}
          onClick={() => void sendText(reply)}
        >
          {t("send")}
        </Button>
      </Actions>
    </div>
  )
}

/** A row of buttons, and why the last one failed under them. */
const Actions = ({
  error,
  children,
}: {
  readonly error: Text | null
  readonly children: ReactNode
}) => (
  <div className="flex flex-col gap-1">
    <div className="flex flex-wrap items-center gap-2">{children}</div>
    {error === null ? null : (
      <p role="alert" className="text-small text-danger">
        <TextView text={error} />
      </p>
    )}
  </div>
)

/** The words of a way to snooze. */
const SnoozeWords = ({ choice }: { readonly choice: SnoozeChoice }) => {
  const t = useT(DeskWebMessages)
  return choice.id === "hour"
    ? t("snooze.hour")
    : choice.id === "evening"
      ? t("snooze.evening", { at: choice.until })
      : t("snooze.tomorrow", { at: choice.until })
}

/**
 * "For an hour", "Until 6:00 PM", "Until tomorrow, 9:00 AM": `1` `2` `3` choose, `Escape` goes back
 * to the card. A request that is about to expire still does: it says so. After a choice the keys
 * rest a moment (`markAnswerSent`), so that the next line does not take a digit pressed twice.
 */
const SnoozeMenu = ({
  item,
  onPick,
  onClose,
}: {
  readonly item: AttentionItem
  readonly onPick: (until: number) => void
  readonly onClose: () => void
}) => {
  const t = useT(DeskWebMessages)
  const [choices] = useState(() => snoozeChoices(Date.now()))
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => menu.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [])
  const pick = (choice: SnoozeChoice) => {
    markAnswerSent()
    onPick(choice.until)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return
    const choice = snoozeChoiceOf(choices, event.key)
    if (choice === null) return
    event.preventDefault()
    event.stopPropagation()
    if (!answerSettling()) pick(choice)
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable group, not a form's fieldset; it reads the digits of its buttons.
    <div
      ref={menu}
      role="group"
      aria-label={t("snoozeLabel")}
      data-snooze-menu=""
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex flex-wrap items-center gap-2 outline-hidden"
    >
      {choices.map((choice) => (
        <Button
          key={choice.id}
          variant="secondary"
          size="sm"
          shortcut={choice.key}
          showShortcut
          onClick={() => pick(choice)}
        >
          <SnoozeWords choice={choice} />
        </Button>
      ))}
      {item.expiresAt === null ? null : (
        <span className="text-small text-secondary">{t("stillStops", { at: item.expiresAt })}</span>
      )}
    </div>
  )
}

/**
 * The line open on the desk, answered in place with the cards that exist: a request's
 * `RequestCard`, a run's `WaitView`, "Resume" on what is broken, my reply to what is done; then
 * its "done" and the way to its page. While the connection is lost nothing in it can be pressed.
 */
export const DeskCard = ({
  item,
  onAnswered,
  onDone,
  snoozing,
  onSnoozing,
  onSnooze,
  onOpenPage,
}: { readonly item: AttentionItem } & DeskCardActions) => {
  const t = useT(DeskWebMessages)
  const lost = useAtomValue(connectionLostAtom)
  const body = useRef<HTMLDivElement>(null)
  // Opened, the focus goes inside: once the card is drawn.
  useEffect(() => {
    const frame = requestAnimationFrame(() => focusInto(body.current))
    return () => cancelAnimationFrame(frame)
  }, [])
  const session = sessionOf(item)
  const source = item.source
  return (
    <div data-desk-card="" className="flex flex-col gap-2 px-4 pt-1 pb-3">
      <div
        ref={body}
        tabIndex={-1}
        inert={lost}
        className={lost ? "opacity-60 outline-hidden" : "outline-hidden"}
      >
        {source._tag === "Request" ? (
          <RequestBody
            item={item}
            session={source.session}
            request={source.request}
            onAnswered={onAnswered}
          />
        ) : source._tag === "Run" ? (
          <RunBody item={item} id={source.id} wait={source.wait} onAnswered={onAnswered} />
        ) : source._tag === "Session" ? (
          <SessionBody item={item} session={source.id} onAnswered={onAnswered} />
        ) : source._tag === "Collision" ? (
          // The conflict a merge would hit, decided here: I never decide without seeing the blocks.
          <ClashCard id={source.id} takeFocus onClose={() => onAnswered(item.id)} />
        ) : null}
      </div>
      <footer className="flex flex-wrap items-center gap-2">
        {item.done === null ? null : (
          <Button
            variant="secondary"
            size="sm"
            shortcut="D"
            disabledReason={lost ? t("reconnecting") : undefined}
            onClick={() => onDone(item.id)}
          >
            {t(`done.${item.done}`)}
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          icon={Clock}
          shortcut="S"
          disabledReason={lost ? t("reconnecting") : undefined}
          onClick={() => onSnoozing(!snoozing)}
        >
          {t("snooze")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          icon={ArrowUpRight}
          shortcut="Shift+Enter"
          href={hrefOf(item.href)}
          onClick={() => onOpenPage?.(item)}
        >
          {session === null && source._tag !== "Collision" ? t("openRun") : t("openSession")}
        </Button>
        {lost ? <span className="text-small text-tertiary">{t("reconnecting")}</span> : null}
      </footer>
      {snoozing && !lost ? (
        <SnoozeMenu
          item={item}
          onPick={(until) => onSnooze(item.id, until)}
          onClose={() => {
            onSnoozing(false)
            requestAnimationFrame(() => focusInto(body.current))
          }}
        />
      ) : null}
    </div>
  )
}
