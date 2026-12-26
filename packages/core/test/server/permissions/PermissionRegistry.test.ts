import { askOrAuto, literal, type PermissionHolder } from "@daive/sdk/contracts"
import type { PermissionChange } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Scope, Stream, SubscriptionRef } from "effect"
import { PermissionRegistry } from "../../../src/server/permissions/index.ts"

const permission = (id: string, auto = false) => askOrAuto({ id, label: literal(id), auto })

const HOLDER: PermissionHolder = {
  id: "mine",
  label: literal("Mine"),
  digest: "1",
  permissions: [
    permission("post"),
    { ...permission("secret", true), locked: literal("The vault decides.") },
  ],
}

const REVIEW: PermissionHolder = { ...HOLDER, id: "pulled", review: literal("Changed.") }

const VALUES: Readonly<Record<string, string>> = { post: "auto" }

const change = {
  owner: "probe",
  book: "things",
  holder: "mine",
  digest: "1",
  values: VALUES,
}

const keyOf = (refused: { readonly message: object }) =>
  "key" in refused.message ? refused.message.key : null

/** A registry with one book of two holders, and what was set through it. */
const withBook = Effect.gen(function* () {
  const registry = yield* PermissionRegistry
  const sent: Array<PermissionChange> = []
  yield* registry.register("probe", {
    name: "things",
    label: literal("Things"),
    help: literal("Some."),
    holders: Stream.succeed([HOLDER, REVIEW]),
    set: (one) => Effect.sync(() => void sent.push(one)),
  })
  return { registry, sent }
})

describe("the registry of the permissions", () => {
  it.effect("hands my change over to the book that holds the truth", () =>
    Effect.gen(function* () {
      const { registry, sent } = yield* withBook
      yield* registry.set(change)
      assert.deepStrictEqual(sent, [{ holder: HOLDER, values: { post: "auto" } }])
    }).pipe(Effect.provide(PermissionRegistry.layer)),
  )

  it.effect("refuses what I did not see, what waits for my review and what is locked", () =>
    Effect.gen(function* () {
      const { registry, sent } = yield* withBook
      const refusedAs = (one: Partial<typeof change>) =>
        Effect.map(Effect.flip(registry.set({ ...change, ...one })), keyOf)
      assert.strictEqual(yield* refusedAs({ book: "none" }), "core.permissions.refused.unknown")
      assert.strictEqual(yield* refusedAs({ holder: "none" }), "core.permissions.refused.unknown")
      assert.strictEqual(yield* refusedAs({ digest: "0" }), "core.permissions.refused.changed")
      assert.strictEqual(yield* refusedAs({ holder: "pulled" }), "core.permissions.refused.review")
      for (const [values, why] of [
        [{ other: "auto" }, "unknown"],
        [{ post: "always" }, "unknown"],
        [{ post: "auto", secret: "ask" }, "locked"],
      ] as const) {
        assert.strictEqual(yield* refusedAs({ values }), `core.permissions.refused.${why}`)
      }
      assert.deepStrictEqual(sent, [], "nothing is set in part")
    }).pipe(Effect.provide(PermissionRegistry.layer)),
  )

  it.effect("shows every book live, one that breaks as empty, until its owner goes", () =>
    Effect.gen(function* () {
      const registry = yield* PermissionRegistry
      const holders = yield* SubscriptionRef.make<ReadonlyArray<PermissionHolder>>([])
      const plugin = yield* Scope.make()
      const book = { label: literal("Things"), help: literal("Some."), set: () => Effect.void }
      yield* registry
        .register("probe", {
          ...book,
          name: "things",
          holders: SubscriptionRef.changes(holders),
        })
        .pipe(Scope.provide(plugin))
      yield* registry.register("core", { ...book, name: "broken", holders: Stream.die("no") })
      const shown = registry.changes.pipe(
        Stream.map((groups) => groups.map((one) => [one.owner, one.book, one.holders.length])),
      )
      const now = Effect.map(Stream.runCollect(Stream.take(shown, 1)), ([one]) => one)
      assert.deepStrictEqual(yield* now, [
        ["probe", "things", 0],
        ["core", "broken", 0],
      ])
      yield* SubscriptionRef.set(holders, [HOLDER])
      assert.deepStrictEqual(yield* now, [
        ["probe", "things", 1],
        ["core", "broken", 0],
      ])
      yield* Scope.close(plugin, Exit.void)
      assert.deepStrictEqual(yield* now, [["core", "broken", 0]])
    }).pipe(Effect.provide(PermissionRegistry.layer)),
  )

  it.effect("takes a name once, and one that is a name", () =>
    Effect.gen(function* () {
      const { registry } = yield* withBook
      const book = {
        label: literal("Things"),
        help: literal("Some."),
        holders: Stream.succeed([]),
        set: () => Effect.void,
      }
      for (const name of ["things", "No name"]) {
        const exit = yield* Effect.exit(registry.register("probe", { ...book, name }))
        assert.isTrue(Exit.isFailure(exit), name)
      }
    }).pipe(Effect.provide(PermissionRegistry.layer)),
  )
})
