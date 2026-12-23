import { useT } from "@daive/sdk/i18n/react"
import { hrefOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Hourglass, Pause } from "lucide-react"
import { queueViewAtom, useQueueSections } from "../data/queue.ts"
import { RunsWebMessages } from "../messages.ts"

const LOOKS = {
  bar: "h-7 shrink-0 gap-1.5 rounded-md px-2 hover:bg-hover",
  full: "h-7 min-w-0 gap-2 rounded-lg px-2.5 hover:bg-default/60",
  rail: "h-8 w-10 justify-center gap-1 rounded-lg hover:bg-default/60",
} as const

/**
 * How many runs are up next and around when they are done, a link to `/runs`; `Queue paused · 4`
 * while it is paused. Under my active sessions in the sidebar (`full`, or `rail`: the icon and the
 * count), and in the bar of the Focus mode (`bar`: the count alone when the bar is narrow).
 * Nothing when nothing waits; what waits for my go-ahead is not counted.
 */
export const QueuePill = ({ mode }: { readonly mode: "bar" | "full" | "rail" }) => {
  const t = useT(RunsWebMessages)
  const sections = useQueueSections(useAtomValue(queueViewAtom))
  const n = sections?.upNext.length ?? 0
  if (sections === null || n === 0) return null
  const Icon = sections.paused ? Pause : Hourglass
  const line = sections.paused
    ? t("pill.paused", { n })
    : sections.doneAt === null
      ? t("pill.upNext", { n })
      : `${t("pill.upNext", { n })} · ${t("queue.doneAround", { at: sections.doneAt })}`
  return (
    <a
      href={hrefOf("/runs")}
      aria-label={t("pill.label", { n })}
      title={line}
      className={`flex items-center text-small text-secondary transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-focus ${LOOKS[mode]}`}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {mode === "full" ? null : (
        <span className={`tabular-nums ${mode === "bar" ? "@md:hidden" : ""}`}>{n}</span>
      )}
      {mode === "rail" ? null : (
        <span
          className={`tabular-nums ${mode === "bar" ? "hidden whitespace-nowrap @md:inline" : "min-w-0 truncate"}`}
        >
          {line}
        </span>
      )}
    </a>
  )
}
