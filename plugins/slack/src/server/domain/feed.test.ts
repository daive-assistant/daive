import { describe, expect, it } from "@effect/vitest"
import { isWaiting, MESSAGES_MAX } from "../../shared/index.ts"
import {
  bounded,
  type FeedState,
  feedOf,
  heard,
  INTENTS_MAX,
  movedThreadsOf,
  NOTHING,
  opened,
  type Place,
  placed,
  threadRead,
  withoutIntents,
  withoutPastThreads,
} from "./feed.ts"
import type { Said, Written } from "./message.ts"

const NOW = 1_766_484_000_000
const MINUTE = 60_000
/** The `ts` of the `n`th message. */
const at = (n: number) => `${NOW / 1000 + n}.000100`

const PLACE: Place = {
  space: { id: "T0ACME", name: "Acme", url: "https://acme.slack.com/" },
  me: { id: "U0ADA", name: "ada" },
  channels: new Map([
    ["C0BACKEND", { name: "backend", private: false, shared: false, followed: false }],
    ["G0OPS", { name: "ops", private: true, shared: false, followed: false }],
    ["C0GLOBEX", { name: "globex", private: false, shared: true, followed: false }],
  ]),
}
const START: FeedState = { ...NOTHING, place: PLACE }

const wrote = (n: number, more: Partial<Written> = {}): Written => ({
  _tag: "Written",
  channel: "C0BACKEND",
  ts: at(n),
  thread: null,
  parent: null,
  from: "U0LEO",
  as: null,
  app: false,
  direct: false,
  text: `message ${n}`,
  files: [],
  ...more,
})
const NAMED = "<@U0ADA> right?"
const FOLLOWED = new Set(["C0BACKEND"])

const after = (state: FeedState, ...said: ReadonlyArray<Said>) =>
  said.reduce((held, one) => heard(held, one).state, state)
const eventsOf = ({ intents }: FeedState) =>
  intents.flatMap(({ event }) => (event === null ? [] : [event.name]))
const threadOf = (state: FeedState, n: number, channel = "C0BACKEND") =>
  state.threads.get(`${channel}:${at(n)}`)

describe("the feed", () => {
  it("holds what was written, the newest first, and each message once", () => {
    const state = after(START, wrote(1), wrote(3), wrote(2), wrote(3))
    expect(state.messages.map((one) => one.text)).toEqual(["message 3", "message 2", "message 1"])
    expect(state.intents).toHaveLength(3)
  })

  it("holds 500 messages at most, without the oldest", () => {
    const many = Array.from({ length: MESSAGES_MAX + 20 }, (_, n) => wrote(n))
    const { messages } = after(START, ...many)
    expect(messages).toHaveLength(MESSAGES_MAX)
    expect(messages.at(-1)?.text).toBe("message 20")
  })

  it("drops what is written where I am not, and everything before Slack said where I am", () => {
    expect(after(START, wrote(1, { channel: "C0RANDOM", text: NAMED }))).toEqual(START)
    expect(after(NOTHING, wrote(1))).toEqual(NOTHING)
  })

  it("shows a direct message to me, and keeps nothing of it for the store", () => {
    const state = after(START, wrote(1, { channel: "D0ANA", direct: true, text: NAMED }))
    expect(state.messages).toMatchObject([{ direct: true, forMe: null }])
    expect([state.intents, state.threads.size]).toEqual([[], 0])
  })

  it("replaces a message edited, keeping why it was for me, and ignores one it does not hold", () => {
    const edited = { _tag: "Edited", channel: "C0BACKEND", files: [] } as const
    const state = after(START, wrote(1, { text: NAMED }), {
      ...edited,
      ts: at(1),
      text: "never mind",
    })
    expect(state.messages).toMatchObject([{ text: "never mind", edited: true, forMe: "mentioned" }])
    expect(after(state, { ...edited, ts: at(9), text: NAMED })).toEqual(state)
    // The preview of a link edits nothing.
    const previewed = after(START, wrote(1), { ...edited, ts: at(1), text: "message 1" })
    expect(previewed.messages[0]?.edited).toBe(false)
  })

  it("says when it was away, unless it came back at once", () => {
    const heardOnce = { ...START, heardAt: NOW }
    expect(opened(heardOnce, NOW + 42 * MINUTE).gaps).toEqual([
      { from: NOW, to: NOW + 42 * MINUTE },
    ])
    expect(opened(heardOnce, NOW + 1_000).gaps).toEqual([])
    expect(opened(START, NOW).gaps).toEqual([])
  })

  it("forgets everything of another workspace, or of someone else in it", () => {
    const state = after(START, wrote(1, { text: NAMED }))
    expect(placed(state, PLACE)).toEqual(state)
    const elsewhere = { ...PLACE, space: { ...PLACE.space, id: "T0OTHER" } }
    expect(placed(state, elsewhere)).toEqual({ ...NOTHING, place: elsewhere })
    const other = { ...PLACE, me: { id: "U0ANA", name: "ana" } }
    expect(placed(state, other)).toEqual({ ...NOTHING, place: other })
  })

  it("lets go of what was written in a channel I left, and keeps my direct messages", () => {
    const state = after(
      START,
      wrote(1),
      wrote(2, { channel: "G0OPS" }),
      wrote(3, { channel: "D0ANA", direct: true }),
    )
    const channels = new Map([...PLACE.channels].filter(([id]) => id !== "C0BACKEND"))
    const { messages } = placed(state, { ...PLACE, channels })
    expect(messages.map((one) => one.channel)).toEqual(["D0ANA", "G0OPS"])
  })

  it("gives the page the channels a message names, those I am in", () => {
    const text = "see <#G0OPS>, <#C0GLOBEX|> and <#C0RANDOM|random>"
    const { channels } = feedOf(after(START, wrote(1, { text })))
    expect(Object.keys(channels).toSorted()).toEqual(["C0BACKEND", "C0GLOBEX", "G0OPS"])
  })
})

describe("the channels I follow", () => {
  const told = (...said: ReadonlyArray<Said>) =>
    said
      .reduce((held, one) => heard(held, one, FOLLOWED).state, START)
      .intents.map((one) => one.message)

  it("have each message told, mine and an app's too, and the others none", () => {
    expect(
      told(
        wrote(1, { text: NAMED }),
        wrote(2, { from: "U0ADA", thread: at(1) }),
        wrote(3, { from: "B0CI", app: true }),
        wrote(4, { channel: "G0OPS" }),
      ),
    ).toEqual([
      {
        thread: `C0BACKEND:${at(1)}`,
        from: "U0LEO",
        mine: false,
        bot: false,
        forMe: true,
        key: `C0BACKEND:${at(1)}`,
      },
      {
        thread: `C0BACKEND:${at(1)}`,
        from: "U0ADA",
        mine: true,
        bot: false,
        forMe: false,
        key: `C0BACKEND:${at(2)}`,
      },
      {
        thread: `C0BACKEND:${at(3)}`,
        from: "B0CI",
        mine: false,
        bot: true,
        forMe: false,
        key: `C0BACKEND:${at(3)}`,
      },
      null,
    ])
  })

  it("say which of their threads moved, those that do not concern me too, the last first", () => {
    const state = after(
      START,
      wrote(1, { text: NAMED }),
      wrote(4, { thread: at(-900) }),
      wrote(3, { thread: at(-900) }),
      wrote(5),
      wrote(6, { channel: "G0OPS", thread: at(-800) }),
    )
    expect(movedThreadsOf(state, "C0BACKEND", [])).toEqual([
      { ts: at(-900), lastTs: at(4) },
      { ts: at(1), lastTs: at(1) },
    ])
  })

  it("say so of what the events alone still know, once Daive started again", () => {
    const thread = `C0BACKEND:${at(-900)}`
    const told = [
      { thread, ts: at(1), mine: false },
      { thread, ts: at(2), mine: true },
      // It starts its own: the channel's history has it.
      { thread: `C0BACKEND:${at(3)}`, ts: at(3), mine: false },
    ]
    expect(movedThreadsOf(START, "C0BACKEND", told)).toEqual([{ ts: at(-900), lastTs: at(2) }])
  })

  it("do not hold again a message deleted while it was read again, held by then or not", () => {
    const gone = {
      _tag: "Deleted",
      channel: "C0BACKEND",
      thread: null,
      repliesStay: false,
    } as const
    const asked = wrote(1, { text: NAMED })
    for (const heardBefore of [[asked], []]) {
      const state = after(START, ...heardBefore, { ...gone, ts: at(1) })
      const again = heard(state, asked, FOLLOWED)
      expect(again.intent).toBeNull()
      expect([again.state.messages, again.state.threads.size]).toEqual([[], 0])
    }
    // The last ones only are remembered.
    const many = Array.from({ length: 600 }, (_, n) => ({ ...gone, ts: at(n) }))
    expect(after(START, ...many).deleted.size).toBe(500)
  })

  it("tell nothing of a message deleted before it was written, nor of a direct one", () => {
    const gone = {
      _tag: "Deleted",
      channel: "C0BACKEND",
      ts: at(1),
      thread: null,
      repliesStay: false,
    } as const
    expect(told(wrote(1), gone)).toEqual([null])
    const direct = wrote(1, { channel: "D0ANA", direct: true })
    expect(heard(START, direct, new Set(["D0ANA"])).intent).toBeNull()
  })
})

describe("the threads that concern me", () => {
  it("wait from a mention until I write there, and wait again when someone replies", () => {
    const asked = after(START, wrote(1, { from: "U0ANA", text: NAMED }))
    expect(threadOf(asked, 1)).toEqual({
      channel: "C0BACKEND",
      from: "U0ANA",
      askedTs: at(1),
      answeredTs: null,
      lastTs: at(1),
      wroteIn: false,
      outside: false,
    })
    expect(feedOf(asked).waiting).toEqual([
      { id: `C0BACKEND:${at(1)}`, channel: "C0BACKEND", from: "U0ANA", askedTs: at(1) },
    ])
    const answered = after(asked, wrote(2, { from: "U0ADA", thread: at(1) }))
    expect(threadOf(answered, 1)).toMatchObject({ answeredTs: at(2), wroteIn: true })
    expect(feedOf(answered).waiting).toEqual([])
    const again = after(answered, wrote(3, { from: "U0LEO", thread: at(1) }))
    expect(threadOf(again, 1)).toMatchObject({ from: "U0LEO", askedTs: at(3) })
    expect(feedOf(again).waiting).toHaveLength(1)
    expect(eventsOf(again)).toEqual(["mentioned", "answered", "replied"])
  })

  it("are those I started too, known by Slack's word when they are older than Daive", () => {
    const mine = after(START, wrote(1, { from: "U0ADA" }), wrote(2, { thread: at(1) }))
    expect(eventsOf(mine)).toEqual(["replied"])
    const older = after(START, wrote(2, { thread: at(1), parent: "U0ADA" }))
    expect(eventsOf(older)).toEqual(["replied"])
    expect(threadOf(older, 1)?.wroteIn).toBe(true)
  })

  it("have no row when nothing there is for me, and none of them is told", () => {
    const state = after(START, wrote(1), wrote(2, { thread: at(1) }), wrote(3, { text: "<!here>" }))
    expect(state.threads.size).toBe(0)
    expect(eventsOf(state)).toEqual([])
    expect(state.intents.map((one) => [one.ts, one.thread])).toEqual([
      [at(1), null],
      [at(2), null],
      [at(3), null],
    ])
  })

  it("say when their channel is private, or shared with another organization", () => {
    const state = after(
      START,
      wrote(1, { channel: "G0OPS", text: NAMED }),
      wrote(2, { channel: "C0GLOBEX", text: NAMED }),
    )
    expect(state.intents.map((one) => one.event?.private)).toEqual([true, false])
    expect(threadOf(state, 1, "G0OPS")?.outside).toBe(false)
    expect(threadOf(state, 2, "C0GLOBEX")?.outside).toBe(true)
  })

  it("wait no more for a message deleted, but for the one before it", () => {
    const gone = (n: number, thread: number | null = null) =>
      ({
        _tag: "Deleted",
        channel: "C0BACKEND",
        ts: at(n),
        thread: thread === null ? null : at(thread),
        repliesStay: false,
      }) as const
    const asked = after(START, wrote(1, { text: NAMED }))
    const nothing = after(asked, gone(1))
    expect([nothing.messages, nothing.threads.size, eventsOf(nothing)]).toEqual([[], 0, []])

    const twice = after(asked, wrote(2, { text: NAMED, thread: at(1), from: "U0ANA" }))
    expect(threadOf(twice, 1)?.from).toBe("U0ANA")
    const once = threadOf(after(twice, gone(2, 1)), 1)
    expect(once).toMatchObject({ from: "U0LEO", askedTs: at(1) })
    expect(once !== undefined && isWaiting(once)).toBe(true)
  })

  it("leave after 14 days without a message, or with their channel", () => {
    const state = after(START, wrote(1, { text: NAMED }))
    const day = 24 * 60 * MINUTE
    expect(withoutPastThreads(state, NOW + 13 * day).threads.size).toBe(1)
    expect(withoutPastThreads(state, NOW + 15 * day).threads.size).toBe(0)
    const left = placed(state, { ...PLACE, channels: new Map() })
    expect(withoutPastThreads(left, NOW + day).threads.size).toBe(0)
  })

  it("stand as they were when a message is read again, or comes late", () => {
    const talk = [
      wrote(1),
      wrote(2, { from: "U0ANA", thread: at(1) }),
      wrote(3, { from: "U0ADA", thread: at(1) }),
      wrote(4, { thread: at(1) }),
      wrote(5, { from: "U0ANA", thread: at(1) }),
    ]
    const live = after(START, ...talk)
    expect(eventsOf(live)).toEqual(["replied", "replied"])
    // Daive starts again: the rows are there, no message is.
    const again = after({ ...live, messages: [], intents: [] }, ...talk)
    expect(feedOf(again).waiting).toEqual(feedOf(live).waiting)
    // What Ana wrote before I did was never for me, and the last one still is.
    expect(again.messages.map((one) => one.forMe)).toEqual(["replied", null, null, null, null])
    expect(eventsOf(again)).toEqual(["replied"])
  })

  it("do not wait for me when what asked is heard after my answer", () => {
    const late = after(
      START,
      wrote(3, { from: "U0ADA", thread: at(1) }),
      wrote(2, { from: "U0ANA", thread: at(1), text: NAMED }),
    )
    expect(threadOf(late, 1)).toMatchObject({ askedTs: at(2), answeredTs: at(3) })
    expect(feedOf(late).waiting).toEqual([])
    const next = after(late, wrote(4, { from: "U0ANA", thread: at(1) }))
    expect(feedOf(next).waiting).toHaveLength(1)
  })

  it("are to write until they are written, those heard meanwhile too", () => {
    const state = after(START, wrote(1, { text: NAMED }))
    const reading = new Set(state.intents)
    const more = after(state, wrote(2, { text: NAMED }))
    expect(withoutIntents(more, reading).intents.map((one) => one.ts)).toEqual([at(2)])
  })
})

describe("a thread read whole", () => {
  const thread = at(1)
  const id = `C0BACKEND:${thread}`
  const reply = { thread, parent: "U0LEO" }
  const soon = NOW + MINUTE

  it("says who waits for me there, though nobody was listening, and tells nothing", () => {
    const said = [wrote(1), wrote(2, { ...reply, from: "U0ADA" }), wrote(3, reply)]
    const { state, messages } = threadRead(START, id, said, soon)
    expect(messages.map((one) => one.forMe)).toEqual([null, null, "replied"])
    expect(state.threads.get(id)).toMatchObject({
      from: "U0LEO",
      askedTs: at(3),
      answeredTs: at(2),
      lastTs: at(3),
    })
    expect(state.messages).toEqual([])
    expect(state.intents).toMatchObject([{ thread: id, message: null, event: null }])
    // Read again as it was, it changes nothing.
    expect(threadRead(state, id, said, soon).state).toBe(state)
    // I answered from Slack meanwhile.
    const answered = threadRead(state, id, [...said, wrote(4, { ...reply, from: "U0ADA" })], soon)
    expect(feedOf(state).waiting).toHaveLength(1)
    expect(feedOf(answered.state).waiting).toEqual([])
  })

  it("has no row when it does not concern me, or when it is old", () => {
    expect(threadRead(START, id, [wrote(1), wrote(2, reply)], soon).state).toBe(START)
    const old = threadRead(START, id, [wrote(1, { text: NAMED })], NOW + 20 * 24 * 60 * MINUTE)
    expect(old.state).toBe(START)
    expect(old.messages).toMatchObject([{ forMe: "mentioned" }])
  })

  it("leaves out what was deleted meanwhile, and what is of a channel I left", () => {
    const gone = { ...START, deleted: new Set([`C0BACKEND:${at(2)}`]) }
    expect(threadRead(gone, id, [wrote(1), wrote(2, reply)], soon).messages).toHaveLength(1)
    const left = [wrote(1, { channel: "C0RANDOM", text: NAMED })]
    expect(threadRead(START, `C0RANDOM:${at(1)}`, left, soon)).toEqual({
      state: START,
      messages: [],
    })
  })
})

describe("what waits for the store while it is out of reach", () => {
  const live = (state: FeedState, said: Said) => bounded(heard(state, said, FOLLOWED).state)
  const FULL = Array.from({ length: INTENTS_MAX }, (_, n) => wrote(n + 10)).reduce(
    live,
    live(START, wrote(1, { channel: "G0OPS" })),
  )

  it("is bounded: what tells nothing goes first, and nothing is said of it", () => {
    expect(FULL.intents).toHaveLength(INTENTS_MAX)
    expect(FULL.intents.every((one) => one.message !== null)).toBe(true)
    expect(FULL.gaps).toEqual([])
  })

  it("loses the oldest then, and says so as one gap that grows until all is written", () => {
    const two = [wrote(9_000), wrote(9_001)].reduce(live, FULL)
    expect(two.intents).toHaveLength(INTENTS_MAX)
    expect(two.gaps).toEqual([{ from: NOW + 10_000, to: NOW + 11_000 }])
    const written = withoutIntents(two, new Set(two.intents))
    expect([written.intents, written.untold, written.gaps]).toEqual([[], null, two.gaps])
  })
})
