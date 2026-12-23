import type { Run } from "@daive/sdk/contracts"
import { Option, Schema } from "effect"
import { msOfTs, REPLIES_MAX, type Watch, type WatchReply } from "../../shared/index.ts"
import type { Reference } from "./feed.ts"
import { withoutUnseen } from "./inert.ts"

/** What a run of a channel's agent changes of my watch of it (pure). */

/** A run of the agent that ended well, once it started. */
export interface EndedRun {
  readonly id: string
  readonly startedAt: number
  readonly outputs: Run["outputs"]
}

const Proposed = Schema.Array(
  Schema.Struct({ thread: Schema.String, body: Schema.String, why: Schema.String }),
)
const decodeProposed = Schema.decodeUnknownOption(Proposed)

const THREAD_ID = /^([A-Z0-9]+):\d+\.\d+$/

/** Whether something was written in the thread of `reply` since its `at`, by me or not. */
const wroteSince = (
  reply: Pick<WatchReply, "thread" | "at">,
  heard: ReadonlyArray<Reference>,
  mine: boolean,
): boolean =>
  heard.some((one) => one.mine === mine && one.thread === reply.thread && msOfTs(one.ts) > reply.at)

/** Someone wrote in its thread since the run that proposed `reply` started, or since I dismissed it. */
export const hasMoved = (reply: WatchReply, heard: ReadonlyArray<Reference>): boolean =>
  wroteSince(reply, heard, false)

/** How many messages of `heard`, none of mine, the brief of `watch` was not made from. */
export const unreadOf = (
  { brief }: Pick<Watch, "brief">,
  heard: ReadonlyArray<Reference>,
): number =>
  new Set(
    heard.filter((one) => !one.mine && msOfTs(one.ts) > (brief?.readTo ?? 0)).map((one) => one.ts),
  ).size

/** Without the replies proposed to threads I answered since. The same watch when there is none. */
export const withoutAnswered = (watch: Watch, heard: ReadonlyArray<Reference>): Watch => {
  const replies = watch.replies.filter(
    (one) => one.state !== "proposed" || !wroteSince(one, heard, true),
  )
  return replies.length === watch.replies.length ? watch : { ...watch, replies }
}

/** The watch once I dismissed its reply `id`, at `now`: what was written before does not bring it back. */
export const withDismissed = (watch: Watch, id: string, now: number): Watch => ({
  ...watch,
  replies: watch.replies.map((one) =>
    one.id === id && one.state === "proposed" ? { ...one, at: now, state: "dismissed" } : one,
  ),
})

/**
 * The replies the run proposes to threads of the channel, one per thread, without the characters I
 * could not see in the field.
 */
const proposedBy = (channel: string, run: EndedRun): ReadonlyArray<WatchReply> => {
  const all = Option.getOrElse(decodeProposed(run.outputs.replies), () => [])
  const seen = new Set<string>()
  return all.flatMap(({ thread, body: written, why }, n) => {
    const body = withoutUnseen(written)
    if (THREAD_ID.exec(thread)?.[1] !== channel || body.trim() === "" || seen.has(thread)) return []
    seen.add(thread)
    return [
      { id: `${run.id}-${n}`, thread, body, why, at: run.startedAt, state: "proposed" as const },
    ]
  })
}

/**
 * The replies `after` proposes that I was not told of with `before`: one to a thread where a reply
 * was proposed already, and nobody wrote since, says nothing new.
 */
export const newlyProposed = (
  before: Watch,
  after: Watch,
  heard: ReadonlyArray<Reference>,
): ReadonlyArray<WatchReply> => {
  const known = before.replies.filter((one) => one.state === "proposed")
  return after.replies.filter(
    (one) =>
      one.state === "proposed" &&
      !known.some(
        (held) => held.id === one.id || (held.thread === one.thread && !hasMoved(held, heard)),
      ),
  )
}

/** `replies`, at most those a watch keeps: those I am done with go first, then the oldest. */
const kept = (replies: ReadonlyArray<WatchReply>): ReadonlyArray<WatchReply> => {
  const isProposed = (one: WatchReply) => one.state === "proposed"
  const stay = new Set(
    [...replies.filter(isProposed), ...replies.filter((one) => !isProposed(one))].slice(
      0,
      REPLIES_MAX,
    ),
  )
  return replies.filter((one) => stay.has(one))
}

/**
 * The watch once I sent `reply`, at `now`, as it was or as I corrected it: it is kept as sent, even
 * when what I wrote was heard first and had it leave. What was written before does not bring it back.
 */
export const withSent = (watch: Watch, reply: WatchReply, now: number): Watch => {
  const sent = { ...reply, at: now, state: "sent" as const }
  const isHeld = watch.replies.some((one) => one.id === reply.id)
  return {
    ...watch,
    replies: isHeld
      ? watch.replies.map((one) => (one.id === reply.id ? sent : one))
      : kept([sent, ...watch.replies]),
  }
}

/**
 * The watch once `run` gave its brief, at `now`: the brief before it is kept to say what changed, and
 * what was written since the run started is still to be read, even if the run did read it. A reply
 * takes the place of the one proposed to the same thread; one I dismissed or sent does not come
 * back while nobody wrote there. `null` when the run is not newer than the brief, or gave none.
 */
export const withBrief = (
  watch: Watch,
  run: EndedRun,
  heard: ReadonlyArray<Reference>,
  now: number,
): Watch | null => {
  const { brief, channel } = watch
  const { summary } = run.outputs
  if (typeof summary !== "string" || summary.trim() === "") return null
  if (brief !== null && run.startedAt <= brief.readTo) return null
  const isDone = (one: WatchReply) =>
    watch.replies.some(
      (held) => held.state !== "proposed" && held.thread === one.thread && !hasMoved(held, heard),
    )
  const proposed = proposedBy(channel, run).filter((one) => !isDone(one))
  const threads = new Set(proposed.map((one) => one.thread))
  const before = watch.replies.filter((one) => one.state !== "proposed" || !threads.has(one.thread))
  return withoutAnswered(
    {
      ...watch,
      brief: {
        text: summary,
        before: brief?.text ?? null,
        at: now,
        run: run.id,
        readTo: run.startedAt,
      },
      replies: kept([...proposed, ...before]),
    },
    heard,
  )
}
