import { describe, expect, it } from "@effect/vitest"
import type { FeedMessage, ThreadRow } from "../../shared/index.ts"
import { linksOf } from "../application/threadKind.ts"
import { type FeedState, NOTHING } from "./feed.ts"
import {
  addressesIn,
  isOpen,
  type Known,
  messagesIn,
  SHOWN_MAX,
  shownOf,
  threadsOf,
} from "./threads.ts"

const at = (n: number) => `${1_766_484_000 + n}.000100`
const idOf = (n: number, channel = "C0BACKEND") => `${channel}:${at(n)}`
const where = (name: string) => ({ name, private: false, shared: false, followed: false })
const wrote = (n: number, more: Partial<FeedMessage> = {}): FeedMessage => {
  const channel = more.channel ?? "C0BACKEND"
  return {
    id: idOf(n, channel),
    channel,
    ts: at(n),
    thread: idOf(n, channel),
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
  }
}
const row = (more: Partial<ThreadRow> = {}): ThreadRow => ({
  channel: "C0BACKEND",
  from: "U0ANA",
  askedTs: at(1),
  answeredTs: null,
  lastTs: at(1),
  wroteIn: false,
  outside: false,
  ...more,
})
const known = (state: Partial<FeedState> = {}, more: Partial<Known> = {}): Known => ({
  state: {
    ...NOTHING,
    place: {
      space: { id: "T0ACME", name: "Acme", url: "https://acme.slack.com/" },
      me: { id: "U0ADA", name: "ada" },
      channels: new Map([
        ["C0BACKEND", where("backend")],
        ["C0INCIDENTS", where("incidents")],
      ]),
    },
    people: new Map([["U0ANA", "Ana Diaz"]]),
    ...state,
  },
  opened: new Map(),
  followed: new Map([["C0INCIDENTS", "api"]]),
  ...more,
})
const openedOf = (...ids: ReadonlyArray<string>): Known["opened"] =>
  new Map(ids.map((id) => [id, { space: "T0ACME", at: 0, read: null }]))

describe("the threads Claude may read", () => {
  it("are those that wait for me, those of a channel I follow, and those I opened", () => {
    const waiting = known({ threads: new Map([[idOf(1), row()]]) })
    expect(isOpen(waiting, idOf(1))).toBe(true)
    expect(isOpen(waiting, idOf(2))).toBe(false)
    const answered = known({ threads: new Map([[idOf(1), row({ answeredTs: at(2) })]]) })
    expect(isOpen(answered, idOf(1))).toBe(false)
    expect(isOpen(known(), idOf(1, "C0INCIDENTS"))).toBe(true)
    expect(isOpen(known({}, { opened: openedOf(idOf(1)) }), idOf(1))).toBe(true)
  })

  it("are none where I am not, a direct message included, whatever says otherwise", () => {
    for (const channel of ["C0RANDOM", "D0ANA"]) {
      const id = idOf(1, channel)
      const all = known(
        { threads: new Map([[id, row({ channel })]]) },
        { opened: openedOf(id), followed: new Map([[channel, "api"]]) },
      )
      expect(isOpen(all, id)).toBe(false)
      expect(threadsOf(all)).toEqual([])
    }
    expect(threadsOf({ ...known(), state: NOTHING })).toEqual([])
  })

  it("are named by who and where, without the lone messages of a channel I follow", () => {
    const incidents = { channel: "C0INCIDENTS" }
    const state = known({
      threads: new Map([[idOf(1), row()]]),
      messages: [
        wrote(6, { ...incidents, thread: idOf(3, "C0INCIDENTS"), reply: true }),
        wrote(5, { ...incidents, text: "See <https://linear.app/acme/issue/ENG-31|the issue>" }),
        wrote(4, incidents),
        wrote(3, { ...incidents, from: "U0ANA" }),
        wrote(2),
      ],
    })
    expect(threadsOf(state)).toMatchObject([
      { id: idOf(3, "C0INCIDENTS"), state: "quiet", by: "Ana Diaz", replies: 1, workspace: "api" },
      { id: idOf(5, "C0INCIDENTS"), addresses: ["https://linear.app/acme/issue/ENG-31"] },
      { id: idOf(1), state: "waiting", from: "Ana Diaz", replies: null, workspace: null },
    ])
    expect(JSON.stringify(threadsOf(state))).not.toContain("message")
  })

  it("lead to what their messages name, as a guess always, never to Slack itself", () => {
    const text =
      "<https://a.test/1?x=1&amp;y=2|one> https://bare.test <https://acme.slack.com/archives/C0BACKEND/p1> <@U0ANA> <mailto:a@b.test|mail>"
    const addresses = addressesIn(
      [{ text }, { text: "<https://a.test/2>" }, { text: "<https://a.test/1?x=1&amp;y=2>" }],
      "https://acme.slack.com/",
    )
    expect(addresses).toEqual(["https://a.test/1?x=1&y=2", "https://a.test/2"])
    expect(linksOf({ addresses })).toEqual(
      addresses.map((reference) => ({
        relation: "slack.names",
        to: { reference },
        certainty: "guessed",
      })),
    )
    const many = Array.from({ length: 50 }, (_, n) => ({ text: `<https://a.test/${n}>` }))
    expect(addressesIn(many, "https://acme.slack.com/")).toHaveLength(20)
  })
})

describe("the messages of a thread", () => {
  it("are those read, then those heard, without what was deleted since", () => {
    const thread = idOf(1)
    const reply = { thread, reply: true }
    const read = {
      id: thread,
      at: 0,
      messages: [wrote(1), wrote(2, { ...reply, forMe: "replied" }), wrote(3, reply)],
    }
    const heard = {
      deleted: new Set([idOf(3)]),
      messages: [wrote(4, reply), wrote(9), wrote(2, { ...reply, text: "said better" })],
    }
    expect(messagesIn(heard, thread, read)).toMatchObject([
      { ts: at(1) },
      { ts: at(2), text: "said better", forMe: "replied" },
      { ts: at(4) },
    ])
  })

  it("are its first one and the last ones, when it is long", () => {
    const all = Array.from({ length: SHOWN_MAX + 30 }, (_, n) => wrote(n))
    const { messages, leftOut } = shownOf(all)
    expect([messages.length, leftOut]).toEqual([SHOWN_MAX, 30])
    expect([messages[0], messages[1], messages.at(-1)]).toEqual([all[0], all[31], all.at(-1)])
    expect(shownOf(all.slice(0, 3))).toEqual({ messages: all.slice(0, 3), leftOut: 0 })
  })
})
