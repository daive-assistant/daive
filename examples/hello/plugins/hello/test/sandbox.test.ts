import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  HeldSessions,
  pluginClient,
  SandboxScripted,
  SandboxTestApp,
  sandboxClient,
} from "@daive/sandbox/testing"
import { ME_GRANT } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber, Stream } from "effect"
import { SEEDED_COUNT, WAVES_FILE } from "../src/sandbox/index.ts"
import { Hello } from "../src/shared/plugin.ts"

/** The project of the example, whose sandbox these tests run. */
const PROJECT = fileURLToPath(new URL("../../..", import.meta.url))

/** The folder of the sandbox's home that is the `HOME` of its processes, where the cue writes. */
const USER_HOME = "user-home"

/** What a session of the sandbox said and called, until its turn ended. */
const turnOf = (id: string) =>
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    return yield* sessions.watch(id).pipe(
      Stream.map(({ event }) => event),
      Stream.takeUntil((event) => event._tag === "TurnFinished"),
      Stream.runCollect,
      Effect.timeout("10 seconds"),
    )
  })

describe("the sandbox of the hello example", () => {
  it.live("holds a conversation that greets through the tool and waits for the cue", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const sessions = yield* HeldSessions
        const hub = yield* SandboxScripted

        const cues = yield* sandbox.ListCues()
        // The plugin's cue, beside the sandbox's own (`core/clock`).
        assert.deepStrictEqual(
          cues.map((cue) => cue.id).filter((id) => id.startsWith("hello/")),
          ["hello/wave"],
        )

        yield* sandbox.PlayConversation({ conversation: "greets" })
        // A sandbox opens a session in its own home only, never in a folder of this machine.
        const folder = join((yield* sandbox.ListSandboxInfo()).home, USER_HOME, "greetings")
        mkdirSync(folder, { recursive: true })
        const session = yield* sessions.create({ cwd: folder, title: "Greet Ada", grant: ME_GRANT })
        const turn = yield* Effect.forkChild(turnOf(session.id), { startImmediately: true })
        yield* sessions.send(session.id, "Greet Ada")
        yield* Effect.gen(function* () {
          while (!hub.waitedFor.includes("wave")) yield* Effect.sleep("5 millis")
        }).pipe(Effect.timeout("10 seconds"))
        yield* sandbox.Happen({ cue: "wave" })

        const events = Array.from(yield* Fiber.join(turn))
        const said = events.flatMap((event) =>
          event._tag === "AssistantText"
            ? [event.text]
            : event._tag === "ToolResult"
              ? [event.text]
              : [],
        )
        assert.deepStrictEqual(said, [
          "I will greet Ada.",
          JSON.stringify({ name: "Ada", greeting: "Hello there", count: SEEDED_COUNT + 1 }),
          "Ada waved back.",
        ])
        // The call reached the plugin: its page shows the counter one further.
        const client = yield* pluginClient(Hello)
        assert.strictEqual((yield* client.Greet({ name: "Grace" })).count, SEEDED_COUNT + 2)
      }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped)
    }),
  )

  it.live("starts from the seed `greeted`: a ready home in which someone has waved", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const info = yield* (yield* sandboxClient).ListSandboxInfo()
        assert.deepStrictEqual([info.seed, info.profile], ["greeted", "ready"])
        const waves = readFileSync(join(info.home, USER_HOME, WAVES_FILE), "utf8")
        assert.strictEqual(waves, "wave\n")
      }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "greeted" })), Effect.scoped)
    }),
  )
})
