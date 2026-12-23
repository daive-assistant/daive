import { Schema } from "effect"
import {
  type CursorRow,
  type Feed,
  type FeedChannel,
  type FeedMessage,
  isWaiting,
  MESSAGES_MAX,
  msOfTs,
  type ThreadEvent,
  ThreadRow,
  threadIdOf,
  tsOfThreadId,
} from "../../shared/index.ts"
import type { Deleted, Edited, Said, Written } from "./message.ts"
import { channelsNamedIn, reasonOf } from "./reason.ts"
import { afterDeleted, afterWritten, KEPT_MS } from "./thread.ts"

/**
 * What the live connection told, in memory (pure): the last messages with their words, the threads
 * that concern me, and what the store has not been told yet, which is references only.
 */

/** The gaps kept, at most, and the shortest one worth saying. */
const GAPS_MAX = 20
const GAP_MS = 30_000

/**
 * What waits for the store, at most: past it, the store has been out of reach for long (the vault
 * is locked, Slack refuses the token), and the oldest goes.
 */
export const INTENTS_MAX = 2_000

/** The messages deleted that are remembered, at most. */
const DELETED_MAX = 500

/** Where I am, who I am there, and the channels I am in. */
export interface Place {
  readonly space: CursorRow["space"]
  readonly me: CursorRow["me"]
  readonly channels: ReadonlyMap<string, FeedChannel>
}

/** What a message changed, that the store does not have yet. */
export interface Intent {
  readonly channel: string
  /** The `ts` of the message written; `null` when one was deleted. */
  readonly ts: string | null
  /** The thread whose row it changed. */
  readonly thread: string | null
  /** The message itself, to be told since I follow its channel: who and where, never a word. */
  readonly message: {
    /** The thread it is in, whether or not that thread has a row. */
    readonly thread: string
    readonly from: string | null
    readonly mine: boolean
    readonly bot: boolean
    readonly forMe: boolean
    /** `<channel>:<ts>`: what names the occurrence. */
    readonly key: string
  } | null
  readonly event: {
    readonly name: ThreadEvent
    readonly from: string | null
    readonly private: boolean
    /** `<channel>:<ts>` of the message: what names the occurrence. */
    readonly key: string
  } | null
}

export interface FeedState {
  /** `null` until Slack said it: what is heard before is not known to be mine, and is dropped. */
  readonly place: Place | null
  readonly messages: ReadonlyArray<FeedMessage>
  /** The last messages deleted, by id: one read again just before it went does not come back. */
  readonly deleted: ReadonlySet<string>
  /** Every thread that concerns me, as the last message left it: ahead of the store's rows. */
  readonly threads: ReadonlyMap<string, ThreadRow>
  readonly people: ReadonlyMap<string, string>
  readonly gaps: Feed["gaps"]
  readonly heardAt: number | null
  readonly intents: ReadonlyArray<Intent>
  /** The gap of what will not be told, while the store is out of reach: one of `gaps`. */
  readonly untold: Feed["gaps"][number] | null
}

export const NOTHING: FeedState = {
  place: null,
  messages: [],
  deleted: new Set(),
  threads: new Map(),
  people: new Map(),
  gaps: [],
  heardAt: null,
  intents: [],
  untold: null,
}

/** Slack said something: until now, nothing was missed. */
export const alive = (state: FeedState, now: number): FeedState => ({ ...state, heardAt: now })

/** The connection opened: what Slack said since it was last heard may be missed. */
export const opened = (state: FeedState, now: number): FeedState => {
  const { heardAt } = state
  const gaps =
    heardAt !== null && now - heardAt >= GAP_MS
      ? [{ from: heardAt, to: now }, ...state.gaps].slice(0, GAPS_MAX)
      : state.gaps
  return { ...state, gaps, heardAt: now }
}

/**
 * Slack said where I am. Another space, or someone else there, has nothing of what was held, and a
 * channel I left takes its messages with it.
 */
export const placed = (state: FeedState, place: Place): FeedState => {
  const { place: before } = state
  const same =
    before === null || (before.space.id === place.space.id && before.me.id === place.me.id)
  if (!same) return { ...NOTHING, place }
  const messages = state.messages.filter((one) => one.direct || place.channels.has(one.channel))
  return {
    ...state,
    messages: messages.length === state.messages.length ? state.messages : messages,
    place,
  }
}

/** Without the threads where nothing moved for 14 days, nor those of a channel I left. */
export const withoutPastThreads = (state: FeedState, now: number): FeedState => {
  const threads = new Map(
    [...state.threads].filter(
      ([, { channel, lastTs }]) =>
        now - msOfTs(lastTs) < KEPT_MS && state.place?.channels.has(channel) === true,
    ),
  )
  return threads.size === state.threads.size ? state : { ...state, threads }
}

/** A message of a channel, by reference: never a word of it. */
export interface Reference {
  /** The thread it is in, its own when it starts one. */
  readonly thread: string
  readonly ts: string
  readonly mine: boolean
}

/**
 * What is known to have been written in `channel`: what is in memory, and `told`, what the events
 * kept of it, which outlive a restart.
 */
export const referencesOf = (
  { messages }: Pick<FeedState, "messages">,
  channel: string,
  told: ReadonlyArray<Reference>,
): ReadonlyArray<Reference> => [...told, ...messages.filter((one) => one.channel === channel)]

/**
 * The threads of `channel` known to have moved, the last to move first: those that concern me, those
 * of the messages in memory, and those of `told`, what the events kept of the channel. Its history
 * says nothing of an old one.
 */
export const movedThreadsOf = (
  { threads, messages }: Pick<FeedState, "threads" | "messages">,
  channel: string,
  told: ReadonlyArray<Reference>,
): ReadonlyArray<{ readonly ts: string; readonly lastTs: string }> => {
  const last = new Map<string, string>()
  for (const [id, row] of threads) if (row.channel === channel) last.set(id, row.lastTs)
  for (const one of referencesOf({ messages }, channel, told)) {
    if (one.thread === threadIdOf(channel, one.ts)) continue
    if (one.ts > (last.get(one.thread) ?? "")) last.set(one.thread, one.ts)
  }
  return Array.from(last, ([id, lastTs]) => ({ ts: tsOfThreadId(id), lastTs })).toSorted((a, b) =>
    a.lastTs < b.lastTs ? 1 : -1,
  )
}

/** What was written in the store is no longer to write. */
export const withoutIntents = (state: FeedState, written: ReadonlySet<Intent>): FeedState =>
  written.size === 0
    ? state
    : { ...state, intents: state.intents.filter((one) => !written.has(one)), untold: null }

/**
 * The state with no more to write than `INTENTS_MAX`. What tells nothing goes first: its rows are
 * written whole once the store is there again. Then the oldest goes, and the feed says so as a gap,
 * one that grows: a channel I follow is read again from before it, and is told then; what happened
 * elsewhere is not, though its thread still waits for me.
 */
export const bounded = (state: FeedState): FeedState => {
  if (state.intents.length <= INTENTS_MAX) return state
  const tells = (one: Intent) => one.message !== null || one.event !== null
  const silent = state.intents.findIndex((one) => !tells(one))
  const at = Math.max(silent, 0)
  const gone = state.intents[at]
  const intents = state.intents.toSpliced(at, 1)
  const key = gone?.message?.key ?? gone?.event?.key
  if (key === undefined) return { ...state, intents }
  const { untold: before } = state
  const when = msOfTs(tsOfThreadId(key))
  const untold = {
    from: Math.min(before?.from ?? when, when),
    to: Math.max(before?.to ?? when, when),
  }
  const gaps = [untold, ...state.gaps.filter((one) => one !== before)]
    .toSorted((a, b) => b.to - a.to)
    .slice(0, GAPS_MAX)
  return { ...state, intents, untold, gaps }
}

const withThread = (state: FeedState, id: string, row: ThreadRow | null): FeedState => {
  if (row === null && !state.threads.has(id)) return state
  const threads = new Map(state.threads)
  if (row === null) threads.delete(id)
  else threads.set(id, row)
  return { ...state, threads }
}

/** The messages with one more, by when they were written. */
const withMessage = (
  messages: ReadonlyArray<FeedMessage>,
  message: FeedMessage,
): ReadonlyArray<FeedMessage> => {
  const at = messages.findIndex((one) => one.ts <= message.ts)
  const place = at === -1 ? messages.length : at
  return [...messages.slice(0, place), message, ...messages.slice(place)].slice(0, MESSAGES_MAX)
}

const NO_CHANNEL: ReadonlySet<string> = new Set()

/** What was said once heard: the state after it, and what of it the store is to be told. */
export interface Heard {
  readonly state: FeedState
  /** `null` when the store has nothing to learn of it. */
  readonly intent: Intent | null
}

/** `said`, as a page shows it. */
const messageOf = (said: Written, me: string, forMe: FeedMessage["forMe"]): FeedMessage => {
  const { channel, ts, from } = said
  const mine = from === me
  return {
    id: threadIdOf(channel, ts),
    channel,
    ts,
    thread: threadIdOf(channel, said.thread ?? ts),
    reply: said.thread !== null,
    from,
    as: mine ? null : said.as,
    mine,
    bot: said.app && !mine,
    direct: said.direct,
    forMe,
    text: said.text,
    files: said.files,
    edited: false,
  }
}

const written = (state: FeedState, place: Place, said: Written, followed: boolean): Heard => {
  const { channel, ts, direct, from } = said
  const id = threadIdOf(channel, ts)
  const where = place.channels.get(channel)
  // A channel I am not in, a message Slack delivered twice, or one deleted while it was read again.
  if (
    (!direct && where === undefined) ||
    state.deleted.has(id) ||
    state.messages.some((one) => one.id === id)
  ) {
    return { state, intent: null }
  }
  const thread = threadIdOf(channel, said.thread ?? ts)
  const held = state.threads.get(thread)
  const mine = from === place.me.id
  const parentIsMe = said.thread !== null && said.parent === place.me.id
  // One read again, or late: the row already says what it changed, and whether I had written in
  // the thread by then is no longer known.
  const isNew = held === undefined || ts > held.lastTs || ts === held.askedTs
  const forMe = direct
    ? null
    : reasonOf({
        mine,
        text: said.text,
        inMyThread: said.thread !== null && isNew && (held?.wroteIn === true || parentIsMe),
        me: place.me.id,
      })
  const message = messageOf(said, place.me.id, forMe)
  const { bot } = message
  const messages = withMessage(state.messages, message)
  // A direct message is seen, and nothing of it is kept.
  if (where === undefined) return { state: { ...state, messages }, intent: null }
  const after = afterWritten(held, {
    channel,
    ts,
    from,
    mine,
    forMe,
    parentIsMe,
    outside: where.shared,
  })
  const intent: Intent = {
    channel,
    ts,
    thread: after.row === null ? null : thread,
    message: followed ? { thread, from, mine, bot, forMe: forMe !== null, key: id } : null,
    event: after.event === null ? null : { ...after.event, private: where.private, key: id },
  }
  return {
    state: {
      ...withThread(state, thread, after.row),
      messages,
      intents: [...state.intents, intent],
    },
    intent,
  }
}

const edited = (state: FeedState, { channel, ts, text, files }: Edited): Heard => {
  const id = threadIdOf(channel, ts)
  if (!state.messages.some((one) => one.id === id)) return { state, intent: null }
  const messages = state.messages.map((one) =>
    // Slack says so too when it adds the preview of a link, which edits nothing.
    one.id === id ? { ...one, text, files, edited: one.edited || one.text !== text } : one,
  )
  return { state: { ...state, messages }, intent: null }
}

const deleted = (
  before: FeedState,
  place: Place,
  { channel, ts, thread, repliesStay }: Deleted,
): Heard => {
  const id = threadIdOf(channel, ts)
  // Held or not: a channel I follow may be giving it as it is read again.
  const state = place.channels.has(channel)
    ? { ...before, deleted: new Set([...before.deleted, id].slice(-DELETED_MAX)) }
    : before
  const messages = state.messages.filter((one) => one.id !== id)
  // Not told yet, it is told no more.
  const intents = state.intents.map((one) =>
    one.channel === channel && one.ts === ts ? { ...one, message: null, event: null } : one,
  )
  const next = messages.length === state.messages.length ? state : { ...state, messages, intents }
  const threadId = threadIdOf(channel, thread ?? ts)
  const held = state.threads.get(threadId)
  if (held === undefined) return { state: next, intent: null }
  const asked = messages.find(
    (one) => one.thread === threadId && one.forMe !== null && one.ts > (held.answeredTs ?? ""),
  )
  const row = afterDeleted(held, { ts, startsIt: thread === null, repliesStay }, asked)
  if (row === held) return { state: next, intent: null }
  const intent: Intent = { channel, ts: null, thread: threadId, message: null, event: null }
  return {
    state: { ...withThread(next, threadId, row), intents: [...next.intents, intent] },
    intent,
  }
}

/**
 * The state once `said` is heard, `followed` the channels I follow then: a message there is to be
 * told. What comes before Slack said where I am is dropped.
 */
export const heard = (
  state: FeedState,
  said: Said,
  followed: ReadonlySet<string> = NO_CHANNEL,
): Heard => {
  const { place } = state
  if (place === null) return { state, intent: null }
  switch (said._tag) {
    case "Written":
      return written(state, place, said, followed.has(said.channel))
    case "Edited":
      return edited(state, said)
    case "Deleted":
      return deleted(state, place, said)
  }
}

/**
 * The state once the whole thread `id` was read (`said`, the oldest first), and its messages as a
 * page shows them. Read whole, it says who waits for me there even when Daive was not listening: its
 * row is told to the store, and nothing of it is news. One that does not concern me has no row, nor
 * has one where nothing moved for 14 days.
 */
export const threadRead = (
  state: FeedState,
  id: string,
  said: ReadonlyArray<Written>,
  now: number,
): { readonly state: FeedState; readonly messages: ReadonlyArray<FeedMessage> } => {
  const { place } = state
  const messages: Array<FeedMessage> = []
  const held = state.threads.get(id)
  let row = held
  let wroteIn = false
  for (const one of said) {
    const where = place?.channels.get(one.channel)
    if (!place || !where || state.deleted.has(threadIdOf(one.channel, one.ts))) continue
    const mine = one.from === place.me.id
    const parentIsMe = one.thread !== null && one.parent === place.me.id
    const inMyThread = one.thread !== null && (wroteIn || parentIsMe)
    const forMe = reasonOf({ mine, text: one.text, inMyThread, me: place.me.id })
    wroteIn ||= mine
    messages.push(messageOf(one, place.me.id, forMe))
    const { channel, ts, from } = one
    const outside = where.shared
    row =
      afterWritten(row, { channel, ts, from, mine, forMe, parentIsMe, outside }).row ?? undefined
  }
  if (row === undefined || now - msOfTs(row.lastTs) >= KEPT_MS) return { state, messages }
  if (held !== undefined && sameRow(held, row)) return { state, messages }
  const intent: Intent = { channel: row.channel, ts: null, thread: id, message: null, event: null }
  return {
    state: { ...withThread(state, id, row), intents: [...state.intents, intent] },
    messages,
  }
}

const sameRow = Schema.toEquivalence(ThreadRow)

/** What the page is sent. */
export const feedOf = ({ place, messages, threads, people, gaps }: FeedState): Feed => {
  const waiting = [...threads]
    .flatMap(([id, row]) =>
      isWaiting(row) && row.askedTs !== null
        ? [{ id, channel: row.channel, from: row.from, askedTs: row.askedTs }]
        : [],
    )
    .toSorted((a, b) => (a.askedTs < b.askedTs ? 1 : -1))
  const shown = new Set([
    ...[...messages, ...waiting].map((one) => one.channel),
    ...messages.flatMap((one) => channelsNamedIn(one.text)),
  ])
  return {
    messages,
    waiting,
    gaps,
    people: Object.fromEntries(people),
    channels: Object.fromEntries([...(place?.channels ?? [])].filter(([id]) => shown.has(id))),
  }
}

/** Whether the pages are sent the same thing. */
export const isSameFeed = (a: FeedState, b: FeedState): boolean =>
  a.messages === b.messages &&
  a.deleted === b.deleted &&
  a.threads === b.threads &&
  a.gaps === b.gaps &&
  a.people === b.people &&
  a.place === b.place
