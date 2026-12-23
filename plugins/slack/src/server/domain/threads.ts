import {
  type FeedChannel,
  type FeedMessage,
  isWaiting,
  stateOf,
  type ThreadState,
  tsOfThreadId,
} from "../../shared/index.ts"
import type { FeedState } from "./feed.ts"

/** The threads Claude may read, a closed list, and what is known of each in memory (pure). */

/** A thread opened by its link. */
export interface OpenedThread {
  /** The workspace it is in: ids mean nothing in another one. */
  readonly space: string
  /** When I opened it, epoch ms. */
  readonly at: number
  /** What Slack gave of it last; `null` before the first time. */
  readonly read: ThreadRead | null
}

/** A thread read whole: every message of it, the oldest first. */
export interface ThreadRead {
  readonly id: string
  readonly messages: ReadonlyArray<FeedMessage>
  /** When, epoch ms. */
  readonly at: number
}

/** Everything the list is made of. */
export interface Known {
  readonly state: FeedState
  readonly opened: ReadonlyMap<string, OpenedThread>
  /** The channels I follow, by id, each with the workspace of its watch. */
  readonly followed: ReadonlyMap<string, string>
}

/** A thread of the list: who, where and how far, never a word of it. */
export interface Thread {
  readonly id: string
  readonly channel: string
  readonly where: FeedChannel
  readonly state: ThreadState
  /** Who asks me something there; `null` when nobody does. */
  readonly from: string | null
  /** Who wrote its first message, or asked me something there. */
  readonly by: string | null
  /** How many replies it has; `null` when it was not read from its first message. */
  readonly replies: number | null
  /** The address of its first message in Slack. */
  readonly url: string | null
  /** The workspace its channel is followed in. */
  readonly workspace: string | null
  /** The addresses its messages name, the last ones first. */
  readonly addresses: ReadonlyArray<string>
}

/** `<channel>:<ts>`; a channel's id, never a direct message's. */
const THREAD_ID = /^([CG][A-Z0-9]+):\d+\.\d+$/

/** The channel of the thread `id`, as someone gives it; `null` when no channel has such a thread. */
export const channelIn = (id: string): string | null => THREAD_ID.exec(id)?.[1] ?? null

/** The channel of a thread, from its id. */
export const channelOfThreadId = (id: string): string => id.slice(0, id.indexOf(":"))

/**
 * Whether Claude may read the thread `id`: it waits for me, is of a channel I follow, or I opened it.
 * Never one of a channel I am not in, which a direct message has none of.
 */
export const isOpen = ({ state, opened, followed }: Known, id: string): boolean => {
  const channel = channelOfThreadId(id)
  if (state.place?.channels.has(channel) !== true) return false
  const row = state.threads.get(id)
  return (row !== undefined && isWaiting(row)) || followed.has(channel) || opened.has(id)
}

/** Its messages in memory, the oldest first: as last read, then as heard since. */
export const messagesIn = (
  { messages, deleted }: Pick<FeedState, "messages" | "deleted">,
  id: string,
  read: ThreadRead | null,
): ReadonlyArray<FeedMessage> => {
  const all = new Map<string, FeedMessage>()
  for (const one of read?.messages ?? []) if (!deleted.has(one.id)) all.set(one.id, one)
  for (const one of messages) {
    if (one.thread !== id) continue
    // Read whole, the thread says better whether a message is for me.
    all.set(one.id, { ...one, forMe: all.get(one.id)?.forMe ?? one.forMe })
  }
  return [...all.values()].toSorted((a, b) => (a.ts < b.ts ? -1 : 1))
}

/** An address in a text, as Slack writes it: `<https://…>` or `<https://…|words>`. */
const ADDRESS = /<(https?:\/\/[^|>\s]+)(?:\|[^>]*)?>/g

/** The addresses a thread names at most, for the links to what they show. */
const ADDRESSES_MAX = 20

/** The addresses `messages` name, but those of Slack's own `space`: the last ones first. */
export const addressesIn = (
  messages: ReadonlyArray<Pick<FeedMessage, "text">>,
  space: string,
): ReadonlyArray<string> => {
  const own = URL.canParse(space) ? new URL(space).host : null
  const all = messages
    .flatMap(({ text }) => Array.from(text.matchAll(ADDRESS), ([, address]) => address ?? ""))
    .map((address) => address.replaceAll("&amp;", "&"))
    .filter((address) => URL.canParse(address) && new URL(address).host !== own)
  return [...new Set(all.toReversed())].slice(0, ADDRESSES_MAX)
}

/**
 * The threads of the list worth naming, the last to move first. Of a channel I follow, those someone
 * replied in, that concern me or that name an address: a message alone is no work.
 */
export const threadsOf = (known: Known): ReadonlyArray<Thread> => {
  const { state, opened, followed } = known
  const { place, threads, people } = state
  if (place === null) return []
  const heard = new Map<string, Array<FeedMessage>>()
  for (const one of state.messages) {
    if (!followed.has(one.channel)) continue
    heard.set(one.thread, [...(heard.get(one.thread) ?? []), one])
  }
  const active = [...heard].flatMap(([id, messages]) =>
    messages.some((one) => one.reply) || addressesIn(messages, place.space.url).length > 0
      ? [id]
      : [],
  )
  const last = (id: string, messages: ReadonlyArray<FeedMessage>) =>
    messages.at(-1)?.ts ?? threads.get(id)?.lastTs ?? tsOfThreadId(id)
  return [...new Set([...opened.keys(), ...threads.keys(), ...active])]
    .filter((id) => isOpen(known, id))
    .flatMap((id) => {
      const channel = channelOfThreadId(id)
      const where = place.channels.get(channel)
      if (where === undefined) return []
      const read = opened.get(id)?.read ?? null
      const messages = messagesIn(state, id, read)
      const row = threads.get(id)
      const first = messages.find((one) => one.id === id)
      const nameOf = (person: string | null | undefined) =>
        person ? (people.get(person) ?? null) : null
      const ts = tsOfThreadId(id)
      const thread: Thread = {
        id,
        channel,
        where,
        state: stateOf(row),
        from: nameOf(row?.from),
        by: first?.as ?? nameOf(first?.from) ?? nameOf(row?.from),
        replies: first === undefined ? null : messages.filter((one) => one.reply).length,
        url: addressOf(place.space.url, channel, ts),
        workspace: followed.get(channel) ?? null,
        addresses: addressesIn(messages, place.space.url),
      }
      return [{ thread, last: last(id, messages) }]
    })
    .toSorted((a, b) => (a.last < b.last ? 1 : -1))
    .map(({ thread }) => thread)
}

/** The address in Slack of the message `ts` of `channel`. */
export const addressOf = (space: string, channel: string, ts: string): string | null =>
  URL.canParse(space) ? new URL(`/archives/${channel}/p${ts.replace(".", "")}`, space).href : null

/** The messages of a thread shown at once, at most. */
export const SHOWN_MAX = 200

/** The first of `messages` and the last ones, and how many are left out. */
export const shownOf = (messages: ReadonlyArray<FeedMessage>) => ({
  messages:
    messages.length <= SHOWN_MAX
      ? messages
      : [...messages.slice(0, 1), ...messages.slice(1 - SHOWN_MAX)],
  leftOut: Math.max(0, messages.length - SHOWN_MAX),
})
