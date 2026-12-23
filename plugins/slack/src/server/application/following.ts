import { entityKindOf, Refused } from "@daive/sdk/contracts"
import { Catalog, Workspaces } from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import { CHANNEL, isRhythm, SlackPlugin, type WatchSettings } from "../../shared/index.ts"
import type { SlackFeed } from "./feed.ts"
import type { Watches } from "./Watches.ts"
import type { WatchRules } from "./WatchRules.ts"

/** What I do with a channel I follow, from its page. Each answers once its automation is as I said. */
export interface Following {
  readonly save: (settings: WatchSettings) => Effect.Effect<void, Refused>
  readonly pause: (channel: string, paused: boolean) => Effect.Effect<void, Refused>
  readonly remove: (channel: string) => Effect.Effect<void, Refused>
  readonly dismiss: (channel: string, reply: string) => Effect.Effect<void, Refused>
}

export const makeFollowing = (parts: {
  readonly watches: Watches
  readonly watchRules: WatchRules
  readonly feed: SlackFeed
}): Effect.Effect<Following, never, Catalog | Workspaces> =>
  Effect.gen(function* () {
    const { watches, watchRules, feed } = parts
    const catalog = yield* Catalog
    const workspaces = yield* Workspaces

    const refused = (key: Parameters<typeof M.text>[0]) => new Refused({ message: M.text(key) })

    /** The agent takes the channel, and gives the brief back. */
    const checkAgent = (name: string) =>
      Effect.gen(function* () {
        const [snapshot] = yield* Stream.runCollect(Stream.take(catalog.changes, 1))
        const agent = snapshot?.launchables.find(
          ({ subject }) => subject.kind === "agent" && subject.name === name,
        )
        if (agent === undefined) return yield* refused("watch.noAgent")
        const isFit =
          agent.bindings.some(({ kind }) => kind === entityKindOf(SlackPlugin.id, CHANNEL)) &&
          agent.outputs.some((one) => one.name === "summary")
        if (!isFit) return yield* refused("watch.agentUnfit")
      })

    /** Changes a watch I have. */
    const change = (channel: string, f: Parameters<Watches["update"]>[1]) =>
      Effect.flatMap(watches.update(channel, f), (watch) =>
        watch === null ? Effect.fail(refused("kind.notFollowed")) : Effect.void,
      )

    return {
      save: (settings) =>
        Effect.gen(function* () {
          const { channel, agent, workspace } = settings
          const { place } = yield* feed.now
          if (place?.channels.has(channel) !== true) return yield* refused("watch.notMember")
          if (!isRhythm(settings)) return yield* refused("watch.rhythm")
          yield* workspaces.get(workspace)
          yield* checkAgent(agent)
          const held = yield* watches.update(channel, (watch) => ({ ...watch, ...settings }))
          if (held === null) {
            yield* watches.save({ version: 1, ...settings, brief: null, replies: [] })
          }
          yield* watchRules.sync
        }),
      pause: (channel, paused) =>
        Effect.andThen(
          change(channel, ({ paused: _, ...watch }) => (paused ? { ...watch, paused } : watch)),
          watchRules.sync,
        ),
      remove: (channel) => Effect.andThen(watches.remove(channel), watchRules.sync),
      dismiss: (channel, reply) =>
        change(channel, (watch) => ({
          ...watch,
          replies: watch.replies.map((one) =>
            one.id === reply && one.state === "proposed" ? { ...one, state: "dismissed" } : one,
          ),
        })),
    }
  })
