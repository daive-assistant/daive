import {
  Allow,
  Answer,
  Deny,
  type PermissionDecision,
  type PermissionRequest,
  requestKindOf,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Button, CodeBlock, Disclosure, Input, Kbd, Textarea, useNow } from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit, Redacted } from "effect"
import {
  Ban,
  Check,
  CheckCheck,
  Circle,
  CircleDot,
  ClipboardList,
  Hand,
  Hourglass,
  KeyRound,
  type LucideIcon,
  MessageCircleQuestionMark,
  PencilLine,
  ShieldQuestionMark,
  ShieldX,
  Square,
  SquareCheck,
  SquareTerminal,
  TriangleAlert,
} from "lucide-react"
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
} from "react"
import { LaunchCard } from "../../../catalog/index.ts"
import {
  PlanBlocks,
  PlanChanges,
  ReviewsWebMessages,
  sendPlanReviewAtom,
  usePlanReview,
} from "../../../reviews/index.ts"
import { LaunchedRuns } from "../../../runs/index.ts"
import {
  readOutsideAtom,
  requestKey,
  requestStateAtom,
  sessionCommandRequestAtom,
  setRequestedSecretAtom,
} from "../../data/sessions.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { answerSettling } from "../../model/answerPace.ts"
import { inputSummary, type RequestItem, statedPurpose } from "../../model/conversationModel.ts"
import {
  answersOf,
  type Choice,
  grantsOf,
  NO_CHOICE,
  planPartsOf,
  planTextOf,
  type Question,
  questionsOf,
  type RequestState,
  requestTimeOf,
  resolutionOf,
  stateOfItem,
  toggle,
  typeOther,
} from "../../model/requests.ts"
import { endLookOf } from "../../model/shellModel.ts"
import { OperationPreviewView } from "../OperationPreviewView.tsx"
import { LiveCommandCard, useEndWords, useLiveCommand, useSessionCommands } from "./Commands.tsx"
import { ConversationSession } from "./folds.tsx"
import { useSessionActions } from "./SessionActions.tsx"
import { SubagentCard, SubagentResolved } from "./SubagentCard.tsx"

/** Answers a request; gives back why it failed, if it did. */
export type OnAnswer = (decision: PermissionDecision) => Promise<Text | null>

/** Sends `decision`, showing it pending and its failure under the buttons. */
export const useAnswer = (onAnswer: OnAnswer) => {
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<Text | null>(null)
  const answer = async (key: string, decision: PermissionDecision) => {
    setPending(key)
    const failure = await onAnswer(decision)
    setPending(null)
    setError(failure)
  }
  return { pending, error, answer }
}

/**
 * The frame every request card shares: a white card with a waiting line,
 * its header (the icon, the heading in bold, the tool in grey, when it parks on the right), the
 * body, the actions. `Mod+Enter` anywhere inside presses the primary action, but not held down nor
 * right after an answer (`answerPace.ts`).
 */
export const Frame = ({
  icon: Icon,
  title,
  label,
  tool,
  subtitle,
  meta,
  children,
  actions,
  error,
  onPrimary,
  id,
}: {
  readonly icon: LucideIcon
  readonly title: ReactNode
  /** The card's accessible name. */
  readonly label: string
  /** "Tool Bash", in grey after the heading. */
  readonly tool?: string | undefined
  /** What it is about, in grey after the heading: a plan's own title. */
  readonly subtitle?: string | undefined
  readonly meta?: ReactNode
  readonly children?: ReactNode
  /** `null` while nothing can be done here (its command runs on my machine). */
  readonly actions: ReactNode
  readonly error: Text | null
  readonly onPrimary: (() => void) | null
  readonly id: string
}) => {
  const t = useT(SessionsWebMessages)
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && onPrimary !== null) {
      event.preventDefault()
      // A key held down, or pressed again right after an answer, answers nothing.
      if (event.repeat || answerSettling()) return
      onPrimary()
    }
  }
  return (
    <section
      id={id}
      aria-label={label}
      // The desk puts the focus here when it opens the card: `Mod+Enter` works from inside it.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-2.5 rounded-xl border border-waiting-line bg-raised p-3 text-small shadow-xs outline-hidden"
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <Icon aria-hidden className="size-4 shrink-0 text-waiting-dot" />
        <h3 className="font-semibold text-primary">{title}</h3>
        {tool === undefined ? null : (
          <span className="text-secondary">{t("requestTool", { tool })}</span>
        )}
        {subtitle === undefined ? null : (
          <span className="min-w-0 truncate text-secondary">· {subtitle}</span>
        )}
        {meta === undefined || meta === null ? null : (
          <span className="ml-auto text-tertiary tabular-nums">{meta}</span>
        )}
      </header>
      {children}
      {actions === null ? null : <div className="flex flex-wrap items-start gap-2">{actions}</div>}
      {error === null ? null : (
        <p role="alert" className="text-danger">
          <TextView text={error} />
        </p>
      )}
    </section>
  )
}

/**
 * On a button that answers: `Enter` or `Space` held down, or pressed right after an answer
 * (`answerPace.ts`), presses nothing. The mouse is not held back.
 */
export const holdBackKeys = (event: KeyboardEvent<HTMLElement>) => {
  if ((event.key === "Enter" || event.key === " ") && (event.repeat || answerSettling()))
    event.preventDefault()
}

/** The attribute of a card's real `Allow`: where a tile puts the focus on a simple request. */
export const ALLOW_ATTRIBUTE = "data-request-allow"

/** When a request parks if I do not answer, or since when it is parked (`requestTimeOf`). */
export const Meta = ({
  request,
  state,
}: {
  readonly request: PermissionRequest
  readonly state: RequestState
}) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const now = useNow(state === "waiting")
  const time = requestTimeOf(request, state, now)
  if (time === null) return null
  return time.kind === "parkedSince"
    ? t("parkedSince", { time: f.time(time.at) })
    : t("parksAt", { time: f.time(time.at) })
}

/** The amber note of a parked request: what happened, and what my answer does now. */
const ParkedNote = () => {
  const t = useT(SessionsWebMessages)
  return (
    <p className="flex items-start gap-2 rounded-lg bg-waiting-soft px-2.5 py-2 text-waiting">
      <Hourglass aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      {t("parkedNote")}
    </p>
  )
}

/**
 * What I write back with a no, on as many lines as it takes (it grows): Enter sends it,
 * Shift+Enter goes to the line, and Mod+Enter sends it too, never the card's yes.
 */
export const ReasonField = ({
  label,
  value,
  onChange,
  onSend,
}: {
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly onSend: () => void
}) => (
  <Textarea
    aria-label={label}
    placeholder={label}
    maxLength={2000}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    onKeyDown={(event) => {
      if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      onSend()
    }}
    autosize={{ minRows: 1, maxRows: 6 }}
    className="min-w-0 flex-1 px-2.5 py-1.5 text-small leading-5"
  />
)

/** The reason field and "Deny", always in view: Claude reads the reason. */
const DenyForm = ({
  label,
  reasonLabel,
  pending,
  autoFocus = false,
  onDeny,
}: {
  readonly label: string
  readonly reasonLabel: string
  readonly pending: boolean
  readonly autoFocus?: boolean
  readonly onDeny: (reason: string) => void
}) => {
  const [reason, setReason] = useState("")
  return (
    <form
      className="flex min-w-48 flex-1 items-start gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        onDeny(reason.trim())
      }}
    >
      <ReasonField
        label={reasonLabel}
        value={reason}
        onChange={setReason}
        onSend={() => onDeny(reason.trim())}
      />
      <Button
        type="submit"
        size="sm"
        variant="danger-solid"
        icon={Ban}
        autoFocus={autoFocus}
        pending={pending}
      >
        {label}
      </Button>
    </form>
  )
}

/** Claude Code asks to use a tool. */
const PermissionCard = ({
  request,
  state,
  onAnswer,
  id,
}: {
  readonly request: PermissionRequest
  readonly state: RequestState
  readonly onAnswer: OnAnswer
  readonly id: string
}) => {
  const t = useT(SessionsWebMessages)
  const { pending, error, answer } = useAnswer(onAnswer)
  const parked = state === "parked"
  const grants = parked ? [] : grantsOf(request)
  const allow = () => answer("allow", new Allow())
  // Why it asks: Claude Code's reason, else what Claude said the call is for.
  const why = request.reason ?? statedPurpose(request.input)
  const subject = inputSummary(request.input)
  // A command Claude asks to run, I can run myself instead: its output is the call's answer.
  const commands = useSessionCommands()
  const command = commands === null ? null : shellCommandOf(request)
  // Whether my command for this request runs: its card alone reads what it prints.
  const session = useContext(ConversationSession)
  const runsMine =
    useAtomValue(sessionCommandRequestAtom(session)) === request.id && commands !== null
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState<Text | null>(null)
  const runMine = async () => {
    if (commands === null || command === null) return
    setRunning(true)
    setRunError(await commands.run(command, request.id))
    setRunning(false)
  }
  return (
    <Frame
      id={id}
      icon={ShieldQuestionMark}
      title={t("permissionHeading")}
      label={t("permissionTitle", { tool: request.tool })}
      tool={request.tool}
      meta={<Meta request={request} state={state} />}
      error={error ?? runError}
      onPrimary={pending === null && !runsMine ? allow : null}
      actions={
        runsMine ? null : (
          <>
            <Button
              variant="success-solid"
              size="sm"
              icon={Check}
              shortcut="Mod+Enter"
              pending={pending === "allow"}
              onClick={allow}
              onKeyDown={holdBackKeys}
              data-request-allow=""
            >
              {parked ? t("allowAndGo") : t("allow")}
            </Button>
            {grants.length === 0 ? null : (
              <Button
                variant="secondary"
                size="sm"
                icon={CheckCheck}
                title={t("alwaysHint")}
                pending={pending === "always"}
                onClick={() => answer("always", new Allow({ always: true }))}
              >
                {t("alwaysAllow")}
              </Button>
            )}
            {command === null || commands === null ? null : (
              <Button
                variant="secondary"
                size="sm"
                icon={SquareTerminal}
                title={t("shellRunMineHint")}
                pending={running}
                disabledReason={commands.free ? undefined : t("shellRunning")}
                onClick={() => void runMine()}
              >
                {t("shellRunMine")}
              </Button>
            )}
            <DenyForm
              label={parked ? t("denyAndGo") : t("deny")}
              reasonLabel={t("denyReason")}
              pending={pending === "deny"}
              onDeny={(reason) => answer("deny", new Deny({ reason }))}
            />
          </>
        )
      }
    >
      {parked ? <ParkedNote /> : null}
      {request.title === null ? null : <p className="text-primary">{request.title}</p>}
      {subject === "" ? null : (
        <pre className="max-h-48 overflow-auto rounded-md bg-sunken px-2.5 py-2 font-mono text-mono-sm break-words whitespace-pre-wrap text-primary">
          {subject}
        </pre>
      )}
      {why === null ? null : <p className="text-secondary">{t("why", { reason: why })}</p>}
      {!runsMine || commands === null ? null : <RequestCommand onStop={commands.stop} />}
      {runsMine || grants.length === 0 ? null : (
        <div className="flex flex-col gap-1 rounded-lg bg-sunken/60 px-2.5 py-2 text-secondary">
          <p>{t("alwaysExplain")}</p>
          <ul className="flex flex-col gap-0.5 pl-1">
            {grants.map((grant) => (
              <li key={grant} className="flex items-baseline gap-1.5">
                <span aria-hidden>•</span>
                <span>
                  {t("alwaysRule")}{" "}
                  <code className="font-mono text-mono-sm text-primary">{grant}</code>
                </span>
              </li>
            ))}
          </ul>
          <p>{t("alwaysMemory")}</p>
        </div>
      )}
      <Disclosure title={t("fullCall")}>
        <CodeBlock code={JSON.stringify(request.input, null, 2)} language="json" maxLines={20} />
      </Disclosure>
    </Frame>
  )
}

/** One question: its header as a violet chip, its choices as tiles, keys 1 to 9, "Other". */
const QuestionField = ({
  question,
  choice,
  onChange,
}: {
  readonly question: Question
  readonly choice: Choice
  readonly onChange: (choice: Choice) => void
}) => {
  const t = useT(SessionsWebMessages)
  const legend = useId()
  const onKeyDown = (event: KeyboardEvent<HTMLFieldSetElement>) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
      return
    const index = Number(event.key) - 1
    const option = question.options[index]
    if (option !== undefined && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault()
      onChange(toggle(question, choice, option.label))
    }
  }
  return (
    <fieldset className="flex flex-col gap-2" aria-labelledby={legend} onKeyDown={onKeyDown}>
      <div id={legend} className="flex flex-wrap items-center gap-2">
        {question.header === "" ? null : (
          <span className="rounded-md bg-selected px-1.5 py-0.5 text-caption font-medium text-accent">
            {question.header}
          </span>
        )}
        <span className="font-medium text-primary">{question.question}</span>
        {question.multiSelect ? <span className="text-tertiary">· {t("questionMany")}</span> : null}
      </div>
      <div className="grid grid-cols-1 gap-1.5 @[480px]:grid-cols-2">
        {question.options.map((option, index) => {
          const picked = choice.options.includes(option.label)
          // A radio for one choice, a box for several: picked is told by its glyph, not its tint.
          const Mark = question.multiSelect
            ? picked
              ? SquareCheck
              : Square
            : picked
              ? CircleDot
              : Circle
          return (
            <button
              key={option.label}
              type="button"
              aria-pressed={picked}
              onClick={() => onChange(toggle(question, choice, option.label))}
              className={`group/option flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-focus ${
                picked
                  ? "border-working-dot bg-selected ring-1 ring-working-dot ring-inset"
                  : "border-default bg-raised hover:border-strong hover:bg-hover/60"
              }`}
            >
              <Mark
                aria-hidden
                className={`mt-0.5 size-4 shrink-0 ${picked ? "text-working-dot" : "text-tertiary"}`}
              />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-primary">{option.label}</span>
                {option.description === "" ? null : (
                  <span className="block text-secondary">{option.description}</span>
                )}
              </span>
              {index < 9 ? (
                <span aria-hidden className="mt-px opacity-60 group-hover/option:opacity-100">
                  <Kbd>{index + 1}</Kbd>
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      <Input
        size="sm"
        aria-label={`${t("other")} · ${question.question}`}
        placeholder={t("otherField")}
        value={choice.other}
        onChange={(event) => onChange(typeOther(question, choice, event.target.value))}
      />
    </fieldset>
  )
}

/** Claude asks me questions (`AskUserQuestion`). */
const QuestionCard = ({
  request,
  state,
  onAnswer,
  id,
}: {
  readonly request: PermissionRequest
  readonly state: RequestState
  readonly onAnswer: OnAnswer
  readonly id: string
}) => {
  const t = useT(SessionsWebMessages)
  const questions = questionsOf(request.input)
  const [choices, setChoices] = useState<Readonly<Record<string, Choice>>>({})
  const { pending, error, answer } = useAnswer(onAnswer)
  const answers = answersOf(questions, choices)
  const send = () => {
    if (answers !== null) void answer("answer", new Answer({ answers }))
  }
  const label =
    questions.length > 1 ? t("questionsTitle", { count: questions.length }) : t("questionTitle")
  return (
    <Frame
      id={id}
      icon={MessageCircleQuestionMark}
      title={t("questionsHeading")}
      label={label}
      meta={<Meta request={request} state={state} />}
      error={error}
      onPrimary={answers === null || pending !== null ? null : send}
      actions={
        <>
          <Button
            variant="success-solid"
            size="sm"
            icon={Check}
            shortcut="Mod+Enter"
            disabledReason={answers === null ? t("answerEachFirst") : undefined}
            pending={pending === "answer"}
            onClick={send}
          >
            {t("answer")}
          </Button>
          <DenyForm
            label={t("dontAnswer")}
            reasonLabel={t("denyReason")}
            pending={pending === "decline"}
            onDeny={(reason) => answer("decline", new Deny({ reason }))}
          />
        </>
      }
    >
      {state === "parked" ? <ParkedNote /> : null}
      <div className="@container flex flex-col gap-4">
        {questions.map((question) => (
          <QuestionField
            key={question.question}
            question={question}
            choice={choices[question.question] ?? NO_CHOICE}
            onChange={(choice) => setChoices({ ...choices, [question.question]: choice })}
          />
        ))}
      </div>
    </Frame>
  )
}

/** How long "Approve and drop N notes?" waits for a second press. */
const DROP_WINDOW_MS = 6000

/**
 * Claude proposes a plan (`ExitPlanMode`). A note goes on a block of it; "Keep planning" with notes
 * sends them all in the `Deny` (`SendPlanReview`), the reason box with them. Approving with notes
 * asks first: they are dropped. On the next plan of the session, what changed since my notes.
 */
const PlanCard = ({
  request,
  state,
  onAnswer,
  onApproved,
  id,
}: {
  readonly request: PermissionRequest
  readonly state: RequestState
  readonly onAnswer: OnAnswer
  readonly onApproved: () => void
  readonly id: string
}) => {
  const t = useT(SessionsWebMessages)
  const tr = useT(ReviewsWebMessages)
  const session = useContext(ConversationSession)
  const { pending, error, answer } = useAnswer(onAnswer)
  const [feedback, setFeedback] = useState("")
  const plan = planPartsOf(planTextOf(request.input))
  const notes = usePlanReview(session, request.id)
  const count = notes.review?.notes.length ?? 0
  const sendPlan = useAtomSet(sendPlanReviewAtom, { mode: "promiseExit" })
  const [sending, setSending] = useState(false)
  const [planError, setPlanError] = useState<Text | null>(null)
  const [dropAsked, setDropAsked] = useState(false)
  useEffect(() => {
    if (!dropAsked) return
    const timer = setTimeout(() => setDropAsked(false), DROP_WINDOW_MS)
    return () => clearTimeout(timer)
  }, [dropAsked])
  const approve = async () => {
    if (count > 0 && !dropAsked) {
      setDropAsked(true)
      return
    }
    await answer("approve", new Allow())
    onApproved()
  }
  const keepPlanning = async () => {
    if (count === 0) {
      await answer("deny", new Deny({ reason: feedback.trim() }))
      return
    }
    setSending(true)
    const failure = failureTextOf(
      await sendPlan({ payload: { session, request: request.id, reply: feedback.trim() } }),
    )
    setSending(false)
    setPlanError(failure)
    notes.refresh()
  }
  return (
    <Frame
      id={id}
      icon={ClipboardList}
      title={t("planTitle")}
      label={t("planTitle")}
      subtitle={plan.title === "" ? undefined : plan.title}
      meta={<Meta request={request} state={state} />}
      error={error ?? planError}
      onPrimary={pending === null && !sending ? () => void approve() : null}
      actions={
        <>
          <Button
            variant={dropAsked ? "danger-solid" : "success-solid"}
            size="sm"
            icon={Check}
            shortcut="Mod+Enter"
            title={t("approvePlanHint")}
            pending={pending === "approve"}
            onClick={() => void approve()}
          >
            {dropAsked ? tr("approveAndDrop", { count }) : t("approvePlan")}
          </Button>
          <form
            className="flex min-w-48 flex-1 items-start gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void keepPlanning()
            }}
          >
            <ReasonField
              label={t("planFeedback")}
              value={feedback}
              onChange={setFeedback}
              onSend={() => void keepPlanning()}
            />
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              icon={PencilLine}
              pending={pending === "deny" || sending}
            >
              {count === 0 ? t("keepPlanning") : tr("keepPlanningWith", { count })}
            </Button>
          </form>
        </>
      }
    >
      {state === "parked" ? <ParkedNote /> : null}
      {notes.review?.previous == null ? null : (
        <PlanChanges previous={notes.review.previous} body={plan.body} />
      )}
      <div className="rounded-lg border border-subtle bg-surface px-3 py-2">
        {notes.review === null ? (
          <Markdown source={plan.body} variant="conversation" fold={{ maxHeight: 480 }} />
        ) : (
          <PlanBlocks
            session={session}
            request={request.id}
            body={plan.body}
            review={notes.review}
            onChanged={notes.refresh}
          />
        )}
      </div>
    </Frame>
  )
}

/**
 * A call of a tool of Daive that acts outside: what a yes does, drawn from its preview; never
 * "always allowed".
 */
const ConfirmCard = ({
  request,
  state,
  onAnswer,
  id,
}: {
  readonly request: PermissionRequest
  readonly state: RequestState
  readonly onAnswer: OnAnswer
  readonly id: string
}) => {
  const t = useT(SessionsWebMessages)
  const readOutside = useAtomValue(readOutsideAtom(useContext(ConversationSession)))
  const text = useText()
  const { pending, error, answer } = useAnswer(onAnswer)
  const preview = request.preview
  const send = () => answer("send", new Allow())
  const title = preview === null ? t("confirmTitle") : text(preview.label)
  return (
    <Frame
      id={id}
      icon={Hand}
      title={title}
      label={title}
      meta={<Meta request={request} state={state} />}
      error={error}
      onPrimary={pending === null ? send : null}
      actions={
        <>
          <Button
            variant="success-solid"
            size="sm"
            icon={Check}
            shortcut="Mod+Enter"
            pending={pending === "send"}
            onClick={send}
          >
            {request.yes === undefined ? t("send") : <TextView text={request.yes} />}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            pending={pending === "cancel"}
            onClick={() => answer("cancel", new Deny({ reason: "" }))}
          >
            {request.no === undefined ? t("cancel") : <TextView text={request.no} />}
          </Button>
        </>
      }
    >
      {state === "parked" ? <ParkedNote /> : null}
      {preview === null ? null : <OperationPreviewView preview={preview} />}
      {readOutside ? (
        <p className="flex items-start gap-2 rounded-lg bg-waiting-soft px-2.5 py-2 text-waiting">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("readOutsideWarning")}
        </p>
      ) : null}
    </Frame>
  )
}

/**
 * A secret a tool asks me to type (`request.secret`): its field's label, the plugin it belongs to,
 * a password field. "Save" writes the value to the vault (`SetPluginSecret`), then
 * answers yes; "Later" answers no. The value lives in this card only: never in the answer,
 * the tool's input nor the conversation.
 */
const SecretCard = ({
  request,
  state,
  onAnswer,
  id,
}: {
  readonly request: PermissionRequest
  readonly state: RequestState
  readonly onAnswer: OnAnswer
  readonly id: string
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const { pending, error, answer } = useAnswer(onAnswer)
  const write = useAtomSet(setRequestedSecretAtom, { mode: "promiseExit" })
  const [value, setValue] = useState("")
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<Text | null>(null)
  const field = useId()
  const hint = useId()
  const secret = request.secret
  const preview = request.preview
  const label = preview === null ? (secret?.name ?? "") : text(preview.label)
  const busy = saving || pending !== null
  const save = async () => {
    if (secret === undefined || value === "" || busy) return
    setSaving(true)
    setSaveError(null)
    const written = await write({
      payload: { plugin: secret.owner, name: secret.name, value: Redacted.make(value) },
    })
    setSaving(false)
    if (Exit.isFailure(written)) {
      setSaveError(failureTextOf(written) ?? SessionsWebMessages.text("secretSaveFailed"))
      return
    }
    setValue("")
    await answer("save", new Allow())
  }
  return (
    <Frame
      id={id}
      icon={KeyRound}
      title={label}
      label={label}
      meta={<Meta request={request} state={state} />}
      error={saveError ?? error}
      onPrimary={busy ? null : () => void save()}
      actions={
        <>
          <Button
            type="submit"
            form={field}
            variant="primary"
            size="sm"
            icon={Check}
            shortcut="Mod+Enter"
            disabled={value === "" || secret === undefined}
            pending={saving || pending === "save"}
          >
            {t("secretSave")}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={saving}
            pending={pending === "later"}
            onClick={() => answer("later", new Deny({ reason: "" }))}
          >
            {t("secretLater")}
          </Button>
        </>
      }
    >
      {state === "parked" ? <ParkedNote /> : null}
      {preview === null ? null : <OperationPreviewView preview={preview} />}
      <form
        id={field}
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        {/* The field takes the focus as the card comes: what I paste goes to the vault, not to
            the conversation's field. */}
        <Input
          type="password"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          value={value}
          disabled={busy}
          placeholder={t("secretPlaceholder")}
          aria-label={t("secretField", { label })}
          aria-describedby={hint}
          leading={<KeyRound aria-hidden />}
          onChange={(event) => setValue(event.target.value)}
        />
      </form>
      <p id={hint} className="text-secondary">
        {t("secretHint")}
      </p>
    </Frame>
  )
}

/** My command for a request, as it runs, inside its card. */
const RequestCommand = ({ onStop }: { readonly onStop: () => Promise<Text | null> }) => {
  const live = useLiveCommand()
  return live === null ? null : (
    <div className="rounded-lg border border-working-line bg-working-soft/40 px-2.5 py-2">
      <LiveCommandCard live={live} onStop={onStop} framed={false} />
    </div>
  )
}

/** The command of a Bash call, which I can run myself instead; `null` for any other request. */
const shellCommandOf = (request: PermissionRequest): string | null => {
  if (request.tool !== "Bash") return null
  const input = request.input
  const command =
    typeof input === "object" && input !== null
      ? (input as { readonly command?: unknown }).command
      : undefined
  return typeof command === "string" && command.trim() !== "" ? command : null
}

/** An answered request, folded to one line under its call. */
const Resolved = ({ item }: { readonly item: RequestItem }) => {
  const t = useT(SessionsWebMessages)
  const endWords = useEndWords()
  const resolution = resolutionOf(item)
  const kind = requestKindOf(item.request)
  switch (resolution.kind) {
    case "allowed":
      return (
        <Line icon={Check} tone="success">
          {kind === "secret" ? (
            t("resolvedSecretSaved")
          ) : resolution.always.length > 0 ? (
            <>
              {t("resolvedAlways")}{" "}
              {resolution.always.map((rule, index) => (
                <span key={rule}>
                  {index === 0 ? null : ", "}
                  <code className="font-mono text-mono-sm text-primary">{rule}</code>
                </span>
              ))}
            </>
          ) : (
            t("resolvedAllowed")
          )}
        </Line>
      )
    case "answered":
      return (
        <Line icon={Check} tone="success">
          {resolution.answers.length === 0
            ? t("resolvedAnswered")
            : t("resolvedAnsweredWith", { answers: resolution.answers.join(" · ") })}
        </Line>
      )
    case "approved":
      return (
        <Line icon={Check} tone="success">
          {t("resolvedApproved")}
        </Line>
      )
    case "denied":
      return (
        <Line icon={ShieldX} tone="danger">
          {kind === "plan"
            ? t("resolvedKeptPlanning")
            : kind === "secret"
              ? t("resolvedSecretLater")
              : resolution.reason === ""
                ? t("resolvedDenied")
                : t("resolvedDeniedWhy", { reason: resolution.reason })}
        </Line>
      )
    case "ran": {
      const look = endLookOf(resolution.end)
      return (
        <Line icon={SquareTerminal} tone={look?.tone ?? "neutral"}>
          {look === null ? t("shellRan") : `${t("shellRan")} · ${endWords(look)}`}
        </Line>
      )
    }
    case "closed":
      return (
        <Line icon={Ban} tone="neutral">
          {t("resolvedClosed")}
        </Line>
      )
  }
}

const LINE_TONES = {
  success: "text-success-dot",
  danger: "text-danger-dot",
  warning: "text-warning-dot",
  neutral: "text-tertiary",
} as const

export const Line = ({
  icon: Icon,
  tone,
  children,
}: {
  readonly icon: LucideIcon
  readonly tone: "success" | "danger" | "warning" | "neutral"
  readonly children: ReactNode
}) => (
  <p className="flex min-w-0 items-center gap-1.5 text-small text-secondary">
    <Icon aria-hidden className={`size-3.5 shrink-0 ${LINE_TONES[tone]}`} />
    <span className="min-w-0 truncate">{children}</span>
  </p>
)

/** The DOM id of a request's card, for "Go there" and `?request=`. */
export const requestAnchor = (requestId: string) => `request-${requestId}`

/**
 * Whether the card of `requestId` is out of view (Claude awaits my answer further up);
 * `version` changes as the conversation does, the card may have just come.
 */
export const useCardOutOfView = (requestId: string | null, version: number): boolean => {
  const [out, setOut] = useState(false)
  useEffect(() => {
    const element = requestId === null ? null : document.getElementById(requestAnchor(requestId))
    if (element === null) {
      setOut(false)
      return
    }
    const observer = new IntersectionObserver(([entry]) => setOut(entry?.isIntersecting === false))
    observer.observe(element)
    return () => observer.disconnect()
  }, [requestId, version])
  return out
}

/**
 * A request of the conversation: its card while it waits, one line once answered. Where it stands
 * comes from its own atom (`requestStateAtom`): the session moving otherwise draws nothing again.
 */
export const RequestCard = ({ item }: { readonly item: RequestItem }) => {
  const session = useContext(ConversationSession)
  const pending = useAtomValue(requestStateAtom(requestKey(session, item.request.id)))
  const actions = useSessionActions()
  const requestId = item.request.id
  const onAnswer = useCallback(
    (decision: PermissionDecision) => actions.answer(requestId, decision),
    [actions, requestId],
  )
  const state = stateOfItem(item, pending)
  const request = pending.request ?? item.request
  const id = requestAnchor(request.id)
  // A launch Claude drafted is answered on its own card, never as a permission; once it launched,
  // its runs take the card's place (and do so too when a restart brought the card back after).
  if (request.launch !== undefined) {
    const done = state === "answered" || state === "closed"
    return (
      <LaunchedRuns
        session={session}
        card={request.id}
        label={request.launch.label}
        launched={done && item.answer?.allowed === true}
        fallback={
          done ? (
            <Resolved item={item} />
          ) : (
            <LaunchCard session={session} request={request} parked={state === "parked"} id={id} />
          )
        }
      />
    )
  }
  // One of my agents as a subagent: its own card, then its own line.
  if (request.subagent !== undefined) {
    return state === "answered" || state === "closed" ? (
      <SubagentResolved item={item} draft={request.subagent} />
    ) : (
      <SubagentCard
        request={request}
        draft={request.subagent}
        state={state}
        onAnswer={onAnswer}
        id={id}
      />
    )
  }
  if (state === "answered" || state === "closed") return <Resolved item={item} />
  const props = { request, state, onAnswer, id }
  switch (requestKindOf(request)) {
    case "question":
      return <QuestionCard {...props} />
    case "plan":
      return <PlanCard {...props} onApproved={actions.planApproved} />
    case "confirm":
      return <ConfirmCard {...props} />
    case "secret":
      return <SecretCard {...props} />
    case "permission":
      return <PermissionCard {...props} />
  }
}
