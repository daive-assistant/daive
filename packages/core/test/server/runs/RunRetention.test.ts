import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { literal, Refused, type Run } from "@daive/sdk/contracts"
import type { ActionKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, FileSystem, Layer, Option, Stream, SubscriptionRef } from "effect"
import { TestClock } from "effect/testing"
import { Catalog, Links } from "../../../src/server/catalog/index.ts"
import { EventsLive } from "../../../src/server/events/index.ts"
import { Home, PluginGate, Redactor } from "../../../src/server/platform/index.ts"
import { indexLineOf } from "../../../src/server/runs/domain/runRecord.ts"
import {
  CheckFiles,
  RUNS_FOLDER,
  RUNS_INDEX_FILE,
  RunLog,
  RunRetention,
  RunSteps,
  RunStore,
  SilentRunNotices,
} from "../../../src/server/runs/index.ts"
import { Preferences } from "../../../src/server/settings/index.ts"
import { WouldDos } from "../../../src/server/shadow/index.ts"
import { GitSnapshots } from "../../../src/server/workspaces/index.ts"
import { eventually } from "../../helpers.ts"
import { runsApp, storedRun } from "./runsKit.ts"

/** `runs` written in `home` as a Daive before this one left them: files, logs and index. */
const leave = (home: string, runs: ReadonlyArray<Run>) => {
  mkdirSync(join(home, RUNS_FOLDER), { recursive: true })
  for (const run of runs) {
    writeFileSync(join(home, RUNS_FOLDER, `${run.id}.json`), JSON.stringify({ version: 1, run }))
    writeFileSync(join(home, RUNS_FOLDER, `${run.id}.log`), `log of ${run.id}\n`)
  }
  writeFileSync(
    join(home, RUNS_INDEX_FILE),
    JSON.stringify({ version: 1, runs: runs.map(indexLineOf) }),
  )
}

/** The ids the index of `home` holds. */
const indexed = (home: string): ReadonlyArray<string> =>
  (
    JSON.parse(readFileSync(join(home, RUNS_INDEX_FILE), "utf8")) as {
      runs: Array<{ id: string }>
    }
  ).runs
    .map((line) => line.id)
    .sort()

/** Whether the file or the log of `id` is still in `home`. */
const kept = (home: string, id: string) =>
  existsSync(join(home, RUNS_FOLDER, `${id}.json`)) ||
  existsSync(join(home, RUNS_FOLDER, `${id}.log`))

/** What `read` gives once it is `expected`, read again for two seconds at most. */
const settled = <A>(read: () => A, expected: A) =>
  eventually(Effect.sync(read), (value) => JSON.stringify(value) === JSON.stringify(expected))

/** The ids of the runs held, once `when` holds of them. */
const heldWhen = (when: (ids: ReadonlySet<string>) => boolean) =>
  Effect.flatMap(RunStore, (store) =>
    SubscriptionRef.changes(store.runs).pipe(
      Stream.map((runs) => new Set(runs.keys())),
      Stream.filter(when),
      Stream.runHead,
      Effect.map(Option.getOrThrow),
      Effect.timeout("10 seconds"),
    ),
  )

const DAY = 24 * 60 * 60 * 1000

/**
 * The purge alone on `home`, with its store and logs, under the test clock (the whole of the runs
 * holds fibers that wake every few seconds, too many over a month). No kind is ever registered.
 */
const retentionAt = (home: string) =>
  RunRetention.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(RunStore.layer, RunLog.layer, RunSteps.layer, CheckFiles.layer),
    ),
    Layer.provideMerge(
      Layer.mergeAll(
        Links.layer,
        SilentRunNotices.layer,
        EventsLive,
        Preferences.layer,
        WouldDos.layer,
        Layer.succeed(GitSnapshots, {
          forget: () => Effect.void,
        } as unknown as GitSnapshots["Service"]),
        Layer.succeed(Catalog, {
          snapshot: Stream.never,
          kindOf: () => Effect.fail(new Refused({ message: literal("no kind") })),
        } as unknown as Catalog["Service"]),
      ),
    ),
    Layer.provideMerge(Layer.merge(Redactor.layer, PluginGate.layer(new Map()))),
    Layer.provideMerge(Home.layerAt(home)),
  )

/** The kind `acme`, whose `forget` says each run it is asked to forget. */
const acmeKind = (forgotten: Array<string>, all: Deferred.Deferred<void>, count: number) =>
  ({
    kind: "acme",
    label: literal("Acme"),
    definitions: Stream.concat(Stream.make([]), Stream.never),
    start: () => Effect.void,
    forget: (id) =>
      Effect.gen(function* () {
        forgotten.push(id)
        if (forgotten.length === count) yield* Deferred.succeed(all, undefined)
      }),
  }) satisfies ActionKind

describe("runs kept for a settable time", () => {
  it.live(
    "purges at start the families ended long ago, files, logs and lines, and their kind forgets them",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-retention-" }),
        )
        const now = Date.now()
        leave(home, [
          storedRun(now, "old", "succeeded", 40),
          storedRun(now, "old-failed", "failed", 31),
          storedRun(now, "ten-days", "succeeded", 10),
          storedRun(now, "recent", "cancelled", 1),
          storedRun(now, "interrupted", "interrupted", 90, { endedAt: null }),
          storedRun(now, "parent", "succeeded", 2),
          storedRun(now, "old-child", "succeeded", 60, {
            parent: "parent",
            launchedBy: { _tag: "Run", run: "parent", step: "a#1" },
          }),
          storedRun(now, "other-kind", "succeeded", 40, {
            subject: { kind: "other", name: "deploy" },
          }),
        ])

        yield* Effect.gen(function* () {
          const held = [...(yield* heldWhen((ids) => !ids.has("old")))].sort()
          assert.deepStrictEqual(held, ["interrupted", "old-child", "parent", "recent", "ten-days"])
          // The index is written just after the runs held change.
          assert.deepStrictEqual(yield* settled(() => indexed(home), held), held)
          const gone = ["old", "old-failed", "other-kind"]
          assert.deepStrictEqual(yield* settled(() => gone.filter((id) => kept(home, id)), []), [])
          for (const id of held) assert.isTrue(kept(home, id), id)

          // The plugin of `acme` loads after the core: its kind forgets its runs then.
          const forgotten: Array<string> = []
          const all = yield* Deferred.make<void>()
          yield* (yield* Catalog).registerActionKind("acme", acmeKind(forgotten, all, 2))
          yield* Deferred.await(all).pipe(Effect.timeout("10 seconds"))
          assert.deepStrictEqual([...forgotten].sort(), ["old", "old-failed"])

          // Fewer days kept: purged at once.
          yield* (yield* Preferences).set({ runs: { keepDays: 5 } })
          yield* heldWhen((ids) => !ids.has("ten-days"))
          assert.isFalse(yield* settled(() => kept(home, "ten-days"), false))
          assert.isTrue(kept(home, "recent"))
        }).pipe(Effect.provide(runsApp(home, [])), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    { timeout: 30_000 },
  )

  it.effect("purges every day, by the clock", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-retention-" })
      // The test clock starts at 0: a run that ended then, and one ended 20 days later.
      leave(home, [
        storedRun(0, "first", "succeeded", 0),
        storedRun(20 * DAY, "second", "succeeded", 0),
      ])

      yield* Effect.gen(function* () {
        const store = yield* RunStore
        const ids = Effect.map(SubscriptionRef.get(store.runs), (runs) => [...runs.keys()].sort())
        // The runs held change once their files are gone: read again until they do.
        const idsOnce = (expected: ReadonlyArray<string>) =>
          TestClock.withLive(
            eventually(ids, (it) => JSON.stringify(it) === JSON.stringify(expected)),
          )
        assert.deepStrictEqual(yield* ids, ["first", "second"])
        yield* TestClock.adjust("30 days")
        // Time for a purge under way to land, had one started.
        yield* TestClock.withLive(Effect.sleep("200 millis"))
        assert.deepStrictEqual(yield* ids, ["first", "second"])
        yield* TestClock.adjust("1 day")
        assert.deepStrictEqual(yield* idsOnce(["second"]), ["second"])
        assert.isFalse(yield* TestClock.withLive(settled(() => kept(home, "first"), false)))
        yield* TestClock.adjust("20 days")
        assert.deepStrictEqual(yield* idsOnce([]), [])
        // Asked for by hand: nothing is left to purge.
        assert.deepStrictEqual(yield* (yield* RunRetention).purge, [])
      }).pipe(Effect.provide(retentionAt(home)), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
