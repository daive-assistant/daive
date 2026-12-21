import {
  plainLine,
  type Session,
  type SessionTask,
  WorkMessages,
  type WorkState,
  workKindKey,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  Button,
  Elapsed,
  EmptyState,
  ErrorState,
  IconButton,
  LogView,
  SkeletonText,
  TwoStepButton,
} from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import { causeTextOf, failureTextOf, navigate, runAtom, StateMark, WorkRow } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ChevronRight, CornerDownLeft, ExternalLink, Square, X } from "lucide-react"
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { RunTile, runRoute } from "../../../runs/index.ts"
import {
  backgroundSessionTaskAtom,
  sessionFactsAtom,
  sessionRefusedAtom,
  sessionTasksAtom,
  stopSessionTaskAtom,
} from "../../data/sessions.ts"
import {
  agentLabelsAtom,
  lostSinceAtom,
  taskAtom,
  taskChildrenAtom,
  taskKey,
  taskNameOf,
  taskOutputAtom,
  taskThreadAtom,
} from "../../data/work.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { type Item, itemsOf } from "../../model/conversationModel.ts"
import { isLive } from "../../model/nowModel.ts"
import { runSideOf, taskSideOf } from "../../model/sideModel.ts"
import { hereOf, type Tick } from "../../model/threads.ts"
import { ConversationSession, useFold } from "../conversation/folds.tsx"
import { AssistantMessage, Notice, Thinking, UserMessage } from "../conversation/Messages.tsx"
import { RequestCard } from "../conversation/RequestCard.tsx"
import {
  SessionActionsContext,
  SessionFactsContext,
  useStableActions,
} from "../conversation/SessionActions.tsx"
import { ToolCard } from "../conversation/ToolCard.tsx"
import { useRequestAnswer } from "../conversation/useRequestAnswer.ts"

/** Where a task stands, as the marks of the work read it. */
const markOf = (task: SessionTask, asks: boolean): WorkState =>
  task.state === "working"
    ? asks
      ? "needsMe"
      : "working"
    : task.state === "paused"
      ? "waiting"
      : task.state

/** A part of the side: an uppercase 11 px title, then what it holds. */
const Part = ({ title, children }: { readonly title: ReactNode; readonly children: ReactNode }) => (
  <section className="flex flex-col gap-2">
    <h3 className="text-caption font-medium tracking-wider text-tertiary uppercase">{title}</h3>
    {children}
  </section>
)

/**
 * One task of the session beside its conversation (`task:<id>`): a bar of where it was started
 * (`Claude › Check the receivers › pnpm vitest run`, each parent opening its own), where it stands
 * with Stop in two presses and « Show in the conversation », then by its kind: a subagent's thread,
 * drawn by the conversation's components without a composer, its requests answered in place; a
 * command's output, read again each second while it shows; a workflow's last sentence and report.
 * It draws its whole self, bar included; Escape closes it.
 */
export const TaskSide = ({
  session,
  task: id,
  here = null,
  onOpenTask,
  onShowCall,
  onClose,
}: {
  readonly session: Session
  readonly task: string
  /** The call its agent was making when I clicked its thread of the margin; `null`: at its end. */
  readonly here?: Tick | null
  /** Opens another task of the session in this side (a parent, a task it started). */
  readonly onOpenTask: (task: string) => void
  /** Brings the call that started the task into view in the conversation. */
  readonly onShowCall: (toolUse: string) => void
  readonly onClose: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const key = taskKey(session.id, id)
  const task = useAtomValue(taskAtom(key))
  const held = useAtomValue(sessionTasksAtom(session.id))
  const labels = useAtomValue(agentLabelsAtom(session.id))
  const box = useRef<HTMLElement>(null)
  const ancestors = useMemo(() => {
    if (!AsyncResult.isSuccess(held) || task === null || task === "reading") return []
    const chain: Array<SessionTask> = []
    const seen = new Set([task.id])
    for (
      let parent = task.parent === null ? undefined : held.value.tasks.get(task.parent);
      parent !== undefined && !seen.has(parent.id);
      parent = parent.parent === null ? undefined : held.value.tasks.get(parent.parent)
    ) {
      seen.add(parent.id)
      chain.unshift(parent)
    }
    return chain
  }, [held, task])
  // Over the conversation (a narrow page), what it shows there would stay hidden under it.
  const showCall = (toolUse: string) => {
    if (box.current?.closest("[data-covering]") != null) onClose()
    onShowCall(toolUse)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return
    event.preventDefault()
    onClose()
  }
  const label =
    task === null || task === "reading" ? null : plainLine(text(taskNameOf(task, labels)), 200)
  return (
    <aside
      ref={box}
      aria-label={label === null ? t("taskClose") : t("taskSide", { label })}
      data-testid="session-side"
      data-side={taskSideOf(id)}
      onKeyDown={onKeyDown}
      className="flex h-full min-w-0 flex-col border-l border-subtle bg-canvas outline-hidden"
    >
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-subtle pr-2 pl-4">
        <nav aria-label={t("taskPath")} className="min-w-0 flex-1">
          <ol className="flex min-w-0 items-center gap-1 text-body">
            <li className="shrink-0">
              <button
                type="button"
                title={t("taskClaudeHint")}
                onClick={onClose}
                className="rounded-sm text-secondary hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
              >
                {t("taskClaude")}
              </button>
            </li>
            {ancestors.map((parent) => (
              <li key={parent.id} className="flex min-w-0 shrink items-center gap-1">
                <ChevronRight aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                <button
                  type="button"
                  onClick={() => onOpenTask(parent.id)}
                  className="min-w-0 truncate rounded-sm text-secondary hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
                >
                  {plainLine(text(taskNameOf(parent, labels)), 200)}
                </button>
              </li>
            ))}
            {label === null ? null : (
              <li aria-current="page" className="flex min-w-0 items-center gap-1">
                <ChevronRight aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                <span className="min-w-0 truncate font-semibold text-primary">{label}</span>
              </li>
            )}
          </ol>
        </nav>
        <IconButton size="sm" icon={X} label={t("taskClose")} onClick={onClose} />
      </header>
      {task === "reading" ? (
        <div className="p-4">
          <SkeletonText lines={4} />
        </div>
      ) : task === null ? (
        <div className="p-4">
          <EmptyState size="section" title={t("taskGone")} description={t("taskGoneText")} />
        </div>
      ) : (
        <TaskView
          session={session}
          task={task}
          here={here}
          onOpenTask={onOpenTask}
          onShowCall={showCall}
        />
      )}
    </aside>
  )
}

/**
 * One run Claude launched from the session beside its conversation (`run:<id>`): a bar of where
 * it was started (`Claude › Release the web`), « Open the run » and « Show in the conversation »,
 * then its tile: the state, what it asks me answered in place, the tree of what it started. It
 * draws its whole self, bar included; Escape closes it.
 */
export const RunSide = ({
  run: id,
  onShowCall,
  onClose,
}: {
  readonly run: string
  /** Brings the call that launched the run into view in the conversation. */
  readonly onShowCall: (toolUse: string) => void
  readonly onClose: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const result = useAtomValue(runAtom(id))
  const run = AsyncResult.isSuccess(result)
    ? result.value
    : AsyncResult.isFailure(result) && Option.isSome(result.previousSuccess)
      ? result.previousSuccess.value.value
      : null
  const box = useRef<HTMLElement>(null)
  const toolUse = run?.launchedBy._tag === "Session" ? run.launchedBy.toolUse : null
  // Over the conversation (a narrow page), what it shows there would stay hidden under it.
  const showCall = (call: string) => {
    if (box.current?.closest("[data-covering]") != null) onClose()
    onShowCall(call)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return
    event.preventDefault()
    onClose()
  }
  const label = run === null ? null : plainLine(text(run.label), 200)
  return (
    <aside
      ref={box}
      aria-label={label === null ? t("runClose") : t("runSide", { label })}
      data-testid="session-side"
      data-side={runSideOf(id)}
      onKeyDown={onKeyDown}
      className="flex h-full min-w-0 flex-col border-l border-subtle bg-canvas outline-hidden"
    >
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-subtle pr-2 pl-4">
        <nav aria-label={t("taskPath")} className="min-w-0 flex-1">
          <ol className="flex min-w-0 items-center gap-1 text-body">
            <li className="shrink-0">
              <button
                type="button"
                title={t("taskClaudeHint")}
                onClick={onClose}
                className="rounded-sm text-secondary hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
              >
                {t("taskClaude")}
              </button>
            </li>
            <li aria-current="page" className="flex min-w-0 items-center gap-1">
              <ChevronRight aria-hidden className="size-3.5 shrink-0 text-tertiary" />
              <span className="min-w-0 truncate font-semibold text-primary">
                {label ?? t("runUnknown")}
              </span>
            </li>
          </ol>
        </nav>
        <IconButton size="sm" icon={X} label={t("runClose")} onClick={onClose} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            icon={ExternalLink}
            onClick={() => navigate(runRoute(id))}
          >
            {t("runOpen")}
          </Button>
          {toolUse === null ? null : (
            <Button
              size="sm"
              variant="ghost"
              icon={CornerDownLeft}
              onClick={() => showCall(toolUse)}
            >
              {t("taskShowCall")}
            </Button>
          )}
        </div>
        <RunTile run={id} />
      </div>
    </aside>
  )
}

/** A task known to the session: where it stands, then its body by its kind. */
const TaskView = ({
  session,
  task,
  here,
  onOpenTask,
  onShowCall,
}: {
  readonly session: Session
  readonly task: SessionTask
  readonly here: Tick | null
  readonly onOpenTask: (task: string) => void
  readonly onShowCall: (toolUse: string) => void
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const stop = useAtomSet(stopSessionTaskAtom, { mode: "promiseExit" })
  const setRefused = useAtomSet(sessionRefusedAtom(session.id))
  const lost = useAtomValue(lostSinceAtom) !== null
  const [stopping, setStopping] = useState(false)
  const asks = session.pending.filter((request) => request.task === task.id)
  const live = isLive(task)
  const detail = task.detail === null ? null : plainLine(task.detail, 200)
  const words = [
    text(WorkMessages.text(workKindKey(task.kind))),
    task.kind === "agent" ? detail : null,
    task.kind === "agent" && task.usage !== null
      ? t("taskTools", { count: task.usage.tools })
      : null,
  ].filter((one): one is string => one !== null && one !== "")
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-b border-subtle px-4 py-2.5">
        <p className="flex min-w-0 items-center gap-2 text-small text-secondary">
          <StateMark state={markOf(task, asks.length > 0)} size="sm" still />
          <span className="min-w-0 truncate">{words.join(" · ")}</span>
          <Elapsed
            from={task.startedAt}
            until={live ? null : (task.endedAt ?? task.startedAt + (task.usage?.durationMs ?? 0))}
            frozen={lost}
            className="ml-auto shrink-0 text-caption text-tertiary tabular-nums"
          />
        </p>
        <div className="flex items-center gap-2">
          {!live ? null : stopping ? (
            <Button size="sm" variant="ghost" icon={Square} pending>
              {t("nowStopping")}
            </Button>
          ) : (
            <TwoStepButton
              label={t("nowStop")}
              confirmLabel={t("nowStopConfirm")}
              icon={Square}
              windowMs={3000}
              disabledReason={lost ? t("disconnected") : undefined}
              onConfirm={() => {
                setStopping(true)
                void stop({ payload: { id: session.id, task: task.id } })
                  .then((exit) => setRefused(failureTextOf(exit)))
                  .finally(() => setStopping(false))
              }}
            />
          )}
          {task.toolUse === null ? null : (
            <Button
              size="sm"
              variant="ghost"
              icon={CornerDownLeft}
              onClick={() => task.toolUse !== null && onShowCall(task.toolUse)}
            >
              {t("taskShowCall")}
            </Button>
          )}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
        {task.kind === "agent" ? (
          <AgentThread session={session} task={task} here={here} />
        ) : task.kind === "shell" || task.kind === "monitor" ? (
          <CommandOutput session={session} task={task} />
        ) : (
          <WorkflowReport task={task} />
        )}
        <StartedInside session={session.id} task={task.id} onOpenTask={onOpenTask} />
      </div>
    </div>
  )
}

/** The tasks this one started, each opening its own side. */
const StartedInside = ({
  session,
  task,
  onOpenTask,
}: {
  readonly session: string
  readonly task: string
  readonly onOpenTask: (task: string) => void
}) => {
  const t = useT(SessionsWebMessages)
  const children = useAtomValue(taskChildrenAtom(taskKey(session, task)))
  if (children.length === 0) return null
  return (
    <Part title={t("taskStartedInside")}>
      <ul className="flex flex-col">
        {children.map((child) => (
          <li key={child.id}>
            <button
              type="button"
              onClick={() => onOpenTask(child.id)}
              className="w-full rounded-md text-left hover:bg-hover/60 focus-visible:outline-2 focus-visible:outline-focus"
            >
              <WorkRow
                kind={child.kind}
                mark={{ state: markOf(child, false), still: true }}
                title={{ literal: plainLine(child.label, 200) }}
                detail={child.detail === null ? null : { literal: plainLine(child.detail, 200) }}
                startedAt={child.startedAt}
                endedAt={child.endedAt}
              />
            </button>
          </li>
        ))}
      </ul>
    </Part>
  )
}

/** One item of a subagent's thread, as the conversation draws it. */
const ThreadItem = ({
  item,
  task,
  ended,
}: {
  readonly item: Item
  readonly task: string
  readonly ended: boolean
}) => {
  const [open, toggle] = useFold(
    item.kind === "tool" ? `thread:${task}:call:${item.use.id}` : null,
    false,
  )
  switch (item.kind) {
    case "user":
    case "prompt":
      return <UserMessage text={item.text} />
    case "assistant":
      return <AssistantMessage text={item.text} />
    case "thinking":
      return <Thinking text={item.text} foldKey={`thread:${task}:thinking:${item.seq}`} />
    case "tool":
      return (
        <ToolCard item={item} ended={ended} open={open} onToggle={toggle}>
          {item.request === null ? null : <RequestCard item={item.request} />}
        </ToolCard>
      )
    case "request":
      return <RequestCard item={item} />
    case "notice":
      return <Notice level={item.level} text={item.text} />
    case "result":
    case "end":
    case "taskEnd":
      return null
  }
}

/** Where Claude was in its own text when I clicked the thread: a line, brought into view once. */
const HereMark = () => {
  const t = useT(SessionsWebMessages)
  const mark = useRef<HTMLDivElement>(null)
  useEffect(() => {
    mark.current?.scrollIntoView?.({ block: "center" })
  }, [])
  return (
    <div
      ref={mark}
      data-testid="thread-here"
      className="flex items-center gap-2 text-caption text-tertiary"
    >
      <span aria-hidden className="h-px flex-1 border-t border-dashed border-strong" />
      <span>{t("taskHere")}</span>
      <span aria-hidden className="h-px flex-1 border-t border-dashed border-strong" />
    </div>
  )
}

/**
 * What a subagent was asked (folded), then what it did, as the conversation draws it, without a
 * composer; what it asks me waits at its end, on its own card.
 */
const AgentThread = ({
  session,
  task,
  here,
}: {
  readonly session: Session
  readonly task: SessionTask
  readonly here: Tick | null
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const key = taskKey(session.id, task.id)
  const result = useAtomValue(taskThreadAtom(key))
  const refresh = useAtomRefresh(taskThreadAtom(key))
  const facts = useAtomValue(sessionFactsAtom(session.id))
  const setRefused = useAtomSet(sessionRefusedAtom(session.id))
  const answering = useRequestAnswer(session.id, { onFailure: setRefused })
  const actions = useStableActions({ ...answering, openTurn: () => undefined })
  const [askedOpen, setAskedOpen] = useState(false)
  const entries = AsyncResult.isSuccess(result) ? result.value.entries : null
  const items = useMemo(() => (entries === null ? [] : itemsOf(entries)), [entries])
  const asks = session.pending.filter((request) => request.task === task.id)
  const ended = !isLive(task)
  const body = (() => {
    if (AsyncResult.isInitial(result)) return <SkeletonText lines={4} />
    if (AsyncResult.isFailure(result)) {
      return (
        <ErrorState
          size="section"
          title={t("taskThreadFailed")}
          message={text(causeTextOf(result.cause))}
          onRetry={refresh}
        />
      )
    }
    const earlier = result.value.earlier
    const [first, ...rest] = items
    const asked = earlier === 0 && first?.kind === "user" ? first : null
    const shown = asked === null ? items : rest
    // After the call it was making when I clicked, when the thread tells it by its count and its tool.
    const at = here === null ? null : hereOf(items, earlier, here)
    const markedSeq = at === null ? null : (items[at]?.seq ?? null)
    return (
      <>
        {asked === null ? null : (
          <div className="flex flex-col">
            <button
              type="button"
              aria-expanded={askedOpen}
              onClick={() => setAskedOpen(!askedOpen)}
              className="flex w-fit items-center gap-1.5 rounded-sm text-small text-secondary hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
            >
              <ChevronRight
                aria-hidden
                className={`size-3.5 transition-transform motion-reduce:transition-none ${askedOpen ? "rotate-90" : ""}`}
              />
              {t("taskAsked")}
            </button>
            {askedOpen ? (
              <div className="mt-1.5 ml-1.5 border-l-2 border-default pl-3 text-secondary">
                <Markdown source={asked.text} variant="compact" />
              </div>
            ) : null}
          </div>
        )}
        {earlier === 0 ? null : (
          <p className="text-small text-tertiary">{t("taskEarlier", { count: earlier })}</p>
        )}
        {shown.length === 0 && asks.length === 0 ? (
          <p className="text-small text-tertiary">{t("taskNothingWritten")}</p>
        ) : null}
        {shown.map((item) => (
          <Fragment key={item.seq}>
            <ThreadItem item={item} task={task.id} ended={ended} />
            {item.seq === markedSeq && here !== null ? <HereMark key={here.tools} /> : null}
          </Fragment>
        ))}
      </>
    )
  })()
  return (
    <ConversationSession value={session.id}>
      <SessionFactsContext
        value={facts ?? { id: session.id, cwd: session.cwd, run: null, outputForm: null }}
      >
        <SessionActionsContext value={actions}>
          <div className="flex flex-col gap-4" data-testid="task-thread">
            {body}
            {asks.length === 0 ? null : (
              <Part title={t("taskAsks")}>
                {asks.map((request) => (
                  <RequestCard key={request.id} item={{ request, answer: null }} />
                ))}
              </Part>
            )}
          </div>
        </SessionActionsContext>
      </SessionFactsContext>
    </ConversationSession>
  )
}

/**
 * A command or a monitor: what it runs, then what it printed, which follows its end as it comes;
 * read again each second while this shows (`taskOutputAtom`).
 */
const CommandOutput = ({
  session,
  task,
}: {
  readonly session: Session
  readonly task: SessionTask
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const key = taskKey(session.id, task.id)
  const result = useAtomValue(taskOutputAtom(key))
  const refresh = useAtomRefresh(taskOutputAtom(key))
  const toBackground = useAtomSet(backgroundSessionTaskAtom, { mode: "promiseExit" })
  const setRefused = useAtomSet(sessionRefusedAtom(session.id))
  const lost = useAtomValue(lostSinceAtom) !== null
  const live = isLive(task)
  const command = plainLine(task.detail ?? task.label, 1_000)
  const output = (() => {
    if (AsyncResult.isFailure(result)) {
      return (
        <ErrorState
          size="section"
          title={t("taskOutputFailed")}
          message={text(causeTextOf(result.cause))}
          onRetry={refresh}
        />
      )
    }
    if (!AsyncResult.isSuccess(result)) return <SkeletonText lines={3} />
    const read = result.value
    if (!read.available) {
      if (live && !task.background) {
        return (
          <div className="flex flex-col items-start gap-2">
            <p className="text-small text-secondary">
              {t("taskNoOutput")} <Elapsed from={task.startedAt} frozen={lost} />.
            </p>
            {task.toolUse === null ? null : (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (task.toolUse === null) return
                  void toBackground({ payload: { id: session.id, toolUse: task.toolUse } }).then(
                    (exit) => setRefused(failureTextOf(exit)),
                  )
                }}
              >
                {t("nowSendToBackground")}
              </Button>
            )}
          </div>
        )
      }
      return (
        <p className="text-small text-tertiary">
          {live ? t("taskNothingPrinted") : t("taskOutputGone")}
        </p>
      )
    }
    return (
      <LogView
        text={read.text}
        empty={t("taskNothingPrinted")}
        note={read.truncated ? t("taskOutputCut") : undefined}
        aria-label={t("taskOutput")}
      />
    )
  })()
  return (
    <>
      <Part title={t("taskCommand")}>
        <p className="font-mono text-mono-sm break-words text-primary [overflow-wrap:anywhere]">
          {command}
        </p>
      </Part>
      <Part title={t("taskOutput")}>{output}</Part>
    </>
  )
}

/** A workflow (or a task of a kind Daive does not know): its name, its last sentence, its report. */
const WorkflowReport = ({ task }: { readonly task: SessionTask }) => {
  const t = useT(SessionsWebMessages)
  const live = isLive(task)
  const summary =
    task.summary === null
      ? null
      : task.summary
          .split(/\r?\n/)
          .map((line) => plainLine(line))
          .join("\n")
          .trim()
  return (
    <>
      {task.detail === null ? null : (
        <p className="font-mono text-mono-sm break-words text-primary">
          {plainLine(task.detail, 200)}
        </p>
      )}
      <Part title={live ? t("taskSummary") : t("taskReport")}>
        <p className="text-small break-words whitespace-pre-wrap text-secondary">
          {summary === null || summary === "" ? t("taskNoReport") : summary}
        </p>
      </Part>
    </>
  )
}
