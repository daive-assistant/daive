import { plainLine, type SessionTask, WorkMessages } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button, Elapsed, IconButton, Tooltip, TwoStepButton } from "@daive/sdk/ui"
import { WorkRow } from "@daive/sdk/web"
import { ChevronRight, Square } from "lucide-react"
import { type KeyboardEvent, type RefObject, useState } from "react"
import { SessionsWebMessages } from "../../messages.ts"
import type { NowRowsShown } from "../../model/nowModel.ts"

/** What a row of the tasks under way can do. */
export interface NowRowActions {
  /** Stops the task; why it could not, `null` when it did. */
  readonly stop: (task: SessionTask) => Promise<unknown>
  /** Sends the task Claude waits on to the background. */
  readonly background: (task: SessionTask) => void
  /** Opens the task beside (`opens`), or brings its call into view in the conversation. */
  readonly show: (task: SessionTask) => void
  /** Whether `show` opens the task beside. */
  readonly opens?: boolean | undefined
  /** Opens every task (`+ N more`, the tasks started elsewhere). */
  readonly more: () => void
  /** Gives the focus back to the composer (`Esc`). */
  readonly composer: () => void
}

/** The attribute every focusable row has: `w` goes to the first, the arrows go through them. */
export const NOW_ROW = "data-now-row"

/** One task under way: what it is, what it does, for how long, `■` in two presses, `›`. */
const TaskRow = ({
  task,
  frozen,
  lostReason,
  actions,
}: {
  readonly task: SessionTask
  readonly frozen: boolean
  readonly lostReason: string | null
  readonly actions: NowRowActions
}) => {
  const t = useT(SessionsWebMessages)
  const [stopping, setStopping] = useState(false)
  const detail = task.kind === "agent" ? (task.lastTool ?? task.detail) : task.detail
  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === "Enter" && event.target === event.currentTarget) {
      event.preventDefault()
      actions.show(task)
    } else if (event.key === "x") {
      event.preventDefault()
      // The first press arms this task's button, the second within its window stops it.
      const button = event.currentTarget.querySelector<HTMLButtonElement>("[data-now-stop] button")
      button?.focus()
      button?.click()
    } else if (event.key === "b" && !task.background && task.toolUse !== null) {
      event.preventDefault()
      actions.background(task)
    }
  }
  return (
    <li
      {...{ [NOW_ROW]: task.id }}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the rows are reached by `w` and the arrows.
      tabIndex={0}
      aria-label={plainLine(task.label, 200)}
      onKeyDown={onKeyDown}
      className="rounded-md focus-visible:outline-2 focus-visible:outline-focus"
    >
      <WorkRow
        kind={task.kind}
        mark={{
          state: task.state === "paused" ? "waiting" : "working",
          word: task.state === "paused" ? WorkMessages.text("session.paused") : undefined,
          still: true,
        }}
        title={{ literal: plainLine(task.label, 200) }}
        detail={detail === null ? null : { literal: plainLine(detail, 200) }}
        trailing={
          <span className="flex shrink-0 items-center gap-1">
            <Elapsed from={task.startedAt} frozen={frozen} className="text-caption text-tertiary" />
            {stopping ? (
              <Button size="sm" variant="ghost" icon={Square} pending>
                {t("nowStopping")}
              </Button>
            ) : (
              <span data-now-stop="" className="contents">
                <TwoStepButton
                  label={t("nowStop")}
                  confirmLabel={t("nowStopConfirm")}
                  icon={Square}
                  iconOnly
                  windowMs={3000}
                  disabledReason={lostReason ?? undefined}
                  onConfirm={() => {
                    setStopping(true)
                    void actions.stop(task).finally(() => setStopping(false))
                  }}
                />
              </span>
            )}
            <IconButton
              size="sm"
              icon={ChevronRight}
              label={actions.opens === true ? t("nowOpenTask") : t("nowShowTask")}
              onClick={() => actions.show(task)}
            />
          </span>
        }
      />
    </li>
  )
}

/**
 * The tasks under way under the line, one `WorkRow` each in the order of their birth; the tasks
 * started elsewhere in one row; `+ N more` beyond what fits. `↑` `↓` go through them, `Enter`
 * shows a task, `x` arms then stops it, `b` sends it to the background, `Esc` goes back to the
 * composer.
 */
export const NowRows = ({
  shown,
  frozen,
  lostReason,
  actions,
  list,
}: {
  readonly shown: NowRowsShown
  readonly frozen: boolean
  /** Why nothing can be stopped now (the connection is lost); `null` otherwise. */
  readonly lostReason: string | null
  readonly actions: NowRowActions
  readonly list?: RefObject<HTMLUListElement | null>
}) => {
  const t = useT(SessionsWebMessages)
  if (shown.rows.length === 0 && shown.elsewhere === 0 && shown.more === 0) return null
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key === "Escape") {
      event.preventDefault()
      actions.composer()
      return
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(`[${NOW_ROW}]`)]
    const at = rows.findIndex((row) => row.contains(document.activeElement))
    const next = rows[at + (event.key === "ArrowDown" ? 1 : -1)]
    if (next === undefined) return
    event.preventDefault()
    next.focus()
  }
  return (
    <ul ref={list} aria-label={t("nowRows")} onKeyDown={onKeyDown} className="flex flex-col pb-1">
      {shown.rows.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          frozen={frozen}
          lostReason={lostReason}
          actions={actions}
        />
      ))}
      {shown.elsewhere === 0 ? null : (
        <li>
          <Tooltip content={t("nowElsewhereHint")}>
            <button
              type="button"
              {...{ [NOW_ROW]: "elsewhere" }}
              onClick={actions.more}
              className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-small text-secondary hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
            >
              {t("nowElsewhere", { count: shown.elsewhere })}
            </button>
          </Tooltip>
        </li>
      )}
      {shown.more === 0 ? null : (
        <li>
          <button
            type="button"
            {...{ [NOW_ROW]: "more" }}
            onClick={actions.more}
            className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-small text-secondary hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
          >
            {t("nowMore", { count: shown.more })}
          </button>
        </li>
      )}
    </ul>
  )
}
