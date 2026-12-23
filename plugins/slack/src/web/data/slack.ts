import {
  channelAtom,
  DaiveClient,
  keepById,
  type NavBadge,
  pluginClient,
  sourceStatusAtom,
  watchAtom,
} from "@daive/sdk/web"
import { Schema } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  type Feed,
  FeedMessage,
  Feed as FeedSchema,
  SlackPlugin,
  SOCKET,
} from "../../shared/index.ts"
import { badgeOf } from "../model/feed.ts"

/** The client of the plugin's RPCs, on its own WebSocket. */
export const SlackClient = pluginClient(SlackPlugin)

/** Whether Slack is connected, as whom, and what the app may do: alive across pages. */
export const slackAtom = watchAtom(SlackClient, "WatchSlack", undefined).pipe(Atom.keepAlive)

const keepMessages = keepById(FeedMessage)
const samePeople = Schema.toEquivalence(FeedSchema.fields.people)
const sameChannels = Schema.toEquivalence(FeedSchema.fields.channels)

/** `next`, whose parts that did not change are those of before: only a row that changed is drawn. */
const keepFeed = (before: Feed | null, next: Feed): Feed =>
  before === null
    ? next
    : {
        ...next,
        messages: keepMessages(before.messages, next.messages),
        people: samePeople(before.people, next.people) ? before.people : next.people,
        channels: sameChannels(before.channels, next.channels) ? before.channels : next.channels,
      }

/** What happens in Slack, as it happens: alive across pages, the menu's badge counts in it. */
export const feedAtom = watchAtom(SlackClient, "WatchFeed", undefined, { keep: keepFeed }).pipe(
  Atom.keepAlive,
)

/** A thread, read again while its page shows. */
export const threadAtom = Atom.family((id: string) =>
  watchAtom(
    SlackClient,
    "WatchThread",
    { id },
    {
      keep: (before, next) =>
        before === null
          ? next
          : { ...next, messages: keepMessages(before.messages, next.messages) },
    },
  ),
)

/** Opens the thread of a link I pasted: its id. */
export const openThreadAtom = SlackClient.mutation("OpenThread")

/** How the reads of the source `live` go; none before the core said, or while no token is set. */
export const syncAtom = sourceStatusAtom(SlackPlugin, "live")

/** Where the live connection stands. */
export const socketAtom = channelAtom(SlackPlugin, SOCKET)

/** The menu's badge: how many threads wait for me, while Slack is heard live. */
export const waitingBadgeAtom = Atom.make((get): NavBadge | null => {
  const feed = get(feedAtom)
  return badgeOf(AsyncResult.isSuccess(feed) ? feed.value : null, get(syncAtom)[0], get(socketAtom))
})

/** Asks Slack again where I am: a channel I just joined is heard from then on. */
export const refreshAtom = DaiveClient.mutation("RefreshDataSource")

/** "Test connection", on the saved settings. */
export const checkAtom = DaiveClient.mutation("CheckPluginSettings")

/** The channels I follow, with where each stands: alive across pages, as the feed beside it. */
export const watchesAtom = watchAtom(SlackClient, "WatchWatches", undefined).pipe(Atom.keepAlive)

/** The channels I am in, to follow one. */
export const joinedAtom = watchAtom(SlackClient, "WatchJoinedChannels", undefined)

/** The last runs of a channel's automation. */
export const watchRunsAtom = Atom.family((channel: string) =>
  watchAtom(DaiveClient, "WatchRuns", { rule: { owner: SlackPlugin.id, id: channel }, limit: 5 }),
)

/** The queue, for why a reading waits. */
export const queueAtom = watchAtom(DaiveClient, "WatchQueue", undefined)

export const saveWatchAtom = SlackClient.mutation("SaveWatch")
export const pauseWatchAtom = SlackClient.mutation("PauseWatch")
export const removeWatchAtom = SlackClient.mutation("RemoveWatch")
export const dismissReplyAtom = SlackClient.mutation("DismissReply")
/** My gesture: a reply that leaves for Slack. */
export const sendReplyAtom = SlackClient.mutation("SendReply")
