import { join } from "node:path"
import {
  literal,
  type RunStepHead,
  STEP_VALUES_RUN_BYTES,
  StepTooLarge,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem, Layer, Redacted, Stream } from "effect"
import { Home, Redactor } from "../../../src/server/platform/index.ts"
import { RUNS_FOLDER, RunSteps, STEPS_SUFFIX } from "../../../src/server/runs/index.ts"

/** How many times a file was forced to the disk. */
interface Synced {
  count: number
}

/** The node file system, each `sync` of a file it opens counted in `synced`. */
const countingFs = (synced: Synced) =>
  Layer.effect(
    FileSystem.FileSystem,
    Effect.map(FileSystem.FileSystem, (fs) => ({
      ...fs,
      open: (path: string, options?: Parameters<typeof fs.open>[1]) =>
        Effect.map(fs.open(path, options), (file) => {
          const sync = Effect.tap(file.sync, () =>
            Effect.sync(() => {
              synced.count += 1
            }),
          )
          return new Proxy(file, {
            get: (target, property) => {
              if (property === "sync") return sync
              const value: unknown = Reflect.get(target, property, target)
              return typeof value === "function" ? value.bind(target) : value
            },
          })
        }),
    })),
  ).pipe(Layer.provide(NodeServices.layer))

const stepsAt = (directory: string, synced: Synced = { count: 0 }) =>
  RunSteps.layer.pipe(
    Layer.provideMerge(Layer.merge(Home.layerAt(directory), Redactor.layer)),
    Layer.provide(countingFs(synced)),
  )

const head = (key: string, more: Partial<RunStepHead> = {}): RunStepHead => ({
  key,
  parent: null,
  title: literal(key),
  detail: null,
  state: "working",
  run: null,
  startedAt: 1,
  endedAt: null,
  error: null,
  print: "p",
  keptFrom: null,
  costUsd: null,
  took: null,
  seen: null,
  ...more,
})

const journalOf = (directory: string, run: string) =>
  join(directory, RUNS_FOLDER, `${run}${STEPS_SUFFIX}`)

/** Runs `test` in a fresh home, `make` giving it its own `RunSteps`. */
const withHome = <A, E>(test: (directory: string) => Effect.Effect<A, E, FileSystem.FileSystem>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-run-steps-" })
    return yield* test(directory)
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

describe("RunSteps", () => {
  it.live("keeps the last head of each key, and reads them again from the file", () =>
    withHome((directory) =>
      Effect.gen(function* () {
        yield* Effect.gen(function* () {
          const steps = yield* RunSteps
          yield* steps.put("r-1", head("review"))
          yield* steps.put("r-1", head("green[0].fix", { parent: "green" }))
          yield* steps.put("r-1", head("review", { state: "done", endedAt: 5 }))
          const all = yield* steps.all("r-1")
          assert.deepStrictEqual([...all.keys()], ["review", "green[0].fix"])
          assert.strictEqual(all.get("review")?.state, "done")
        }).pipe(Effect.provide(stepsAt(directory)))
        // A new server on the same home.
        yield* Effect.gen(function* () {
          const all = yield* (yield* RunSteps).all("r-1")
          assert.strictEqual(all.get("review")?.state, "done")
          assert.strictEqual(all.size, 2)
        }).pipe(Effect.provide(stepsAt(directory)))
      }),
    ),
  )

  it.live("ignores a truncated last line, and the next line starts clean", () =>
    withHome((directory) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* Effect.gen(function* () {
          yield* (yield* RunSteps).put("r-1", head("review"))
        }).pipe(Effect.provide(stepsAt(directory)))
        const cut = JSON.stringify({ v: 1, key: "fix", head: head("fix") }).slice(0, 40)
        yield* fs.writeFileString(journalOf(directory, "r-1"), cut, { flag: "a" })
        yield* Effect.gen(function* () {
          const steps = yield* RunSteps
          assert.deepStrictEqual([...(yield* steps.all("r-1")).keys()], ["review"])
          yield* steps.put("r-1", head("draft"))
        }).pipe(Effect.provide(stepsAt(directory)))
        yield* Effect.gen(function* () {
          const steps = yield* RunSteps
          assert.isNull(yield* steps.broken("r-1"))
          assert.deepStrictEqual([...(yield* steps.all("r-1")).keys()], ["review", "draft"])
        }).pipe(Effect.provide(stepsAt(directory)))
      }),
    ),
  )

  it.live("leaves a journal with a line of an unknown version broken, with why", () =>
    withHome((directory) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* fs.makeDirectory(join(directory, RUNS_FOLDER), { recursive: true })
        yield* fs.writeFileString(
          journalOf(directory, "r-1"),
          `${JSON.stringify({ v: 1, key: "a", head: head("a") })}\n${JSON.stringify({ v: 2, key: "b" })}\n`,
        )
        yield* Effect.gen(function* () {
          const steps = yield* RunSteps
          const why = yield* steps.broken("r-1")
          assert.strictEqual(
            why !== null && "key" in why ? why.key : null,
            "core.run.steps.unknownVersion",
          )
          const refused = yield* Effect.exit(steps.put("r-1", head("c")))
          assert.isTrue(Exit.isFailure(refused))
          // The others are read as ever.
          assert.isNull(yield* steps.broken("r-2"))
        }).pipe(Effect.provide(stepsAt(directory)))
      }),
    ),
  )

  it.live("scrubs the vault's values from every line, heads and values", () =>
    withHome((directory) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* Effect.gen(function* () {
          const steps = yield* RunSteps
          yield* (yield* Redactor).add(Redacted.make("vault-value-0123"))
          yield* steps.put("r-1", head("review", { detail: literal("token vault-value-0123") }))
          yield* steps.values("r-1", "review", "inputs", {
            text: { value: 'said "vault-value-0123"', trust: "team" },
          })
          const read = yield* steps.read("r-1", "review")
          assert.notInclude(JSON.stringify(read), "vault-value-0123")
          assert.include(JSON.stringify(read.values.inputs), "said")
        }).pipe(Effect.provide(stepsAt(directory)))
        assert.notInclude(yield* fs.readFileString(journalOf(directory, "r-1")), "vault-value-0123")
      }),
    ),
  )

  it.live("reads the values of a step, the last of each side", () =>
    withHome((directory) =>
      Effect.gen(function* () {
        const steps = yield* RunSteps
        yield* steps.put("r-1", head("review"))
        yield* steps.values("r-1", "review", "inputs", { a: { value: 1, trust: "own" } })
        yield* steps.values("r-1", "other", "inputs", { a: { value: 9, trust: "own" } })
        yield* steps.values("r-1", "review", "outputs", { b: { value: "x", trust: "team" } })
        yield* steps.values("r-1", "review", "outputs", { b: { value: "y", trust: "team" } })
        const read = yield* steps.read("r-1", "review")
        assert.deepStrictEqual(read.values, {
          inputs: { a: { value: 1, trust: "own" } },
          outputs: { b: { value: "y", trust: "team" } },
        })
        assert.deepStrictEqual(yield* steps.valuesOf("r-1", "none"), {})
        assert.isTrue(Exit.isFailure(yield* Effect.exit(steps.read("r-1", "none"))))
      }).pipe(Effect.provide(stepsAt(directory))),
    ),
  )

  it.live("refuses a line of values over 256 KiB, and 32 MiB of values a run, heads aside", () =>
    withHome((directory) =>
      Effect.gen(function* () {
        const steps = yield* RunSteps
        const big = yield* Effect.flip(
          steps.values("r-1", "a", "inputs", {
            text: { value: "x".repeat(300_000), trust: "own" },
          }),
        )
        assert.instanceOf(big, StepTooLarge)
        // 200 KiB a line: 163 of them fit in 32 MiB, the next one does not.
        const chunk = { text: { value: "y".repeat(200 * 1024), trust: "own" as const } }
        const fits = Math.floor(STEP_VALUES_RUN_BYTES / (200 * 1024 + 60))
        for (let i = 0; i < fits; i += 1) {
          yield* steps.values("r-1", `item[${i}]`, "outputs", chunk)
          // Heads do not count.
          yield* steps.put("r-1", head(`item[${i}]`, { state: "done" }))
        }
        const over = yield* Effect.flip(steps.values("r-1", "last", "outputs", chunk))
        assert.instanceOf(over, StepTooLarge)
        assert.strictEqual(
          "key" in over.message ? over.message.key : null,
          "core.run.steps.runTooLarge",
        )
        // Another run has its own room.
        yield* steps.values("r-2", "a", "outputs", chunk)
      }).pipe(Effect.provide(stepsAt(directory))),
    ),
  )

  it.live("forces to the disk a head that is sending, and only it", () =>
    withHome((directory) => {
      const synced: Synced = { count: 0 }
      return Effect.gen(function* () {
        const steps = yield* RunSteps
        yield* steps.put("r-1", head("post"))
        yield* steps.values("r-1", "post", "inputs", { a: { value: 1, trust: "own" } })
        assert.strictEqual(synced.count, 0)
        yield* steps.put("r-1", head("post", { state: "sending" }))
        assert.strictEqual(synced.count, 1)
        yield* steps.put("r-1", head("post", { state: "done", endedAt: 3 }))
        assert.strictEqual(synced.count, 1)
      }).pipe(Effect.provide(stepsAt(directory, synced)))
    }),
  )

  it.live("dies on a head over 4 KiB: a bug of the kind", () =>
    withHome((directory) =>
      Effect.gen(function* () {
        const steps = yield* RunSteps
        const exit = yield* Effect.exit(
          steps.put("r-1", head("big", { detail: literal("z".repeat(5000)) })),
        )
        assert.isTrue(Exit.isFailure(exit) && Exit.hasDies(exit))
      }).pipe(Effect.provide(stepsAt(directory))),
    ),
  )

  it.live("watches the heads with their progress, and forgets a purged run", () =>
    withHome((directory) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const steps = yield* RunSteps
        yield* steps.put("r-1", head("each"))
        yield* steps.put("r-1", head("each[0].fix", { parent: "each", state: "done" }))
        yield* steps.put("r-1", head("each[1].fix", { parent: "each", state: "failed" }))
        yield* steps.put("r-1", head("each[2].fix", { parent: "each" }))
        const [first] = yield* steps.watch("r-1").pipe(Stream.take(1), Stream.runCollect)
        assert.isTrue(first?.reset)
        const each = first?.put.find((view) => view.id === "each")
        assert.deepStrictEqual(each?.progress, { done: 1, failed: 1, total: 3 })
        assert.isNull(first?.put.find((view) => view.id === "each[0].fix")?.progress ?? null)

        yield* steps.forget("r-1")
        assert.strictEqual((yield* steps.all("r-1")).size, 0)
        assert.isFalse(yield* fs.exists(journalOf(directory, "r-1")))
      }).pipe(Effect.provide(stepsAt(directory))),
    ),
  )
})
