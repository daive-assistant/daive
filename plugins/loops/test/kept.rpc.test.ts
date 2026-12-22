import { dirname, join } from "node:path"
import { coreClient, pluginClient, textKeyOf, until } from "@daive/sandbox/testing"
import { isEnded } from "@daive/sdk/contracts"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { KEPT, KEPT_LOOP, UNTIL } from "../src/sandbox/index.ts"
import { LOOP_KIND } from "../src/server/index.ts"
import type { LoopEntry } from "../src/shared/index.ts"
import { LoopsPlugin } from "../src/shared/index.ts"
import { launch, loopUntil, onReady, runUntil, valuesOf } from "./fixtures/app.ts"

// The real app, real git and real commands: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

/** The loops I keep, once `test` holds. */
const keptUntil = (test: (loops: ReadonlyArray<LoopEntry>) => boolean) =>
  Effect.gen(function* () {
    const loops = yield* pluginClient(LoopsPlugin)
    return yield* until(loops.WatchLoops(), test)
  })

/** The names of the loops I can launch, once `test` holds. */
const launchedUntil = (test: (names: ReadonlyArray<string>) => boolean) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const names = (it: {
      readonly launchables: ReadonlyArray<{
        readonly subject: { readonly kind: string; readonly name: string }
      }>
    }) =>
      it.launchables.flatMap(({ subject }) => (subject.kind === LOOP_KIND ? [subject.name] : []))
    return names(yield* until(core.WatchCatalog(), (it) => test(names(it))))
  })

describe("the loops I keep", () => {
  it.live("one is launched as itself, with its own values, and goes to its end", () =>
    onReady(
      Effect.gen(function* () {
        const loops = yield* pluginClient(LoopsPlugin)
        const id = yield* launch({}, undefined, KEPT)
        const done = yield* runUntil(id, (run) => isEnded(run.status))
        assert.strictEqual(done.status, "succeeded")
        assert.strictEqual(done.subject.name, KEPT)
        const loop = yield* loopUntil(id, () => true)
        assert.deepStrictEqual(valuesOf(loop), [14, 11, 11, 6, 3, 3, 3, 3, 0])
        // Its line of the list says what it was launched with.
        const heads = yield* until(loops.WatchLoopHeads(), (all) => all.length > 0)
        assert.deepStrictEqual(heads, [
          { run: id, goal: KEPT_LOOP.goal, check: KEPT_LOOP.check, until: UNTIL },
        ])
      }),
    ),
  )

  it.live("are saved as files, launched under their name, and deleted", () =>
    onReady(
      Effect.gen(function* () {
        const loops = yield* pluginClient(LoopsPlugin)
        const document = { ...KEPT_LOOP, label: "Coverage up", goal: "Cover the cart." }
        const saved = yield* loops.SaveLoop({ name: null, document, base: null })
        assert.strictEqual(saved.name, "coverage-up")
        yield* launchedUntil((names) => names.includes("coverage-up"))
        // The same name again: another file, never this one written over.
        const twin = yield* loops.SaveLoop({ name: null, document, base: null })
        assert.notStrictEqual(twin.name, saved.name)
        // `new` is the unnamed loop: a file never takes it.
        const named = yield* loops.SaveLoop({
          name: null,
          document: { ...document, label: "New" },
          base: null,
        })
        assert.notStrictEqual(named.name, "new")

        const changed = yield* loops.SaveLoop({
          name: saved.name,
          document: { ...document, rounds: 3 },
          base: saved.digest,
        })
        // From what I read before that change: refused, and the file stays.
        const stale = yield* Effect.flip(
          loops.SaveLoop({ name: saved.name, document, base: saved.digest }),
        )
        assert.strictEqual(textKeyOf(stale), "loops.refused.changed")
        const kept = yield* Effect.flip(loops.DeleteLoop({ name: saved.name, base: saved.digest }))
        assert.strictEqual(textKeyOf(kept), "loops.refused.changed")

        yield* loops.DeleteLoop({ name: saved.name, base: changed.digest })
        const names = yield* launchedUntil((all) => !all.includes(saved.name))
        assert.include(names, KEPT)
        assert.include(names, "new")
      }),
    ),
  )

  it.live("one that could not run is refused, or listed with why when a file says it", () =>
    onReady(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const loops = yield* pluginClient(LoopsPlugin)
        const refused = yield* Effect.flip(
          loops.SaveLoop({
            name: null,
            document: { ...KEPT_LOOP, until: "no number here" },
            base: null,
          }),
        )
        assert.strictEqual(textKeyOf(refused), "loops.refused.issues")

        const [seeded] = yield* keptUntil((all) => all.length === 1)
        assert.isDefined(seeded)
        const folder = dirname(seeded?.file ?? "")
        // By hand: one that is not JSON, one whose number does not read.
        yield* fs.writeFileString(join(folder, "broken.json"), "{ not json")
        yield* fs.writeFileString(
          join(folder, "wrong.json"),
          JSON.stringify({ ...KEPT_LOOP, until: "no number here" }),
        )
        const all = yield* keptUntil(
          (now) =>
            now.length === 3 && now.every((one) => one.name === KEPT || one.issues.length > 0),
        )
        assert.isNull(all.find((one) => one.name === "broken")?.document)
        assert.isNotNull(all.find((one) => one.name === "wrong")?.document)
        const names = yield* launchedUntil((now) => now.includes(KEPT))
        assert.notInclude(names, "broken")
        assert.notInclude(names, "wrong")
      }),
    ),
  )
})
