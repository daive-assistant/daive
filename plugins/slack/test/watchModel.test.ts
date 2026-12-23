import { literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import {
  answeredBy,
  nameOf,
  proposedOf,
  startOf,
  statusOf,
  type WatchAround,
} from "../src/web/model/watch.ts"
import {
  firingOf,
  INCIDENTS,
  NOW,
  queueOf,
  REPLY,
  ruleOf,
  runOf,
  skippedOf,
  watching,
} from "./following.ts"

const around = (more: Partial<WatchAround> = {}): WatchAround => ({
  rule: ruleOf(),
  firings: [],
  runs: [],
  queue: null,
  problem: null,
  placed: true,
  now: NOW,
  ...more,
})
const queued = runOf("q", "queued")

describe("where a channel I follow stands", () => {
  it("says nothing before the core said its rule and its runs", () => {
    expect(statusOf(watching(), around({ rule: undefined }))).toBeNull()
    expect(statusOf(watching(), around({ runs: undefined }))).toBeNull()
    expect(statusOf(watching(), around())).toEqual({ _tag: "UpToDate" })
  })

  it("is one I left only once Slack said where I am", () => {
    const nameless = watching({ name: null })
    expect(statusOf(nameless, around())).toEqual({ _tag: "Left" })
    expect(statusOf(nameless, around({ placed: false }))).toEqual({ _tag: "UpToDate" })
  })

  it("has no agent any more once its rule sees none", () => {
    const rule = ruleOf({ sight: null, standing: "unknown" })
    expect(statusOf(watching(), around({ rule }))).toEqual({ _tag: "AgentGone" })
  })

  it("has one that cannot follow it any more once it was changed", () => {
    const status = statusOf(watching(), around({ problem: "agentReplies", runs: [queued] }))
    expect(status).toEqual({ _tag: "AgentUnfit", problem: "agentReplies" })
  })

  it("is not up to date while messages are in no brief and nothing holds them", () => {
    const status = { _tag: "Unread", count: 12 }
    // I stopped the reading they were in, or they came during a pause.
    const runs = [runOf("c", "cancelled")]
    expect(statusOf(watching({ unread: 12 }), around({ runs }))).toEqual(status)
    expect(statusOf(watching({ unread: 12 }), around())).toEqual(status)
    const rule = ruleOf({ held: 12 })
    expect(statusOf(watching({ unread: 12 }), around({ rule }))).toMatchObject({
      _tag: "Gathering",
    })
  })

  it("counts what is held until the channel is quiet, and what is being read", () => {
    const rule = ruleOf({ held: 12 })
    expect(statusOf(watching(), around({ rule }))).toEqual({ _tag: "Gathering", count: 12 })
    const runs = [runOf("r", "running")]
    expect(statusOf(watching(), around({ runs, firings: [firingOf("r", 6)] }))).toEqual({
      _tag: "Reading",
      run: "r",
      count: 6,
    })
    expect(statusOf(watching(), around({ runs }))).toMatchObject({ count: null })
  })

  it("waits for the queue's own reason, with all that waits", () => {
    const parts = { runs: [queued], firings: [firingOf("q", 9)], rule: ruleOf({ held: 3 }) }
    const held = (queue: WatchAround["queue"]) => statusOf(watching(), around({ ...parts, queue }))
    expect(held(queueOf("q", { alonePaused: true }))).toEqual({
      _tag: "Held",
      run: "q",
      forMe: false,
      reason: { _tag: "Paused", only: "alone" },
      count: 12,
    })
    expect(held(queueOf("q", { quotaUntil: NOW + 60_000 }))).toMatchObject({
      forMe: false,
      reason: { _tag: "Quota", resetsAt: NOW + 60_000 },
    })
    const cap = literal("40 of 40 today.")
    expect(held(queueOf("q", {}, { approval: true, note: cap }))).toMatchObject({
      forMe: true,
      reason: { _tag: "Approval", note: cap },
    })
    // About to start: nothing holds it.
    expect(held(queueOf("q"))).toMatchObject({ forMe: false, reason: null })
    expect(held(null)).toMatchObject({ forMe: false, reason: null })
  })

  it("reads while its agent waits on its own, and waits for me when it asks me", () => {
    const waiting = (waitingForMe: boolean) =>
      statusOf(watching(), around({ runs: [runOf("w", "waiting", { waitingForMe })] }))
    expect(waiting(false)).toMatchObject({ _tag: "Reading" })
    expect(waiting(true)).toMatchObject({ _tag: "Held", forMe: true })
  })

  it("says how the last reading went, whatever the others did", () => {
    const failed = runOf("f", "failed")
    const later = (status: "succeeded" | "interrupted") => [
      runOf("l", status, { createdAt: NOW }),
      failed,
    ]
    expect(statusOf(watching(), around({ runs: [failed] }))).toEqual({ _tag: "Failed", run: "f" })
    expect(statusOf(watching(), around({ runs: later("succeeded") }))).toEqual({
      _tag: "UpToDate",
    })
    expect(statusOf(watching(), around({ runs: later("interrupted") }))).toEqual({
      _tag: "Cut",
      run: "l",
    })
  })

  it("says nothing of the readings of before I followed it again", () => {
    const rule = ruleOf({ createdAt: NOW - 10_000 })
    const failed = runOf("f", "failed", { createdAt: NOW - 20_000 })
    const skipped = skippedOf(NOW - 20_000)
    expect(statusOf(watching(), around({ rule, runs: [failed], firings: [skipped] }))).toEqual({
      _tag: "UpToDate",
    })
    const again = runOf("g", "failed", { createdAt: NOW - 5_000 })
    expect(statusOf(watching(), around({ rule, runs: [again, failed] }))).toEqual({
      _tag: "Failed",
      run: "g",
    })
  })

  it("says why the last reading did not start, until another one does", () => {
    const skipped = skippedOf(NOW)
    const status = { _tag: "Skipped", note: skipped.note }
    const said = (more: Partial<WatchAround>) =>
      statusOf(watching(), around({ firings: [skipped], ...more }))
    expect(said({})).toEqual(status)
    expect(said({ runs: [runOf("f", "failed")], rule: ruleOf({ held: 2 }) })).toEqual(status)
    // One of another automation says nothing of this channel.
    expect(said({ firings: [{ ...skipped, rule: "C0BACKEND" }] })).toEqual({ _tag: "UpToDate" })
    // Read since.
    expect(said({ runs: [runOf("l", "succeeded", { createdAt: NOW + 1 })] })).toEqual({
      _tag: "UpToDate",
    })
    expect(said({ firings: [firingOf("l", 1), skipped] })).toEqual({ _tag: "UpToDate" })
  })

  it("is paused by me, once nothing of it is under way", () => {
    const paused = watching({ paused: true })
    expect(statusOf(paused, around())).toEqual({ _tag: "Paused" })
    expect(statusOf(paused, around({ runs: [queued] }))).toMatchObject({ _tag: "Held" })
  })
})

describe("whether a channel is read by itself", () => {
  it("says what keeps it from starting alone, and nothing when it does", () => {
    expect(startOf(ruleOf())).toBeNull()
    expect(startOf(ruleOf({ standing: "ask" }))).toBe("ask")
    expect(startOf(ruleOf({ standing: "changed" }))).toBe("changed")
    expect(startOf(ruleOf({ standing: "ask", sight: null }))).toBeNull()
    expect(startOf(undefined)).toBeNull()
  })
})

describe("the name of a channel I follow", () => {
  it("is Slack's, a private one without its #, else the one it had, else its id", () => {
    const left = watching({ name: null })
    expect(nameOf(watching(), undefined, undefined)).toBe("#incidents")
    expect(nameOf(watching(), { name: "secret", private: true }, undefined)).toBe("secret")
    expect(nameOf(left, undefined, ruleOf())).toBe("#incidents")
    expect(nameOf(left, undefined, undefined)).toBe(INCIDENTS)
  })
})

describe("the replies Claude proposes", () => {
  it("are those I did nothing with", () => {
    const replies = [REPLY, { ...REPLY, id: "r2", state: "dismissed" as const }]
    expect(proposedOf(watching({ replies })).map((one) => one.id)).toEqual(["r1"])
  })

  it("answer who waits for me, else the last one heard there but me", () => {
    const thread = REPLY.thread
    const asked = { id: thread, channel: INCIDENTS, from: "U0ANA", askedTs: "1" }
    const said = (from: string, mine = false) => ({ thread, from, mine }) as never
    expect(answeredBy({ messages: [], waiting: [asked] }, thread)).toBe("U0ANA")
    const messages = [said("U0ADA", true), said("U0LEO"), said("U0ANA")]
    expect(answeredBy({ messages, waiting: [] }, thread)).toBe("U0LEO")
    expect(answeredBy({ messages: [], waiting: [] }, thread)).toBeNull()
  })
})
