import { ME_GRANT, type SessionGlimpse } from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Fiber, Redacted, Stream } from "effect"
import { GLIMPSE_EVERY_MS } from "../../../src/server/sessions/index.ts"
import { Secrets } from "../../../src/server/settings/index.ts"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { first } from "../../helpers.ts"
import { SESSION_FOLDER } from "../../sessionFolder.ts"

/*
 * `WatchGlimpses` over the WebSocket, with the scripted Claude Code (spec 10, step 3): the last
 * eight things a session did, a secret masked, empty once the session is removed, and what a
 * watcher who comes later gets first. The rhythm (twice a second at most) and the shared reader
 * that runs only while someone watches are proved on the test clock, in `sessions/Glimpses.test.ts`.
 */

/** A secret of the vault, which Claude quotes. */
const LEAKED = "glimpsed-secret-8f1d3c5a"

/** Ten things said and done, the last one with the secret. */
const BUSY = conversation("glimpsing", {
  turns: [
    [
      step.say("I look at the tests."),
      step.tool({ tool: "Bash", input: { command: "pnpm test\npnpm lint" }, result: "ok" }),
      step.say("One fails."),
      step.tool({ tool: "Read", input: { file_path: "src/checkout.ts" }, result: "…" }),
      step.say("The total is rounded twice."),
      step.tool({ tool: "Grep", input: { pattern: "round(" }, result: "two" }),
      step.say("I fix the second one."),
      step.tool({ tool: "Bash", input: { command: "pnpm test" }, result: "ok" }),
      step.say("All green."),
      step.say(`The token was ${LEAKED}, I did not keep it.`),
    ],
  ],
})

/** The glimpses as the web keeps them: the last one per session. */
const glimpsesWhen = (when: (held: ReadonlyMap<string, SessionGlimpse>) => boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    return yield* first(
      Stream.scan(
        client.WatchGlimpses(),
        (): ReadonlyMap<string, SessionGlimpse> => new Map(),
        (held, glimpse) => new Map(held).set(glimpse.id, glimpse),
      ),
      when,
    ).pipe(Effect.timeout("15 seconds"))
  })

/** The glimpse of `id` once its last line says `text`. */
const endsWith = (id: string, text: string) => (held: ReadonlyMap<string, SessionGlimpse>) => {
  const line = held.get(id)?.lines.at(-1)?.line
  return line?._tag === "Said" && line.text.includes(text)
}

// Real sockets and timers: run on the live clock instead of TestClock.
layer(TestApp({ conversations: [BUSY] }), { excludeTestServices: true })(
  "glimpses over WebSocket",
  (it) => {
    describe("WatchGlimpses", () => {
      it.effect("keeps the last eight things a session did, a secret masked", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          yield* (yield* Secrets).set("core", "glimpsed", Redacted.make(LEAKED))
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: SESSION_FOLDER,
          })
          const watched = yield* glimpsesWhen(endsWith(id, "I did not keep it")).pipe(
            Effect.forkChild,
          )
          yield* Effect.sleep(GLIMPSE_EVERY_MS / 5)
          yield* client.SendToSession({ id, text: "/conversation glimpsing" })
          const held = yield* Fiber.join(watched)
          const lines = held.get(id)?.lines ?? []
          assert.lengthOf(lines, 8)
          assert.deepStrictEqual(lines[0]?.line, { _tag: "Said", text: "One fails." })
          assert.deepStrictEqual(lines[1]?.line, {
            _tag: "Called",
            tool: "Read",
            target: "src/checkout.ts",
          })
          assert.isTrue(
            lines.every((row, index) => index === 0 || row.seq > (lines[index - 1]?.seq ?? 0)),
          )
          assert.notInclude(JSON.stringify(lines), LEAKED)
          assert.include(JSON.stringify(lines.at(-1)), "•••")

          // A watcher who comes later gets it first, whole.
          const later = yield* glimpsesWhen((all) => all.has(id))
          assert.deepStrictEqual(later.get(id)?.lines, lines)
        }),
      )

      it.effect("sends a removed session's glimpse empty", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const { id } = yield* (yield* HeldSessions).create({
            grant: ME_GRANT,
            cwd: SESSION_FOLDER,
          })
          yield* client.SendToSession({ id, text: "/conversation glimpsing" })
          yield* glimpsesWhen(endsWith(id, "I did not keep it"))
          const removed = yield* glimpsesWhen((all) => all.get(id)?.lines.length === 0).pipe(
            Effect.forkChild,
          )
          yield* Effect.sleep(GLIMPSE_EVERY_MS / 5)
          yield* client.RemoveSession({ id })
          const held = yield* Fiber.join(removed)
          assert.deepStrictEqual(held.get(id)?.lines, [])
        }),
      )
    })
  },
)
