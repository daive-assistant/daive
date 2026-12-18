import type { Session, Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { PluginBoundary, useSlots } from "@daive/sdk/web"
import {
  ChevronDown,
  Circle,
  CircleCheck,
  CircleDot,
  ListTodo,
  type LucideIcon,
  Play,
  RotateCcw,
  ShieldQuestionMark,
  TriangleAlert,
  Unplug,
} from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { SessionsWebMessages } from "../../messages.ts"
import type { Todo } from "../../model/toolLooks.ts"

/** The tones of a strip, written out whole: theme tokens only. */
const TONES = {
  waiting: "bg-waiting-soft text-waiting",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  neutral: "bg-sunken/40 text-secondary",
} as const

/**
 * A strip above the composer: full width, glued to it, a line on top, an icon, one
 * sentence and at most one action on the right.
 */
export const Strip = ({
  tone,
  icon: Icon,
  children,
  action,
  role,
}: {
  readonly tone: keyof typeof TONES
  readonly icon: LucideIcon
  readonly children: ReactNode
  readonly action?: ReactNode
  readonly role?: "alert" | "status" | undefined
}) => (
  <div
    role={role}
    className={`flex min-h-9 shrink-0 items-center border-t border-subtle px-4 py-1.5 text-small ${TONES[tone]}`}
  >
    {/* In the conversation's column, as the composer. */}
    <div className="mx-auto flex w-full max-w-3xl min-w-0 items-center gap-2">
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
      {action === undefined ? null : <div className="flex shrink-0 items-center">{action}</div>}
    </div>
  </div>
)

/**
 * The strip of a session that stopped short: cut by a restart of Daive, with
 * "Resume", or failed, with "Retry". `null` otherwise.
 */
export const StatusStrip = ({
  session,
  lastError,
  onResume,
  onRetry,
}: {
  readonly session: Session
  readonly lastError: string | null
  readonly onResume: () => void
  /** `null` when there is nothing to send again. */
  readonly onRetry: (() => void) | null
}) => {
  const t = useT(SessionsWebMessages)
  if (session.status === "interrupted") {
    return (
      <Strip
        tone="warning"
        icon={Unplug}
        action={
          <Button
            size="sm"
            variant="secondary"
            icon={Play}
            title={t("resumeHint")}
            onClick={onResume}
          >
            {t("resumeAction")}
          </Button>
        }
      >
        {t("interruptedBanner")}
      </Strip>
    )
  }
  if (session.status === "failed") {
    return (
      <Strip
        tone="danger"
        icon={TriangleAlert}
        action={
          onRetry === null ? undefined : (
            <Button size="sm" variant="secondary" icon={RotateCcw} onClick={onRetry}>
              {t("retry")}
            </Button>
          )
        }
      >
        <span className="line-clamp-2">
          {t("failedBanner", { reason: lastError ?? t("endFailed") })}
        </span>
      </Strip>
    )
  }
  return null
}

/** "Claude awaits my answer in the conversation · Go there". */
export const WaitingStrip = ({
  count,
  onGo,
}: {
  readonly count: number
  readonly onGo: () => void
}) => {
  const t = useT(SessionsWebMessages)
  return (
    <Strip
      tone="waiting"
      icon={ShieldQuestionMark}
      action={
        <button
          type="button"
          onClick={onGo}
          className="rounded-sm font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus"
        >
          {t("goThere")}
        </button>
      }
    >
      {t("waitingInConversation", { count })}
    </Strip>
  )
}

/** How long a send or stop error stays before it leaves by itself. */
export const ERROR_MILLIS = 6_000

/** The error of a send or a stop: a red strip that leaves by itself after 6 s. */
export const ErrorStrip = ({
  error,
  onDone,
}: {
  readonly error: Text | null
  readonly onDone: () => void
}) => {
  useEffect(() => {
    if (error === null) return
    const timer = setTimeout(onDone, ERROR_MILLIS)
    return () => clearTimeout(timer)
  }, [error, onDone])
  if (error === null) return null
  return (
    <Strip tone="danger" icon={TriangleAlert} role="alert">
      <TextView text={error} />
    </Strip>
  )
}

/** "Plan 2/4 · Run the tests", its checklist opening in place. */
export const PlanStrip = ({
  plan,
}: {
  readonly plan: {
    readonly todos: ReadonlyArray<Todo>
    readonly done: number
    readonly current: Todo | null
  }
}) => {
  const t = useT(SessionsWebMessages)
  const [open, setOpen] = useState(false)
  return (
    <div className="shrink-0 border-t border-subtle bg-sunken/40 text-small">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-9 w-full min-w-0 items-center px-4 py-1.5 text-left text-secondary focus-visible:outline-2 focus-visible:outline-focus"
      >
        <span className="mx-auto flex w-full max-w-3xl min-w-0 items-center gap-2">
          <ListTodo aria-hidden className="size-3.5 shrink-0 text-working-dot" />
          <span className="shrink-0 font-medium text-primary tabular-nums">
            {t("planStrip", { done: plan.done, total: plan.todos.length })}
          </span>
          {plan.current === null ? null : (
            <span className="min-w-0 flex-1 truncate">· {plan.current.activeForm}</span>
          )}
          <ChevronDown
            aria-hidden
            className={`ml-auto size-3.5 shrink-0 text-tertiary transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          />
        </span>
      </button>
      {open ? (
        <ol
          aria-label={t("planSteps")}
          className="mx-auto flex max-h-40 w-full max-w-3xl flex-col gap-1 overflow-y-auto px-4 pb-2 pl-9"
        >
          {plan.todos.map((todo) => (
            <li key={todo.content} className="flex items-start gap-2">
              {todo.status === "completed" ? (
                <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success-dot" />
              ) : todo.status === "in_progress" ? (
                <CircleDot aria-hidden className="mt-0.5 size-3.5 shrink-0 text-working-dot" />
              ) : (
                <Circle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-disabled" />
              )}
              <span
                className={
                  todo.status === "completed" ? "text-tertiary line-through" : "text-primary"
                }
              >
                {todo.status === "in_progress" ? todo.activeForm : todo.content}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  )
}

/**
 * The plugins' strips above the composer (`WebPlugin.sessionStrips`), those whose `when` accepts
 * the session, in the order of the plugins, each in its own boundary.
 */
export const PluginStrips = ({ session }: { readonly session: Session }) => {
  const { sessionStrips } = useSlots()
  const shown = sessionStrips.filter(({ value }) => value.when?.(session) ?? true)
  if (shown.length === 0) return null
  return (
    <>
      {shown.map(({ plugin, value }) => (
        <PluginBoundary key={value.id} plugin={plugin}>
          <value.component session={session} />
        </PluginBoundary>
      ))}
    </>
  )
}
