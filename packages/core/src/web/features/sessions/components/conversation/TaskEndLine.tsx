import {
  plainLine,
  SessionsMessages,
  type SessionTask,
  type SessionTaskCause,
  type TaskEnded,
} from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { StateMark } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { PanelRightOpen } from "lucide-react"
import { useContext } from "react"
import { sessionTasksAtom } from "../../data/sessions.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { ConversationSession } from "./folds.tsx"
import { OpenTaskContext } from "./SessionActions.tsx"

/** What the line tells of the task: the session's tasks when they still know it, else the entry. */
interface Shown {
  readonly label: string
  readonly state: "done" | "failed" | "stopped"
  readonly cause: SessionTaskCause | null
  readonly summary: string | null
  readonly durationMs: number | null
  /** The label of the task that started it, for `causeParent`. */
  readonly parent: string | null
}

const shownOf = (event: TaskEnded, tasks: ReadonlyMap<string, SessionTask> | null): Shown => {
  const task = tasks?.get(event.task)
  // Still known and ended: its book's words, which may have grown since the report.
  if (task !== undefined && task.state !== "working" && task.state !== "paused") {
    return {
      label: task.label,
      state: task.state,
      cause: task.cause,
      summary: task.summary ?? event.summary,
      durationMs:
        task.usage?.durationMs ??
        (task.endedAt === null ? event.durationMs : task.endedAt - task.startedAt),
      parent: task.parent === null ? null : (tasks?.get(task.parent)?.label ?? null),
    }
  }
  return {
    label: event.label,
    state: event.state,
    cause: event.cause,
    summary: event.summary,
    durationMs: event.durationMs,
    parent: null,
  }
}

/** A summary from outside, as plain text: each of its lines on one line, nothing that moves the cursor. */
const plainLines = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((line) => plainLine(line))
    .join("\n")
    .trim()

/**
 * The line a report of a task of the background writes in the conversation, right before Claude
 * goes on by itself: its state as an icon and in words, how long it took, why it ended when it did
 * not by itself, and its summary under it, plain text folded to four lines. On a session's page,
 * « Open » shows the task beside.
 */
export const TaskEndLine = ({ event }: { readonly event: TaskEnded }) => {
  const t = useT(SessionsMessages)
  const w = useT(SessionsWebMessages)
  const f = useFormatters()
  const openTask = useContext(OpenTaskContext)
  const held = useAtomValue(sessionTasksAtom(useContext(ConversationSession)))
  const shown = shownOf(event, AsyncResult.isSuccess(held) ? held.value.tasks : null)
  const { label } = shown
  const title =
    shown.state === "done"
      ? t("taskFinished", { label })
      : shown.state === "failed"
        ? t("taskFailed", { label })
        : shown.cause === "me"
          ? t("taskStoppedByMe", { label })
          : t("taskStopped", { label })
  const cause =
    shown.cause === null || shown.cause === "me"
      ? null
      : shown.cause === "parent"
        ? shown.parent === null
          ? null
          : t("causeParent", { parent: shown.parent })
        : t(
            ({ closed: "causeClosed", restart: "causeRestart", lost: "causeLost" } as const)[
              shown.cause
            ],
          )
  const parts = [title, shown.durationMs === null ? null : f.duration(shown.durationMs), cause]
  return (
    <div className="flex flex-col gap-1" data-task={event.task} data-task-end={event.toolUse ?? ""}>
      <p className="flex items-center gap-2 text-small text-secondary">
        <span aria-hidden className="h-px flex-1 bg-border" />
        <StateMark state={shown.state} size="sm" iconOnly word={{ literal: title }} />
        <span className="min-w-0 truncate tabular-nums">
          {parts
            .filter((part) => part !== null)
            .map((part) => plainLine(part))
            .join(" · ")}
        </span>
        <span aria-hidden className="h-px flex-1 bg-border" />
        {openTask === null ? null : (
          <Button
            size="sm"
            variant="ghost"
            icon={PanelRightOpen}
            title={w("taskEndOpenHint")}
            onClick={() => openTask(event.task)}
          >
            {w("taskEndOpen")}
          </Button>
        )}
      </p>
      {shown.summary === null ? null : (
        <p
          title={plainLines(shown.summary)}
          className="line-clamp-4 text-small text-secondary break-words whitespace-pre-wrap"
        >
          {plainLines(shown.summary)}
        </p>
      )}
    </div>
  )
}
