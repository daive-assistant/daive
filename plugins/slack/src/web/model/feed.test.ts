import { describe, expect, it } from "@effect/vitest"
import {
  type Feed,
  type FeedMessage,
  MESSAGES_MAX,
  msOfTs,
  threadIdOf,
} from "../../shared/index.ts"
import { answeredIn, badgeOf, linesOf, shownOf, slackUrlOf, stretchesOf, threadOf } from "./feed.ts"

const at = (n: number) => `${1_766_484_000 + n}.000100`
const wrote = (n: number, more: Partial<FeedMessage> = {}): FeedMessage => ({
  id: threadIdOf("C0", at(n)),
  channel: "C0",
  ts: at(n),
  thread: threadIdOf("C0", at(n)),
  reply: false,
  from: "U0LEO",
  as: null,
  mine: false,
  bot: false,
  direct: false,
  forMe: null,
  text: `message ${n}`,
  files: [],
  edited: false,
  ...more,
})
const channel = { name: "backend", private: false, shared: false, followed: false }
const feedOf = (messages: ReadonlyArray<FeedMessage>, more: Partial<Feed> = {}): Feed => ({
  messages: messages.toSorted((a, b) => (a.ts < b.ts ? 1 : -1)),
  waiting: [],
  gaps: [],
  people: {},
  channels: { C0: channel, C1: { ...channel, name: "incidents", followed: true } },
  ...more,
})
const waitsFor = (n: number) => ({
  id: threadIdOf("C0", at(n)),
  channel: "C0",
  from: "U0ANA",
  askedTs: at(n),
})
const ids = (lines: ReadonlyArray<{ readonly id: string }>) => lines.map((one) => one.id)
const idOf = (n: number) => threadIdOf("C0", at(n))

describe("what the page shows", () => {
  it("shows for me what waits, since I last wrote there, and what an earlier run left", () => {
    const thread = idOf(1)
    const messages = [
      wrote(1, { forMe: "mentioned" }),
      wrote(2, { thread, reply: true, mine: true }),
      wrote(3, { thread, reply: true, forMe: "replied" }),
      wrote(4),
      wrote(5, { forMe: "mentioned" }),
    ]
    const asked = feedOf(messages, { waiting: [{ ...waitsFor(1), askedTs: at(3) }, waitsFor(0)] })
    expect(ids(linesOf(asked, "forMe"))).toEqual([idOf(3), `asked:${idOf(0)}`])
    expect(linesOf(asked, "all").map((one) => one._tag === "Message" && one.waits)).toEqual([
      false,
      false,
      true,
      false,
      false,
    ])
    expect(linesOf(feedOf(messages), "forMe")).toEqual([])
  })

  it("shows the channels I follow, and what I wrote", () => {
    const feed = feedOf([wrote(1), wrote(2, { channel: "C1" }), wrote(3, { mine: true })])
    expect(ids(linesOf(feed, "followed"))).toEqual([idOf(2)])
    expect(ids(linesOf(feed, "mine"))).toEqual([idOf(3)])
  })

  it("does not move while I am away from the top: it counts what came", () => {
    const held = feedOf([wrote(1), wrote(2)])
    const gap = { from: msOfTs(at(3)), to: msOfTs(at(4)) }
    const later = feedOf([wrote(2, { text: "edited", edited: true }), wrote(5), wrote(6)], {
      gaps: [gap],
    })
    const shown = shownOf(later, held, "all")
    // The first was deleted: it leaves at once.
    expect(ids(shown.lines)).toEqual([idOf(2)])
    expect(shown.fresh).toBe(2)
    expect(shown.gaps).toEqual([])
    // Only those of what is shown are counted.
    expect(shownOf(later, held, "mine").fresh).toBe(0)
    expect(shownOf(later, null, "all")).toMatchObject({ fresh: 0, gaps: [gap] })
  })

  it("keeps what newer messages pushed out, and lets go of what was deleted", () => {
    const wroteAll = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, n) => wrote(from + n))
    const held = feedOf(wroteAll(0, MESSAGES_MAX), { gaps: [{ from: 1, to: 2 }] })
    const some = shownOf(feedOf(wroteAll(300, 800)), held, "all")
    expect(ids(some.lines)).toEqual(ids(held.messages))
    expect([some.fresh, some.gaps]).toEqual([300, held.gaps])
    const all = shownOf(feedOf(wroteAll(520, 1_020)), held, "all")
    expect(ids(all.lines)).toEqual(ids(held.messages))
    // One it still holds is deleted, whatever was pushed out.
    const without = feedOf(wroteAll(300, 800).filter((one) => one.id !== idOf(400)))
    expect(ids(shownOf(without, held, "all").lines)).toEqual(
      ids(held.messages).filter((id) => id !== idOf(400)),
    )
    // The oldest is, while nothing new came.
    expect(shownOf(feedOf(wroteAll(1, 500)), held, "all").lines).toHaveLength(499)
  })

  it("keeps what I read when the server starts again, with its names and channels", () => {
    const held = feedOf([wrote(1, { channel: "C1" }), wrote(2)], { people: { U0LEO: "Léo" } })
    for (const messages of [[], [wrote(9)]]) {
      const shown = shownOf(feedOf(messages, { channels: {} }), held, "followed")
      expect(ids(shown.lines)).toEqual([idOf(1)])
      expect(shown.feed.channels.C1?.name).toBe("incidents")
      expect(shown.feed.people).toEqual({ U0LEO: "Léo" })
    }
  })

  it("counts as new what someone wrote, never a line whose words left", () => {
    const words = wrote(1, { forMe: "mentioned" })
    const waiting = [waitsFor(1)]
    const held = feedOf([words], { waiting })
    const later = Array.from({ length: MESSAGES_MAX }, (_, n) => wrote(10 + n))
    const shown = shownOf(feedOf(later, { waiting }), held, "forMe")
    expect(shown).toMatchObject({ lines: [{ _tag: "Message", id: idOf(1) }], fresh: 0 })
    // Answered, it leaves.
    expect(shownOf(feedOf(later), held, "forMe").lines).toEqual([])
    // Someone writes again in a thread without its words: its line stays, theirs is new.
    const again = wrote(20, { thread: idOf(1), reply: true, forMe: "replied" })
    const asked = shownOf(feedOf([again], { waiting }), feedOf([], { waiting }), "forMe")
    expect([ids(asked.lines), asked.fresh]).toEqual([[`asked:${idOf(1)}`], 1])
  })

  it("cuts the lines where Slack was missed", () => {
    const gap = (from: number, to: number) => ({ from: msOfTs(at(from)), to: msOfTs(at(to)) })
    const [last, middle, first] = [gap(40, 50), gap(20, 30), gap(0, 5)]
    const lines = linesOf(feedOf([wrote(10), wrote(35), wrote(36), wrote(45)]), "all")
    const cut = stretchesOf(lines, [last, middle, first])
    // Written during the last gap and read again since: under its line.
    expect(cut.of.get(idOf(45))).toBe(cut.of.get(idOf(35)))
    expect([...new Set(cut.of.values())]).toEqual([String(middle.to), String(first.to)])
    expect(cut.above.get(String(middle.to))).toEqual([last])
    expect(cut.above.get(String(first.to))).toEqual([middle])
    expect(cut.after).toEqual([first])
    // What comes later leaves the name of a stretch as it is.
    const more = stretchesOf(linesOf(feedOf([wrote(10), wrote(35), wrote(60)]), "all"), [
      last,
      middle,
      first,
    ])
    expect(more.of.get(idOf(35))).toBe(String(middle.to))
    expect(more.above.get(String(last.to))).toEqual([])
  })

  it("gives the thread of a message as it was heard, none when it is alone", () => {
    const reply = wrote(2, { thread: idOf(1), reply: true })
    const feed = feedOf([wrote(1), reply, wrote(3)])
    expect(ids(threadOf(feed, reply))).toEqual([idOf(1), idOf(2)])
    expect(threadOf(feed, wrote(3))).toEqual([])
  })

  it("answers what asks me something, else what someone else wrote last", () => {
    const messages = [
      wrote(1, { forMe: "mentioned" }),
      wrote(2),
      wrote(3, { mine: true, from: "U0ADA" }),
    ]
    expect(answeredIn({ messages, state: "waiting" })?.id).toBe(idOf(1))
    expect(answeredIn({ messages, state: "answered" })?.id).toBe(idOf(2))
    expect(answeredIn({ messages: messages.slice(2), state: "quiet" })?.id).toBe(idOf(3))
    expect(answeredIn({ messages: [], state: "waiting" })).toBeNull()
  })

  it("opens a message in Slack, in its thread, and nothing that is no address", () => {
    const space = { url: "https://acme.slack.com/" }
    expect(slackUrlOf(space, wrote(1))).toBe("https://acme.slack.com/archives/C0/p1766484001000100")
    expect(slackUrlOf(space, wrote(2, { thread: idOf(1) }))).toBe(
      "https://acme.slack.com/archives/C0/p1766484002000100?thread_ts=1766484001.000100&cid=C0",
    )
    expect(slackUrlOf(null, wrote(1))).toBeNull()
    expect(slackUrlOf({ url: "javascript:alert(1)" }, wrote(1))).toBeNull()
  })

  it("counts in the menu the threads that wait, only while Slack is heard live", () => {
    const feed = { waiting: [waitsFor(1), waitsFor(2)] }
    const open = { state: "open" as const }
    expect(badgeOf(feed, { live: true }, open)).toEqual({ count: 2, tone: "waiting" })
    expect(badgeOf({ waiting: [] }, { live: true }, open)).toBeNull()
    expect(badgeOf(feed, { live: false }, open)).toBeNull()
    expect(badgeOf(feed, { live: true }, { state: "lost" })).toBeNull()
    expect(badgeOf(feed, undefined, null)).toBeNull()
    expect(badgeOf(null, { live: true }, open)).toBeNull()
  })
})
