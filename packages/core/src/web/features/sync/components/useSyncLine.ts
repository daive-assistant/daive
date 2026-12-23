import { useFormatters, useHasText, useT } from "@daive/sdk/i18n/react"
import { useNow } from "@daive/sdk/ui"
import { useSlots } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { sourcesAtom } from "../data/sources.ts"
import { SyncWebMessages } from "../messages.ts"
import { SYNC_MARK_TONES, syncMarkOf } from "../model/syncMark.ts"

/**
 * How the data sources the plugins read are doing, in one line ("Synced 2 min ago", "GitLab no
 * longer answers") and its tone, for the menu at the foot of the sidebar; Settings › Data sources
 * says it source by source. `null` while no plugin reads a source. An instance whose plugin's
 * words are not here yet waits for them.
 */
export const useSyncLine = (): {
  readonly tone: (typeof SYNC_MARK_TONES)[keyof typeof SYNC_MARK_TONES]
  readonly line: string
} | null => {
  const t = useT(SyncWebMessages)
  const hasText = useHasText()
  const f = useFormatters()
  const now = useNow()
  const { plugins } = useSlots()
  const result = useAtomValue(sourcesAtom)
  const mark = syncMarkOf(
    AsyncResult.isSuccess(result) ? result.value.filter((source) => hasText(source.label)) : null,
    now,
  )
  if (mark === null) return null
  const nameOf = (owner: string) => plugins.find((one) => one.id === owner)?.name ?? owner
  const line =
    mark._tag === "Synced"
      ? t("markSynced", { time: f.relativeTime(mark.readAt, now) })
      : mark._tag === "Late"
        ? mark.readAt === null
          ? t("markNever")
          : t("markLate", { time: f.relativeTime(mark.readAt, now) })
        : t("markFailing", {
            service: f.list(mark.owners.map(nameOf)),
            count: mark.owners.length,
          })
  return { tone: SYNC_MARK_TONES[mark._tag], line }
}
