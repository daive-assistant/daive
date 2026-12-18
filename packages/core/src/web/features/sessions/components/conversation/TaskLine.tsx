import { plainLine, WorkMessages, workKindKey } from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { StateMark } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import {
  Bot,
  ChevronRight,
  Circle,
  Eye,
  type LucideIcon,
  SquareTerminal,
  Workflow,
} from "lucide-react"
import { type ReactNode, useContext } from "react"
import { type TaskLook, taskKey, taskOfCallAtom } from "../../data/work.ts"
import { SessionsWebMessages } from "../../messages.ts"
import type { ToolItem } from "../../model/conversationModel.ts"
import { lookOf } from "../../model/toolLooks.ts"
import { ConversationSession, ShownHit } from "./folds.tsx"
import { useSessionFacts } from "./SessionActions.tsx"
import { CallBody, CallDetails } from "./ToolCard.tsx"

/** The icon of each kind of task, as the rows under the line have it. */
const KIND_ICONS: Readonly<Record<TaskLook["kind"], LucideIcon>> = {
  agent: Bot,
  shell: SquareTerminal,
  workflow: Workflow,
  monitor: Eye,
  other: Circle,
}

/** Where the task stands, on the right of its line: alive in words, ended in its duration. */
const TaskState = ({ task }: { readonly task: TaskLook }) => {
  const f = useFormatters()
  switch (task.state) {
    case "working":
      // Still: the line « Now » is the one sign that turns on the page.
      return (
        <StateMark state="working" word={SessionsWebMessages.text("taskWorking")} still size="sm" />
      )
    case "paused":
      return <StateMark state="waiting" word={SessionsWebMessages.text("taskPaused")} size="sm" />
    case "done":
    case "failed":
    case "stopped":
      return (
        <span className="flex shrink-0 items-center gap-1.5 text-secondary tabular-nums">
          <StateMark state={task.state} iconOnly size="sm" />
          {task.durationMs === null ? null : f.duration(task.durationMs)}
        </span>
      )
  }
}

/**
 * The line of the call that started a task (`TaskLine`, 32 px): its kind, its title, what it is
 * (the command, the agent's type), how many tasks it started go on (`2 inside`), and where it
 * stands, alive in words, then how long it took. It never folds into a group; it opens the call's
 * body, as a call's line does. It changes only when what it tells does, never with the task's
 * progress.
 */
export const TaskLine = ({
  item,
  open,
  onToggle,
  children,
}: {
  readonly item: ToolItem
  readonly open: boolean
  readonly onToggle: () => void
  /** Its request's card, under it. */
  readonly children?: ReactNode
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const session = useContext(ConversationSession)
  const facts = useSessionFacts()
  const hit = useContext(ShownHit) === item.seq
  const task = useAtomValue(taskOfCallAtom(taskKey(session, item.use.id)))
  if (task === null) return null
  const Icon = KIND_ICONS[task.kind]
  const look = lookOf(item.use.tool, item.use.input, item.result, facts.cwd)
  const label = plainLine(task.label, 200)
  const detail = task.detail === null ? null : plainLine(task.detail, 120)
  return (
    <div
      data-seq={item.seq}
      data-task-call={item.use.id}
      data-task={task.id}
      className={`min-w-0 ${hit ? "rounded-sm ring-2 ring-focus/50 ring-offset-2 ring-offset-raised data-search-marked:ring-0 data-search-marked:ring-offset-0" : ""}`}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        title={t("showCall")}
        className="group flex h-8 w-full min-w-0 items-center gap-2 rounded-md text-left text-small focus-visible:outline-2 focus-visible:outline-focus"
      >
        <Icon aria-hidden className="size-3.5 shrink-0 text-working-dot" />
        <span className="sr-only">{text(WorkMessages.text(workKindKey(task.kind)))}: </span>
        <span className="min-w-0 truncate font-medium text-primary">{label}</span>
        {detail === null || detail === label ? null : (
          <span className="min-w-0 shrink truncate font-mono text-mono-sm text-tertiary">
            {detail}
          </span>
        )}
        {task.inside === 0 ? null : (
          <span className="shrink-0 text-tertiary tabular-nums">
            {t("taskInside", { count: task.inside })}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center">
          <TaskState task={task} />
        </span>
        <ChevronRight
          aria-hidden
          className={`size-3 shrink-0 text-disabled transition group-hover:text-secondary motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open ? (
        <div className="mt-1.5 mb-1 ml-5">
          <CallBody use={item.use} result={item.result} kind={look.kind} cwd={facts.cwd} />
          <CallDetails result={item.result} />
        </div>
      ) : null}
      {children === undefined || children === null ? null : (
        <div className="mt-1.5 ml-5">{children}</div>
      )}
    </div>
  )
}
