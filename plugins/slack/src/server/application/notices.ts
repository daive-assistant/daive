import type { Refused } from "@daive/sdk/contracts"
import { Notifications } from "@daive/sdk/server"
import { Effect } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import {
  channelRoute,
  isWaiting,
  SlackPlugin,
  type ThreadEvent,
  threadRoute,
} from "../../shared/index.ts"
import type { SlackFeed } from "./feed.ts"

/**
 * What the plugin tells me: someone asks me something in a thread, both off until I turn them on
 * since Slack rings already, and a reply is proposed. By references only, the channel by its name:
 * never who wrote nor a word of theirs, since a notification is kept in a file and may show on a
 * locked screen. A refusal is logged, and stops nothing.
 */
export interface Notices {
  /** The thread `id` was asked something, as `name` says: told while it still waits for me. */
  readonly asked: (name: Exclude<ThreadEvent, "answered">, id: string) => Effect.Effect<void>
  /** `count` replies are newly proposed in a channel I follow. */
  readonly proposed: (channel: string, count: number) => Effect.Effect<void>
}

const logged = <A>(sent: Effect.Effect<A, Refused>): Effect.Effect<void> =>
  sent.pipe(
    Effect.asVoid,
    Effect.catch(({ message }) => Effect.logWarning("A notification was refused", message)),
  )

export const makeNotices = (
  feed: Pick<SlackFeed, "now">,
): Effect.Effect<Notices, never, Notifications> =>
  Effect.gen(function* () {
    const notifications = yield* Notifications

    /** Its name; its id for one Slack does not say I am in. */
    const nameOf = (channel: string) =>
      Effect.map(feed.now, ({ place }) => place?.channels.get(channel)?.name ?? channel)

    return {
      asked: (name, id) =>
        Effect.gen(function* () {
          const thread = (yield* feed.now).threads.get(id)
          // I answered meanwhile, or the message is gone: there is nothing left to tell.
          if (thread === undefined || !isWaiting(thread)) return
          const channel = yield* nameOf(thread.channel)
          yield* logged(
            notifications.notify(SlackPlugin.events.thread[name], {
              title: M.text(`told.${name}.title`, { channel }),
              href: threadRoute(id),
              // One per thread: what is asked last takes the place of what was.
              key: id,
              id,
            }),
          )
        }),
      proposed: (channel, count) =>
        Effect.gen(function* () {
          const params = { count, channel: yield* nameOf(channel) }
          yield* logged(
            notifications.notify(SlackPlugin.notices.replyProposed, {
              title: M.text("told.proposed.title", params),
              href: channelRoute(channel),
              key: `proposed:${channel}`,
            }),
          )
        }),
    }
  })
