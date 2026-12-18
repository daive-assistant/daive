import { limitedTextOf } from "@daive/sdk/contracts"
import { useFormatters, useHasText, useT, useText } from "@daive/sdk/i18n/react"
import { StatusDot, Tooltip, useNow } from "@daive/sdk/ui"
import { Link, useSlots } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { sourcesAtom } from "../data/sources.ts"
import { SyncWebMessages } from "../messages.ts"
import { readStateOf } from "../model/dataSources.ts"
import { SYNC_MARK_TONES, syncMarkOf } from "../model/syncMark.ts"

const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"

/**
 * The sync mark of the sidebar: a dot for the state of the data sources the plugins read (synced,
 * late, failing) and the age of the last sync, a link to Settings › Data sources. The whole
 * sentence is its accessible name, and its tooltip lists the instances one by one. Nothing while
 * no plugin reads a source. An instance whose plugin's words are not here yet waits for them.
 * `rail`: the dot alone.
 */
export const SyncMark = ({ mode }: { readonly mode: "full" | "rail" }) => {
  const t = useT(SyncWebMessages)
  const text = useText()
  const hasText = useHasText()
  const f = useFormatters()
  const now = useNow()
  const { plugins } = useSlots()
  const result = useAtomValue(sourcesAtom)
  const sources = AsyncResult.isSuccess(result)
    ? result.value.filter((source) => hasText(source.label))
    : null
  const mark = syncMarkOf(sources, now)
  if (mark === null || sources === null) return null
  // An instance by its plugin's name and its own ("Tracker · Issues").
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
  const detail = (
    <span className="flex flex-col gap-0.5">
      {sources.map((source) => {
        const label = `${nameOf(source.owner)} · ${text(source.label)}`
        const state = readStateOf(source, now)
        return (
          <span key={source.id}>
            {state._tag === "Failing"
              ? t("markSourceFailing", { label, time: f.relativeTime(state.since, now) })
              : state._tag === "Limited"
                ? t("markSourceLimited", {
                    label,
                    state: text(limitedTextOf(state.nextAt, now, f)),
                  })
                : state._tag === "Reading"
                  ? t("markSourceReading", { label })
                  : state._tag === "Never"
                    ? t("markSourceNever", { label })
                    : t("markSourceRead", { label, time: f.relativeTime(state.at, now) })}
          </span>
        )
      })}
    </span>
  )
  const age = mark.readAt === null ? t("markNeverShort") : f.relativeTime(mark.readAt, now)
  return (
    <Tooltip
      content={
        <span className="flex flex-col gap-1">
          <span className="font-medium">{t("markHowTo")}</span>
          {detail}
        </span>
      }
      side="right"
    >
      <Link
        to="/settings/data-sources"
        className={`flex h-7 min-w-0 items-center gap-2 rounded-md text-small text-secondary transition-colors hover:bg-hover hover:text-primary ${FOCUS} ${
          mode === "rail" ? "w-10 justify-center" : "px-1"
        }`}
      >
        <span aria-hidden className="flex">
          <StatusDot tone={SYNC_MARK_TONES[mark._tag]} label={line} />
        </span>
        <span role="status" className="sr-only">
          {line}
        </span>
        {mode === "full" ? (
          <span aria-hidden className="truncate">
            {age}
          </span>
        ) : null}
      </Link>
    </Tooltip>
  )
}
