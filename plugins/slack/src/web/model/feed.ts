import type { ChannelStatus, DataSourceStatus } from "@daive/sdk/contracts"
import type { NavBadge } from "@daive/sdk/web"
import { type Feed, type FeedMessage, msOfTs, type Space } from "../../shared/index.ts"

/** What the page shows of what happens in Slack (pure). */

export const SHOWS = ["all", "forMe", "followed", "mine"] as const
export type Show = (typeof SHOWS)[number]

/** A line of the feed. */
export type Line =
  | {
      readonly _tag: "Message"
      readonly id: string
      readonly ts: string
      readonly message: FeedMessage
      /** Its thread waits for me, and I wrote nothing there after it. */
      readonly waits: boolean
    }
  /** A thread that waits for me since an earlier run of Daive: its words are in Slack. */
  | {
      readonly _tag: "Asked"
      readonly id: string
      readonly ts: string
      readonly channel: string
      readonly thread: string
      readonly from: string | null
    }

/** The lines of what is shown, the newest first. */
export const linesOf = (feed: Feed, show: Show): ReadonlyArray<Line> => {
  const waiting = new Set(feed.waiting.map((one) => one.id))
  const answered = new Map<string, string>()
  for (const { mine, thread, ts } of feed.messages) {
    // The newest first: the first of mine in a thread is my last there.
    if (mine && !answered.has(thread)) answered.set(thread, ts)
  }
  const lines = feed.messages.map(
    (message): Line => ({
      _tag: "Message",
      id: message.id,
      ts: message.ts,
      message,
      waits:
        message.forMe !== null &&
        waiting.has(message.thread) &&
        message.ts > (answered.get(message.thread) ?? ""),
    }),
  )
  switch (show) {
    case "all":
      return lines
    case "followed":
      return lines.filter(
        (one) => one._tag === "Message" && feed.channels[one.message.channel]?.followed === true,
      )
    case "mine":
      return lines.filter((one) => one._tag === "Message" && one.message.mine)
    case "forMe": {
      const asking = lines.filter((one) => one._tag === "Message" && one.waits)
      const heard = new Set(
        asking.flatMap((one) => (one._tag === "Message" ? [one.message.thread] : [])),
      )
      const before = feed.waiting.flatMap(
        ({ id, channel, from, askedTs }): ReadonlyArray<Line> =>
          heard.has(id)
            ? []
            : [{ _tag: "Asked", id: `asked:${id}`, ts: askedTs, channel, thread: id, from }],
      )
      return [...asking, ...before].toSorted((a, b) => (a.ts < b.ts ? 1 : -1))
    }
  }
}

export interface Shown {
  readonly lines: ReadonlyArray<Line>
  readonly gaps: Feed["gaps"]
  /** How many came since I left the top. */
  readonly fresh: number
}

/**
 * What the page draws. `held` is the feed as it was when I left the top of the page: what came since
 * is counted and not drawn, so that nothing moves under my eyes. What is deleted or answered still
 * leaves.
 */
export const shownOf = (feed: Feed, held: Feed | null, show: Show): Shown => {
  const lines = linesOf(feed, show)
  if (held === null) return { lines, gaps: feed.gaps, fresh: 0 }
  const known = new Set(linesOf(held, show).map((one) => one.id))
  const kept = lines.filter((one) => known.has(one.id))
  const cuts = new Set(held.gaps.map((one) => one.to))
  return {
    lines: kept,
    gaps: feed.gaps.filter((one) => cuts.has(one.to)),
    fresh: lines.length - kept.length,
  }
}

type Gaps = Feed["gaps"]

/** The lines cut where Slack may have been missed. */
export interface Stretches {
  /** The stretch of each line, by its id. A stretch keeps its name as lines and gaps come. */
  readonly of: ReadonlyMap<string, string>
  /** The gaps drawn above each stretch, by its name. */
  readonly above: ReadonlyMap<string, Gaps>
  /** Those older than every line. */
  readonly after: Gaps
}

export const stretchesOf = (lines: ReadonlyArray<Line>, gaps: Gaps): Stretches => {
  const of = new Map<string, string>()
  const above = new Map<string, Gaps>()
  let left = gaps
  for (const { id, ts } of lines) {
    const at = msOfTs(ts)
    // What was read again of a gap was written during it: it comes under its line.
    const below = left.filter((one) => one.to <= at)
    const name = String(below[0]?.to ?? "first")
    of.set(id, name)
    if (!above.has(name)) above.set(name, left.slice(0, left.length - below.length))
    left = below
  }
  return { of, above, after: left }
}

/** What was heard of the thread of `message`, the oldest first; none when it is alone. */
export const threadOf = (feed: Feed, message: FeedMessage): ReadonlyArray<FeedMessage> => {
  const all = feed.messages.filter((one) => one.thread === message.thread)
  return all.length < 2 ? [] : all.toReversed()
}

/** The address of a message in Slack; `null` when the workspace has none that opens. */
export const slackUrlOf = (
  space: Pick<Space, "url"> | null,
  at: { readonly channel: string; readonly ts: string; readonly thread: string },
): string | null => {
  if (space === null || !URL.canParse(space.url)) return null
  const { protocol, origin } = new URL(space.url)
  if (protocol !== "https:" && protocol !== "http:") return null
  const url = new URL(`/archives/${at.channel}/p${at.ts.replace(".", "")}`, origin)
  const thread = at.thread.slice(at.channel.length + 1)
  if (thread !== at.ts) {
    url.searchParams.set("thread_ts", thread)
    url.searchParams.set("cid", at.channel)
  }
  return url.href
}

/**
 * The menu's badge: how many threads wait for me. None unless Slack is heard live, as the page's own
 * line says it: a count that nothing keeps true is not shown.
 */
export const badgeOf = (
  feed: Pick<Feed, "waiting"> | null,
  status: Pick<DataSourceStatus, "live"> | undefined,
  channel: Pick<ChannelStatus, "state"> | null,
): NavBadge | null =>
  feed === null || feed.waiting.length === 0 || channel?.state !== "open" || status?.live !== true
    ? null
    : { count: feed.waiting.length, tone: "waiting" }
