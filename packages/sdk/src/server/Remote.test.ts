import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber, Schema, Stream } from "effect"
import {
  Headers,
  HttpClient,
  HttpClientError,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http"
import { TestClock } from "effect/testing"
import {
  type BridgeProblem,
  isTextKey,
  literal,
  SecretRefused,
  type Text,
} from "../contracts/index.ts"
import { PluginSettings, type SettingsCheck } from "./PluginSettings.ts"
import {
  decodeRemote,
  failOnStatus,
  isTransient,
  makeConnection,
  REMOTE_TIMEOUT,
  RemoteError,
  remoteErrorOfStatus,
  retryAfterOf,
  sendRemote,
} from "./Remote.ts"

/** What must never be told: the secret, wherever a request or an answer carries it. */
const SECRET = "s3cret-token-0123456789"

const request = HttpClientRequest.get(`https://forge.example.com/api/user?token=${SECRET}`).pipe(
  HttpClientRequest.setHeader("authorization", `Bearer ${SECRET}`),
)

/** A service that answers every request with `status`, quoting the secret back. */
const answering = (status: number, body = `{"message":"${SECRET} is not valid"}`) =>
  HttpClient.make((asked) =>
    Effect.succeed(HttpClientResponse.fromWeb(asked, new Response(body, { status }))),
  )

/** Everything an error says of itself, as a log, an event or a wire would carry it. */
const toldBy = (error: RemoteError): string =>
  [JSON.stringify(error), String(error), error.message, JSON.stringify(Object.entries(error))].join(
    "\n",
  )

const keyOf = (text: Text): string => (isTextKey(text) ? text.key : text.literal)

describe("remoteErrorOfStatus", () => {
  it("tells a refusal, a missing thing, a limit and an unreachable service apart", () => {
    const reasonOf = (status: number) => remoteErrorOfStatus(status).reason
    assert.strictEqual(reasonOf(401), "refused")
    assert.strictEqual(reasonOf(403), "forbidden")
    assert.strictEqual(reasonOf(404), "missing")
    assert.deepStrictEqual([429, 529].map(reasonOf), ["limited", "limited"])
    assert.deepStrictEqual([502, 503, 504].map(reasonOf), [
      "unreachable",
      "unreachable",
      "unreachable",
    ])
    assert.deepStrictEqual([400, 422, 500].map(reasonOf), ["failed", "failed", "failed"])
    assert.strictEqual(remoteErrorOfStatus(404).status, 404)
  })

  it("says trying again may help when the service could not be reached or failed on its side", () => {
    assert.isTrue(isTransient(remoteErrorOfStatus(503)))
    assert.isTrue(isTransient(remoteErrorOfStatus(500)))
    assert.isFalse(isTransient(remoteErrorOfStatus(401)))
    assert.isFalse(isTransient(remoteErrorOfStatus(404)))
    assert.isFalse(isTransient(remoteErrorOfStatus(429)))
    assert.isFalse(isTransient(remoteErrorOfStatus(529)))
  })
})

describe("retryAfterOf", () => {
  const NOW = Date.UTC(2026, 11, 18, 12, 0, 0)
  const waits = (value: string | null) =>
    retryAfterOf(value === null ? Headers.empty : Headers.fromInput({ "Retry-After": value }), NOW)

  it("reads seconds and an HTTP date, as milliseconds", () => {
    assert.strictEqual(waits("120"), 120_000)
    assert.strictEqual(waits(" 7 "), 7_000)
    assert.strictEqual(waits("Fri, 18 Dec 2026 12:02:00 GMT"), 120_000)
  })

  it("asks for nothing when there is no header, a garbage one, zero or a time past", () => {
    for (const value of [null, "", "soon", "-5", "1.5", "0", "Fri, 18 Dec 2026 11:00:00 GMT"]) {
      assert.isNull(waits(value), String(value))
    }
  })

  it("holds an hour at most", () => {
    assert.strictEqual(waits("3600"), 3_600_000)
    assert.strictEqual(waits("86400"), 3_600_000)
    assert.strictEqual(waits("Sat, 19 Dec 2026 12:00:00 GMT"), 3_600_000)
  })

  it("is carried by a limit that says it, and by none else", () => {
    assert.strictEqual(remoteErrorOfStatus(429, 120_000).retryAfterMs, 120_000)
    assert.strictEqual(remoteErrorOfStatus(529, 120_000).retryAfterMs, 120_000)
    assert.isUndefined(remoteErrorOfStatus(429).retryAfterMs)
    assert.isUndefined(remoteErrorOfStatus(529).retryAfterMs)
    assert.isUndefined(remoteErrorOfStatus(503, 120_000).retryAfterMs)
  })

  it.effect("goes from the answer's header to the error, and to the source's failure", () =>
    Effect.gen(function* () {
      for (const status of [429, 529]) {
        const limited = HttpClient.make((asked) =>
          Effect.succeed(
            HttpClientResponse.fromWeb(
              asked,
              new Response(null, { status, headers: { "retry-after": "90" } }),
            ),
          ),
        )
        const error = yield* sendRemote(limited, request).pipe(
          Effect.flatMap(failOnStatus),
          Effect.flip,
        )
        assert.deepStrictEqual(
          [error.reason, error.status, error.retryAfterMs],
          ["limited", status, 90_000],
        )
        const bare = yield* sendRemote(answering(status), request).pipe(
          Effect.flatMap(failOnStatus),
          Effect.flip,
        )
        assert.strictEqual(bare.reason, "limited")
        assert.isUndefined(bare.retryAfterMs)
      }
    }),
  )
})

describe("a limit", () => {
  const NOW = Date.UTC(2026, 11, 18, 12, 0, 0)
  const at = (seconds: number) => String(NOW / 1000 + seconds)
  const failed = (status: number, headers: Record<string, string>) =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const service = HttpClient.make((asked) =>
        Effect.succeed(HttpClientResponse.fromWeb(asked, new Response(null, { status, headers }))),
      )
      const error = yield* sendRemote(service, request).pipe(
        Effect.flatMap(failOnStatus),
        Effect.flip,
      )
      return [error.reason, error.status, error.retryAfterMs]
    })

  it.effect("is a 429, or a 403 that says it is one, with the wait it tells", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* failed(403, { "retry-after": "60" }), ["limited", 403, 60_000])
      const spent = { "x-ratelimit-remaining": "0", "x-ratelimit-reset": at(90) }
      assert.deepStrictEqual(yield* failed(403, spent), ["limited", 403, 90_000])
      assert.deepStrictEqual(yield* failed(429, spent), ["limited", 429, 90_000])
      const past = { "x-ratelimit-remaining": "0", "x-ratelimit-reset": at(-5) }
      assert.deepStrictEqual(yield* failed(403, past), ["limited", 403, undefined])
    }),
  )

  it.effect("is not a 403 with something left, nor one that says nothing", () =>
    Effect.gen(function* () {
      const left = { "x-ratelimit-remaining": "12", "x-ratelimit-reset": at(90) }
      assert.deepStrictEqual(yield* failed(403, left), ["forbidden", 403, undefined])
      assert.deepStrictEqual(yield* failed(403, {}), ["forbidden", 403, undefined])
    }),
  )
})

describe("sendRemote", () => {
  it.effect(
    "gives an answer back whatever its status, and failOnStatus fails on 400 and above",
    () =>
      Effect.gen(function* () {
        const ok = yield* sendRemote(answering(200, `{"username":"ada"}`), request)
        assert.strictEqual(ok.status, 200)
        assert.deepStrictEqual(
          yield* decodeRemote(Schema.Struct({ username: Schema.String }))(yield* failOnStatus(ok)),
          { username: "ada" },
        )
        const refused = yield* sendRemote(answering(401), request)
        assert.strictEqual(refused.status, 401)
        const error = yield* Effect.flip(failOnStatus(refused))
        assert.deepStrictEqual([error.reason, error.status], ["refused", 401])
      }),
  )

  it.effect("carries no secret in an error: neither the address, a header nor the answer", () =>
    Effect.gen(function* () {
      const refused = yield* sendRemote(answering(401), request).pipe(
        Effect.flatMap(failOnStatus),
        Effect.flip,
      )
      const gateway = yield* Effect.flip(sendRemote(answering(503), request))
      assert.deepStrictEqual([gateway.reason, gateway.status], ["unreachable", 503])
      const transport = yield* Effect.flip(
        sendRemote(
          HttpClient.make((asked) =>
            Effect.fail(
              new HttpClientError.HttpClientError({
                reason: new HttpClientError.TransportError({
                  request: asked,
                  description: `connect ECONNREFUSED with ${SECRET}`,
                }),
              }),
            ),
          ),
          request,
        ),
      )
      assert.deepStrictEqual([transport.reason, transport.status], ["unreachable", null])
      const unexpected = yield* sendRemote(answering(200, `{"token":"${SECRET}"}`), request).pipe(
        Effect.flatMap(decodeRemote(Schema.Struct({ username: Schema.String }))),
        Effect.flip,
      )
      assert.deepStrictEqual([unexpected.reason, unexpected.status], ["unexpected", 200])
      for (const error of [refused, gateway, transport, unexpected]) {
        assert.notInclude(toldBy(error), SECRET)
        assert.notInclude(toldBy(error), "forge.example.com")
        assert.notInclude(toldBy(error).toLowerCase(), "bearer")
      }
    }),
  )

  it.effect("gives back a gateway's answer the caller names, its body told by no error", () =>
    Effect.gen(function* () {
      const Saved = Schema.Struct({ saved: Schema.String })
      const send = (status: number, body?: string) =>
        sendRemote(answering(status, body), request, { answers: [503] })

      const saved = yield* send(503, `{"saved":"42"}`)
      assert.strictEqual(saved.status, 503)
      assert.deepStrictEqual(yield* decodeRemote(Saved)(saved), { saved: "42" })

      // Its body does not say: the same error as when the caller named nothing.
      const silent = yield* send(503)
      const unread = yield* Effect.flip(decodeRemote(Saved)(silent))
      assert.deepStrictEqual([unread.reason, unread.status], ["unexpected", 503])
      const failed = yield* Effect.flip(failOnStatus(silent))
      assert.deepStrictEqual(failed, yield* Effect.flip(sendRemote(answering(503), request)))

      // A status it did not name fails as before.
      const other = yield* Effect.flip(send(502))
      assert.deepStrictEqual([other.reason, other.status], ["unreachable", 502])
      for (const error of [unread, failed, other]) assert.notInclude(toldBy(error), SECRET)
    }),
  )

  it.effect("gives up on a service that does not answer in time, as unreachable", () =>
    Effect.gen(function* () {
      const waiting = yield* Effect.forkChild(
        Effect.flip(
          sendRemote(
            HttpClient.make(() => Effect.never),
            request,
          ),
        ),
      )
      yield* TestClock.adjust(REMOTE_TIMEOUT)
      const error = yield* Fiber.join(waiting)
      assert.deepStrictEqual([error.reason, error.status], ["unreachable", null])
    }),
  )
})

describe("makeConnection", () => {
  /** The plugin's settings, with the checks it registered. */
  const settingsOf = (checks: Array<SettingsCheck>) =>
    PluginSettings.of({
      read: () => Effect.die("not read here"),
      changes: Stream.make({}),
      secretsChanges: Stream.make([]),
      secret: () => Effect.succeed(null),
      registerCheck: (check) => Effect.sync(() => void checks.push(check)),
    })

  const connectionOf = (
    configured: boolean,
    probe: Effect.Effect<{ readonly user: string }, RemoteError>,
  ) =>
    Effect.gen(function* () {
      const checks: Array<SettingsCheck> = []
      const connection = yield* makeConnection({
        service: "Forge",
        read: Effect.succeed(configured ? { url: "https://forge.example.com" } : null),
        where: () => "forge.example.com",
        probe: () => Effect.map(probe, ({ user }) => ({ user, facts: [], readOnly: false })),
      }).pipe(Effect.provideService(PluginSettings, settingsOf(checks)))
      const [check] = checks
      if (check === undefined) return yield* Effect.die("the connection registered no check")
      return { connection, check }
    })

  it.effect("is not configured while a setting is missing, for a read and for the check", () =>
    Effect.gen(function* () {
      const { connection, check } = yield* connectionOf(false, Effect.succeed({ user: "@ada" }))
      assert.strictEqual(yield* connection.optional, null)
      const failed = yield* Effect.flip(connection.current)
      assert.strictEqual(failed.reason, "notConfigured")
      assert.strictEqual(keyOf(failed.message), "core.connections.read.notConfigured")
      const result = yield* check
      assert.isFalse(result.ok)
      assert.strictEqual(keyOf(result.summary), "core.connections.check.notConfigured")
    }).pipe(Effect.scoped),
  )

  it.effect("says who the secret is when the probe answers", () =>
    Effect.gen(function* () {
      const { connection, check } = yield* connectionOf(true, Effect.succeed({ user: "@ada" }))
      assert.deepStrictEqual(yield* connection.current, { url: "https://forge.example.com" })
      const result = yield* check
      assert.isTrue(result.ok)
      assert.deepStrictEqual(result.summary, {
        key: "core.connections.check.ok",
        params: { user: "@ada" },
      })
    }).pipe(Effect.scoped),
  )

  it.effect("tells a refused secret, an unreachable address and a limit in the check", () =>
    Effect.gen(function* () {
      const summaryOf = (status: number) =>
        Effect.gen(function* () {
          const { check } = yield* connectionOf(true, Effect.fail(remoteErrorOfStatus(status)))
          const result = yield* check
          assert.isFalse(result.ok)
          assert.deepStrictEqual(result.facts, [])
          return result.summary
        })
      assert.strictEqual(keyOf(yield* summaryOf(401)), "core.connections.check.refused")
      assert.strictEqual(keyOf(yield* summaryOf(403)), "core.connections.check.refused")
      assert.strictEqual(keyOf(yield* summaryOf(429)), "core.connections.check.limited")
      assert.strictEqual(keyOf(yield* summaryOf(500)), "core.connections.check.failed")
      assert.deepStrictEqual(yield* summaryOf(503), {
        key: "core.connections.check.unreachable",
        params: { where: "forge.example.com" },
      })
    }).pipe(Effect.scoped),
  )

  it.effect("says a failure the plugin knows in its own words, everywhere, and no other", () =>
    Effect.gen(function* () {
      const own = { literal: "This secret is a bot's." } as Text
      const bot = new RemoteError({ reason: "refused", status: null, code: "bot" })
      const summaryOf = (error: RemoteError) =>
        Effect.gen(function* () {
          const checks: Array<SettingsCheck> = []
          const connection = yield* makeConnection({
            service: "Forge",
            read: Effect.succeed({}),
            probe: () => Effect.fail(error),
            sayFailure: ({ code }) => (code === "bot" ? own : null),
          }).pipe(Effect.provideService(PluginSettings, settingsOf(checks)))
          const [check] = checks
          if (check === undefined) return yield* Effect.die("the connection registered no check")
          const { ok, summary } = yield* check
          assert.isFalse(ok)
          return { connection, summary }
        })
      const { connection, summary } = yield* summaryOf(bot)
      assert.deepStrictEqual(summary, own)
      assert.deepStrictEqual(connection.failedOf(bot).message, own)
      assert.strictEqual(connection.failedOf(bot).reason, "refused")
      assert.deepStrictEqual(connection.sourceFailedOf(bot).message, own)

      const other = yield* summaryOf(remoteErrorOfStatus(401))
      assert.strictEqual(keyOf(other.summary), "core.connections.check.refused")
    }).pipe(Effect.scoped),
  )

  it.effect("says a failure as a page reads it and as a data source tells it", () =>
    Effect.gen(function* () {
      const { connection } = yield* connectionOf(true, Effect.succeed({ user: "@ada" }))
      const pageOf = (status: number) => {
        const failed = connection.failedOf(remoteErrorOfStatus(status))
        return [failed.reason, keyOf(failed.message)]
      }
      assert.deepStrictEqual(pageOf(401), ["refused", "core.connections.read.refused"])
      assert.deepStrictEqual(pageOf(403), ["missing", "core.connections.read.missing"])
      assert.deepStrictEqual(pageOf(404), ["missing", "core.connections.read.missing"])
      assert.deepStrictEqual(pageOf(429), ["unreachable", "core.connections.read.limited"])
      assert.deepStrictEqual(pageOf(503), ["unreachable", "core.connections.read.unreachable"])
      assert.deepStrictEqual(pageOf(500), ["failed", "core.connections.read.failedStatus"])
      const mine = literal("This merge request is gone.")
      assert.deepStrictEqual(connection.failedOf(remoteErrorOfStatus(404), mine).message, mine)

      const sourceOf = (status: number) => {
        const failed = connection.sourceFailedOf(remoteErrorOfStatus(status))
        return [failed.transport, keyOf(failed.message)]
      }
      // The network and the service's limits are not the source's fault: tried again as they are.
      assert.deepStrictEqual(sourceOf(503), [true, "core.connections.read.unreachable"])
      assert.deepStrictEqual(sourceOf(429), [true, "core.connections.read.limited"])
      assert.deepStrictEqual(sourceOf(401), [false, "core.connections.read.refused"])
      assert.deepStrictEqual(sourceOf(403), [false, "core.connections.read.forbidden"])
      // What the service asked for travels with the failure, from a 429 only.
      assert.strictEqual(
        connection.sourceFailedOf(remoteErrorOfStatus(429, 120_000)).retryAfterMs,
        120_000,
      )
      assert.isUndefined(connection.sourceFailedOf(remoteErrorOfStatus(429)).retryAfterMs)

      const channelOf = (error: RemoteError) => {
        const failed = connection.channelFailedOf(error)
        return [failed.reason, keyOf(failed.message), failed.retryAfterMs]
      }
      // What waits for me is refused, what waits for its hour is limited, the rest is tried again.
      assert.deepStrictEqual(
        [401, 403, 404, 500, 503].map((status) => channelOf(remoteErrorOfStatus(status))),
        [
          ["refused", "core.connections.read.refused", undefined],
          ["refused", "core.connections.read.forbidden", undefined],
          ["refused", "core.connections.read.missing", undefined],
          ["lost", "core.connections.read.failedStatus", undefined],
          ["lost", "core.connections.read.unreachable", undefined],
        ],
      )
      assert.deepStrictEqual(channelOf(remoteErrorOfStatus(429, 120_000)), [
        "limited",
        "core.connections.read.limited",
        120_000,
      ])
      const locked = new RemoteError({
        reason: "secret",
        status: null,
        code: null,
        refusal: new SecretRefused({ code: "locked" }),
      })
      assert.deepStrictEqual(channelOf(locked), ["refused", "core.secrets.locked", undefined])
      // A bridge of the vault out of reach is the network's fault; any other answer waits for me.
      const bridged = (problem: BridgeProblem) =>
        channelOf(
          new RemoteError({
            reason: "secret",
            status: null,
            code: null,
            refusal: new SecretRefused({ code: "bridge", secret: "TOKEN", problem }),
          }),
        )
      assert.deepStrictEqual(bridged("unreachable"), [
        "lost",
        "core.secrets.bridge.unreachable",
        undefined,
      ])
      assert.deepStrictEqual(bridged("refused"), [
        "refused",
        "core.secrets.bridge.refused",
        undefined,
      ])
    }).pipe(Effect.scoped),
  )
})
