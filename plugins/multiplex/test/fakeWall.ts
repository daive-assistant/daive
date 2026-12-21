import type { Session, WorkNode } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { DaiveClient } from "@daive/sdk/web"
import { Effect, Layer, PubSub, Stream } from "effect"
import { AtomRegistry } from "effect/reactivity"

/** The root of the work a session is, working. */
export const rootOf = (id: string): WorkNode => ({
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
export const settle = async () => {
  for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 0))
}

const registries = new Set<AtomRegistry.AtomRegistry>()

/** Disposes of every registry `wallOn` made: for an `afterEach`. */
export const disposeWalls = () => {
  for (const registry of registries) registry.dispose()
  registries.clear()
}

/**
 * A registry of its own on a fake server behind `DaiveClient`, as far as the wall reads it:
 * `WatchSessions` holds `sessions`, `WatchWork` one root per session; any other call never
 * answers. `setSessions` sends the sessions again, whole, as the server does.
 */
export const wallOn = (sessions: ReadonlyArray<Session>) => {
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

/** `count` session ids, `s001` and on: in the order of their seats and of their ids. */
export const ids = (count: number) =>
  Array.from({ length: count }, (_, at) => `s${String(at + 1).padStart(3, "0")}`)
