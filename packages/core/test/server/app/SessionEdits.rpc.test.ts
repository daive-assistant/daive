import { join } from "node:path"
import {
  ME_GRANT,
  PluginsMessages,
  type SessionEdit,
  type SessionEntry,
} from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Fiber, FileSystem, Queue, Stream } from "effect"
import { HeldSessions, pluginClient, TestApp } from "../../../src/testing/index.ts"
import { itemsOf } from "../../../src/web/features/sessions/model/conversationModel.ts"
import { turnsOf } from "../../../src/web/features/sessions/model/turnsModel.ts"
import { EditBlind } from "../../fixtures/plugins/edit-blind/src/shared/plugin.ts"
import { EditReader } from "../../fixtures/plugins/edit-reader/src/shared/plugin.ts"
import { FIXTURE_PLUGINS } from "../../helpers.ts"

vi.setConfig({ testTimeout: 30_000 })

/** A token's shape, which the core's Redactor scrubs from the words that leave. */
const TOKEN = "glpat-abcdefghijklmnop"

/** Claude signs the webhooks, then, on my next message, adds the key. */
const SIGNS = conversation("signs-webhooks", {
  turns: [
    [
      step.say(`The body is sent unsigned from one place: ${TOKEN} signs it.`),
      step.edit({ file: "src/webhooks.ts", old: "send(body)", new: "send(sign(body))" }),
      step.edit({ file: "src/webhooks.ts", old: "nope", new: "never" }),
      step.say("Signed."),
    ],
    [step.edit({ file: "src/webhooks.ts", old: "sign(body)", new: "sign(body, key)" })],
  ],
})

/** Waits until the session `id` ended its `turns`-th turn. */
const turnsEnded = (id: string, turns: number) =>
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    let ended = 0
    yield* sessions.watch(id).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++ended === turns),
      Stream.runDrain,
      Effect.orDie,
    )
  })

/** The entries of the session `id`, up to `seq`. */
const entriesTo = (id: string, seq: number) =>
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    const all: Array<SessionEntry> = []
    yield* sessions.watch(id).pipe(
      Stream.takeUntil((entry) => entry.seq >= seq),
      Stream.runForEach((entry) => Effect.sync(() => all.push(entry))),
      Effect.orDie,
    )
    return all
  })

/** The turn of the item `seq` on the session's page. */
const pageTurnOf = (entries: ReadonlyArray<SessionEntry>, seq: number) =>
  turnsOf(itemsOf(entries), { underWay: false, cut: false }).find((turn) =>
    [...(turn.message === null ? [] : [turn.message]), ...turn.answer].some(
      (item) => item.seq === seq,
    ),
  )?.number

const app = TestApp({
  plugins: [join(FIXTURE_PLUGINS, "edit-reader"), join(FIXTURE_PLUGINS, "edit-blind")],
  conversations: [SIGNS],
})

describe("the code Claude writes, read by a plugin (SessionEdits)", () => {
  it.live("replays the edits made without error, then follows, counted as the page counts", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "daive-edits-" })
      yield* fs.makeDirectory(join(cwd, "src"))
      yield* fs.writeFileString(join(cwd, "src", "webhooks.ts"), "export const go = send(body)\n")
      const sessions = yield* HeldSessions
      const { id } = yield* sessions.create({ grant: ME_GRANT, cwd, title: "Webhooks" })
      const first = yield* Effect.forkScoped(turnsEnded(id, 1))
      yield* sessions.send(id, "/conversation signs-webhooks")
      yield* Fiber.join(first)

      const reader = yield* pluginClient(EditReader)
      const got = yield* Queue.unbounded<SessionEdit>()
      yield* Effect.forkScoped(
        reader.Edits({ session: id }).pipe(
          Stream.runForEach((edit) => Queue.offer(got, edit)),
          Effect.orDie,
        ),
      )

      // What it made so far: the edit that went, not the one that failed.
      const signed = yield* Queue.take(got)
      const file = join(cwd, "src", "webhooks.ts")
      assert.deepInclude(signed, {
        session: id,
        part: 0,
        turn: 1,
        file,
        tool: "Edit",
        before: "send(body)",
        after: "send(sign(body))",
        everywhere: false,
        created: false,
      })
      assert.strictEqual(signed.why.said, "claude")
      assert.strictEqual(signed.why.text, "The body is sent unsigned from one place: ••• signs it.")
      const before = yield* entriesTo(id, signed.seq)
      assert.strictEqual(before.at(-1)?.event._tag, "ToolUse")
      assert.strictEqual(pageTurnOf(before, signed.seq), 1)

      // Then what it makes next, as it comes.
      const second = yield* Effect.forkScoped(turnsEnded(id, 2))
      yield* sessions.send(id, "Add the key")
      yield* Fiber.join(second)
      const keyed = yield* Queue.take(got)
      assert.deepInclude(keyed, { turn: 2, before: "sign(body)", after: "sign(body, key)" })
      assert.deepStrictEqual(keyed.why, { text: "Add the key", said: "me" })
      assert.isTrue(keyed.seq > signed.seq)
      assert.strictEqual(yield* Queue.size(got), 0)
      assert.strictEqual(pageTurnOf(yield* entriesTo(id, keyed.seq), keyed.seq), 2)
      assert.strictEqual(
        yield* fs.readFileString(file),
        "export const go = send(sign(body, key))\n",
      )
    }).pipe(Effect.scoped, Effect.provide(app), Effect.provide(NodeServices.layer)),
  )

  it.live("refuses a plugin whose manifest does not declare it, and a session not held", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "daive-edits-" })
      const sessions = yield* HeldSessions
      const { id } = yield* sessions.create({ grant: ME_GRANT, cwd, title: "Webhooks" })

      const blind = yield* pluginClient(EditBlind)
      const refused = yield* Effect.flip(Stream.runCollect(blind.Edits({ session: id })))
      assert.strictEqual(refused._tag, "Refused")
      assert.deepStrictEqual(
        refused._tag === "Refused" ? refused.message : null,
        PluginsMessages.text("sessionEditsUndeclared", { id: "edit-blind" }),
      )

      const reader = yield* pluginClient(EditReader)
      const unknown = yield* Effect.flip(Stream.runCollect(reader.Edits({ session: "nope" })))
      assert.strictEqual(unknown._tag, "Refused")
    }).pipe(Effect.scoped, Effect.provide(app), Effect.provide(NodeServices.layer)),
  )
})
