import { Allow, type AttentionView, ME_GRANT } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { FIXTURE_PLUGINS, first } from "../../helpers.ts"

/** A folder that exists and that git knows, for sessions to work in. */
const FOLDER = FIXTURE_PLUGINS

/** The view of what waits for me once `when` holds of it. */
const viewWhen = (when: (view: AttentionView) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchAttention(), when))

const lineOf = (view: AttentionView, session: string) =>
  view.items.find((item) => item.source._tag === "Request" && item.source.session === session)

layer(TestApp(), { excludeTestServices: true })("what waits for me over WebSocket", (it) => {
  describe("a session that asks a permission", () => {
    it.effect("is a line that expires when it parks, gone once I answer", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: FOLDER,
          title: "Lint",
        })
        yield* client.SendToSession({ id, text: "/conversation asks-permission" })
        const view = yield* viewWhen((view) => lineOf(view, id) !== undefined)
        const line = lineOf(view, id)
        const [request] = (yield* (yield* HeldSessions).get(id)).pending
        assert.isDefined(request)
        assert.strictEqual(line?.id, `request:${id}:${request?.id}`)
        assert.strictEqual(line?.tier, "expiring")
        assert.strictEqual(line?.expiresAt, request?.parksAt)
        assert.strictEqual(line?.since, request?.askedAt)
        assert.isBelow(line?.since ?? Infinity, line?.expiresAt ?? 0)
        assert.strictEqual(
          line?.href,
          `/sessions/${id}?request=${encodeURIComponent(request?.id ?? "")}`,
        )
        assert.deepStrictEqual(line?.title, { literal: "Lint" })
        assert.deepStrictEqual(line?.why, {
          key: "core.attention.why.permission",
          params: { tool: "Bash" },
        })
        assert.strictEqual(
          view.nextDeadline,
          Math.min(...view.items.flatMap((item) => item.expiresAt ?? [])),
        )

        yield* client.AnswerPermission({ id, requestId: request?.id ?? "", decision: new Allow() })
        yield* viewWhen((view) => lineOf(view, id) === undefined)
      }),
    )
  })
})

describe("what waits for me across a restart", () => {
  it.live(
    "keeps a request a restart parked, as blocking work",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-attention-" })
        const daive = TestApp({ home })

        const id = yield* Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: FOLDER,
            title: "Lint",
          })
          yield* client.SendToSession({ id, text: "/conversation asks-permission" })
          const view = yield* viewWhen((view) => lineOf(view, id) !== undefined)
          assert.strictEqual(lineOf(view, id)?.tier, "expiring")
          return id
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const view = yield* viewWhen((view) => lineOf(view, id) !== undefined)
          const line = lineOf(view, id)
          const [request] = (yield* (yield* HeldSessions).get(id)).pending
          assert.strictEqual(line?.tier, "blocking")
          assert.isNull(line?.expiresAt)
          assert.strictEqual(line?.since, request?.parkedAt)
          assert.isNull(view.nextDeadline)
        }).pipe(Effect.provide(daive), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )
})
