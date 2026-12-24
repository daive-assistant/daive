import { join } from "node:path"
import {
  ME_GRANT,
  type PluginRead,
  PluginsMessages,
  SESSION_TURN_LIMITS,
} from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { SessionTexts } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Context, Effect, Fiber, FileSystem, Stream } from "effect"
import { HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { envOf } from "./pluginFacade.ts"

vi.setConfig({ testTimeout: 60_000 })

/** A token's shape, which the core's Redactor scrubs from what leaves. */
const TOKEN = "glpat-abcdefghijklmnop"

/** Claude signs the webhooks, says a token, then more than a text may hold. */
const SIGNS = conversation("signs-webhooks", {
  turns: [
    [
      step.say(`The body is sent unsigned: ${TOKEN} signs it.`),
      step.edit({ file: "webhooks.ts", old: "send(body)", new: "send(sign(body))" }),
      step.say("Signed."),
    ],
    [
      // The token lies across the cut: scrubbed first, no half of it is left.
      step.say(`${"a".repeat(SESSION_TURN_LIMITS.text - 8)} ${TOKEN} and more`),
    ],
  ],
})

/** Sends `text` to the session `id`, and waits for the end of its turn, the `turn`-th. */
const said = (id: string, text: string, turn: number) =>
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    let ended = 0
    const waiting = yield* Effect.forkScoped(
      sessions.watch(id).pipe(
        Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++ended === turn),
        Stream.runDrain,
      ),
    )
    yield* sessions.send(id, text)
    yield* Fiber.join(waiting)
  })

/** What the plugin `id`, whose manifest declares `reads`, reads of the session `session`. */
const readBy = (id: string, reads: ReadonlyArray<PluginRead>, session: string) =>
  Effect.flatMap(envOf({ id, reads }), (env) => Context.get(env, SessionTexts).read(session))

describe("what is said in the sessions, read by a plugin (SessionTexts)", () => {
  it.live("is my messages and Claude's, scrubbed then cut, a restart included", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-texts-home-" })
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "daive-texts-" })
      yield* fs.writeFileString(join(cwd, "webhooks.ts"), "send(body)\n")
      const app = TestApp({ home, conversations: [SIGNS] })

      const [id, before] = yield* Effect.gen(function* () {
        const sessions = yield* HeldSessions
        const session = yield* sessions.create({ grant: ME_GRANT, cwd, title: "Webhooks" })
        assert.deepStrictEqual(yield* readBy("reader", ["conversations"], session.id), [])
        yield* said(session.id, "/conversation signs-webhooks", 1)
        yield* said(session.id, `Now with ${TOKEN}`, 2)
        return [session.id, yield* readBy("other", ["conversations"], session.id)] as const
      }).pipe(Effect.scoped, Effect.provide(app))

      const texts = before.map((one) => [one.who, one.text])
      assert.deepStrictEqual(texts.slice(0, -1), [
        ["me", "/conversation signs-webhooks"],
        ["claude", "The body is sent unsigned: ••• signs it."],
        ["claude", "Signed."],
        ["me", "Now with •••"],
      ])
      const long = before.at(-1)
      assert.isAtMost(long?.text.length ?? 0, SESSION_TURN_LIMITS.text)
      assert.isTrue(long?.text.endsWith("…"))
      assert.notInclude(long?.text, "glpat")
      assert.isTrue(before.every((one, at) => one.at >= (before[at - 1]?.at ?? 0)))

      // Daive keeps no conversation: it is read again from Claude Code's own transcript.
      yield* Effect.gen(function* () {
        const again = yield* readBy("reader", ["conversations"], id)
        assert.deepStrictEqual(
          again.map((one) => [one.who, one.text]),
          texts,
        )
      }).pipe(Effect.scoped, Effect.provide(app))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("is still read once the session was closed, as a run closes its own", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "daive-texts-" })
      yield* Effect.gen(function* () {
        const sessions = yield* HeldSessions
        const { id } = yield* sessions.create({ grant: ME_GRANT, cwd, title: "Webhooks" })
        yield* said(id, "Why are they unsigned?", 1)
        const before = yield* readBy("reader", ["conversations"], id)
        yield* sessions.remove(id)
        assert.strictEqual((yield* Effect.flip(sessions.get(id)))._tag, "Refused")
        assert.deepStrictEqual(yield* readBy("other", ["conversations"], id), before)
        assert.strictEqual(before[0]?.text, "Why are they unsigned?")
      }).pipe(Effect.scoped, Effect.provide(TestApp()))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("refuses a plugin whose manifest does not declare it, and a session not held", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "daive-texts-" })
      yield* Effect.gen(function* () {
        const sessions = yield* HeldSessions
        const { id } = yield* sessions.create({ grant: ME_GRANT, cwd, title: "Webhooks" })
        // The code Claude writes is another read: one does not give the other.
        const refused = yield* Effect.flip(readBy("blind", ["sessionEdits"], id))
        assert.deepStrictEqual(
          refused.message,
          PluginsMessages.text("conversationsUndeclared", { id: "blind" }),
        )
        const unknown = yield* Effect.flip(readBy("reader", ["conversations"], "nope"))
        assert.strictEqual(unknown._tag, "Refused")
      }).pipe(Effect.scoped, Effect.provide(TestApp()))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
