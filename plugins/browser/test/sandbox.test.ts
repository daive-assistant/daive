import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { coreClient, SandboxTestApp, sandboxClient, until } from "@daive/sandbox/testing"
import { Allow, Deny, type Session } from "@daive/sdk/contracts"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Stream } from "effect"

// The real app, its sandbox and a fake browser of its own process: slower under load.
vi.setConfig({ testTimeout: 60_000 })

/** The project of the example, whose sandbox these tests run (on a home of their own). */
const PROJECT = fileURLToPath(new URL("../../../examples/browser", import.meta.url))

/** A session that just sent `/conversation <name>`. */
const played = (name: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
    const { id } = yield* core.CreateSession({ workspace: workspaces[0]?.id ?? "" })
    yield* core.SendToSession({ id, text: `/conversation ${name}` })
    return id
  })

/** What the tools of its first turn gave back, once it ended. */
const resultsOf = (id: string) =>
  Effect.gen(function* () {
    const entries = yield* (yield* coreClient).WatchSession({ id }).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
      Stream.runCollect,
      Effect.timeout("30 seconds"),
    )
    return entries.flatMap(({ event }) => (event._tag === "ToolResult" ? [event] : []))
  })

/** The card the session waits on, answered. */
const answerCard = (id: string, yes: boolean, after = new Set<string>()) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const waiting = (sessions: ReadonlyArray<Session>) =>
      sessions.find((one) => one.id === id)?.pending.find((card) => !after.has(card.id))
    const all = yield* until(core.WatchSessions(), (sessions) => waiting(sessions) !== undefined)
    const card = waiting(all)
    if (card === undefined) return yield* Effect.die("no card")
    after.add(card.id)
    yield* core.AnswerPermission({
      id,
      requestId: card.id,
      decision: yes ? new Allow({}) : new Deny({ reason: "no" }),
    })
    return JSON.stringify(card)
  })

/** The fake browsers of `session` that run, by process id: other files' tests run beside. */
const browsers = (session: string): ReadonlyArray<string> => {
  try {
    const found = execFileSync("pgrep", [
      "-f",
      `fakes/agent-browser.ts --serve /tmp/daive-b-.*${session}`,
    ])
    return found.toString().trim().split("\n")
  } catch {
    return []
  }
}

const inSandbox = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped)

describe("the sandbox of the browser", () => {
  it.live("clicks on my machine without a card", () =>
    inSandbox(
      Effect.gen(function* () {
        const id = yield* played("tries-the-cart")
        const [opened, clicked, logged, shot] = (yield* resultsOf(id)).map((one) =>
          JSON.stringify(one),
        )
        assert.include(opened, "Cart: 0")
        assert.include(clicked, "Cart: 1")
        // Text of a page is fenced for the model, and a request shows without its values.
        assert.include(logged, "/favicon.ico?v=… → 404")
        assert.include(shot, ".jpg")
      }),
    ),
  )

  it.live("leaves no browser behind when Daive stops", () =>
    Effect.gen(function* () {
      const { id, during } = yield* inSandbox(
        Effect.gen(function* () {
          const id = yield* played("tries-the-cart")
          yield* resultsOf(id)
          return { id, during: browsers(id) }
        }),
      )
      assert.strictEqual(during.length, 1)
      assert.deepStrictEqual(browsers(id), [])
    }),
  )

  it.live("asks before each gesture outside, and does nothing on a no", () =>
    inSandbox(
      Effect.gen(function* () {
        const id = yield* played("orders-outside")
        const seen = new Set<string>()
        const typing = yield* answerCard(id, true, seen)
        assert.include(typing, "ana@example.com")
        assert.include(typing, "https://shop.example.com/checkout")
        assert.include(yield* answerCard(id, false, seen), "Place order")
        const results = (yield* resultsOf(id)).map((one) => JSON.stringify(one))
        assert.include(results[1], "ana@example.com")
        assert.notInclude(JSON.stringify(results), "Order placed")
      }),
    ),
  )

  it.live("refuses the gesture when the page changed while its card waited", () =>
    inSandbox(
      Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const core = yield* coreClient
        const id = yield* played("orders-outside")
        const seen = new Set<string>()
        yield* answerCard(id, true, seen)
        yield* until(core.WatchSessions(), (all) =>
          all.some((one) => one.id === id && one.pending.some((card) => !seen.has(card.id))),
        )
        yield* sandbox.Happen({ cue: "page-changes" })
        yield* answerCard(id, true, seen)
        const results = (yield* resultsOf(id)).map((one) => JSON.stringify(one))
        assert.include(results[2] ?? "", "The page changed since", JSON.stringify(results))
      }),
    ),
  )

  it.live("asks before an address a page asked it to open", () =>
    inSandbox(
      Effect.gen(function* () {
        const id = yield* played("reads-a-trap")
        const card = yield* answerCard(id, false)
        assert.include(card, "evil.example")
        const results = (yield* resultsOf(id)).map((one) => JSON.stringify(one))
        assert.notInclude(results[1], "ERR_NAME_NOT_RESOLVED")
      }),
    ),
  )
})
