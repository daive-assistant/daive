import { Play } from "lucide-react"
import { type ReactNode, useId } from "react"
import type { RunSummary, Text } from "../contracts/index.ts"
import { useText } from "../i18n/react.tsx"
import { Skeleton, SkeletonText } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import { CheckMark } from "./RunBadges.tsx"
import { StateMark } from "./StateMark.tsx"
import { runMarkOf } from "./workLook.ts"

/** What `RunTileView` draws: only what it is given. */
export interface RunTileViewProps {
  /** The run; `undefined` while it is read, `null` when Daive knows none of that id. */
  readonly run: RunSummary | null | undefined
  /** What it asks me, answered in place: shown instead of the tree while it needs me. */
  readonly request: ReactNode
  /** What it started (`WorkTree`). */
  readonly tree: ReactNode
  /** How far it went ("3 of 5 steps done"): shown instead of the tree in a tile under 320 px high. */
  readonly progress: Text | null
  /** The surface's own buttons, at the end of the header. */
  readonly actions?: ReactNode
  /** Fills its parent's height (a tile on a wall); its own height otherwise. */
  readonly fills?: boolean | undefined
}

/**
 * A run in a tile, as `Host.RunTile` draws it beside `SessionTile`: an `article` named by its
 * title, its kind's icon, its title in plain text and what it does now (`RunSummary.now`), its state, the mark of its checks and the
 * surface's buttons; below, what it asks me when it needs me (said as a status), else the tree of
 * what it started. A size container: in a tile under 320 px high, the tree gives its place to how
 * far it went.
 */
export const RunTileView = ({
  run,
  request,
  tree,
  progress,
  actions,
  fills = false,
}: RunTileViewProps) => {
  const text = useText()
  const titleId = useId()
  const mark = run == null ? null : runMarkOf(run)
  const asks = mark !== null && mark.state === "needsMe" && request !== null && request !== false
  return (
    <article
      aria-labelledby={titleId}
      aria-busy={run === undefined ? true : undefined}
      data-run={run?.id}
      className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-default bg-raised shadow-xs ${fills ? "h-full [container-type:size]" : "[container-type:inline-size]"}`}
    >
      <header className="flex min-w-0 items-center gap-2 border-b border-subtle px-3 py-2">
        <Play aria-hidden className="size-4 shrink-0 text-tertiary" />
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h3 id={titleId} className="min-w-0 shrink truncate text-body font-medium text-primary">
            {run === undefined ? (
              <Skeleton className="h-3.5 w-2/5" />
            ) : run === null ? (
              text(SdkWebMessages.text("runTile.unknown"))
            ) : (
              text(run.label)
            )}
          </h3>
          {run?.now == null ? null : (
            <span className="min-w-0 flex-1 truncate text-small text-secondary">
              <span aria-hidden className="mr-2 text-disabled">
                ·
              </span>
              {text(run.now)}
            </span>
          )}
        </div>
        {mark === null ? null : <StateMark {...mark} />}
        {run == null || run.checked === null ? null : <CheckMark checked={run.checked} />}
        {actions === undefined ? null : (
          <span className="flex shrink-0 items-center gap-1">{actions}</span>
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto p-2">
        {run === undefined ? (
          <div className="p-1">
            <SkeletonText lines={3} />
          </div>
        ) : run === null ? null : asks ? (
          <div role="status" className="flex flex-col gap-2 p-1">
            {request}
          </div>
        ) : (
          <>
            <div
              className={progress === null ? undefined : "[@container(max-height:320px)]:hidden"}
            >
              {tree}
            </div>
            {progress === null ? null : (
              <p className="hidden px-2 py-1.5 text-small text-secondary tabular-nums [@container(max-height:320px)]:block">
                {text(progress)}
              </p>
            )}
          </>
        )}
      </div>
    </article>
  )
}
