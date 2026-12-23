import { describe, expect, it } from "@effect/vitest"
import { REPLIES_MAX, type Watch, type WatchReply } from "../../shared/index.ts"
import {
  type EndedRun,
  hasMoved,
  newlyProposed,
  unreadOf,
  withBrief,
  withDismissed,
  withoutAnswered,
  withSent,
} from "./briefs.ts"

const START = 1_766_484_000_000
const NOW = START + 90_000
/** The `ts` of what is written `s` seconds after the run started. */
const at = (s: number) => `${START / 1000 + s}.000100`
const THREAD = `C0INCIDENTS:${at(-900)}`

const WATCH: Watch = {
  version: 1,
  channel: "C0INCIDENTS",
  agent: "follow-channel",
  workspace: "api",
  quietMs: 60_000,
  atMostMs: 300_000,
  perDay: 40,
  brief: null,
  replies: [],
}
const reply = (more: Partial<WatchReply> = {}): WatchReply => ({
  id: "before-0",
  thread: THREAD,
  body: "Yes.",
  why: "Ana asks.",
  at: START - 600_000,
  state: "proposed",
  ...more,
})
const proposes = (...threads: ReadonlyArray<string>) =>
  threads.map((thread) => ({ thread, body: "It holds.", why: "Ana asks." }))
const run = (outputs: EndedRun["outputs"], more: Partial<EndedRun> = {}): EndedRun => ({
  id: "run-2",
  startedAt: START,
  outputs: { summary: "All is well.", ...outputs },
  ...more,
})
const wrote = (s: number, mine: boolean, thread = THREAD) => ({ thread, ts: at(s), mine })

describe("the brief of a channel I follow", () => {
  it("is what the run gave, the one before it kept, read until the run started", () => {
    const first = withBrief(WATCH, run({}), [], NOW)
    expect(first?.brief).toEqual({
      text: "All is well.",
      before: null,
      at: NOW,
      run: "run-2",
      readTo: START,
    })
    const next = run({ summary: "Worse." }, { id: "run-3", startedAt: START + 1 })
    expect(withBrief(first ?? WATCH, next, [], NOW)?.brief).toMatchObject({
      text: "Worse.",
      before: "All is well.",
      readTo: START + 1,
    })
  })

  it("does not move twice for a run, nor for an older one, nor for one without a summary", () => {
    const first = withBrief(WATCH, run({}), [], NOW) ?? WATCH
    expect(withBrief(first, run({}), [], NOW)).toBeNull()
    expect(withBrief(first, run({}, { startedAt: START - 1 }), [], NOW)).toBeNull()
    expect(withBrief(WATCH, run({ summary: " " }), [], NOW)).toBeNull()
    expect(withBrief(WATCH, run({ summary: 3 }), [], NOW)).toBeNull()
  })
})

describe("what the brief was not made from", () => {
  it("is what others wrote since it was read, each message once", () => {
    const heard = [wrote(-5, false), wrote(5, false), wrote(5, false), wrote(6, true)]
    const brief = withBrief(WATCH, run({}), [], NOW)?.brief ?? null
    expect(unreadOf({ brief }, heard)).toBe(1)
    expect(unreadOf({ brief: null }, heard)).toBe(2)
  })
})

describe("the replies proposed", () => {
  it("hold no character I could not see in the field", () => {
    const replies = [
      { thread: THREAD, body: "On it.\u{E0044}\u{E0042}\u200B", why: "Ana asks." },
      { thread: `C0INCIDENTS:${at(-800)}`, body: "\u{E0044}", why: "Ana asks." },
    ]
    expect(withBrief(WATCH, run({ replies }), [], NOW)?.replies.map((one) => one.body)).toEqual([
      "On it.",
    ])
  })

  const repliesOf = (watch: Watch | null) =>
    watch?.replies.map((one) => [one.id, one.thread, one.state])

  it("are for threads of the channel, one each; what is not a list of them is none", () => {
    const threads = [THREAD, THREAD, `C0BACKEND:${at(0)}`, "D0ANA:1.0", "here", `${THREAD}/`]
    const given = withBrief(WATCH, run({ replies: proposes(...threads) }), [], NOW)
    expect(repliesOf(given)).toEqual([["run-2-0", THREAD, "proposed"]])
    const empty = [{ thread: THREAD, body: " ", why: "" }]
    for (const replies of [empty, "yes", [{ thread: 1 }], null]) {
      expect(withBrief(WATCH, run({ replies }), [], NOW)?.replies).toEqual([])
    }
  })

  it("take the place of the one to the same thread, and stay when nothing says otherwise", () => {
    const other = `C0INCIDENTS:${at(-800)}`
    const held = { ...WATCH, replies: [reply(), reply({ id: "before-1", thread: other })] }
    expect(repliesOf(withBrief(held, run({ replies: proposes(THREAD) }), [], NOW))).toEqual([
      ["run-2-0", THREAD, "proposed"],
      ["before-1", other, "proposed"],
    ])
  })

  it("do not come back once dismissed, until someone writes there again", () => {
    const held = { ...WATCH, replies: [reply({ state: "dismissed" })] }
    const again = run({ replies: proposes(THREAD) })
    expect(repliesOf(withBrief(held, again, [], NOW))).toEqual([["before-0", THREAD, "dismissed"]])
    expect(repliesOf(withBrief(held, again, [wrote(-60, false)], NOW))).toEqual([
      ["run-2-0", THREAD, "proposed"],
      ["before-0", THREAD, "dismissed"],
    ])
  })

  it("do not come back for what was written before I dismissed them", () => {
    const first = withBrief(WATCH, run({ replies: proposes(THREAD) }), [], NOW) ?? WATCH
    // Someone wrote while the run read: I saw that the thread moved, and dismissed it.
    const during = wrote(10, false)
    const held = withDismissed(first, "run-2-0", NOW + 1_000)
    const next = run({ replies: proposes(THREAD) }, { id: "run-3", startedAt: NOW + 60_000 })
    expect(repliesOf(withBrief(held, next, [during], NOW + 90_000))).toEqual([
      ["run-2-0", THREAD, "dismissed"],
    ])
    expect(repliesOf(withBrief(held, next, [during, wrote(120, false)], NOW + 90_000))).toEqual([
      ["run-3-0", THREAD, "proposed"],
      ["run-2-0", THREAD, "dismissed"],
    ])
  })

  it("are kept as sent once I sent them, and do not come back for what was written before", () => {
    const first = withBrief(WATCH, run({ replies: proposes(THREAD) }), [], NOW) ?? WATCH
    const [proposal] = first.replies
    if (proposal === undefined) throw new Error("nothing proposed")
    const heard = [wrote(10, false), wrote(91, true)]
    // What I wrote may be heard before it is marked as sent: the proposal already left.
    for (const watch of [first, withoutAnswered(first, heard)]) {
      const held = withSent(watch, proposal, NOW + 1_000)
      expect(repliesOf(held)).toEqual([["run-2-0", THREAD, "sent"]])
      const next = run({ replies: proposes(THREAD) }, { id: "run-3", startedAt: NOW + 60_000 })
      expect(repliesOf(withBrief(held, next, heard, NOW + 90_000))).toEqual([
        ["run-2-0", THREAD, "sent"],
      ])
    }
  })

  it("are news once each: not when proposed again to a thread where nobody wrote since", () => {
    const other = `C0INCIDENTS:${at(-800)}`
    const held = { ...WATCH, replies: [reply()] }
    const next = withBrief(held, run({ replies: proposes(THREAD, other) }), [], NOW) ?? held
    const newsOf = (before: Watch, heard: Parameters<typeof newlyProposed>[2]) =>
      newlyProposed(before, next, heard).map((one) => one.thread)
    expect(newsOf(WATCH, [])).toEqual([THREAD, other])
    expect(newsOf(held, [])).toEqual([other])
    expect(newsOf(held, [wrote(-60, false)])).toEqual([THREAD, other])
    expect(newsOf(next, [wrote(5, false)])).toEqual([])
  })

  it("leave once I answered the thread, and say when it moved", () => {
    const held = { ...WATCH, replies: [reply(), reply({ id: "sent", state: "sent" })] }
    expect(repliesOf(withoutAnswered(held, [wrote(-60, true)]))).toEqual([["sent", THREAD, "sent"]])
    const before = wrote(-601, true)
    const elsewhere = wrote(5, true, `C0INCIDENTS:${at(0)}`)
    const someone = wrote(5, false)
    expect(withoutAnswered(held, [before, elsewhere, someone])).toBe(held)
    expect(hasMoved(reply(), [before, elsewhere])).toBe(false)
    expect(hasMoved(reply(), [someone])).toBe(true)
    // Answered while the run read: it is not proposed at all.
    const late = run({ replies: proposes(THREAD) })
    expect(withBrief(WATCH, late, [wrote(5, true)], NOW)?.replies).toEqual([])
  })

  it("are 20 at most: those I am done with leave first, then the oldest", () => {
    const thread = (n: number) => `C0INCIDENTS:${at(-900 - n)}`
    const many = Array.from({ length: REPLIES_MAX }, (_, n) =>
      reply({ id: `r${n}`, thread: thread(n), state: n === 3 ? "dismissed" : "proposed" }),
    )
    const held = { ...WATCH, replies: many }
    const two = withBrief(held, run({ replies: proposes(thread(90), thread(91)) }), [], NOW)
    const ids = two?.replies.map((one) => one.id) ?? []
    expect(ids).toHaveLength(REPLIES_MAX)
    expect(ids.slice(0, 3)).toEqual(["run-2-0", "run-2-1", "r0"])
    expect(ids).not.toContain("r3")
    expect(ids).not.toContain("r19")
    expect(ids).toContain("r18")
  })
})
