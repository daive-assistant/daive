import { plainLine, ReceiptsMessages, type WorkState } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Elapsed, type LucideIcon, useNow } from "@daive/sdk/ui"
import { SdkWebMessages, StateMark } from "@daive/sdk/web"
import { Hourglass, TimerReset, Unplug } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { SessionsWebMessages } from "../../messages.ts"
import type { Now } from "../../model/nowModel.ts"
import { linePartsOf, signalLookOf } from "../../model/receiptModel.ts"
import { lookOf } from "../../model/toolLooks.ts"

/** What the line can do, by the state it says; absent: that state shows no button. */
export interface NowActions {
  readonly goThere?: (() => void) | undefined
  readonly background?: (() => void) | undefined
  readonly tryNow?: (() => void) | undefined
  readonly startNow?: (() => void) | undefined
  readonly resume?: (() => void) | undefined
  readonly retry?: (() => void) | undefined
  /** Opens the receipt of the last answer (`r`). */
  readonly receipt?: (() => void) | undefined
}

/** The state of the line's mark, and the icon of a state said more precisely. */
const markOf = (now: Now): { readonly state: WorkState; readonly icon?: LucideIcon } => {
  switch (now._tag) {
    case "Lost":
      return { state: "waiting", icon: Unplug }
    case "Refused":
    case "Failed":
      return { state: "failed" }
    case "NeedsMe":
      return { state: "needsMe" }
    case "Paused":
      return { state: "waiting", icon: TimerReset }
    case "Held":
      return { state: "held", icon: Hourglass }
    case "Interrupted":
    case "Stopped":
      return { state: "stopped" }
    case "Ready":
      return { state: "done" }
    case "New":
      return { state: "held" }
    case "Holdup":
    case "Retrying":
    case "Compacting":
    case "Working":
    case "Background":
      return { state: "working" }
  }
}

/** Seconds left until `at`, every second while it counts down. */
const Countdown = ({ at }: { readonly at: number }) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const left = at - now
  return left <= 0 ? null : <span> · {t("nowRetryingIn", { duration: f.duration(left) })}</span>
}

const DAY_MS = 24 * 3_600_000

/** "Resumes at 14:00, in 1h 18m.": the time for a screen reader, the countdown for the eyes. */
const PausedWords = ({ until }: { readonly until: number }) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const now = useNow()
  const time = until - now > DAY_MS ? f.dateTime(until) : f.time(until)
  const left = until - now
  return (
    <>
      {left > 0 ? t("nowPausedIn", { time, duration: f.duration(left) }) : t("nowPaused", { time })}
    </>
  )
}

/** A quiet button of the line, its key said beside it. */
const LineButton = ({
  children,
  onClick,
  shortcut,
}: {
  readonly children: ReactNode
  readonly onClick: () => void
  readonly shortcut?: string | undefined
}) => (
  <Button
    size="sm"
    variant="secondary"
    shortcut={shortcut}
    showShortcut={shortcut !== undefined}
    onClick={onClick}
  >
    {children}
  </Button>
)

/**
 * The words of the line, and its one button: what holds now, by `now`. The seconds that move are
 * `Elapsed`'s own: the line is not drawn again by the clock.
 */
const useWords = ({
  now,
  actions,
  frozen,
  cwd,
}: {
  readonly now: Now
  readonly actions: NowActions
  readonly frozen: boolean
  readonly cwd: string
}): { readonly words: ReactNode; readonly button: ReactNode } => {
  const t = useT(SessionsWebMessages)
  const sdk = useT(SdkWebMessages)
  const receipts = useT(ReceiptsMessages)
  const text = useText()
  const f = useFormatters()
  switch (now._tag) {
    case "Lost":
      return { words: t("nowLost", { time: f.time(now.since) }), button: null }
    case "Refused":
      return { words: <TextView text={now.text} />, button: null }
    case "NeedsMe": {
      const look = lookOf(now.request.tool, now.request.input, null, cwd)
      const words =
        now.count > 1
          ? t("nowNeedsMeMany", { count: now.count })
          : now.asker !== null
            ? t("nowTaskAsks", { label: plainLine(now.asker, 120), tool: now.request.tool })
            : t("nowNeedsMe", { tool: now.request.tool, subject: plainLine(look.subject, 120) })
      return {
        words,
        button:
          now.away && actions.goThere !== undefined ? (
            <LineButton onClick={actions.goThere} shortcut=".">
              {t("goThere")}
            </LineButton>
          ) : null,
      }
    }
    case "Holdup": {
      const label = plainLine(now.holdup.label, 160)
      const agent = now.holdup.tool === "Agent" || now.holdup.tool === "Task"
      return {
        words: (
          <>
            {agent ? t("nowAgentWorking", { label }) : t("nowRunning", { label })} ·{" "}
            <Elapsed from={now.holdup.since} frozen={frozen} />
          </>
        ),
        button:
          now.holdup.canBackground && actions.background !== undefined ? (
            <LineButton onClick={actions.background} shortcut="b">
              {t("nowSendToBackground")}
            </LineButton>
          ) : null,
      }
    }
    case "Paused":
      return {
        words: <PausedWords until={now.until} />,
        button:
          actions.tryNow === undefined ? null : (
            <LineButton onClick={actions.tryNow}>{t("pauseTryNow")}</LineButton>
          ),
      }
    case "Retrying":
      return {
        words: (
          <>
            {t("nowRetrying", { attempt: now.attempt, of: now.of })}
            <Countdown at={now.at} />
          </>
        ),
        button: null,
      }
    case "Compacting":
      return {
        words: (
          <>
            {t("nowCompacting")} · <Elapsed from={now.since} frozen={frozen} />
          </>
        ),
        button: null,
      }
    case "Held":
      return {
        words: t("awaitsPlace", { working: now.working }),
        button:
          actions.startNow === undefined ? null : (
            <LineButton onClick={actions.startNow}>{t("awaitsPlaceStart")}</LineButton>
          ),
      }
    case "Interrupted":
      return {
        words: t("nowInterrupted"),
        button:
          actions.resume === undefined ? null : (
            <LineButton onClick={actions.resume}>{t("resumeAction")}</LineButton>
          ),
      }
    case "Failed":
      return {
        words: t("failedBanner", { reason: plainLine(now.reason ?? t("endFailed"), 300) }),
        button:
          actions.retry === undefined ? null : (
            <LineButton onClick={actions.retry}>{t("retry")}</LineButton>
          ),
      }
    case "Working": {
      const on = now.on
      if (on === "writing") return { words: sdk("drafts.writing"), button: null }
      if (on === "thinking") return { words: t("nowThinking"), button: null }
      if (on === null) return { words: t("working"), button: null }
      const look = lookOf(on.use.tool, on.use.input, null, cwd)
      return {
        words: t("nowWorkingOn", { verb: t(look.verb), subject: plainLine(look.subject, 160) }),
        button: null,
      }
    }
    case "Background":
      return { words: t("nowBackground", { count: now.count }), button: null }
    case "Stopped":
    case "Ready": {
      const head =
        now._tag === "Stopped" ? t("endStopped", { time: f.time(now.at) }) : t("nowReady")
      const receipt = now.receipt
      const look = receipt === null ? null : signalLookOf(receipt, false)
      const parts = [
        ...(look === null ? [] : [text(look.label)]),
        ...(receipt === null ? [] : linePartsOf(receipt).map(text)),
      ]
      const words = parts.length === 0 ? head : [head, ...parts].join(" · ")
      return {
        words:
          parts.length === 0 || actions.receipt === undefined ? (
            words
          ) : (
            <button
              type="button"
              onClick={actions.receipt}
              title={t("nowReceiptHint")}
              aria-label={`${words} · ${receipts("open")}`}
              className="max-w-full truncate rounded-sm text-left hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
            >
              {words}
            </button>
          ),
        button: null,
      }
    }
    case "New":
      return { words: t("nowNew"), button: null }
  }
}

/**
 * The line « Now »: 36 px, always there, one sentence that says where the session stands and at
 * most one button; on its right what the dock adds (the plan, the seconds of the turn, the rows'
 * chevron). Its mark is the only one of the page that turns.
 */
export const NowLine = ({
  now,
  actions = {},
  frozen = false,
  cwd = "",
  right,
}: {
  readonly now: Now
  readonly actions?: NowActions
  /** The connection is lost: the seconds stop. */
  readonly frozen?: boolean
  readonly cwd?: string
  readonly right?: ReactNode
}) => {
  const mark = markOf(now)
  const { words, button } = useWords({ now, actions, frozen, cwd })
  const alert = now._tag === "Refused" || now._tag === "Lost"
  return (
    <div
      data-now={now._tag}
      className="flex h-9 min-w-0 items-center gap-2 text-small text-secondary"
    >
      <StateMark state={mark.state} icon={mark.icon} iconOnly size="sm" />
      <p
        role={alert ? "alert" : "status"}
        className={`min-w-0 flex-1 truncate ${now._tag === "Refused" || now._tag === "Failed" ? "text-danger" : "text-primary"}`}
      >
        {words}
      </p>
      {button === null ? null : <span className="flex shrink-0 items-center">{button}</span>}
      {right}
    </div>
  )
}
