import { assert, describe, it } from "@effect/vitest"
import type { Launchable } from "../actions/Action.ts"
import type { DaiveEvent, EventKind } from "../events/Event.ts"
import { literal } from "../values/Text.ts"
import type { LabelledRef } from "../values/Value.ts"
import {
  type DeliveryInput,
  deliveryOf,
  LISTEN_ACTIVE_MS,
  listenIdOf,
  listenMatches,
  offerSeenOf,
  offerSightOf,
  offerStandingOf,
  type SessionListen,
} from "./Listen.ts"

const CONFLICTS = "gitlab.merge_request.conflicts"
const MR_42: LabelledRef = { kind: "gitlab.merge_request", id: "1:42", label: "team/api!42" }
const MR_43: LabelledRef = { kind: "gitlab.merge_request", id: "1:43", label: "team/api!43" }

const kind: EventKind = {
  name: CONFLICTS,
  owner: "gitlab",
  label: literal("Has conflicts"),
  description: "A merge request conflicts with its target branch.",
  data: { record: { state: { choice: ["opened", "merged"] }, from: "string" } },
  entity: "gitlab.merge_request",
  version: 1,
}

const listen = (more: Partial<SessionListen> = {}): SessionListen => ({
  id: listenIdOf(CONFLICTS, "rebase"),
  on: CONFLICTS,
  where: "",
  say: "{{ target }} now conflicts.",
  offer: { kind: "agent", name: "rebase" },
  ...more,
})

const event = (more: Partial<DaiveEvent> = {}): DaiveEvent => ({
  id: "ev-1",
  name: CONFLICTS,
  at: 1_766_000_000_000,
  source: { owner: "gitlab" },
  data: { state: "opened", from: "a1b2c3d" },
  trust: "team",
  entity: { kind: "gitlab.merge_request", id: "1:42" },
  ...more,
})

describe("listenMatches", () => {
  it("gives the target of the run the event happened to", () => {
    assert.deepStrictEqual(listenMatches(listen(), [MR_43, MR_42], kind, event(), "s1"), MR_42)
  })

  it("gives no letter for a target that is not the run's", () => {
    assert.isNull(listenMatches(listen(), [MR_43], kind, event(), "s1"))
    assert.isNull(
      listenMatches(listen(), [MR_42], kind, (({ entity: _, ...rest }) => rest)(event()), "s1"),
    )
  })

  it("gives no letter for what Daive did itself, nor for what the session recorded", () => {
    assert.isNull(listenMatches(listen(), [MR_42], kind, event({ scope: { byDaive: true } }), "s1"))
    assert.isNull(listenMatches(listen(), [MR_42], kind, event({ scope: { session: "s1" } }), "s1"))
    assert.deepStrictEqual(
      listenMatches(listen(), [MR_42], kind, event({ scope: { session: "s2" } }), "s1"),
      MR_42,
    )
  })

  it("filters on the event's fields, and lets nothing through a filter that does not read", () => {
    assert.deepStrictEqual(
      listenMatches(listen({ where: "state:opened" }), [MR_42], kind, event(), "s1"),
      MR_42,
    )
    assert.isNull(listenMatches(listen({ where: "state:merged" }), [MR_42], kind, event(), "s1"))
    assert.isNull(listenMatches(listen({ where: "(state:opened" }), [MR_42], kind, event(), "s1"))
    assert.isNull(listenMatches(listen({ where: "from:a1b2c3d" }), [MR_42], kind, event(), "s1"))
  })

  it("gives no letter for another name", () => {
    assert.isNull(
      listenMatches(listen(), [MR_42], kind, event({ name: "gitlab.merge_request.merged" }), "s1"),
    )
  })
})

const launchable = (digest: string, name = "rebase"): Launchable =>
  ({ subject: { kind: "agent", name }, digest }) as unknown as Launchable

const LISTENER = { kind: "agent", name: "fix-the-pipeline" }

describe("offerSightOf and offerStandingOf", () => {
  it("sees the whole subscription and the digest of the offered action", () => {
    assert.deepStrictEqual(offerSightOf(LISTENER, listen(), launchable("d1")), {
      listener: LISTENER,
      on: CONFLICTS,
      where: "",
      say: "{{ target }} now conflicts.",
      offered: { kind: "agent", name: "rebase" },
      digest: "d1",
    })
    assert.isNull(offerSightOf(LISTENER, listen({ offer: null }), launchable("d1")))
    assert.isNull(offerSightOf(LISTENER, listen(), null))
    assert.isNull(offerSightOf(LISTENER, listen(), launchable("d1", "other")))
  })

  it("stands in its four cases", () => {
    const saw = offerSightOf(LISTENER, listen(), launchable("d1"))
    assert.strictEqual(offerStandingOf(null, saw), "ask")
    assert.strictEqual(offerStandingOf(saw, null), "unknown")
    assert.strictEqual(
      offerStandingOf(saw, offerSightOf(LISTENER, listen(), launchable("d1"))),
      "alone",
    )
    for (const now of [
      offerSightOf(LISTENER, listen(), launchable("d2")),
      offerSightOf(LISTENER, listen({ say: "Rebase it." }), launchable("d1")),
      offerSightOf(LISTENER, listen({ where: "state:opened" }), launchable("d1")),
    ]) {
      assert.strictEqual(offerStandingOf(saw, now), "changed")
    }
  })

  it("fingerprints a sight whatever the order of its keys", () => {
    const saw = offerSightOf(LISTENER, listen(), launchable("d1"))
    if (saw === null) return assert.fail("no sight")
    const { digest, ...rest } = saw
    assert.strictEqual(offerSeenOf({ digest, ...rest }), offerSeenOf(saw))
  })
})

describe("deliveryOf", () => {
  const NOW = 1_766_000_000_000
  const input = (more: Partial<DeliveryInput> = {}): DeliveryInput => ({
    behind: "me",
    session: { status: "idle", stoppedAt: null, updatedAt: NOW - 60_000 },
    wakesInARow: 0,
    asleep: false,
    runEnded: null,
    subagentWorking: false,
    now: NOW,
    ...more,
  })

  it("opens a turn alone in an active session nobody holds back", () => {
    assert.strictEqual(deliveryOf(input()), "alone")
    assert.strictEqual(deliveryOf(input({ behind: "rule" })), "alone")
    assert.strictEqual(deliveryOf(input({ runEnded: true })), "alone")
    assert.strictEqual(deliveryOf(input({ wakesInARow: 23 })), "alone")
    assert.strictEqual(
      deliveryOf(input({ session: { status: "running", updatedAt: NOW } })),
      "alone",
    )
  })

  it("waits for my next message in every other case", () => {
    const cases: ReadonlyArray<Partial<DeliveryInput>> = [
      { behind: "nobody" },
      { session: { status: "failed", stoppedAt: null, updatedAt: NOW } },
      { session: { status: "interrupted", stoppedAt: null, updatedAt: NOW } },
      { session: { status: "idle", stoppedAt: NOW - 1, updatedAt: NOW } },
      { wakesInARow: 24 },
      { asleep: true },
      { runEnded: false },
      { subagentWorking: true },
      { session: { status: "idle", stoppedAt: null, updatedAt: NOW - LISTEN_ACTIVE_MS } },
    ]
    for (const one of cases) assert.strictEqual(deliveryOf(input(one)), "next", JSON.stringify(one))
  })
})
