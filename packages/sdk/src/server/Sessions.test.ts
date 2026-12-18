import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { literal } from "../contracts/index.ts"
import {
  fakeOwnSession,
  type OwnSession,
  type PluginSessionSpec,
  type Sessions,
} from "./Sessions.ts"

describe("the sessions a plugin is given", () => {
  it("never answer for me, nor read another's conversation, nor change a mode", () => {
    // What a plugin's code is checked against: each line below would be a plugin writing past
    // the facade. It does not compile, which is the whole point.
    const probe = (sessions: Sessions["Service"], own: OwnSession) => {
      // @ts-expect-error only I answer a request, from the web
      void sessions.answer
      // @ts-expect-error a session is read whole only by its holder (`own`)
      void sessions.get
      // @ts-expect-error every event of every session is the core's alone
      void sessions.events
      // @ts-expect-error a plugin sends only in a session it holds
      void sessions.send
      // @ts-expect-error the past sessions are the web's to list
      void sessions.past
      // @ts-expect-error no answer through a session it holds either
      void own.answer
      // @ts-expect-error a plugin never changes the permission mode of a session
      void own.setOptions({ permissionMode: "auto" })
    }
    void probe
    // @ts-expect-error the run of a session is the core's to set
    const run: PluginSessionSpec = { cwd: "/w", run: "r1" }
    const owned = { path: "/w", branch: "b", owned: true }
    // @ts-expect-error the worktree of a session is the placement's
    const worktree: PluginSessionSpec = { cwd: "/w", worktree: owned }
    void run
    void worktree
  })

  it.effect("are faked by what a test gives, the rest refused", () =>
    Effect.gen(function* () {
      const sent: Array<string> = []
      const own = fakeOwnSession({
        id: "s1",
        send: (text) => Effect.sync(() => void sent.push(text)),
      })
      yield* own.send("hello")
      assert.deepStrictEqual(sent, ["hello"])
      assert.strictEqual(own.id, "s1")
      const refused = yield* Effect.flip(own.interrupt)
      assert.deepStrictEqual(refused.message, literal("Not faked: session s1"))
      assert.strictEqual((yield* Effect.flip(Stream.runDrain(own.watch)))._tag, "Refused")
    }),
  )
})
