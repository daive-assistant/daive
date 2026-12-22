import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import type { SessionSummary } from "../contracts/index.ts"
import {
  type AuthorSpec,
  authorSessions,
  type OpenAuthor,
  PROPOSING_AUTHOR_DISALLOWED,
  WRITING_AUTHOR_DISALLOWED,
} from "./Author.ts"
import { fakeOwnSession, type PluginSessionSpec, Sessions } from "./Sessions.ts"

const SPEC: AuthorSpec = {
  owner: "demo",
  kind: "thing",
  anyLabel: "things",
  cwd: "/tmp/thing",
  instructions: "Write things.",
  tools: ["demo_check"],
}

/** What an author reads of a session it may take up again. */
const held = (
  id: string,
  updatedAt: number,
  more: { readonly label?: string; readonly cwd?: string; readonly kind?: string } = {},
) =>
  ({
    id,
    updatedAt,
    cwd: more.cwd ?? SPEC.cwd,
    origin: { plugin: SPEC.owner, kind: more.kind ?? SPEC.kind, label: more.label ?? "one" },
  }) as unknown as SessionSummary

/** `open` of an author of `spec` over the sessions `list`: what it answers and what it created. */
const opened = (
  spec: AuthorSpec,
  input: OpenAuthor = { subject: "one" },
  list: ReadonlyArray<SessionSummary> = [],
) => {
  const created: Array<PluginSessionSpec> = []
  const sessions = Sessions.of({
    list: Effect.succeed(list),
    changes: Stream.empty,
    create: (asked) => {
      created.push(asked)
      return Effect.succeed(fakeOwnSession({ id: "s-new" }))
    },
    own: () => Effect.die("not used by an author"),
  })
  return Effect.gen(function* () {
    const open = yield* authorSessions(spec)
    const answer = yield* open(input)
    return { answer, created: created[0] }
  }).pipe(Effect.provideService(Sessions, sessions))
}

describe("authorSessions", () => {
  it.effect("opens a proposing author by default: no writing tool, in my default mode", () =>
    Effect.gen(function* () {
      const { answer, created } = yield* opened(SPEC)
      assert.deepStrictEqual(answer, { session: "s-new" })
      // No mode: the core gives the one of Settings › Sessions.
      assert.isUndefined(created?.permissionMode)
      // Nor a model, nor an effort: Claude Code's own.
      assert.isFalse("model" in (created ?? {}) || "effort" in (created ?? {}))
      assert.deepStrictEqual(created?.disallowedTools, [...PROPOSING_AUTHOR_DISALLOWED])
      assert.strictEqual(created?.instructions, "Write things.")
      assert.deepStrictEqual(created?.origin, { plugin: "demo", kind: "thing", label: "one" })
    }),
  )

  it.effect("opens an author that writes in its folder: edits taken there, nothing run", () =>
    Effect.gen(function* () {
      const { created } = yield* opened({ ...SPEC, writes: "cwd" })
      assert.strictEqual(created?.cwd, "/tmp/thing")
      assert.strictEqual(created?.permissionMode, "acceptEdits")
      assert.deepStrictEqual(created?.disallowedTools, [...WRITING_AUTHOR_DISALLOWED])
      assert.include(created?.disallowedTools ?? [], "Bash")
      assert.notInclude(created?.disallowedTools ?? [], "Write")
      const chosen = yield* opened({ ...SPEC, writes: "cwd", permissionMode: "plan" })
      assert.strictEqual(chosen.created?.permissionMode, "plan")
    }),
  )

  it.effect("starts its sessions with the model and the effort its plugin says", () =>
    Effect.gen(function* () {
      const { created } = yield* opened({ ...SPEC, model: "opus", effort: "high" })
      assert.deepStrictEqual([created?.model, created?.effort], ["opus", "high"])
    }),
  )

  it.effect("gives an author its own tools and no other, not even those every session gets", () =>
    Effect.gen(function* () {
      const { created } = yield* opened({ ...SPEC, tools: ["demo_check", "demo_check", "demo_b"] })
      assert.deepStrictEqual(created?.daiveTools, ["demo_check", "demo_b"])
      assert.isUndefined(created?.tools)
    }),
  )

  it.effect("reads its instructions when a session opens, not when the author is made", () =>
    Effect.gen(function* () {
      let about = "first"
      const spec = { ...SPEC, instructions: () => `Write the ${about} thing.` }
      about = "second"
      const { created } = yield* opened(spec)
      assert.strictEqual(created?.instructions, "Write the second thing.")
    }),
  )

  it.effect(
    "names a session by the person's words, then the subject's key when it says something",
    () =>
      Effect.gen(function* () {
        assert.strictEqual((yield* opened(SPEC)).created?.title, "thing · one")
        assert.strictEqual(
          (yield* opened(SPEC, { subject: "one", title: "  My review  " })).created?.title,
          "My review · one",
        )
        assert.strictEqual(
          (yield* opened({ ...SPEC, subjectInTitle: false })).created?.title,
          "thing",
        )
        const fresh = yield* opened(
          { ...SPEC, panel: true, href: "/p/demo/new" },
          { subject: null },
        )
        assert.strictEqual(fresh.created?.title, "thing")
        assert.deepStrictEqual(fresh.created?.origin, {
          plugin: "demo",
          kind: "thing",
          label: "things",
          href: "/p/demo/new",
          panel: true,
        })
      }),
  )

  it.effect("takes up the latest session still held about the document, in its folder", () =>
    Effect.gen(function* () {
      const list = [
        held("s-old", 10),
        held("s-latest", 30),
        held("s-other-document", 40, { label: "two" }),
        held("s-elsewhere", 50, { cwd: "/tmp/moved" }),
        held("s-other-kind", 60, { kind: "other" }),
      ]
      const again = yield* opened(SPEC, { subject: "one" }, list)
      assert.deepStrictEqual(again.answer, { session: "s-latest" })
      assert.isUndefined(again.created)
      // A new conversation when I ask for one, or when none is held about it.
      const fresh = yield* opened(SPEC, { subject: "one", fresh: true }, list)
      assert.deepStrictEqual(fresh.answer, { session: "s-new" })
      const none = yield* opened(SPEC, { subject: "three" }, list)
      assert.deepStrictEqual(none.answer, { session: "s-new" })
    }),
  )
})
