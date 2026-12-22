import { CircleCheck, Hand, Info, TriangleExclamationPoint, X } from "lucide-react"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Button } from "../primitives/Button.tsx"
import { DaiveLoader } from "../primitives/DaiveLoader.ts"
import { IconButton } from "../primitives/IconButton.tsx"
import { TONE_DOT_TEXT } from "../primitives/tones.ts"
import type { LucideIcon, Tone } from "../types.ts"
import {
  type Countdown,
  isCountdownPaused,
  pauseCountdown,
  remainingAt,
  resumeCountdown,
  startCountdown,
} from "./countdown.ts"
import {
  DEFAULT_DURATION_MS,
  dismissToast,
  type ShownToast,
  shownToasts,
  subscribeToasts,
} from "./toastStore.ts"

const TONE_ICONS: Readonly<Record<Tone, LucideIcon>> = {
  neutral: Info,
  working: DaiveLoader,
  waiting: Hand,
  warning: TriangleExclamationPoint,
  success: CircleCheck,
  danger: TriangleExclamationPoint,
  info: Info,
}

export interface ToasterProps {
  /** Where it sits; default: bottom-right of the viewport, 16 px in. */
  readonly className?: string | undefined
  /**
   * In the corner of its positioned parent (the page's card) rather than of the window: what is
   * docked at the window's foot (the open sessions) stays visible under it.
   */
  readonly contained?: boolean | undefined
}

/**
 * The stack of toasts, v0's: bottom-right, 384 px wide, the newest on top, at most four (the
 * oldest leaves first). Put it once in the app; call `toast()` from anywhere.
 */
export const Toaster = ({ className, contained = false }: ToasterProps) => {
  const t = useT(ComponentsMessages)
  const toasts = useSyncExternalStore(subscribeToasts, shownToasts, shownToasts)
  return (
    <section
      aria-label={t("notifications")}
      className={cx(
        "pointer-events-none z-[60] flex w-96 flex-col-reverse gap-2",
        contained
          ? "absolute right-4 bottom-4 max-w-[calc(100%-32px)]"
          : "fixed right-6 bottom-6 max-w-[calc(100vw-32px)]",
        className,
      )}
    >
      {toasts.map((shown) => (
        <ToastCard key={shown.key} shown={shown} />
      ))}
    </section>
  )
}

const ToastCard = ({ shown }: { readonly shown: ShownToast }) => {
  const t = useT(ComponentsMessages)
  const tone = shown.tone ?? "neutral"
  const Icon = shown.icon ?? TONE_ICONS[tone]
  const duration = shown.durationMs ?? DEFAULT_DURATION_MS
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const hidden = useDocumentHidden()
  const paused = isCountdownPaused({ hovered, focused, hidden })
  useCountdown(shown.key, shown.version, duration, paused)
  const open = () => {
    if (shown.href === undefined) return
    window.location.assign(shown.href)
    dismissToast(shown.key)
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hover and focus only pause the countdown; the actions inside are buttons.
    <div
      role={tone === "danger" ? "alert" : "status"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false)
      }}
      className={cx(
        "pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-xl",
        "border border-field-line bg-overlay text-primary shadow-md",
        shown.content === undefined ? "py-3 pr-2 pl-3.5" : "pr-2",
        "animate-toast-in",
      )}
    >
      {shown.content === undefined ? null : <div className="min-w-0 flex-1">{shown.content}</div>}
      {shown.content !== undefined ? null : (
        <Icon
          aria-hidden
          className={cx(
            "mt-0.5 size-4 shrink-0",
            TONE_DOT_TEXT[tone],
            tone === "working" && "animate-rock",
          )}
        />
      )}
      {shown.content !== undefined ? null : (
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          {shown.href === undefined ? (
            <p className="text-body">{shown.title}</p>
          ) : (
            <button
              type="button"
              onClick={open}
              className={cx("text-left text-body hover:underline", focusRing)}
            >
              {shown.title}
            </button>
          )}
          {shown.action === undefined ? null : (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                shown.action?.onClick()
                dismissToast(shown.key)
              }}
            >
              {shown.action.label}
            </Button>
          )}
        </div>
      )}
      <IconButton
        icon={X}
        label={t("close")}
        size="sm"
        tooltip={false}
        onClick={() => dismissToast(shown.key)}
        className={shown.content === undefined ? "-mt-1" : "mt-2"}
      />
      {/* The countdown, drawn: a CSS animation paused with the toast; the timer dismisses it. */}
      <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-strong/60">
        <span
          key={shown.version}
          className="block h-full origin-left bg-(--daive-text-tertiary)/70"
          style={{
            animation: `daive-countdown ${duration}ms linear forwards`,
            animationPlayState: paused ? "paused" : "running",
          }}
        />
      </span>
    </div>
  )
}

/** Dismisses the toast when its countdown ends; paused time does not count. */
const useCountdown = (key: string, version: number, duration: number, paused: boolean) => {
  const countdown = useRef<Countdown | null>(null)
  const started = useRef(version)
  useEffect(() => {
    const now = Date.now()
    // A toast that comes again (same key) starts over.
    if (countdown.current === null || started.current !== version) {
      countdown.current = startCountdown(duration, now)
      started.current = version
    }
    countdown.current = paused
      ? pauseCountdown(countdown.current, now)
      : resumeCountdown(countdown.current, now)
    if (paused) return
    const timer = setTimeout(() => dismissToast(key), remainingAt(countdown.current, now))
    return () => clearTimeout(timer)
  }, [key, version, duration, paused])
}

const useDocumentHidden = () =>
  useSyncExternalStore(
    (onChange) => {
      document.addEventListener("visibilitychange", onChange)
      return () => document.removeEventListener("visibilitychange", onChange)
    },
    () => document.hidden,
    () => false,
  )
