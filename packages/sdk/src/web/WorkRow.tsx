import {
  Bot,
  Circle,
  Eye,
  ListChecks,
  MessagesSquare,
  Play,
  SquareTerminal,
  Workflow,
} from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { type Text, type WorkKind, WorkMessages, workKindKey } from "../contracts/index.ts"
import { useFormatters, useText } from "../i18n/react.tsx"
import type { LucideIcon } from "../ui/index.ts"
import { StateMark, type StateMarkProps } from "./StateMark.tsx"

/** The icon of each kind of work. */
const KIND_ICONS: Readonly<Record<WorkKind, LucideIcon>> = {
  run: Play,
  session: MessagesSquare,
  agent: Bot,
  shell: SquareTerminal,
  workflow: Workflow,
  monitor: Eye,
  step: ListChecks,
  other: Circle,
}

/** A row of work: 36 px, 52 with a detail. All it shows is given. */
export interface WorkRowProps {
  readonly kind: WorkKind
  readonly mark: StateMarkProps
  /** Plain text, cut to one line: it may come from outside (a title, a command). */
  readonly title: Text
  /** A second line: what it does now. */
  readonly detail?: Text | null | undefined
  /** Why it is in its state ("Waits for my go-ahead"), after the detail. */
  readonly why?: Text | null | undefined
  readonly progress?: { readonly done: number; readonly total: number } | null | undefined
  readonly startedAt?: number | null | undefined
  /** With `startedAt`, how long it took; without, it still goes and the time counts. */
  readonly endedAt?: number | null | undefined
  /** Where Enter goes: the row is then a link. */
  readonly href?: string | null | undefined
  /** Before the mark: a level's chevron, a checkbox. */
  readonly leading?: ReactNode
  /** After the title: chips, a branch. */
  readonly marks?: ReactNode
  /** At the right end, always shown. */
  readonly trailing?: ReactNode
  /** Shown on hover and focus, always on a touch screen. */
  readonly actions?: ReactNode
}

/** Now, every second while `live`; `null` otherwise. */
const useSecond = (live: boolean): number | null => {
  const [now, setNow] = useState(() => (live ? Date.now() : null))
  useEffect(() => {
    if (!live) {
      setNow(null)
      return
    }
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [live])
  return now
}

/**
 * One piece of work in a list or a tree: its state's mark, its kind, its title in plain text and
 * cut, a second line when there is a detail or a reason; how far it went and for how long on the
 * right. A link when it leads somewhere (Enter opens it, Tab goes on to its buttons).
 */
export const WorkRow = ({
  kind,
  mark,
  title,
  detail = null,
  why = null,
  progress = null,
  startedAt = null,
  endedAt = null,
  href = null,
  leading,
  marks,
  trailing,
  actions,
}: WorkRowProps) => {
  const text = useText()
  const f = useFormatters()
  const now = useSecond(startedAt !== null && endedAt === null)
  const KindIcon = KIND_ICONS[kind]
  const second = [detail, why].filter((part): part is Text => part !== null).map(text)
  const elapsed =
    startedAt === null
      ? null
      : endedAt !== null
        ? f.duration(endedAt - startedAt)
        : now === null
          ? null
          : f.duration(now - startedAt)
  const body = (
    <>
      <StateMark {...mark} iconOnly />
      <KindIcon aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      <span className="sr-only">{text(WorkMessages.text(workKindKey(kind)))}: </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-small text-primary">{text(title)}</span>
        {second.length === 0 ? null : (
          <span className="truncate text-caption text-secondary">{second.join(" · ")}</span>
        )}
      </span>
    </>
  )
  const main =
    href === null ? (
      <span className="flex min-w-0 flex-1 items-center gap-2">{body}</span>
    ) : (
      <a
        href={href}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-focus"
      >
        {body}
      </a>
    )
  return (
    <div
      data-work-kind={kind}
      data-state={mark.state}
      className={`group/work flex items-center gap-2 rounded-md px-2 hover:bg-hover ${second.length === 0 ? "h-9" : "h-13"}`}
    >
      {leading}
      {main}
      {marks === undefined ? null : (
        <span className="flex shrink-0 items-center gap-1.5">{marks}</span>
      )}
      {progress === null ? null : (
        <span className="shrink-0 text-caption text-tertiary tabular-nums">
          {text(WorkMessages.text("progress", progress))}
        </span>
      )}
      {elapsed === null ? null : (
        <span className="shrink-0 text-caption text-tertiary tabular-nums">{elapsed}</span>
      )}
      {trailing}
      {actions === undefined ? null : (
        <span className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover/work:opacity-100 group-focus-within/work:opacity-100 [@media(hover:none)]:opacity-100">
          {actions}
        </span>
      )}
    </div>
  )
}
