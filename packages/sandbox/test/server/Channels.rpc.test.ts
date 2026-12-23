import { join } from "node:path"
import { inspect } from "node:util"
import {
  type ChannelStatus,
  channelId,
  type DataSourceStatus,
  DEFAULT_PREFERENCES,
  dataSourceId,
  isTextKey,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Logger, Schema, type Scope, Tracer } from "effect"
import {
  coreClient,
  SandboxTestApp,
  sandboxClient,
  saveSecret,
  until,
} from "../../src/testing/index.ts"
import { TOKEN } from "../fixtures/remote/plugins/relay/src/sandbox/index.ts"
import { INSTANCE } from "../fixtures/remote/plugins/relay/src/server/index.ts"
import { CHANNEL, SOURCE } from "../fixtures/remote/plugins/relay/src/shared/plugin.ts"

/**
 * A channel end to end: the plugin `relay` opens a real WebSocket to the service its sandbox entry
 * fakes, on the address that service gives for its token.
 */

const PROJECT = join(import.meta.dirname, "..", "fixtures", "remote")
const PLUGIN = "relay"
const ID = channelId(PLUGIN, CHANNEL)
const INSTANCE_ID = dataSourceId(PLUGIN, SOURCE, INSTANCE)
const MINUTE = 60_000

const token = (value: string | null) => saveSecret({ owner: PLUGIN, name: "token", value })

const clients = Effect.gen(function* () {
  const core = yield* coreClient
  const sandbox = yield* sandboxClient
  // A page is shown: without a channel, the items are asked for every minute.
  yield* core.SetPresence({ page: "test", presence: "visible" })
  const channel = (when: (status: ChannelStatus) => boolean) =>
    until(core.WatchChannels(), (all) => all.some((one) => one.id === ID && when(one))).pipe(
      Effect.map((all) => all.find((one) => one.id === ID) as ChannelStatus),
    )
  const source = (when: (status: DataSourceStatus) => boolean) =>
    until(core.WatchDataSources(), (all) =>
      all.some((one) => one.id === INSTANCE_ID && when(one)),
    ).pipe(Effect.map((all) => all.find((one) => one.id === INSTANCE_ID) as DataSourceStatus))
  const fault = (error: "unreachable" | 401 | 429, retryAfterSeconds: number | null = null) =>
    sandbox.SetFault({
      fault: {
        _tag: "Remote",
        plugin: PLUGIN,
        latencyMs: 0,
        error:
          error === "unreachable"
            ? { _tag: "Unreachable" }
            : { _tag: "Status", status: error, retryAfterSeconds },
      },
    })
  /** The items told as new, the first first, but the one it has once its address is given. */
  const added = until(core.WatchEvents({ filter: {} }), () => true).pipe(
    Effect.map(({ events }) =>
      events
        .filter((event) => event.name === "relay.item.added")
        .map((event) => event.entity?.id)
        .filter((id) => id !== "1")
        .toReversed(),
    ),
  )
  return {
    core,
    channel,
    source,
    fault,
    added,
    mend: sandbox.ClearFault({ fault: { _tag: "Remote", plugin: PLUGIN } }),
    reconnect: core.ReconnectChannel({ id: ID }),
    cue: (cue: string, args?: Record<string, string | boolean>) =>
      sandbox.Happen({ cue, ...(args === undefined ? {} : { args }) }),
    /** Opens the channel of a relay that has its token. */
    open: Effect.gen(function* () {
      yield* token(TOKEN)
      yield* channel((one) => one.state === "open")
      return yield* source((one) => one.live)
    }),
  }
})

/** How long after its last read the instance reads next. */
const cadenceOf = (status: DataSourceStatus) => (status.nextAt ?? 0) - (status.readAt ?? 0)

const sandbox = SandboxTestApp({ project: PROJECT })
const inSandbox = <A, E>(body: Effect.Effect<A, E, Layer.Success<typeof sandbox> | Scope.Scope>) =>
  body.pipe(Effect.provide(sandbox), Effect.scoped, Effect.provide(NodeServices.layer))

describe("a plugin's channel", () => {
  it.live(
    "opens once it has its token, has its source asked for less often, and says what to read",
    () =>
      inSandbox(
        Effect.gen(function* () {
          const { channel, source, open, cue, added, core } = yield* clients
          const without = yield* channel((one) => one.state === "notSetUp")
          assert.deepStrictEqual([without.sources, without.nextAt], [[SOURCE], null])
          const before = yield* source((one) => one.state === "ok")
          assert.isFalse(before.live)
          assert.strictEqual(cadenceOf(before), MINUTE)

          assert.strictEqual(cadenceOf(yield* open), 10 * MINUTE)
          const opened = yield* channel(() => true)
          assert.isNull(opened.lastSignalAt)

          // Reading starts nothing: the pause of the automations closes nothing.
          yield* core.SetPreferences({
            patch: { automations: { ...DEFAULT_PREFERENCES.automations, paused: true } },
          })
          // The service says it on the connection alone: nothing else has the items read.
          yield* cue("item-pushed", { title: "Second" })
          const read = yield* source((one) => one.rows === 2)
          assert.isTrue(read.live)
          const heard = yield* channel(() => true)
          assert.deepStrictEqual([heard.state, heard.since], ["open", opened.since])
          assert.isNotNull(heard.lastSignalAt)
          assert.deepStrictEqual(yield* added, ["2"])
        }),
      ),
    60_000,
  )

  it.live(
    "lost, has its source asked for as before, and tells once what changed meanwhile",
    () =>
      inSandbox(
        Effect.gen(function* () {
          const { channel, source, open, cue, added, fault, mend } = yield* clients
          yield* open
          yield* fault("unreachable")
          const lost = yield* channel((one) => one.state === "lost" && one.nextAt !== null)
          assert.isNotNull(lost.message)
          const cut = yield* source((one) => !one.live)
          assert.strictEqual(cadenceOf(cut), MINUTE)

          // Nobody says it: the service is not reached.
          yield* cue("item-pushed", { title: "Second" })
          yield* mend
          yield* channel((one) => one.state === "open")
          yield* source((one) => one.live && one.rows === 2)
          assert.deepStrictEqual(yield* added, ["2"])

          // Cut with its service still up, and asked to come back: it opens again by itself.
          for (const [cueName, title] of [
            ["channel-drops", "Third"],
            ["come-back", "Fourth"],
          ] as const) {
            const { since } = yield* channel((one) => one.state === "open")
            yield* cue(cueName)
            yield* channel((one) => one.state === "open" && one.since > since)
            yield* cue("item-pushed", { title })
          }
          yield* source((one) => one.live && one.rows === 4)
          assert.deepStrictEqual(yield* added, ["2", "3", "4"])
        }),
      ),
    60_000,
  )

  it.live(
    "refused, limited or without its token, waits for what it is told to wait for",
    () =>
      inSandbox(
        Effect.gen(function* () {
          const { core, channel, open, source, cue, fault, mend, reconnect } = yield* clients
          // No connection is open yet to be refused, and no other plugin has a fake service.
          for (const args of [undefined, { plugin: "nobody" }]) {
            const early = yield* Effect.flip(cue("channel-refused", args))
            assert.isTrue(
              early._tag === "Refused" &&
                isTextKey(early.message) &&
                early.message.key === "core.sandbox.cueFailed",
            )
          }
          yield* open

          yield* cue("channel-refused")
          const refused = yield* channel((one) => one.state === "refused")
          assert.isNull(refused.nextAt)
          yield* mend
          // Nothing tries again by itself: longer than a lost one would wait.
          yield* Effect.sleep("1500 millis")
          assert.deepStrictEqual(yield* channel(() => true), refused)
          yield* reconnect
          yield* channel((one) => one.state === "open")

          // Another token: opened again at once, and refused by the service itself.
          yield* token("not-the-token")
          yield* channel((one) => one.state === "refused")
          yield* token(null)
          yield* channel((one) => one.state === "notSetUp")
          assert.isFalse((yield* source(() => true)).live)
          yield* open

          yield* fault(429, 600)
          const at = Date.now()
          yield* reconnect
          const limited = yield* channel((one) => one.state === "limited")
          assert.isAtLeast((limited.nextAt ?? 0) - at, 9 * MINUTE)

          const unknown = yield* Effect.flip(core.ReconnectChannel({ id: "relay.nothing" }))
          assert.isTrue(
            unknown._tag === "Refused" &&
              isTextKey(unknown.message) &&
              unknown.message.key === "core.store.unknownChannel",
          )
        }),
      ),
    60_000,
  )

  it.live(
    "shared with another connection, has its source asked for as often, and opens again on waking",
    () =>
      inSandbox(
        Effect.gen(function* () {
          const { core, channel, source, open, cue, reconnect } = yield* clients
          yield* open
          const address = (yield* until(core.WatchPluginSettings(), () => true)).find(
            (one) => one.plugin === PLUGIN,
          )?.values.address
          const other = yield* connectionTo(String(address))
          yield* reconnect
          yield* channel((one) => one.state === "shared")
          const shared = yield* source((one) => one.state === "ok" && !one.live)
          assert.strictEqual(cadenceOf(shared), MINUTE)
          other.close()

          const { since } = yield* channel(() => true)
          yield* cue("clock", { by: "3 hours" })
          yield* channel((one) => one.state === "open" && one.since > since)
          yield* source((one) => one.live)
        }),
      ),
    60_000,
  )

  it.live(
    "leaves the address of its connection in no trace, log, status nor event",
    () => {
      const kept: Array<string> = []
      const spans: Array<Tracer.Span> = []
      const watched = Layer.merge(
        Layer.succeed(
          Tracer.Tracer,
          Tracer.make({
            span: (options) => {
              const span = new Tracer.NativeSpan(options)
              spans.push(span)
              return span
            },
          }),
        ),
        Logger.layer([
          Logger.map(Logger.formatStructured, (entry) => {
            kept.push(JSON.stringify(entry))
          }),
        ]),
      )
      return Effect.gen(function* () {
        const { core, channel, open, cue, fault } = yield* clients
        yield* open
        yield* cue("item-pushed", { title: "Second" })
        yield* channel((one) => one.lastSignalAt !== null)
        yield* cue("channel-drops")
        yield* fault("unreachable")
        kept.push(JSON.stringify(yield* channel((one) => one.state === "lost")))
        kept.push(JSON.stringify(yield* until(core.WatchEvents({ filter: {} }), () => true)))
        const traced = spans.map((span) =>
          inspect(
            [
              span.name,
              span.attributes,
              span.status,
              span instanceof Tracer.NativeSpan ? span.events : [],
            ],
            { depth: 8, maxStringLength: null, maxArrayLength: null },
          ),
        )
        // The request for the address is traced; the address it gave is not.
        assert.isTrue(spans.some((span) => span.name === "secrets.Keeper.send"))
        for (const text of [...traced, ...kept]) {
          assert.notInclude(text, "ticket")
          assert.notInclude(text, "ws://")
          assert.notInclude(text, TOKEN)
        }
      }).pipe(
        Effect.provide(sandbox.pipe(Layer.provide(watched))),
        Effect.scoped,
        Effect.provide(NodeServices.layer),
      )
    },
    60_000,
  )
})

/** Another connection to the fake at `address`, opened as the plugin does. */
const connectionTo = (address: string) =>
  Effect.gen(function* () {
    const answer = yield* Effect.promise(() =>
      fetch(`${address}/connections`, {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN}` },
      }).then((response) => response.json()),
    )
    const { url } = Schema.decodeUnknownSync(Schema.Struct({ url: Schema.String }))(answer)
    return yield* Effect.acquireRelease(
      Effect.callback<WebSocket>((resume) => {
        const socket = new WebSocket(url)
        socket.addEventListener("message", () => resume(Effect.succeed(socket)), { once: true })
      }),
      (socket) => Effect.sync(() => socket.close()),
    )
  })
