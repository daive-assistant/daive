import { type ChannelStatus, type DataSourceStatus, StoreMessages } from "../contracts/index.ts"
import type { Text } from "../i18n/index.ts"
import type { Tone } from "../ui/index.ts"
import { countdownTextOf } from "./clock/Countdown.tsx"

/** A line about a data source or a channel: its words, which say it all, and their tone. */
export interface SyncLine {
  readonly text: Text
  readonly tone: Tone
}

const MINUTE = 60_000

/** "minute", "10 minutes": what follows "asking every". Pure. */
const everyTextOf = (ms: number): Text => {
  const minutes = Math.max(1, Math.round(ms / MINUTE))
  return minutes === 1
    ? StoreMessages.text("every.minute")
    : StoreMessages.text("every.minutes", { minutes })
}

/**
 * How often the instances `sources` are asked for, the most often of them: from its last read to
 * its next. `null` when none says it (read right now, failing, limited, or none open). Pure.
 */
export const askedEveryMs = (
  sources: ReadonlyArray<Pick<DataSourceStatus, "state" | "readAt" | "nextAt">>,
): number | null => {
  const every = sources.flatMap(({ state, readAt, nextAt }) =>
    state === "ok" && readAt !== null && nextAt !== null && nextAt > readAt
      ? [nextAt - readAt]
      : [],
  )
  return every.length === 0 ? null : Math.min(...every)
}

/**
 * The sync line of a list, the same for every plugin: `status` is how the reads of its source go
 * (`sourceStatusAtom`), `channel` the one that speaks for that source (`channelAtom`), `null` when
 * none does.
 *
 * "Live" does not lie: it takes a connection that is open and alone, and a read that went well
 * since. Otherwise the line says how Daive asks, and how often. A channel that fell is no alarm:
 * the reads go on. One that is not set up is no fault either, and its line stays neutral. Pure.
 */
export const syncLineOf = (
  status: Pick<DataSourceStatus, "state" | "readAt" | "nextAt" | "failingSince" | "live">,
  channel: Pick<ChannelStatus, "state"> | null,
  now: number,
): SyncLine => {
  const { state, readAt, nextAt } = status
  if (state === "failing") {
    return {
      text: StoreMessages.text("source.failingSince", { since: status.failingSince ?? now }),
      tone: "waiting",
    }
  }
  if (state === "limited") {
    return {
      text:
        nextAt === null || nextAt - now < MINUTE
          ? StoreMessages.text("source.limitedSoon")
          : StoreMessages.text("source.limitedNext", { in: countdownTextOf(nextAt, now) }),
      tone: "waiting",
    }
  }
  const reading = state === "reading"
  if (channel?.state === "open" && status.live) {
    return { text: StoreMessages.text("source.live"), tone: reading ? "working" : "success" }
  }
  if (reading) return { text: StoreMessages.text("state.reading"), tone: "working" }
  if (readAt === null) return { text: StoreMessages.text("state.idle"), tone: "neutral" }
  if (channel === null) {
    return { text: StoreMessages.text("source.synced", { at: readAt, now }), tone: "success" }
  }
  const every = askedEveryMs([status])
  return {
    text:
      every === null
        ? StoreMessages.text("source.notLiveShort")
        : StoreMessages.text("source.notLive", { every: everyTextOf(every) }),
    tone: channel.state === "notSetUp" ? "neutral" : "waiting",
  }
}

/**
 * Where a channel stands, in a sentence. `service` is the name of its plugin, `everyMs` how often
 * what it speaks for is asked for (`askedEveryMs`). Pure.
 */
export const channelLineOf = (
  channel: Pick<ChannelStatus, "state" | "since" | "lastSignalAt" | "nextAt">,
  about: { readonly service: string; readonly everyMs: number | null },
  now: number,
): SyncLine => {
  const { since, lastSignalAt, nextAt } = channel
  switch (channel.state) {
    case "connecting":
      return { text: StoreMessages.text("channel.connecting"), tone: "working" }
    case "open":
      return {
        text:
          lastSignalAt === null
            ? StoreMessages.text("channel.quiet", { since })
            : StoreMessages.text("channel.open", { since, last: lastSignalAt, now }),
        tone: "success",
      }
    case "shared":
      return { text: StoreMessages.text("channel.shared"), tone: "waiting" }
    case "lost":
      return {
        // No hour: it is being tried.
        text: StoreMessages.text("channel.lost", {
          since,
          in: countdownTextOf(nextAt ?? now, now),
        }),
        tone: "waiting",
      }
    case "refused":
      return {
        text: StoreMessages.text("channel.refused", { service: about.service }),
        tone: "warning",
      }
    case "limited":
      return {
        text:
          nextAt === null || nextAt <= now
            ? StoreMessages.text("channel.limitedNow")
            : StoreMessages.text("channel.limited", { at: nextAt }),
        tone: "waiting",
      }
    case "notSetUp":
      return {
        text:
          about.everyMs === null
            ? StoreMessages.text("channel.notSetUpShort")
            : StoreMessages.text("channel.notSetUp", { every: everyTextOf(about.everyMs) }),
        tone: "neutral",
      }
  }
}
