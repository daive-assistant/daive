import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp, until } from "@daive/sandbox/testing"
import { Deny } from "@daive/sdk/contracts"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Fiber, Stream } from "effect"
import { Browser } from "../src/shared/index.ts"

// The real app, its sandbox and a fake browser of its own process: slower under load.
vi.setConfig({ testTimeout: 60_000 })

const PROJECT = fileURLToPath(new URL("../../../examples/browser", import.meta.url))

const inSandbox = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped)

/** A click of mine, and the keys of a word. */
const clickAt = (x: number, y: number) =>
  (["down", "up"] as const).map((type) => ({
    _tag: "Mouse" as const,
    type,
    x,
    y,
    button: "left" as const,
    clicks: 1,
    dx: 0,
    dy: 0,
    modifiers: 0,
  }))
const typed = (word: string) =>
  [...word].flatMap((key) =>
    (["down", "up"] as const).map((type) => ({
      _tag: "Key" as const,
      type,
      key,
      code: "",
      text: key,
      modifiers: 0,
    })),
  )

const newSession = Effect.gen(function* () {
  const core = yield* coreClient
  const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
  return (yield* core.CreateSession({ workspace: workspaces[0]?.id ?? "" })).id
})

describe("the panel's browser", () => {
  it.live("opens what I type, pictures it, and stops", () =>
    inSandbox(
      Effect.gen(function* () {
        const client = yield* pluginClient(Browser)
        const session = yield* newSession
        yield* client.OpenAddress({ session, address: "shop.example.com" })
        const live = yield* until(client.WatchBrowser({ session }), (it) => it._tag === "Live")
        assert.deepStrictEqual(live, {
          _tag: "Live",
          url: "https://shop.example.com",
          title: "Corner shop",
          place: "outside",
          asking: null,
          hand: "claude",
          dialog: null,
        })
        const [frame] = yield* client
          .WatchFrames({ session })
          .pipe(Stream.take(1), Stream.runCollect, Effect.timeout("10 seconds"))
        assert.include(Buffer.from(frame?.image ?? "", "base64").toString(), "Add to cart")
        assert.strictEqual(frame?.width, 1280)
        assert.include((yield* client.ReadAsText({ session })).text, "Cart: 0")

        yield* client.StopBrowser({ session })
        const closed = yield* until(client.WatchBrowser({ session }), (it) => it._tag === "Closed")
        assert.deepStrictEqual(closed, {
          _tag: "Closed",
          why: "me",
          last: "https://shop.example.com",
        })
      }),
    ),
  )

  it.live("circles what a card asks about, until it is answered", () =>
    inSandbox(
      Effect.gen(function* () {
        const core = yield* coreClient
        const client = yield* pluginClient(Browser)
        const session = yield* newSession
        yield* core.SendToSession({ id: session, text: "/conversation orders-outside" })
        const asking = yield* until(
          client.WatchBrowser({ session }),
          (it) => it._tag === "Live" && it.asking !== null,
        )
        if (asking._tag !== "Live") return assert.fail("not live")
        assert.strictEqual(asking.asking?.element, "textbox “Email”")
        assert.deepStrictEqual(asking.asking?.box, { x: 240, y: 124, width: 420, height: 44 })

        const sessions = yield* until(core.WatchSessions(), (all) =>
          all.some((one) => one.id === session && one.pending.length > 0),
        )
        const card = sessions.find((one) => one.id === session)?.pending[0]
        yield* core.AnswerPermission({
          id: session,
          requestId: card?.id ?? "",
          decision: new Deny({ reason: "no" }),
        })
        yield* until(
          client.WatchBrowser({ session }),
          (it) => it._tag === "Live" && it.asking?.element !== "textbox “Email”",
        )
      }),
    ),
  )

  it.live("is mine while I drive: Claude waits, then learns only that I acted", () =>
    inSandbox(
      Effect.gen(function* () {
        const core = yield* coreClient
        const client = yield* pluginClient(Browser)
        const session = yield* newSession
        yield* client.OpenAddress({ session, address: "https://shop.example.com/checkout" })

        // Without the hand, nothing of mine goes to the page.
        const early = yield* Effect.flip(client.SendInput({ session, inputs: [] }))
        assert.include(JSON.stringify(early), "refused.browser")

        yield* client.TakeHand({ session })
        yield* until(
          client.WatchBrowser({ session }),
          (it) => it._tag === "Live" && it.hand === "me",
        )

        // Claude asks to read while I drive: the call waits.
        yield* core.SendToSession({ id: session, text: "/conversation reads-the-page" })
        const entries = yield* core.WatchSession({ id: session }).pipe(
          Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
          Stream.runCollect,
          Effect.forkChild,
        )
        yield* Effect.sleep("1 second")
        assert.isUndefined(entries.pollUnsafe())

        // I click the field, type, and give the page back.
        yield* client.SendInput({ session, inputs: [...clickAt(450, 154), ...typed("s3cret")] })
        yield* client.GiveHand({ session })
        const results = JSON.stringify(yield* Fiber.join(entries))
        assert.include(results, "The person acted on the page meanwhile.")
        assert.include(results, ": s3cret")
      }),
    ),
  )

  it.live("answers a box of the page only with the hand", () =>
    inSandbox(
      Effect.gen(function* () {
        const client = yield* pluginClient(Browser)
        const session = yield* newSession
        yield* client.OpenAddress({ session, address: "https://shop.example.com/offer" })
        const blocked = yield* until(
          client.WatchBrowser({ session }),
          (it) => it._tag === "Live" && it.dialog !== null,
        )
        assert.deepStrictEqual(blocked._tag === "Live" ? blocked.dialog : null, {
          kind: "confirm",
          text: "Keep the offer?",
        })
        yield* Effect.flip(client.AnswerDialog({ session, accept: true }))
        yield* client.TakeHand({ session })
        yield* client.AnswerDialog({ session, accept: true })
        yield* until(
          client.WatchBrowser({ session }),
          (it) => it._tag === "Live" && it.dialog === null,
        )
      }),
    ),
  )

  it.live("refuses what is no web address, and a session I do not have", () =>
    inSandbox(
      Effect.gen(function* () {
        const client = yield* pluginClient(Browser)
        const session = yield* newSession
        for (const [id, address] of [
          [session, "file:///etc/passwd"],
          ["nobody", "example.com"],
        ] as const) {
          const refused = yield* Effect.flip(client.OpenAddress({ session: id, address }))
          assert.strictEqual(refused._tag, "Refused")
        }
      }),
    ),
  )
})
