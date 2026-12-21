import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  DWELL,
  FOLLOW_CALM,
  type Followed,
  followedAfter,
  followNext,
  movedOf,
  needsOrder,
  nextNeeding,
} from "./follow.ts"
import type { WallTile } from "./sessionTiles.ts"

const Id = Schema.Literals(["a", "b", "c", "d", "e"])
const Time = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 200_000 }))
const Moves = Schema.Array(Schema.Struct({ id: Id, at: Time })).check(Schema.isMaxLength(6))
const Needs = Schema.Array(Id).check(Schema.isMaxLength(5))
/** One step of a run of the wall: time passes, what needs me and what moved are what they are. */
const Step = Schema.Struct({
  after: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 30_000 })),
  needs: Needs,
  moved: Moves,
})
const Steps = Schema.Array(Step).check(Schema.isMaxLength(25))

const unique = (ids: ReadonlyArray<string>) => [...new Set(ids)]

describe("what the wall follows", () => {
  it.prop(
    "(11) never leaves what needs me, and never moves twice within DWELL but to what needs me",
    [Steps],
    ([steps]) => {
      let current: Followed | null = null
      let now = 0
      for (const step of steps) {
        now += step.after
        const needs = unique(step.needs)
        const before: Followed | null = current
        const next = followNext({ current: before, needs, moved: step.moved, now })
        current = followedAfter(before, next, now)
        if (before !== null && needs.includes(before.id)) assert.strictEqual(next, before.id)
        if (before !== null && next !== before.id && now - before.since < DWELL) {
          assert.isTrue(needs.includes(next ?? ""), "moved on within DWELL to what did not ask me")
        }
        if (needs.length > 0) assert.isTrue(needs.includes(next ?? ""))
      }
    },
  )

  it("follows what needs me first, then what moved last within a minute", () => {
    const moved = [
      { id: "a", at: 10_000 },
      { id: "b", at: 30_000 },
    ]
    assert.strictEqual(followNext({ current: null, needs: ["c", "a"], moved, now: 40_000 }), "c")
    assert.strictEqual(followNext({ current: null, needs: [], moved, now: 40_000 }), "b")
    assert.strictEqual(followNext({ current: null, needs: [], moved, now: 200_000 }), null)
  })

  it("keeps the current one for DWELL, then lets what moved take over, else keeps it", () => {
    const current = { id: "a", since: 1_000 }
    const moved = [{ id: "b", at: 5_000 }]
    assert.strictEqual(followNext({ current, needs: [], moved, now: 1_000 + DWELL - 1 }), "a")
    assert.strictEqual(followNext({ current, needs: [], moved, now: 1_000 + DWELL }), "b")
    assert.strictEqual(followNext({ current, needs: [], moved: [], now: 500_000 }), "a")
  })

  it("keeps `since` for the same tile and starts it again for another", () => {
    const current = { id: "a", since: 5 }
    assert.deepStrictEqual(followedAfter(current, "a", 99), current)
    assert.deepStrictEqual(followedAfter(current, "b", 99), { id: "b", since: 99 })
    assert.strictEqual(followedAfter(current, null, 99), null)
  })

  it("waits twenty seconds of calm", () => {
    assert.strictEqual(FOLLOW_CALM, 20_000)
  })
})

const tile = (id: string, state: WallTile["state"], extra: Partial<WallTile> = {}): WallTile => ({
  id,
  state,
  startedAt: 1,
  endedAt: null,
  idleSince: null,
  title: { literal: id },
  detail: null,
  why: null,
  children: [],
  face: null,
  session: id.startsWith("session:") ? id.slice("session:".length) : null,
  href: "/",
  ...extra,
})

const request = (session: string) => ({
  source: { _tag: "Request" as const, session, request: "r" },
})

describe("what needs me most", () => {
  const tiles = [
    tile("session:a", "needsMe"),
    tile("session:b", "working"),
    tile("run:r", "needsMe", {
      session: "own",
      children: [{ id: "session:kid" } as unknown as WallTile["children"][number]],
    }),
    tile("session:d", "needsMe"),
  ]

  it("follows the desk's order, through a run's own session and its children, the rest after", () => {
    const items = [
      request("kid"),
      { source: { _tag: "Collision" as const, id: "x" } },
      request("a"),
    ]
    assert.deepStrictEqual(needsOrder(tiles, items), ["run:r", "session:a", "session:d"])
    assert.deepStrictEqual(needsOrder(tiles, [request("own")]), ["run:r", "session:a", "session:d"])
    assert.deepStrictEqual(needsOrder(tiles, []), ["session:a", "run:r", "session:d"])
  })

  it("`.` goes to the first, then the next, around", () => {
    const order = ["x", "y", "z"]
    assert.strictEqual(nextNeeding(order, null), "x")
    assert.strictEqual(nextNeeding(order, "x"), "y")
    assert.strictEqual(nextNeeding(order, "z"), "x")
    assert.strictEqual(nextNeeding(order, "gone"), "x")
    assert.strictEqual(nextNeeding([], "x"), null)
  })
})

describe("what moved", () => {
  it("is the latest of what a tile showed and when it ended, for the tiles there", () => {
    const tiles = [
      { id: "a", endedAt: 9 },
      { id: "b", endedAt: null },
    ]
    assert.deepStrictEqual(
      movedOf(tiles, [
        { id: "a", at: 5 },
        { id: "b", at: 7 },
        { id: "b", at: 3 },
        { id: "gone", at: 99 },
      ]),
      [
        { id: "a", at: 9 },
        { id: "b", at: 7 },
      ],
    )
  })
})
