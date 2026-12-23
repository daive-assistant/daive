import {
  type AutomationsView,
  admit,
  type HoldReason,
  isEnded,
  type QueueView,
  type RuleView,
  type RunSummary,
  ruleKeyOf,
  type Text,
} from "@daive/sdk/contracts"
import { type Feed, type FollowProblem, SlackPlugin, type WatchView } from "../../shared/index.ts"

/** Where a channel I follow stands, as its page and the strip say it (pure). */

/** The first of these that holds, in this order. */
export type WatchStatus =
  /** I am in the channel no more: nothing of it is heard. */
  | { readonly _tag: "Left" }
  /** Its agent is not known to Daive now. */
  | { readonly _tag: "AgentGone" }
  /** Its agent was changed since I picked it, and cannot follow a channel any more. */
  | { readonly _tag: "AgentUnfit"; readonly problem: FollowProblem }
  /** Its agent reads what came: `count` messages, when it is known. */
  | { readonly _tag: "Reading"; readonly run: string; readonly count: number | null }
  /** A reading waits: for me, or for the reason the queue gives; `count` messages wait with it. */
  | {
      readonly _tag: "Held"
      readonly run: string
      readonly forMe: boolean
      /** `null` for one about to start, and while the queue is read. */
      readonly reason: HoldReason | null
      readonly count: number
    }
  /** The last reading was cut: nothing more is read until I resume or stop it. */
  | { readonly _tag: "Cut"; readonly run: string }
  | { readonly _tag: "Paused" }
  /** The core refused to start the last reading, for what `note` says: what came was not read. */
  | { readonly _tag: "Skipped"; readonly note: Text | null }
  /** The last reading failed: the brief is the one before. */
  | { readonly _tag: "Failed"; readonly run: string }
  /** What came waits for the channel to be quiet. */
  | { readonly _tag: "Gathering"; readonly count: number }
  /** `count` messages are not in the brief, and nothing is to read them until someone writes again. */
  | { readonly _tag: "Unread"; readonly count: number }
  | { readonly _tag: "UpToDate" }

/** What the core says of a channel's automation; each `undefined` while it is read. */
export interface WatchAround {
  /** `null` when it is not there. */
  readonly rule: RuleView | null | undefined
  readonly firings: AutomationsView["firings"]
  /** The runs of its rule. */
  readonly runs: ReadonlyArray<RunSummary> | undefined
  readonly queue: QueueView | null
  /** Why its agent cannot follow a channel, `null` when it can or is not known. */
  readonly problem: FollowProblem | null
  /** Whether Slack said where I am: before, a channel without a name is not one I left. */
  readonly placed: boolean
  readonly now: number
}

const lastOf = (runs: ReadonlyArray<RunSummary>): RunSummary | undefined =>
  runs.reduce<RunSummary | undefined>(
    (last, one) => (last === undefined || one.createdAt > last.createdAt ? one : last),
    undefined,
  )

/** How many messages the run `run` was started for; `null` when the core tells it no more. */
export const countOf = (firings: AutomationsView["firings"], run: string): number | null => {
  const firing = firings.find((one) => one.run === run && one.status !== "skipped")
  return firing === undefined ? null : (firing.gathered ?? 1)
}

const firedBy = ({ owner, rule }: AutomationsView["firings"][number]): string =>
  ruleKeyOf({ owner, id: rule })

/** `null` while it is not known. */
export const statusOf = (
  watch: Pick<WatchView, "name" | "paused" | "unread">,
  { rule, firings, runs, queue, problem, placed, now }: WatchAround,
): WatchStatus | null => {
  if (placed && watch.name === null) return { _tag: "Left" }
  if (rule === undefined || runs === undefined) return null
  if (rule !== null && rule.sight === null) return { _tag: "AgentGone" }
  if (problem !== null) return { _tag: "AgentUnfit", problem }
  const gathering = rule?.held ?? 0
  // Those of a time I followed the channel before say nothing of now.
  const since = rule?.createdAt ?? 0
  const last = lastOf(runs.filter((one) => one.createdAt >= since))
  if (last !== undefined && !isEnded(last.status)) {
    const run = last.id
    if (last.status === "interrupted") return { _tag: "Cut", run }
    if (last.status === "waiting" && last.waitingForMe) {
      return { _tag: "Held", run, forMe: true, reason: null, count: gathering }
    }
    if (last.status !== "queued") return { _tag: "Reading", run, count: countOf(firings, run) }
    const reason = queue === null ? null : (admit(queue.state, now).held.get(run)?.[0] ?? null)
    return {
      _tag: "Held",
      run,
      forMe: reason === null ? last.hold?.approval === true : reason._tag === "Approval",
      reason,
      count: gathering + (countOf(firings, run) ?? 0),
    }
  }
  if (watch.paused) return { _tag: "Paused" }
  // The newest first.
  const firing = firings.find((one) => rule !== null && ruleKeyOf(rule) === firedBy(one))
  if (firing?.status === "skipped" && firing.at >= Math.max(since, last?.createdAt ?? 0)) {
    return { _tag: "Skipped", note: firing.note }
  }
  if (last?.status === "failed") return { _tag: "Failed", run: last.id }
  if (gathering > 0) return { _tag: "Gathering", count: gathering }
  // Those of a reading I stopped, or written during a pause: no one holds them any more.
  return watch.unread > 0 ? { _tag: "Unread", count: watch.unread } : { _tag: "UpToDate" }
}

/**
 * What holds the channel from being read by itself, beside its status: I did not let it start
 * alone, what I allowed changed since, or it runs as a dry run, whose brief is not kept. `null`
 * when it starts alone, and while it is not known.
 */
export const startOf = (rule: RuleView | null | undefined): "ask" | "changed" | "shadow" | null => {
  if (rule == null || rule.sight === null) return null
  return rule.standing === "alone" || rule.standing === "unknown" ? null : rule.standing
}

export const ruleOfChannel = (
  view: AutomationsView | null,
  channel: string,
): RuleView | null | undefined =>
  view === null
    ? undefined
    : (view.rules.find(
        (one) => ruleKeyOf(one) === ruleKeyOf({ owner: SlackPlugin.id, id: channel }),
      ) ?? null)

/** The replies Claude proposes and that I neither sent nor dismissed. */
export const proposedOf = (watch: Pick<WatchView, "replies">): WatchView["replies"] =>
  watch.replies.filter((one) => one.state === "proposed")

/**
 * Who the reply in `thread` answers: the one who waits for me there, else the last one heard there
 * but me, by their id; `null` when Daive does not know.
 */
export const answeredBy = (
  feed: Pick<Feed, "messages" | "waiting">,
  thread: string,
): string | null =>
  feed.waiting.find((one) => one.id === thread)?.from ??
  feed.messages.find((one) => one.thread === thread && !one.mine && one.from !== null)?.from ??
  null

/** How a channel is written: a private one without its `#`, as Slack does. */
export const channelLabel = (one: { readonly name: string; readonly private?: boolean }): string =>
  one.private === true ? one.name : `#${one.name}`

/** What a channel I follow is called: the one it had when I left it, its id when nobody knows. */
export const nameOf = (
  watch: Pick<WatchView, "channel" | "name">,
  place: { readonly name: string; readonly private: boolean } | undefined,
  rule: Pick<RuleView, "name"> | undefined,
): string =>
  place !== undefined
    ? channelLabel(place)
    : watch.name === null
      ? (rule?.name ?? watch.channel)
      : channelLabel({ name: watch.name })
