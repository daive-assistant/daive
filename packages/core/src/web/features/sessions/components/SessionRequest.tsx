import {
  Allow,
  Deny,
  type PermissionDecision,
  type PermissionRequest,
  SessionsMessages,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { askOf, askSubjectOf, type SessionRequestProps } from "@daive/sdk/web"
import { Ban, BookOpen, Check, ShieldQuestionMark, Undo2 } from "lucide-react"
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react"
import { SessionsWebMessages } from "../messages.ts"
import { answerSettling } from "../model/answerPace.ts"
import { awaitedOf } from "../model/sessionsModel.ts"
import { ConversationSession } from "./conversation/folds.tsx"
import { ALLOW_ATTRIBUTE, holdBackKeys, RequestCard } from "./conversation/RequestCard.tsx"
import { SessionActionsContext, useStableActions } from "./conversation/SessionActions.tsx"
import { useRequestAnswer } from "./conversation/useRequestAnswer.ts"
import { AwaitedWords } from "./SessionStatus.tsx"

/** How long `Allowed` or `Answered elsewhere` stays in the card's place. */
export const OUTCOME_MS = 4_000

/** Why an answer was refused: the request no longer waits for one (another surface answered it). */
const NOT_ASKED = SessionsMessages.text("notAsked")
const notAsked = (failure: Text): boolean =>
  "key" in failure && "key" in NOT_ASKED && failure.key === NOT_ASKED.key

/**
 * What became of the request shown: my yes went through (`allowed`), another surface answered it
 * (`elsewhere`), both said for `OUTCOME_MS`; my other answer went through (`done`), or that time
 * passed (`over`): nothing shows.
 */
type Outcome = "allowed" | "elsewhere" | "done" | "over" | null

/** Where the card of the request shown is: asked, saying its outcome, or showing nothing more. */
type Phase = "asking" | "holding" | "settled"

/**
 * What a session asks me (`Host.SessionRequest`). It shows the request it was given by its id and
 * keeps showing it: an answer always goes to that one. Once answered elsewhere it says so for 4 s,
 * and a request the surface names meanwhile waits behind: none is slipped under my finger.
 */
export const SessionRequest = ({ session, request, size, onRead }: SessionRequestProps) => {
  const [current, setCurrent] = useState(request)
  const [phase, setPhase] = useState<Phase>("asking")
  const stillAsked = session.pending.some((one) => one.id === current)
  // Another request named: shown at once while the one shown still waits untouched, else once
  // the one shown said what became of it.
  if (request !== current && (phase === "settled" || (phase === "asking" && stillAsked))) {
    setCurrent(request)
    setPhase("asking")
  }
  return (
    <ShownRequest
      key={current}
      session={session}
      request={current}
      size={size}
      onRead={onRead}
      onPhase={setPhase}
    />
  )
}

const ShownRequest = ({
  session,
  request: id,
  size,
  onRead,
  onPhase,
}: SessionRequestProps & { readonly onPhase: (phase: Phase) => void }) => {
  const live = session.pending.find((one) => one.id === id)
  // What I was shown first stays readable once the session no longer asks it.
  const [first] = useState(live ?? null)
  const request = live ?? first
  const [outcome, setOutcome] = useState<Outcome>(null)
  const answering = useRequestAnswer(session.id)
  // An answer of mine is under way: the request leaving is its doing, not another surface's.
  const mine = useRef(false)

  useEffect(() => {
    if (live === undefined && first !== null && outcome === null && !mine.current)
      setOutcome("elsewhere")
  }, [live, first, outcome])

  const phase: Phase =
    request === null || outcome === "done" || outcome === "over"
      ? "settled"
      : outcome === null
        ? "asking"
        : "holding"
  useEffect(() => onPhase(phase), [onPhase, phase])

  useEffect(() => {
    if (outcome !== "allowed" && outcome !== "elsewhere") return
    const timer = setTimeout(() => setOutcome("over"), OUTCOME_MS)
    return () => clearTimeout(timer)
  }, [outcome])

  const answer = async (requestId: string, decision: PermissionDecision) => {
    mine.current = true
    const failure = await answering.answer(requestId, decision)
    if (failure === null) {
      setOutcome(decision._tag === "Allow" ? "allowed" : "done")
      return null
    }
    if (notAsked(failure)) {
      setOutcome("elsewhere")
      return null
    }
    mine.current = false
    return failure
  }

  if (request === null || phase === "settled") return null
  if (outcome === "allowed" || outcome === "elsewhere") return <OutcomeLine outcome={outcome} />
  return size === "full" ? (
    <FullCard
      session={session.id}
      request={request}
      answer={answer}
      planApproved={answering.planApproved}
    />
  ) : (
    <CompactCard request={request} answer={answer} onRead={onRead} />
  )
}

/** `Allowed`, or `Answered elsewhere`, in the card's place. */
const OutcomeLine = ({ outcome }: { readonly outcome: "allowed" | "elsewhere" }) => {
  const t = useT(SessionsWebMessages)
  const Icon = outcome === "allowed" ? Check : Undo2
  return (
    <p
      role="status"
      className="flex items-center gap-2 rounded-lg border border-default bg-raised px-2.5 py-1.5 text-small text-secondary"
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      {outcome === "allowed" ? t("resolvedAllowed") : t("answeredElsewhere")}
    </p>
  )
}

/** The card as the session's page draws it, answered through `answer`. */
const FullCard = ({
  session,
  request,
  answer,
  planApproved,
}: {
  readonly session: string
  readonly request: PermissionRequest
  readonly answer: (request: string, decision: PermissionDecision) => Promise<Text | null>
  readonly planApproved: () => void
}) => {
  const actions = useStableActions({ answer, planApproved, openTurn: () => undefined })
  const item = useMemo(() => ({ request, answer: null }), [request])
  return (
    <ConversationSession value={session}>
      <SessionActionsContext value={actions}>
        <RequestCard item={item} />
      </SessionActionsContext>
    </ConversationSession>
  )
}

/**
 * One line: what a yes allows and `Allow` / `Deny` when it shows all of it (`askOf`), else what it
 * waits on and `Read and answer`. Never `Always allow`. `Mod+Enter` inside it allows a simple
 * request, at the pace of every answering key.
 */
const CompactCard = ({
  request,
  answer,
  onRead,
}: {
  readonly request: PermissionRequest
  readonly answer: (request: string, decision: PermissionDecision) => Promise<Text | null>
  readonly onRead: (() => void) | undefined
}) => {
  const t = useT(SessionsWebMessages)
  const [pending, setPending] = useState<"allow" | "deny" | null>(null)
  const [error, setError] = useState<Text | null>(null)
  const subject = askOf(request) === "simple" ? askSubjectOf(request) : null
  const send = async (key: "allow" | "deny", decision: PermissionDecision) => {
    if (pending !== null) return
    setPending(key)
    const failure = await answer(request.id, decision)
    setPending(null)
    setError(failure)
  }
  const allow = () => void send("allow", new Allow())
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (subject === null || event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return
    event.preventDefault()
    // A key held down, or pressed again right after an answer, answers nothing.
    if (event.repeat || answerSettling()) return
    allow()
  }
  return (
    <section
      aria-label={
        subject === null ? t("requestAsks") : t("permissionTitle", { tool: request.tool })
      }
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-1.5 rounded-lg border border-waiting-line bg-raised px-2.5 py-1.5 text-small outline-hidden"
    >
      <div className="flex min-w-0 items-center gap-2">
        <ShieldQuestionMark aria-hidden className="size-4 shrink-0 text-waiting-dot" />
        {subject === null ? (
          <span className="min-w-0 flex-1">
            <AwaitedWords awaited={awaitedOf(request)} />
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
            <span className="shrink-0 text-waiting">{request.tool}</span>
            <code className="min-w-0 font-mono text-mono-sm break-words whitespace-pre-wrap text-primary">
              {subject}
            </code>
          </span>
        )}
        {subject === null ? (
          <Button size="sm" variant="secondary" icon={BookOpen} onClick={() => onRead?.()}>
            {t("readAndAnswer")}
          </Button>
        ) : (
          <span className="flex shrink-0 items-center gap-1.5">
            <Button
              size="sm"
              variant="success-solid"
              icon={Check}
              shortcut="Mod+Enter"
              pending={pending === "allow"}
              onClick={allow}
              onKeyDown={holdBackKeys}
              {...{ [ALLOW_ATTRIBUTE]: "" }}
            >
              {t("allow")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={Ban}
              pending={pending === "deny"}
              onClick={() => void send("deny", new Deny({ reason: "" }))}
              onKeyDown={holdBackKeys}
            >
              {t("deny")}
            </Button>
          </span>
        )}
      </div>
      {error === null ? null : (
        <p role="alert" className="text-danger">
          <TextView text={error} />
        </p>
      )}
    </section>
  )
}
