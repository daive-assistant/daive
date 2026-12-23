import { describe, expect, it } from "@effect/vitest"
import { type Feed, type FeedMessage, msOfTs, threadIdOf } from "../../shared/index.ts"
import { badgeOf, linesOf, shownOf, slackUrlOf, stretchesOf, threadOf } from "./feed.ts"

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
