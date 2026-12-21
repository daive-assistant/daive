import { join } from "node:path"
import {
  type AttentionView,
  ME_GRANT,
  PermissionRequest,
  Refused,
  Session,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem, Layer, Stream } from "effect"
import { TestClock } from "effect/testing"
import { CoreEventKinds } from "../../../src/server/app/index.ts"
import {
  Attention,
  AttentionInputs,
  type AttentionInputsValue,
  SNOOZE_ALARM,
} from "../../../src/server/attention/index.ts"
import { Alarms, LocalZone } from "../../../src/server/clock/index.ts"
import { EventsLive } from "../../../src/server/events/index.ts"
import { Home, Redactor } from "../../../src/server/platform/index.ts"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const T = Date.parse("2026-06-10T12:00:00Z")

/** A request parked at `T`: one line, `request:s:q`, that nothing makes expire. */
const LINE = "request:s:q"
const VALUE: AttentionInputsValue = {
  sessions: [
    new Session({
      id: "s",
      title: "Lint",
      cwd: "/work/api",
      status: "idle",
      model: null,
      effort: null,
      permissionMode: "default",
      origin: null,
      run: null,
      workspace: "api",
      worktree: null,
      result: null,
      readOutside: false,
      grant: ME_GRANT,
      createdAt: 0,
      updatedAt: 10,
      started: true,
      live: false,
      pending: [
        new PermissionRequest({
          id: "q",
          tool: "Bash",
          input: { command: "pnpm test" },
          title: null,
          reason: null,
          preview: null,
          parkedAt: T,
        }),
      ],
      queued: [],
      costUsd: 0,
      lastWords: null,
      lastTool: null,
      context: null,
      receipt: null,
    }),
  ],
  runs: [],
  notices: [],
  reviews: [],
  collisions: [],
}

/** What the app gives the desk: `VALUE`, once, and nothing to act on. */
const inputs = Layer.succeed(
  AttentionInputs,
  AttentionInputs.of({
    changes: Stream.make(VALUE),
    dismissRun: () => Effect.void,
    markRead: () => Effect.void,
  }),
)

/** The desk on the home `directory`, with the real clock of that home, to be moved by the test. */
const deskAt = (directory: string) =>
  Attention.layer.pipe(
    Layer.provide(inputs),
    Layer.provideMerge(Alarms.layer),
    Layer.provideMerge(Layer.succeed(LocalZone, LocalZone.of({ now: Effect.succeed("UTC") }))),
    Layer.provideMerge(CoreEventKinds.pipe(Layer.provideMerge(EventsLive))),
    Layer.provideMerge(Layer.merge(Home.layerAt(directory), Redactor.layer)),
  )

/** The first view `when` accepts. */
const viewWhen = (attention: Attention["Service"], when: (view: AttentionView) => boolean) =>
  attention.view.pipe(
    Stream.filter(when),
    Stream.runHead,
    Effect.map((head) => (head._tag === "Some" ? head.value : null)),
  )

const asleep = (view: AttentionView) => view.snoozed.some((item) => item.id === LINE)
const awake = (view: AttentionView) => view.items.some((item) => item.id === LINE)

/** Runs `body` on a desk whose clock is open, the home `directory` kept for the next one. */
const withDesk = <A, E>(
  directory: string,
  body: (attention: Attention["Service"]) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const attention = yield* Attention
    yield* (yield* Alarms).start
    return yield* body(attention)
  }).pipe(Effect.scoped, Effect.provide(deskAt(directory)))

const tempHome = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.makeTempDirectoryScoped({ prefix: "daive-desk-snooze-" })
})

describe("a snoozed line", () => {
  it.effect("goes aside, comes back when its time is over, and stays so", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      yield* TestClock.setTime(T)
      yield* withDesk(directory, (attention) =>
        Effect.gen(function* () {
          assert.isTrue(awake((yield* viewWhen(attention, awake)) ?? ({} as AttentionView)))
          yield* attention.snooze(LINE, T + HOUR)
          const view = yield* viewWhen(attention, asleep)
          assert.strictEqual(view?.items.length, 0)
          assert.strictEqual(view?.snoozed[0]?.snoozedUntil, T + HOUR)

          yield* TestClock.adjust("59 minutes")
          assert.isTrue(asleep((yield* viewWhen(attention, asleep)) ?? ({} as AttentionView)))
          yield* TestClock.adjust("2 minutes")
          const back = yield* viewWhen(attention, awake)
          assert.isNotNull(back)
          assert.isNull(back?.items[0]?.snoozedUntil)
          assert.strictEqual(back?.snoozed.length, 0)
        }),
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("is brought back by null, and by a time that is not ahead", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      yield* TestClock.setTime(T)
      yield* withDesk(directory, (attention) =>
        Effect.gen(function* () {
          yield* viewWhen(attention, awake)
          yield* attention.snooze(LINE, T + HOUR)
          yield* viewWhen(attention, asleep)
          yield* attention.snooze(LINE, null)
          yield* viewWhen(attention, awake)
          yield* attention.snooze(LINE, T + HOUR)
          yield* viewWhen(attention, asleep)
          yield* attention.snooze(LINE, T)
          yield* viewWhen(attention, awake)
        }),
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("is refused when the line no longer waits", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      yield* TestClock.setTime(T)
      yield* withDesk(directory, (attention) =>
        Effect.gen(function* () {
          yield* viewWhen(attention, awake)
          const exit = yield* Effect.exit(attention.snooze("request:s:gone", T + HOUR))
          assert.isTrue(Exit.isFailure(exit))
          const failure = Exit.isFailure(exit) ? exit.cause : null
          assert.isTrue(JSON.stringify(failure).includes("core.attention.snooze.gone"))
          const error = yield* Effect.flip(attention.snooze("request:s:gone", T + HOUR))
          assert.instanceOf(error, Refused)
        }),
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("survives a restart, and one over while Daive was off is back at once", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      yield* TestClock.setTime(T)
      yield* withDesk(directory, (attention) =>
        Effect.gen(function* () {
          yield* viewWhen(attention, awake)
          yield* attention.snooze(LINE, T + HOUR)
          yield* viewWhen(attention, asleep)
        }),
      )
      const fs = yield* FileSystem.FileSystem
      const kept = JSON.parse(yield* fs.readFileString(join(directory, "attention.json"))) as {
        snoozed: ReadonlyArray<{ id: string; until: number }>
      }
      assert.deepStrictEqual(
        kept.snoozed.map(({ id, until }) => ({ id, until })),
        [{ id: LINE, until: T + HOUR }],
      )

      // Started again half an hour later: still asleep, and the clock brings it back on time.
      yield* TestClock.adjust("30 minutes")
      yield* withDesk(directory, (attention) =>
        Effect.gen(function* () {
          assert.isNotNull(yield* viewWhen(attention, asleep))
          yield* TestClock.adjust("31 minutes")
          assert.isNotNull(yield* viewWhen(attention, awake))
        }),
      )

      // Snoozed again, then off for two hours: back as soon as it is read.
      yield* withDesk(directory, (attention) =>
        Effect.gen(function* () {
          yield* viewWhen(attention, awake)
          yield* attention.snooze(LINE, T + 2 * HOUR)
          yield* viewWhen(attention, asleep)
        }),
      )
      yield* TestClock.adjust("2 hours")
      yield* withDesk(directory, (attention) =>
        Effect.gen(function* () {
          assert.isNotNull(yield* viewWhen(attention, awake))
        }),
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("leaves no alarm behind once nothing is asleep", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      yield* TestClock.setTime(T)
      yield* withDesk(directory, (attention) =>
        Effect.gen(function* () {
          yield* viewWhen(attention, awake)
          yield* attention.snooze(LINE, T + HOUR)
          yield* viewWhen(attention, asleep)
          yield* attention.snooze(LINE, null)
          yield* viewWhen(attention, awake)
          yield* TestClock.adjust("2 hours")
        }),
      )
      const fs = yield* FileSystem.FileSystem
      // Nothing rang: the clock kept no trace of the alarm.
      const text = yield* Effect.orElseSucceed(
        fs.readFileString(join(directory, "clock.json")),
        () => "",
      )
      assert.isFalse(text.includes(SNOOZE_ALARM))
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})
