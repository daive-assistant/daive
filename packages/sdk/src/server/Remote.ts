import { Clock, Duration, Effect, PubSub, Schedule, Schema, type Scope, Stream } from "effect"
import type {
  Headers,
  HttpClient,
  HttpClientError,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http"
import {
  type CheckResult,
  ConnectionMessages,
  RemoteFailed,
  SecretRefused,
  secretRefusedText,
  type Text,
} from "../contracts/index.ts"
import { ChannelFailed } from "./Channel.ts"
import { PluginSettings } from "./PluginSettings.ts"
import { SourceFailed } from "./Store.ts"

/**
 * A plugin's connection to an outside service (a forge, a tracker), the way the core knows it:
 * what goes wrong talking to one, the requests that say it the same way, and the connection
 * itself, whose reading of the settings and probe are the plugin's, and whose “Test connection”,
 * sentences and changes are the core's.
 *
 * A request names its secret (`SecretHandle`), which the vault alone holds: an error here names a
 * reason and a status, never a header, an address or what the service answered.
 */

/**
 * What went wrong talking to an outside service: "unreachable" is never "refused". It never
 * carries the request, its address or its headers: `status` is the HTTP status, `code` the
 * service's own error code (never its message, which may quote the input).
 */
export class RemoteError extends Schema.TaggedError<RemoteError>()("RemoteError", {
  reason: Schema.Literals([
    "unreachable",
    "refused",
    "forbidden",
    "missing",
    "limited",
    "failed",
    "unexpected",
    // The vault did not send it: locked, or an address I have not accepted.
    "secret",
  ]),
  status: Schema.NullOr(Schema.Number),
  code: Schema.NullOr(Schema.String),
  /** How long a limit asks to wait, in milliseconds, when it says it: `limitWaitOf`. */
  retryAfterMs: Schema.optionalKey(Schema.Number),
  /** Why the vault did not send it, for the reason `secret`. */
  refusal: Schema.optionalKey(SecretRefused),
}) {}

const remoteError = (reason: RemoteError["reason"], status: number | null = null) =>
  new RemoteError({ reason, status, code: null })

/** The longest wait a service may ask for at once: a mad header must not freeze Daive for a day. */
export const MAX_RETRY_AFTER_MS = 60 * 60_000

/**
 * How long the service asks to wait (`Retry-After`, in seconds or as an HTTP date), in
 * milliseconds, at most an hour. Garbage, zero or a time past is `null`: nothing was asked.
 */
export const retryAfterOf = (headers: Headers.Headers, now: number): number | null => {
  const value = (headers["retry-after"] ?? "").trim()
  if (value === "") return null
  const milliseconds = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return null
  return Math.min(Math.ceil(milliseconds), MAX_RETRY_AFTER_MS)
}

/**
 * How long a limit asks to wait, in milliseconds, at most an hour: its `Retry-After`, else the time
 * its window starts again (`x-ratelimit-reset`, in seconds since the epoch) once nothing is left of
 * it (`x-ratelimit-remaining: 0`). `null` when it says neither.
 */
export const limitWaitOf = (headers: Headers.Headers, now: number): number | null => {
  const asked = retryAfterOf(headers, now)
  if (asked !== null) return asked
  if (headers["x-ratelimit-remaining"]?.trim() !== "0") return null
  const reset = (headers["x-ratelimit-reset"] ?? "").trim()
  if (!/^\d+$/.test(reset)) return null
  const milliseconds = Number(reset) * 1000 - now
  return milliseconds <= 0 ? null : Math.min(milliseconds, MAX_RETRY_AFTER_MS)
}

/** Whether a status asks to wait: 429 (too many requests), or 529 (the service is overloaded). */
export const isLimitStatus = (status: number): boolean => status === 429 || status === 529

/**
 * Whether an answer is a limit: a 429 or a 529 (`isLimitStatus`), or a 403 that says it is one (a `Retry-After`, or nothing
 * left of the window), as some services answer. A 403 without either is a refusal.
 */
export const isLimit = (status: number, headers: Headers.Headers): boolean =>
  isLimitStatus(status) ||
  (status === 403 &&
    ((headers["retry-after"] ?? "").trim() !== "" ||
      headers["x-ratelimit-remaining"]?.trim() === "0"))

/** How long one request may take. */
export const REMOTE_TIMEOUT = Duration.seconds(20)

/**
 * The error of an answer's status: 401 refused, 403 forbidden, 404 missing, 429 and 529 limited, and
 * a gateway that cannot reach the service (502, 503, 504) unreachable, not refusing.
 */
export const remoteErrorOfStatus = (status: number, retryAfterMs?: number | null): RemoteError =>
  retryAfterMs !== undefined && retryAfterMs !== null && isLimitStatus(status)
    ? new RemoteError({ reason: "limited", status, code: null, retryAfterMs })
    : remoteError(
        status === 401
          ? "refused"
          : status === 403
            ? "forbidden"
            : status === 404
              ? "missing"
              : isLimitStatus(status)
                ? "limited"
                : status === 502 || status === 503 || status === 504
                  ? "unreachable"
                  : "failed",
        status,
      )

/** What a request that got no answer fails with: the vault's refusal is told apart. */
const unansweredOf = (error: HttpClientError.HttpClientError): RemoteError => {
  if (error.reason._tag === "InvalidUrlError") return remoteError("failed")
  const cause = "cause" in error.reason ? error.reason.cause : undefined
  if (!(cause instanceof SecretRefused) || cause.code === "network") {
    return remoteError("unreachable")
  }
  if (cause.code === "too-large" || cause.code === "too-many-redirects") {
    return remoteError("unexpected")
  }
  return new RemoteError({ reason: "secret", status: null, code: null, refusal: cause })
}

/**
 * Sends `request` within `REMOTE_TIMEOUT`. A network failure, a gateway that cannot reach the
 * service (502, 503, 504) and the time running out are unreachable; an address that is not one is
 * failed; a request the vault did not send says why (`secret`). Any other answer comes back, whatever
 * its status: `failOnStatus` fails on 400 and above.
 *
 * `answers` names the gateway statuses that come back too, for a service that says in the body of
 * one what became of a write: read it with `decodeRemote`, and when it does not say,
 * `failOnStatus` fails as unreachable, as without `answers`.
 */
export const sendRemote = (
  client: HttpClient.HttpClient,
  request: HttpClientRequest.HttpClientRequest,
  options: { readonly answers?: ReadonlyArray<502 | 503 | 504> } = {},
): Effect.Effect<HttpClientResponse.HttpClientResponse, RemoteError> =>
  client.execute(request).pipe(
    Effect.mapError(unansweredOf),
    Effect.flatMap((response) =>
      (response.status === 502 || response.status === 503 || response.status === 504) &&
      !options.answers?.includes(response.status)
        ? Effect.fail(remoteError("unreachable", response.status))
        : Effect.succeed(response),
    ),
    Effect.timeoutOrElse({
      duration: REMOTE_TIMEOUT,
      orElse: () => Effect.fail(remoteError("unreachable")),
    }),
  )

/**
 * An answer of 400 and above fails with the error of its status (`remoteErrorOfStatus`); a limit
 * (`isLimit`) is limited whatever its status, and carries how long to wait when it says it.
 */
export const failOnStatus = (
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<HttpClientResponse.HttpClientResponse, RemoteError> =>
  response.status >= 400
    ? Effect.flatMap(Clock.currentTimeMillis, (now) => {
        if (!isLimit(response.status, response.headers)) {
          return Effect.fail(remoteErrorOfStatus(response.status))
        }
        const retryAfterMs = limitWaitOf(response.headers, now)
        return new RemoteError({
          reason: "limited",
          status: response.status,
          code: null,
          ...(retryAfterMs === null ? {} : { retryAfterMs }),
        })
      })
    : Effect.succeed(response)

/** The JSON of an answer, decoded with `schema`: what does not decode is unexpected. */
export const decodeRemote =
  <A, I>(schema: Schema.Codec<A, I>) =>
  (response: HttpClientResponse.HttpClientResponse): Effect.Effect<A, RemoteError> =>
    response.json.pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(schema)),
      Effect.mapError(() => remoteError("unexpected", response.status)),
    )

/** Whether trying again may help: unreachable, or the service failing on its side (5xx). */
export const isTransient = (error: RemoteError): boolean =>
  error.reason === "unreachable" || (error.reason === "failed" && (error.status ?? 0) >= 500)

/**
 * A read tried twice more after a transient failure, waiting longer each time. Never a write: a
 * write is sent once.
 */
export const retryRemote = <A, R>(
  read: Effect.Effect<A, RemoteError, R>,
): Effect.Effect<A, RemoteError, R> =>
  read.pipe(
    Effect.retry({
      while: isTransient,
      times: 2,
      schedule: Schedule.exponential(Duration.millis(250)),
    }),
  )

/** What becomes of a channel, by what went wrong talking to its service. */
const CHANNEL_REASONS: Readonly<Record<RemoteError["reason"], ChannelFailed["reason"]>> = {
  unreachable: "lost",
  failed: "lost",
  unexpected: "lost",
  limited: "limited",
  refused: "refused",
  forbidden: "refused",
  missing: "refused",
  secret: "refused",
}

/** A bridge of the vault that does not answer for now is tried again, as the service would be. */
const channelReasonOf = ({ reason, refusal }: RemoteError): ChannelFailed["reason"] =>
  reason === "secret" && refusal?.code === "bridge" && refusal.problem === "unreachable"
    ? "lost"
    : CHANNEL_REASONS[reason]

type Fact = CheckResult["facts"][number]

/** What a plugin's probe learned of a working connection, for “Test connection”. */
export interface ConnectionProbe {
  /** Who the secret is, as the service names them (`@ada`, `Ada Lovelace`): never an email. */
  readonly user: string
  /** What else is worth saying: the instance, its version, the secret's scopes and expiry… */
  readonly facts: ReadonlyArray<Fact>
  /** `true` when Daive may only read: no write goes out. */
  readonly readOnly: boolean
  /** Its own summary, in place of the core's “Connected as …”. */
  readonly summary?: Text
}

/** How a plugin reaches its service: the plugin reads its settings, and probes. */
export interface ConnectionSpec<C> {
  /** The service's name as the sentences say it (`Forge`). */
  readonly service: string
  /**
   * The connection the settings say, or `null` while one of them is missing. Read each time it is
   * needed: a secret in it is a name (`SecretHandle`).
   */
  readonly read: Effect.Effect<C | null, never, PluginSettings>
  /** Where it reaches, as the check says it (`forge.example.com`): the service's name otherwise. */
  readonly where?: (connection: C) => string
  /** Reads who the secret is, and what else the check shows. */
  readonly probe: (connection: C) => Effect.Effect<ConnectionProbe, RemoteError, PluginSettings>
  /**
   * The plugin's own sentence for a failure it knows better than the core (by its `code`: a secret
   * that works but is not the one asked for), said by the check, a page and a source alike; `null`
   * leaves the core's.
   */
  readonly sayFailure?: (error: RemoteError) => Text | null
}

/** A plugin's connection to its service, its check registered with the core. */
export interface Connection<C> {
  /** The connection now, or `RemoteFailed` `notConfigured` while a setting is missing. */
  readonly current: Effect.Effect<C, RemoteFailed>
  /** The connection now, or `null` while a setting is missing. */
  readonly optional: Effect.Effect<C | null>
  /**
   * Once each time what the connection is made of may have changed: a setting saved, a secret set
   * or cleared, the vault unlocked, or “Test connection” succeeding. What it read is worth reading again.
   */
  readonly changes: Stream.Stream<void>
  /** A failure as the plugin's RPCs send it; `missing` its own sentence when given. */
  readonly failedOf: (error: RemoteError, missing?: Text) => RemoteFailed
  /** A failure as a source tells it to the core: unreachable or limited is a transport failure. */
  readonly sourceFailedOf: (error: RemoteError) => SourceFailed
  /**
   * A failure as a channel tells it to the core, in the same sentence as a source: a token or a
   * right that is not enough, or a vault that did not send it, is `refused`, which is not tried
   * again by itself; a limit is waited for; anything else is `lost`, a bridge of the vault out of
   * reach included.
   */
  readonly channelFailedOf: (error: RemoteError) => ChannelFailed
}

/**
 * The plugin's connection to its service. Its “Test connection” is registered until the
 * scope closes: not configured, refused, unreachable and limited said by the core, a success by
 * the probe's facts.
 */
export const makeConnection = <C>(
  spec: ConnectionSpec<C>,
): Effect.Effect<Connection<C>, never, PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    const settings = yield* PluginSettings
    const service = spec.service
    const optional = spec.read.pipe(Effect.provideService(PluginSettings, settings))
    const say = ConnectionMessages.text

    const refusalOf = (error: RemoteError): Text =>
      secretRefusedText(error.refusal ?? new SecretRefused({ code: "locked" }))

    const commonFailedOf = (error: RemoteError, missing?: Text): RemoteFailed => {
      switch (error.reason) {
        case "unreachable":
          return new RemoteFailed({
            message: say("read.unreachable", { service }),
            reason: "unreachable",
          })
        case "limited":
          return new RemoteFailed({
            message: say("read.limited", { service }),
            reason: "unreachable",
          })
        case "refused":
          return new RemoteFailed({ message: say("read.refused", { service }), reason: "refused" })
        case "secret":
          return new RemoteFailed({
            message: refusalOf(error),
            reason: "refused",
          })
        case "forbidden":
        case "missing":
          return new RemoteFailed({
            message: missing ?? say("read.missing", { service }),
            reason: "missing",
          })
        case "unexpected":
          return new RemoteFailed({
            message: say("read.unexpected", { service }),
            reason: "failed",
          })
        case "failed":
          return new RemoteFailed({
            message:
              error.status === null
                ? say("read.failed", { service })
                : say("read.failedStatus", { service, status: error.status }),
            reason: "failed",
          })
      }
    }

    const failedOf = (error: RemoteError, missing?: Text): RemoteFailed => {
      const failed = commonFailedOf(error, missing)
      const own = spec.sayFailure?.(error) ?? null
      return own === null ? failed : new RemoteFailed({ message: own, reason: failed.reason })
    }

    const sourceFailedOf = (error: RemoteError): SourceFailed => {
      const message =
        spec.sayFailure?.(error) ??
        (error.reason === "forbidden"
          ? say("read.forbidden", { service })
          : failedOf(error).message)
      // Unreachable or limited for now: the scheduler tries again later.
      return new SourceFailed({
        message,
        transport: error.reason === "unreachable" || error.reason === "limited",
        ...(error.reason === "limited" && error.retryAfterMs !== undefined
          ? { retryAfterMs: error.retryAfterMs }
          : {}),
      })
    }

    const channelFailedOf = (error: RemoteError): ChannelFailed => {
      const { message, retryAfterMs } = sourceFailedOf(error)
      return new ChannelFailed({
        message,
        reason: channelReasonOf(error),
        ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
      })
    }

    const notConfigured = new RemoteFailed({
      message: say("read.notConfigured", { service }),
      reason: "notConfigured",
    })

    // Each check that succeeds: the connection works now, what it read is worth reading again.
    const checked = yield* PubSub.unbounded<void>()

    yield* settings.registerCheck(
      Effect.gen(function* () {
        const checkedAt = yield* Clock.currentTimeMillis
        const connection = yield* optional
        if (connection === null) {
          return { ok: false, summary: say("check.notConfigured"), facts: [], checkedAt }
        }
        const where = spec.where?.(connection) ?? service
        const probed = yield* spec
          .probe(connection)
          .pipe(Effect.provideService(PluginSettings, settings), Effect.result)
        if (probed._tag === "Failure") {
          const reason = probed.failure.reason
          return {
            ok: false,
            summary:
              spec.sayFailure?.(probed.failure) ??
              (reason === "secret"
                ? refusalOf(probed.failure)
                : reason === "refused" || reason === "forbidden"
                  ? say("check.refused", { service })
                  : reason === "limited"
                    ? say("check.limited", { service })
                    : reason === "unreachable"
                      ? say("check.unreachable", { where })
                      : say("check.failed", { service })),
            facts: [],
            checkedAt,
          }
        }
        const probe = probed.success
        yield* PubSub.publish(checked, undefined)
        return {
          ok: true,
          summary:
            probe.summary ??
            (probe.readOnly
              ? say("check.readOnly", { user: probe.user })
              : say("check.ok", { user: probe.user })),
          facts: probe.facts,
          checkedAt,
        }
      }),
    )

    return {
      current: Effect.flatMap(optional, (found) =>
        found === null ? Effect.fail(notConfigured) : Effect.succeed(found),
      ),
      optional,
      changes: Stream.mergeAll(
        [
          Stream.map(Stream.drop(settings.changes, 1), () => undefined),
          Stream.map(Stream.drop(settings.secretsChanges, 1), () => undefined),
          Stream.fromPubSub(checked),
        ],
        { concurrency: "unbounded" },
      ),
      failedOf,
      sourceFailedOf,
      channelFailedOf,
    } satisfies Connection<C>
  })
