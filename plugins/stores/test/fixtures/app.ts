/** What the tests run on: the sandbox of `team`, seeded `ready`, and what they read of it. */
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp, until } from "@daive/sandbox/testing"
import type { Session, SessionEntry, Workspace } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { Effect, Stream } from "effect"
import {
  EVERYTHING,
  type ItemsPage,
  type ItemsQuery,
  type StoreEntry,
  StoresPlugin,
} from "../../src/shared/index.ts"

const PROJECT = fileURLToPath(new URL("./team", import.meta.url))

/** The test `body` on the sandbox of the fixture, on a home of its own. */
export const onSandbox = <A, E, R>(body: Effect.Effect<A, E, R>, seed = "ready") =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: PROJECT, seed })),
    Effect.scoped,
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

export const storesWhen = (ok: (stores: ReadonlyArray<StoreEntry>) => boolean) =>
  Effect.gen(function* () {
    const stores = yield* pluginClient(StoresPlugin)
    return yield* until(stores.WatchStores(), ok)
  })

/** The store `name`, once `ok` holds of it. */
export const storeWhen = (name: string, ok: (store: StoreEntry) => boolean = () => true) =>
  Effect.gen(function* () {
    const held = (all: ReadonlyArray<StoreEntry>) => all.find((one) => one.name === name && ok(one))
    const found = held(yield* storesWhen((all) => held(all) !== undefined))
    return found ?? (yield* Effect.die(`no store ${name}`))
  })

export const itemsOf = (
  store: string,
  query: Partial<ItemsQuery> = {},
  ok: (page: ItemsPage) => boolean = () => true,
) =>
  Effect.gen(function* () {
    const stores = yield* pluginClient(StoresPlugin)
    return yield* until(stores.WatchItems({ store, query: { ...EVERYTHING, ...query } }), ok)
  })

/** A session of mine in the workspace `api`, which has no message yet. */
export const openSession = Effect.gen(function* () {
  const core = yield* coreClient
  const all = yield* until(core.WatchWorkspaces(), (list: ReadonlyArray<Workspace>) =>
    list.some((one) => one.name === "api"),
  )
  const workspace = all.find((one) => one.name === "api")?.id ?? ""
  return (yield* core.CreateSession({ workspace })).id
})

/** Has Claude call `tool` of the plugin with `input` in the session `id`. */
export const callTool = (id: string, tool: string, input: Readonly<Record<string, unknown>> = {}) =>
  Effect.flatMap(coreClient, (core) =>
    core.SendToSession({ id, text: `call stores_${tool} ${JSON.stringify(input)}` }),
  )

/** What the last call of the session `id` was answered, once `turns` of its turns ended. */
export const answered = (id: string, turns = 1) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    let finished = 0
    const entries = yield* core.WatchSession({ id }).pipe(
      Stream.takeUntil(
        ({ event }: SessionEntry) => event._tag === "TurnFinished" && ++finished === turns,
      ),
      Stream.runCollect,
      Effect.timeout("60 seconds"),
    )
    const last = [...entries]
      .flatMap(({ event }) => (event._tag === "ToolResult" ? [event] : []))
      .at(-1)
    return last ?? (yield* Effect.die("no tool result"))
  })

/** What the session `id` asks me, once it does. */
export const askedBy = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const sessions = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && one.pending.length > 0),
    )
    const asked = sessions.find((one) => one.id === id)?.pending[0]
    return asked ?? (yield* Effect.die("nothing was asked"))
  })
