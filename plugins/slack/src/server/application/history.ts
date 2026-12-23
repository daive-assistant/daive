import type { Text } from "@daive/sdk/contracts"
import type { Connection, RemoteError } from "@daive/sdk/server"
import { Effect } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import { tsOfMs } from "../../shared/index.ts"
import type { SlackConnection, SlackWeb } from "../adapters/web.ts"
import { headOf, MessagesAnswer } from "../domain/answers.ts"
import { MISSING_SCOPE } from "../domain/errors.ts"
import { saidIn, type Written } from "../domain/message.ts"

/**
 * What was written in a channel, read again from Slack: for the channels I follow, after a cut, and
 * for Claude. The history of a channel holds no reply: those come thread by thread, from the
 * threads whose last reply is recent enough, each one request.
 */

const DAY_MS = 24 * 60 * 60_000

/**
 * What this machine's clock and Slack's may disagree by: a channel is read from as much before. What
 * is read twice is told once, and changes nothing of a brief.
 */
export const CLOCKS_MS = 2 * 60_000

/** How long before `since` a thread may have started for Slack to say, at once, that it moved. */
export const THREADS_FROM_MS = DAY_MS

/** The threads asked for at once. */
const AT_ONCE = 3

export interface Read {
  /** The oldest first, each once. */
  readonly messages: ReadonlyArray<Written>
  /** The messages known to be there and not read; `more`: there may be others. */
  readonly leftOut: number
  readonly more: boolean
}

export interface SlackHistory {
  /**
   * What was written in `channel` after `since` (epoch ms), the replies of its threads included:
   * of those started up to a day before, and of `olderThreads` (the `ts` of their first message).
   * `maxPages` of its history at most, and `maxThreads` of its threads, the last to move.
   */
  readonly since: (
    slack: SlackConnection,
    asked: {
      readonly channel: string
      readonly since: number
      readonly olderThreads: ReadonlyArray<string>
      readonly maxPages: number
      readonly maxThreads: number
    },
  ) => Effect.Effect<Read, RemoteError>
  /** A thread, from its first message; only what was written after `oldest` but for that one. */
  readonly thread: (
    slack: SlackConnection,
    channel: string,
    ts: string,
    oldest?: string,
  ) => Effect.Effect<Read, RemoteError>
}

/** Why Slack did not give a thread or a channel, `isPrivate` or not, in my words. */
export const unreadTextOf = (
  connection: Pick<Connection<SlackConnection>, "failedOf">,
  error: RemoteError,
  isPrivate: boolean,
): Text =>
  error.code === MISSING_SCOPE
    ? M.text("scope.missing", { scope: isPrivate ? "groups:history" : "channels:history" })
    : error.reason === "missing"
      ? M.text("thread.unseen")
      : connection.failedOf(error).message

/** Each message once, the oldest first: a reply shown in its channel too is in both lists. */
const ordered = (messages: ReadonlyArray<Written>): ReadonlyArray<Written> =>
  [...new Map(messages.map((one) => [one.ts, one])).values()].toSorted((a, b) =>
    a.ts < b.ts ? -1 : 1,
  )

/** The messages someone wrote among those Slack lists, which name no channel. */
const writtenOf = (channel: string, listed: ReadonlyArray<unknown>): ReadonlyArray<Written> =>
  listed.flatMap((one) => {
    const said = saidIn({ type: "message", ...(one as object), channel })
    return said?._tag === "Written" ? [said] : []
  })

export const makeHistory = (web: SlackWeb): SlackHistory => {
  const thread: SlackHistory["thread"] = (slack, channel, ts, oldest) =>
    Effect.gen(function* () {
      const { pages, truncated } = yield* web.pages(
        slack,
        "conversations.replies",
        { channel, ts, ...(oldest === undefined ? {} : { oldest }) },
        MessagesAnswer,
      )
      const written = writtenOf(
        channel,
        pages.flatMap((page) => page.messages),
      )
      // Whose thread it is, which each reply says on the live connection.
      const parent = written.find((one) => one.ts === ts)?.from ?? null
      return {
        messages: ordered(
          written.map((one) =>
            one.thread === null ? one : { ...one, parent: one.parent ?? parent },
          ),
        ),
        leftOut: 0,
        more: truncated,
      }
    })

  return {
    thread,
    since: (slack, { channel, since, olderThreads, maxPages, maxThreads }) =>
      Effect.gen(function* () {
        const from = tsOfMs(since)
        const threadsFrom = tsOfMs(since - THREADS_FROM_MS)
        const { pages, truncated } = yield* web.pages(
          slack,
          "conversations.history",
          { channel, oldest: threadsFrom },
          MessagesAnswer,
          { maxPages },
        )
        const listed = pages.flatMap((page) => page.messages)
        const moved = listed
          .flatMap((one) => headOf(one))
          .filter((one) => one.replies > 0 && (one.lastReply === null || one.lastReply > from))
          .toSorted((a, b) => ((a.lastReply ?? "~") < (b.lastReply ?? "~") ? 1 : -1))
        const older = olderThreads
          .filter((ts) => ts <= threadsFrom && !moved.some((one) => one.ts === ts))
          .map((ts) => ({ ts, replies: 0 }))
        const threads = [...moved, ...older]
        const replies = yield* Effect.forEach(
          threads.slice(0, maxThreads),
          ({ ts }) =>
            thread(slack, channel, ts, from).pipe(
              // Deleted since: there is nothing left of it to read.
              Effect.catchIf(
                ({ reason }) => reason === "missing",
                () => Effect.succeed<Read>({ messages: [], leftOut: 0, more: false }),
              ),
            ),
          { concurrency: AT_ONCE },
        )
        const messages = ordered([
          ...writtenOf(channel, listed),
          ...replies.flatMap((one) => one.messages),
        ]).filter((one) => one.ts > from)
        return {
          messages,
          leftOut: threads.slice(maxThreads).reduce((sum, one) => sum + one.replies, 0),
          more: truncated || threads.length > maxThreads || replies.some((one) => one.more),
        }
      }),
  }
}
