import { readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp } from "@daive/sandbox/testing"
import { newDraftId, type Session } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Option, Stream } from "effect"
import { AgentRpcs, emptyDocument } from "../src/shared/index.ts"

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

/** The first value of `stream` that `ok` accepts, within 10 seconds. */
const first = <A, E, R>(stream: Stream.Stream<A, E, R>, ok: (value: A) => boolean = () => true) =>
  stream.pipe(
    Stream.filter(ok),
    Stream.runHead,
    Effect.timeout("10 seconds"),
    Effect.map(Option.getOrThrow),
  )

describe("a new agent's editor", () => {
  it.live("writes nothing as it opens, and makes one draft with my first change", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "K-" }))
      const home = `${root}/home`
      const drafts = () => readdirSync(join(home, "data", "agents", "drafts"))
      yield* Effect.gen(function* () {
        const agents = yield* pluginClient("agents", AgentRpcs)
        const core = yield* coreClient
        // What the page calls as it opens, empty, from a template or a copy, Claude beside it.
        yield* Effect.all([
          first(agents.WatchAgents()),
          first(agents.WatchAgentDrafts()),
          first(core.WatchCatalog()),
          first(core.WatchSessions()),
        ])
        assert.deepStrictEqual(drafts(), [])

        // My first change and my first message to Claude race: each makes the draft it needs.
        const id = newDraftId(Date.now(), Math.random())
        const document = { ...emptyDocument(), label: "T" }
        const create = agents.CreateAgentDraft({ id, document, origin: null })
        const [made, { session }] = yield* Effect.all(
          [create, Effect.andThen(create, agents.OpenAuthor({ agent: null, draft: id }))],
          { concurrency: "unbounded" },
        )
        assert.strictEqual(made.entry.document?.label, "T")
        assert.deepStrictEqual(drafts(), [id])
        const sessions = yield* first(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
          all.some((one) => one.id === session),
        )
        assert.strictEqual(
          sessions.find((one) => one.id === session)?.cwd,
          join(home, "data", "agents", "drafts", id),
        )

        // At its own address, a reload finds it.
        const reloaded = yield* first(agents.WatchAgentDraft({ id }))
        assert.strictEqual(
          reloaded._tag === "Draft" ? reloaded.entry.digest : null,
          made.entry.digest,
        )
        assert.deepStrictEqual(drafts(), [id])
      }).pipe(Effect.provide(TestApp({ home, plugins: [PLUGIN] })))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
