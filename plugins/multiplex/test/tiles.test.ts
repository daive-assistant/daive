import type { Session, WorkNode } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { DaiveClient } from "@daive/sdk/web"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { Effect, Layer, PubSub, Stream } from "effect"
import { AtomRegistry } from "effect/reactivity"
import { requestsAtom, tileAtom } from "../src/web/data/tiles.ts"
import { askToRun, sessionOf } from "./sessions.ts"

/** The root of the work a session is, working. */
const rootOf = (id: string): WorkNode => ({
  id: `session:${id}`,
  parent: null,
  kind: "session",
  title: literal(id),
  detail: null,
  state: "working",
  why: null,
  startedAt: 1_000,
  endedAt: null,
  progress: null,
  usage: null,
  href: `/sessions/${id}`,
  can: [],
})

/** One `Watch…` stream of the fake server: what a subscription gets first, then each value. */
interface Watched {
  current: ReadonlyArray<unknown>
  readonly pubsub: PubSub.PubSub<unknown>
}

/** Lets what was published reach the atoms. */
const settle = async () => {
  for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 0))
}

const registries = new Set<AtomRegistry.AtomRegistry>()

afterEach(() => {
  for (const registry of registries) registry.dispose()
  registries.clear()
})

/**
 * A registry of its own on a fake server behind `DaiveClient`, as far as the wall reads it:
 * `WatchSessions` holds `sessions`, `WatchWork` one root per session; any other call never
 * answers. `setSessions` sends the sessions again, whole, as the server does.
 */
const wallOn = (sessions: ReadonlyArray<Session>) => {
  const streams = new Map<string, Watched>()
  const watched = (tag: string): Watched => {
    let found = streams.get(tag)
    if (found === undefined) {
      found = { current: [], pubsub: Effect.runSync(PubSub.unbounded<unknown>()) }
      streams.set(tag, found)
    }
    return found
  }
  watched("WatchSessions").current = [sessions]
  watched("WatchWork").current = [
    { reset: true, put: sessions.map((session) => rootOf(session.id)), gone: [] },
  ]
  const client = (tag: string) =>
    tag.startsWith("Watch")
      ? Stream.suspend(() => {
          const stream = watched(tag)
          return Stream.concat(
            Stream.fromIterable(stream.current),
            Stream.fromPubSub(stream.pubsub),
          )
        })
      : Effect.never
  const registry = AtomRegistry.make({
    initialValues: [
      [
        DaiveClient.runtime.layer,
        Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]),
      ],
    ],
  })
  registries.add(registry)
  return {
    registry,
    setSessions: async (next: ReadonlyArray<Session>) => {
      const stream = watched("WatchSessions")
      stream.current = [next]
      Effect.runSync(PubSub.publish(stream.pubsub, next))
      await settle()
    },
  }
}

const ids = (count: number) =>
  Array.from({ length: count }, (_, at) => `s${String(at + 1).padStart(3, "0")}`)

describe("what one session's change tells the wall", () => {
  it("changes the tile of that session alone: the eight others are told nothing", async () => {
    const sessions = ids(9).map((id) => sessionOf(id))
    const wall = wallOn(sessions)
    const told = new Map<string, number>()
    for (const session of sessions) {
      const id = `session:${session.id}`
      wall.registry.subscribe(tileAtom(id), () => told.set(id, (told.get(id) ?? 0) + 1))
    }
    await settle()
    for (const session of sessions) {
      assert.strictEqual(wall.registry.get(tileAtom(`session:${session.id}`))?.state, "working")
    }

    told.clear()
    await wall.setSessions(
      sessions.map((session, at) =>
        at === 4 ? sessionOf(session.id, { pending: [askToRun("pnpm test")] }) : session,
      ),
    )
    assert.deepStrictEqual([...told], [["session:s005", 1]])
    assert.strictEqual(wall.registry.get(tileAtom("session:s005"))?.state, "needsMe")
  })
})

describe("what the wall says once per request", () => {
  it("gives a new key to a second request on a tile that still needs me", async () => {
    const wall = wallOn([
      sessionOf("s001", { pending: [askToRun("pnpm test")] }),
      sessionOf("s002"),
    ])
    wall.registry.subscribe(requestsAtom, () => undefined)
    await settle()
    const before = wall.registry.get(requestsAtom)
    assert.deepStrictEqual([...before.keys()], ["session:s001"])

    // The first is answered and a second comes at once: the tile never stopped needing me.
    await wall.setSessions([
      sessionOf("s001", { pending: [askToRun("pnpm build")] }),
      sessionOf("s002"),
    ])
    const after = wall.registry.get(requestsAtom)
    assert.deepStrictEqual([...after.keys()], ["session:s001"])
    assert.notStrictEqual(after.get("session:s001"), before.get("session:s001"))

    // Nothing asked any more: nothing is pending, and the next request will be said.
    await wall.setSessions([sessionOf("s001"), sessionOf("s002")])
    assert.strictEqual(wall.registry.get(requestsAtom).size, 0)
  })
})
