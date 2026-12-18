import { useT } from "@daive/sdk/i18n/react"
import { hrefOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Hourglass, Pause } from "lucide-react"
import { queueViewAtom, useQueueSections } from "../data/queue.ts"
import { RunsWebMessages } from "../messages.ts"

/**
 * In the header, beside my active sessions: how many runs are up next and around when they are
 * done, a link to `/runs`; `Queue paused · 4` while it is paused; the count alone when the header
 * is narrow. Nothing when nothing waits; what waits for my go-ahead is not counted.
 */
export const QueuePill = () => {
  const t = useT(RunsWebMessages)
  const sections = useQueueSections(useAtomValue(queueViewAtom))
  const n = sections?.upNext.length ?? 0
  if (sections === null || n === 0) return null
  const Icon = sections.paused ? Pause : Hourglass
  return (
    <a
      href={hrefOf("/runs")}
      aria-label={t("pill.label", { n })}
      className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-small text-secondary hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span className="tabular-nums @md:hidden">{n}</span>
      <span className="hidden whitespace-nowrap tabular-nums @md:inline">
        {sections.paused
          ? t("pill.paused", { n })
          : sections.doneAt === null
            ? t("pill.upNext", { n })
            : `${t("pill.upNext", { n })} · ${t("queue.doneAround", { at: sections.doneAt })}`}
      </span>
    </a>
  )
}
