import { join } from "node:path"
import {
  customEventName,
  type EventKind,
  eventKindOf,
  isTextKey,
  literal,
  type Text,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Fiber, FileSystem, Layer, Redacted, type Scope, Stream } from "effect"
import {
  EVENTS_FOLDER,
  EventKinds,
  Events,
  EventsLive,
  type NewEvent,
} from "../../../src/server/events/index.ts"
import { Home, REDACTED_MARK, Redactor } from "../../../src/server/platform/index.ts"

/** The key of a refusal's text: tests assert on keys, never on sentences. */
const keyOf = (text: Text) => (isTextKey(text) ? text.key : null)

/** The events of a Daive whose home is `directory`. */
const eventsAt = (directory: string) =>
  EventsLive.pipe(Layer.provideMerge(Layer.merge(Home.layerAt(directory), Redactor.layer)))

const KINDS: ReadonlyArray<EventKind> = [
  eventKindOf("forge", {
    name: "merge_request.pipelineFailed",
    label: literal("Pipeline failed"),
    description: "The pipeline of a merge request failed.",
    fields: { sha: "string", stage: "string" },
    required: ["sha"],
    entity: "merge_request",
  }),
  eventKindOf("forge", {
    name: "view.read",
    label: literal("View read"),
    description: "A view was read.",
  }),
]

const MR = { kind: "forge.merge_request", id: "42" }

const failed = (patch: Partial<NewEvent> = {}): NewEvent => ({
  name: "forge.merge_request.pipelineFailed",
  data: { sha: "abc123" },
  source: { owner: "forge" },
  trust: "own",
  entity: MR,
  ...patch,
})

/** Runs `body` with the events of `directory`, the kinds of `forge` declared. */
const withEvents = <A, E>(
  directory: string,
  body: Effect.Effect<A, E, Events | EventKinds | Redactor | Scope.Scope>,
) =>
  Effect.gen(function* () {
    yield* (yield* EventKinds).declare("forge", KINDS)
    return yield* body
  }).pipe(Effect.scoped, Effect.provide(eventsAt(directory)))

describe("Events", () => {
  it.live("records a declared event about its entity, once per key, and reads it back", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-events-" })

      const first = yield* withEvents(
        directory,
        Effect.gen(function* () {
          const events = yield* Events
          const first = yield* events.dispatch(failed({ key: "pipeline:1" }))
          assert.isFalse(first.duplicate)
          assert.deepStrictEqual(first.event.entity, MR)
          assert.strictEqual(first.event.kindVersion, 1)
          const again = yield* events.dispatch(failed({ key: "pipeline:1", data: { sha: "x" } }))
          assert.isTrue(again.duplicate)
          assert.strictEqual(again.event.id, first.event.id)
          yield* events.dispatch(failed({ entity: { ...MR, id: "43" } }))
          const view = yield* events.view({ entity: MR })
          assert.deepStrictEqual(
            view.events.map((one) => one.id),
            [first.event.id],
          )
          assert.strictEqual((yield* events.get(first.event.id))?.id, first.event.id)
          return first.event
        }),
      )

      const files = yield* fs.readDirectory(join(directory, EVENTS_FOLDER))
      assert.strictEqual(files.length, 1)
      assert.match(files[0] ?? "", /^\d{8}\.jsonl$/)

      // After a restart: read from its day's file, and its key still makes a duplicate.
      yield* withEvents(
        directory,
        Effect.gen(function* () {
          const events = yield* Events
          assert.strictEqual((yield* events.view({})).total, 2)
          const again = yield* events.dispatch(failed({ key: "pipeline:1" }))
          assert.isTrue(again.duplicate)
          assert.strictEqual(again.event.id, first.id)
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("refuses what is undeclared, another owner's, about the wrong entity or misshapen", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-events-" })

      yield* withEvents(
        directory,
        Effect.gen(function* () {
          const events = yield* Events
          const refusal = (event: NewEvent) =>
            Effect.map(Effect.flip(events.dispatch(event)), (refused) => keyOf(refused.message))
          assert.strictEqual(
            yield* refusal(failed({ name: "forge.merge_request.merged" })),
            "core.events.refused.undeclared",
          )
          assert.strictEqual(
            yield* refusal(failed({ source: { owner: "other" } })),
            "core.events.refused.namespace",
          )
          assert.strictEqual(
            yield* refusal(failed({ entity: undefined })),
            "core.events.refused.entity",
          )
          assert.strictEqual(
            yield* refusal(failed({ entity: { kind: "forge.pipeline", id: "1" } })),
            "core.events.refused.entity",
          )
          assert.strictEqual(
            yield* refusal(failed({ data: { stage: "test" } })),
            "core.events.refused.dataShape",
          )
          // A custom event needs no declaration.
          const custom = yield* events.dispatch({
            name: customEventName("build.finished"),
            data: { anything: [1, "two"] },
            source: { owner: "forge" },
            trust: "own",
          })
          assert.isUndefined(custom.event.kindVersion)
          assert.strictEqual((yield* events.view({})).total, 1)
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("keeps no secret: its data, its key and its source's label are scrubbed", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-events-" })
      const secret = "s3cr3t-value-of-the-vault"

      yield* withEvents(
        directory,
        Effect.gen(function* () {
          yield* (yield* Redactor).add(Redacted.make(secret))
          const { event } = yield* (yield* Events).dispatch(
            failed({
              data: { sha: `abc ${secret}`, stage: "glpat-abcdefghij" },
              key: `key-${secret}`,
              source: { owner: "forge", label: `view ${secret}` },
            }),
          )
          assert.deepStrictEqual(event.data, {
            sha: `abc ${REDACTED_MARK}`,
            stage: REDACTED_MARK,
          })
          assert.strictEqual(event.key, `key-${REDACTED_MARK}`)
          assert.strictEqual(event.source.label, `view ${REDACTED_MARK}`)
        }),
      )

      const folder = join(directory, EVENTS_FOLDER)
      for (const name of yield* fs.readDirectory(folder)) {
        assert.notInclude(yield* fs.readFileString(join(folder, name)), secret)
      }
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("follows from a cursor: what was kept after it, then each new one", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-events-" })

      yield* withEvents(
        directory,
        Effect.gen(function* () {
          const events = yield* Events
          const one = yield* events.dispatch(failed({ key: "1" }))
          const two = yield* events.dispatch(failed({ key: "2" }))
          const read = yield* events
            .follow({ at: one.event.at, id: one.event.id })
            .pipe(Stream.take(2), Stream.runCollect, Effect.forkScoped)
          yield* Effect.sleep("20 millis")
          const three = yield* events.dispatch(failed({ key: "3" }))
          const followed = yield* Fiber.join(read)
          assert.deepStrictEqual(
            [...followed].map((event) => event.id),
            [two.event.id, three.event.id],
          )
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("EventKinds", () => {
  it.live("holds an owner's kinds while its scope lasts, and refuses a second declaration", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-events-" })

      yield* Effect.gen(function* () {
        const kinds = yield* EventKinds
        yield* Effect.scoped(
          Effect.gen(function* () {
            yield* kinds.declare("forge", KINDS)
            assert.isNotNull(yield* kinds.find("forge.view.read"))
            const twice = yield* Effect.exit(Effect.scoped(kinds.declare("forge", KINDS)))
            assert.isTrue(Exit.isFailure(twice))
          }),
        )
        assert.isNull(yield* kinds.find("forge.view.read"))
        const [now] = yield* kinds.changes.pipe(Stream.take(1), Stream.runCollect)
        assert.deepStrictEqual(now, [])
      }).pipe(Effect.provide(eventsAt(directory)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("Events.since", () => {
  it.live("reads every kept day's file for the names asked, and says where the days start", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-events-" })
      // A day three days ago, written before this Daive starts: one of the name, one of another,
      // and a broken line.
      const old = Date.now() - 3 * 86_400_000
      const day = new Date(old).toISOString().slice(0, 10).replaceAll("-", "")
      const line = (name: string, at: number) =>
        JSON.stringify({
          id: `ev-${at.toString(36)}-abcdefgh`,
          name,
          at,
          source: { owner: "forge" },
          data: { sha: "old" },
          trust: "own",
        })
      yield* fs.makeDirectory(join(directory, EVENTS_FOLDER), { recursive: true })
      yield* fs.writeFileString(
        join(directory, EVENTS_FOLDER, `${day}.jsonl`),
        `${line("forge.merge_request.pipelineFailed", old)}\n${line("forge.view.read", old + 1)}\n{"name":"forge.merge_request.pipelineFailed",\n`,
      )
      yield* withEvents(
        directory,
        Effect.gen(function* () {
          const events = yield* Events
          yield* events.dispatch(failed())
          yield* events.dispatch(failed({ name: "forge.view.read", data: {}, entity: undefined }))
          const week = yield* events.since(Date.now() - 7 * 86_400_000, [
            "forge.merge_request.pipelineFailed",
          ])
          assert.deepStrictEqual(
            week.events.map((one) => one.data.sha),
            ["old", "abc123"],
          )
          assert.strictEqual(
            week.keptFrom,
            Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8))),
          )
          const hour = yield* events.since(Date.now() - 3_600_000, [
            "forge.merge_request.pipelineFailed",
            "forge.view.read",
          ])
          assert.deepStrictEqual(
            hour.events.map((one) => one.name),
            ["forge.merge_request.pipelineFailed", "forge.view.read"],
          )
          assert.deepStrictEqual((yield* events.since(0, [])).events, [])
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
