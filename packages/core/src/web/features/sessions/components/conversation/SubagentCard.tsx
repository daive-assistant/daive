import {
  Allow,
  Deny,
  type PermissionRequest,
  SUBAGENT_LIMITS,
  type SubagentDraft,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, Textarea } from "@daive/sdk/ui"
import { eventKindsValueAtom, failureTextOf, HostContext, StateMark } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  Ban,
  Bot,
  Circle,
  Hourglass,
  PanelRightOpen,
  Play,
  RotateCcw,
  Square,
  TriangleAlert,
  Undo2,
} from "lucide-react"
import { useContext, useId, useState } from "react"
import {
  conversationAtom,
  sessionAtom,
  sessionRefusedAtom,
  stopSessionTaskAtom,
} from "../../data/sessions.ts"
import { taskKey, taskOfCallAtom } from "../../data/work.ts"
import { SessionsWebMessages } from "../../messages.ts"
import type { RequestItem } from "../../model/conversationModel.ts"
import type { RequestState } from "../../model/requests.ts"
import { MODES } from "../../model/sessionsModel.ts"
import { subagentInsertOf } from "../../model/subagentMentionModel.ts"
import { subagentRowOf } from "../../model/subagentRow.ts"
import { ConversationSession } from "./folds.tsx"
import { Frame, Line, Meta, type OnAnswer, ReasonField, useAnswer } from "./RequestCard.tsx"
import { OpenTaskContext } from "./SessionActions.tsx"

/** The words of the session's mode, as its header says them. */
const useModeWords = (): string => {
  const t = useT(SessionsWebMessages)
  const session = useAtomValue(sessionAtom(useContext(ConversationSession)))
  return t(MODES.find((mode) => mode.value === session?.permissionMode)?.label ?? "modeDefault")
}

/**
 * Claude asks to run one of my agents as a subagent of this session: who, on what, in Claude's
 * words, the task it gives it (which I may change: my yes gives it the task as I left it, and
 * `Alt+Backspace` goes back to Claude's), where it works and with which rights. `Mod+Enter` runs
 * it; "Not now" tells Claude my reason. Once the agent is gone, only "Not now" is left.
 */
export const SubagentCard = ({
  request,
  draft,
  state,
  onAnswer,
  id,
}: {
  readonly request: PermissionRequest
  readonly draft: SubagentDraft
  readonly state: RequestState
  readonly onAnswer: OnAnswer
  readonly id: string
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const mode = useModeWords()
  const kinds = useAtomValue(eventKindsValueAtom)
  const taskId = useId()
  const { pending, error, answer } = useAnswer(onAnswer)
  const [task, setTask] = useState(draft.asked)
  const [reason, setReason] = useState("")
  const label = text(draft.label)
  const edited = task !== draft.asked
  const parked = state === "parked"
  const { where } = draft
  const otherBranch = where.wants !== null && where.branch !== null && where.branch !== where.wants
  const because = draft.because
  const eventKind = because === null ? undefined : kinds?.find((one) => one.name === because.name)
  const run = () =>
    answer("run", new Allow(edited ? { prompt: task.slice(0, SUBAGENT_LIMITS.task) } : {}))
  const notNow = () => answer("notNow", new Deny({ reason: reason.trim() }))
  return (
    <Frame
      id={id}
      icon={Bot}
      title={t("subagent.title")}
      label={t("subagent.title")}
      subtitle={t("subagent.key", { key: draft.key })}
      meta={<Meta request={request} state={state} />}
      error={error}
      onPrimary={pending === null && !draft.gone ? run : null}
      actions={
        <>
          <Button
            variant="secondary"
            size="sm"
            icon={Ban}
            pending={pending === "notNow"}
            onClick={notNow}
          >
            {t("subagent.notNow")}
          </Button>
          {draft.gone ? null : (
            <Button
              variant="success-solid"
              size="sm"
              icon={Play}
              shortcut="Mod+Enter"
              pending={pending === "run"}
              onClick={run}
            >
              {t("subagent.run", { label })}
            </Button>
          )}
        </>
      }
    >
      <p className="sr-only" aria-live="polite">
        {draft.gone ? t("subagent.gone") : parked ? t("subagent.parked") : t("subagent.title")}
      </p>
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-primary">
        <span className="font-semibold">{label}</span>
        <span className="text-secondary">{t("subagent.on", { target: draft.target.label })}</span>
        {because === null ? null : (
          <span className="ml-auto text-tertiary">
            {t("subagent.because", {
              event: eventKind === undefined ? because.name : text(eventKind.label),
              target: because.target,
              time: because.at,
            })}
          </span>
        )}
      </p>
      {draft.says === "" ? null : (
        <p className="flex min-w-0 items-baseline gap-2 text-secondary">
          <span className="min-w-0 flex-1 truncate italic">“{draft.says}”</span>
          <span className="shrink-0 text-tertiary">{t("subagent.words")}</span>
        </p>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor={taskId} className="text-secondary">
          {t("subagent.task")}
        </label>
        <Textarea
          id={taskId}
          value={task}
          maxLength={SUBAGENT_LIMITS.task}
          disabled={draft.gone}
          onChange={(event) => setTask(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Backspace" && event.altKey && edited) {
              event.preventDefault()
              setTask(draft.asked)
            }
          }}
          autosize={{ minRows: 2, maxRows: 12 }}
          className="px-2.5 py-1.5 text-small leading-5"
        />
        {edited ? (
          <p className="flex items-center gap-2 text-secondary">
            <span className="min-w-0 flex-1">{t("subagent.edited", { label })}</span>
            <Button variant="ghost" size="sm" icon={Undo2} onClick={() => setTask(draft.asked)}>
              {t("subagent.reset")}
            </Button>
          </p>
        ) : null}
      </div>
      {otherBranch ? (
        <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-2.5 py-2 text-warning">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("subagent.otherBranch", { branch: where.branch ?? "", wants: where.wants ?? "" })}
        </p>
      ) : null}
      <p className="text-secondary">
        {where.apart
          ? t("subagent.apart", { folder: where.folder })
          : t("subagent.here", { folder: where.folder })}
      </p>
      <p className="text-secondary">{t("subagent.rights", { mode })}</p>
      {draft.aloneUsed ? <p className="text-secondary">{t("subagent.aloneUsed")}</p> : null}
      {draft.gone ? (
        <p className="flex items-start gap-2 text-secondary">
          <Circle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
          {t("subagent.gone")}
        </p>
      ) : parked ? (
        <p className="flex items-start gap-2 rounded-lg bg-waiting-soft px-2.5 py-2 text-waiting">
          <Hourglass aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("subagent.parked")}
        </p>
      ) : null}
      <ReasonField label={t("subagent.why")} value={reason} onChange={setReason} onSend={notNow} />
    </Frame>
  )
}

/**
 * A subagent's card once answered: the line of its task, by the id of its call (where it stands,
 * then how it ended; « Stop » while it works, « Thread » once its task is known), « Cut when
 * Daive restarted » with « Run again » when its task is lost, or "Not run" with my reason.
 */
export const SubagentResolved = ({
  item,
  draft,
}: {
  readonly item: RequestItem
  readonly draft: SubagentDraft
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const host = useContext(HostContext)
  const openTask = useContext(OpenTaskContext)
  const id = useContext(ConversationSession)
  const session = useAtomValue(sessionAtom(id))
  const conversation = useAtomValue(conversationAtom(id))
  const task = useAtomValue(taskOfCallAtom(taskKey(id, item.request.id)))
  const stop = useAtomSet(stopSessionTaskAtom, { mode: "promiseExit" })
  const setRefused = useAtomSet(sessionRefusedAtom(id))
  const name = `${text(draft.label)} · ${draft.target.label}`
  const row = subagentRowOf({
    allowed: item.answer?.allowed === true,
    task,
    call: item.request.id,
    items: AsyncResult.isSuccess(conversation) ? conversation.value.items : [],
    live: session?.live ?? true,
  })
  if (row._tag === "declined") {
    const decision = item.answer?.decision
    return (
      <Line icon={Circle} tone="neutral">
        {name} ·{" "}
        {t("subagent.declined", { reason: decision?._tag === "Deny" ? decision.reason : "" })}
      </Line>
    )
  }
  const thread =
    openTask === null || task === null ? null : (
      <Button variant="ghost" size="sm" icon={PanelRightOpen} onClick={() => openTask(task.id)}>
        {t("subagent.thread")}
      </Button>
    )
  if (row._tag === "cut") {
    return (
      <p className="flex min-w-0 items-center gap-2 text-small text-secondary">
        <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-warning" />
        <span className="min-w-0 truncate text-primary">{name}</span>
        <span className="min-w-0 truncate">{t("subagent.cut")}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            icon={RotateCcw}
            // Nothing is called: it writes the mention in my composer, and what follows is my gesture.
            onClick={() =>
              host?.composer.insert("daive", id, subagentInsertOf(draft.key), { focus: true })
            }
          >
            {t("subagent.again")}
          </Button>
        </span>
      </p>
    )
  }
  return (
    <p className="flex min-w-0 items-center gap-2 text-small text-secondary">
      <Bot aria-hidden className="size-3.5 shrink-0 text-working-dot" />
      <span className="min-w-0 truncate text-primary">{name}</span>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {row._tag === "started" ? (
          <StateMark
            state="done"
            icon={Play}
            word={SessionsWebMessages.text("subagent.started")}
            size="sm"
          />
        ) : row._tag === "working" ? (
          <>
            <StateMark
              state="working"
              word={SessionsWebMessages.text("subagent.working")}
              still
              size="sm"
            />
            {task === null ? null : (
              <Button
                variant="ghost"
                size="sm"
                icon={Square}
                onClick={async () =>
                  setRefused(failureTextOf(await stop({ payload: { id, task: task.id } })))
                }
              >
                {t("subagent.stop")}
              </Button>
            )}
          </>
        ) : (
          <StateMark
            state={row.state}
            word={SessionsWebMessages.text(
              row.state === "done"
                ? "subagent.done"
                : row.state === "failed"
                  ? "subagent.failed"
                  : "subagent.stopped",
            )}
            size="sm"
          />
        )}
        {thread}
      </span>
    </p>
  )
}
