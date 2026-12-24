import { serveFake } from "@daive/sandbox/testing"
import {
  type ChannelFailed,
  type ChannelSignal,
  type Connection,
  PluginSettings,
} from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber, Ref, Schedule, Schema, Stream, SubscriptionRef } from "effect"
import { FetchHttpClient } from "effect/http"
import { Socket } from "effect/socket"
import { DISCONNECT, writtenFrame } from "../src/sandbox/frames.ts"
import slack from "../src/sandbox/index.ts"
import {
  FAKE_APP_TOKEN,
  FAKE_USER_TOKEN,
  FakeSlack,
  initialWorld,
  WORLD_KEY,
} from "../src/sandbox/world.ts"
import { isSocketAddress, type Listener, makeSocket } from "../src/server/adapters/socket.ts"
import { makeWeb, type SlackConnection } from "../src/server/adapters/web.ts"

/** The live connection on a fake of its own, without Daive: what it says, and what it hears. */
const setup = (listener: Partial<Listener> = {}, appToken: string | null = FAKE_APP_TOKEN) =>
  Effect.gen(function* () {
    const fake = yield* serveFake(slack)
    const world = yield* fake.store.ref(WORLD_KEY, FakeSlack, () => initialWorld(Date.now()))
    const web = yield* makeWeb.pipe(Effect.provide(FetchHttpClient.layer))
    const secretOf = (name: string, placeholder: string) =>
      ({ _tag: "SecretHandle", name, placeholder }) as const
    const current: SlackConnection = {
      url: `${fake.url}/api`,
      token: secretOf("userToken", FAKE_USER_TOKEN),
    }
    const socket = yield* makeSocket({
      web,
      connection: { current: Effect.succeed(current) } as unknown as Connection<SlackConnection>,
      listener: {
        opened: () => Effect.void,
        closed: Effect.void,
        alive: Effect.void,
        heard: () => Effect.succeed([]),
        ...listener,
      },
    }).pipe(
      Effect.provideService(PluginSettings, {
        secret: () => Effect.succeed(appToken === null ? null : secretOf("appToken", appToken)),
      } as unknown as PluginSettings["Service"]),
      Effect.provide(Socket.layerWebSocketConstructorGlobal),
    )
    const signals = yield* Ref.make<ReadonlyArray<ChannelSignal>>([])
    const listen = Stream.runForEach(socket.connect, (signal) =>
      Ref.update(signals, (all) => [...all, signal]),
    ).pipe(Effect.scoped)
    /** Waits until `test` holds. */
    const when = <A>(read: Effect.Effect<A>, test: (a: A) => boolean) =>
      read.pipe(
        Effect.filterOrFail(test, () => "not yet"),
        Effect.retry(Schedule.spaced("5 millis")),
        Effect.timeout("5 seconds"),
      )
    return { fake, world, signals, listen, when }
  })

const Acknowledged = Schema.Struct({ envelope_id: Schema.String })
const isAcknowledged = Schema.is(Acknowledged)

describe("the live connection", () => {
  it.live("acknowledges an event before anything is made of it", () =>
    Effect.gen(function* () {
      const seen = yield* Ref.make<ReadonlyArray<unknown>>([])
      const received: { now: Effect.Effect<ReadonlyArray<unknown>> } = {
        now: Effect.succeed([]),
      }
      const { fake, world, signals, listen, when } = yield* setup({
        // It is heard by no one until Slack has its acknowledgement.
        heard: (event) =>
          Effect.gen(function* () {
            yield* received.now.pipe(
              Effect.filterOrFail(
                (all) => all.length > 0,
                () => "not acknowledged",
              ),
              Effect.retry(Schedule.spaced("5 millis")),
              Effect.timeout("3 seconds"),
              Effect.orDie,
            )
            yield* Ref.update(seen, (all) => [...all, event])
            return [{ kind: "channel", id: "C0BACKEND" }]
          }),
      })
      received.now = fake.push.received
      const fiber = yield* Effect.forkChild(listen)
      yield* when(Ref.get(signals), (all) => all.length === 1)
      assert.deepStrictEqual(yield* Ref.get(signals), [{ _tag: "Opened", alone: true }])

      const now = yield* SubscriptionRef.get(world)
      const [message] = now.messages
      if (message === undefined) return assert.fail("the world has no message")
      yield* fake.push.push(writtenFrame(now, message))
      yield* when(Ref.get(signals), (all) => all.length === 2)
      assert.lengthOf(yield* Ref.get(seen), 1)
      assert.deepStrictEqual((yield* Ref.get(signals))[1], {
        _tag: "Ring",
        source: "live",
        key: "all",
        rows: [{ kind: "channel", id: "C0BACKEND" }],
      })

      // One of a kind it does not know is acknowledged all the same, and says nothing.
      yield* fake.push.push({ type: "slash_commands", envelope_id: "env-other", payload: 3 })
      yield* fake.push.push({ surprise: true })
      yield* when(Ref.get(signals), (all) => all.length === 4)
      // Each is written before its signal, and still has to reach Slack.
      const acknowledged = yield* when(fake.push.received, (all) => all.length >= 2)
      assert.isTrue(acknowledged.every(isAcknowledged))
      assert.deepInclude(acknowledged, { envelope_id: "env-other" })
      assert.lengthOf(acknowledged, 2)

      // Slack asks to come back: it ends, and that is no failure.
      yield* fake.push.push(DISCONNECT)
      yield* Fiber.join(fiber)
    }).pipe(Effect.scoped),
  )

  it.live("says why it does not open, and never where", () =>
    Effect.gen(function* () {
      const failing = (effect: Effect.Effect<void, ChannelFailed>) =>
        Effect.map(Effect.flip(effect), ({ reason }) => reason)
      const without = yield* setup({}, null)
      assert.strictEqual(yield* failing(without.listen), "notSetUp")

      const { fake, listen, signals, when } = yield* setup()
      const fiber = yield* Effect.forkChild(failing(listen))
      yield* when(Ref.get(signals), (all) => all.length === 1)
      yield* fake.push.drop
      assert.strictEqual(yield* Fiber.join(fiber), "lost")
    }).pipe(Effect.scoped),
  )

  it("opens an address of Slack's own, and one of this machine for a fake alone", () => {
    const real = "https://slack.com/api"
    const fake = "http://127.0.0.1:4100/api"
    for (const [address, api, opens] of [
      ["wss://wss-primary.slack.com/link/?ticket=x", real, true],
      ["ws://wss-primary.slack.com/link/?ticket=x", real, false],
      ["wss://slack.com.evil.example/link", real, false],
      ["wss://evilslack.com/link", real, false],
      ["wss://evil.example/.slack.com", real, false],
      ["ws://127.0.0.1:4100/link", real, false],
      ["ws://127.0.0.1:4100/link", fake, true],
      ["ws://127.0.0.2:4100/link", fake, false],
      ["not an address", real, false],
    ] as const) {
      assert.strictEqual(isSocketAddress(address, api), opens, address)
    }
  })
})
