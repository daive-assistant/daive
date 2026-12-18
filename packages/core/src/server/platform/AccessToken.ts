import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { ACCESS_LINK_KEY, ACCESS_TOKEN_PROTOCOL_PREFIX, CORE_RPC_PATH } from "@daive/sdk/contracts"
import { Context, Effect, Layer, Redacted } from "effect"
import { Redactor } from "./Redactor.ts"

/**
 * The access token of this run: made when it starts, held in memory, handed to the web interface
 * alone, by the link its command prints (`linkOf`). `LocalOnly` asks for it on every RPC and on
 * every request that is not a plain read, so that a process of this machine that forges the
 * headers of the local page (a session, a script) still cannot call the server. It is never
 * logged, never in an event, a notice or an error, never in a child's environment.
 *
 * Not a wall against my own user: the page keeps it in the browser's storage for its origin, and
 * the browser's history holds the link, both files a process of mine could read if it went
 * looking; a sandbox's run keeps it in a file for `daive happen`. A new run makes a new one.
 */
export class AccessToken extends Context.Service<
  AccessToken,
  {
    /** The token: `Redacted`, so that printing the service prints no value. */
    readonly value: Redacted.Redacted<string>
    /** Whether `given` is this run's token, compared in constant time. */
    readonly check: (given: string | null) => Effect.Effect<boolean>
  }
>()("@daive/core/server/platform/AccessToken") {
  /** The service of `token`; its value is scrubbed from what the app keeps (`Redactor`). */
  static readonly layer = (
    token: Redacted.Redacted<string>,
  ): Layer.Layer<AccessToken, never, Redactor> =>
    Layer.effect(
      AccessToken,
      Effect.gen(function* () {
        const redactor = yield* Redactor
        yield* redactor.add(token)
        return AccessToken.of({
          value: token,
          check: Effect.fn("platform.AccessToken.check")((given: string | null) =>
            Effect.sync(() => given !== null && sameToken(Redacted.value(token), given)),
          ),
        })
      }),
    )
}

/** A new token: 32 random bytes, in base64url (a valid WebSocket subprotocol and URL fragment). */
export const makeAccessToken = (): Redacted.Redacted<string> =>
  Redacted.make(randomBytes(32).toString("base64url"))

const digest = (text: string): Buffer => createHash("sha256").update(text, "utf8").digest()

/**
 * Whether `given` is `token`, in a time that tells nothing of either: both are hashed first, so
 * that the comparison runs on equal lengths whatever was sent.
 */
export const sameToken = (token: string, given: string): boolean =>
  timingSafeEqual(digest(token), digest(given))

/** The headers of a request, as far as the token is concerned. */
export interface AccessHeaders {
  readonly authorization: string | undefined
  readonly protocols: string | undefined
}

/**
 * The token a request carries: a WebSocket subprotocol `daive.access.<token>` (a page can set no
 * other header of a WebSocket), else `Authorization: Bearer <token>` (a program). `null` without.
 */
export const tokenOf = ({ authorization, protocols }: AccessHeaders): string | null => {
  for (const offered of (protocols ?? "").split(",")) {
    const protocol = offered.trim()
    if (protocol.startsWith(ACCESS_TOKEN_PROTOCOL_PREFIX)) {
      return protocol.slice(ACCESS_TOKEN_PROTOCOL_PREFIX.length)
    }
  }
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? "")
  return bearer?.[1] ?? null
}

/**
 * The path of `url` as the router matches it: without its query, decoded (`/%72pc` is `/rpc`),
 * `//` as `/`. `null` when it cannot be decoded.
 */
export const routedPathOf = (url: string): string | null => {
  try {
    return decodeURIComponent(url.split(/[?#]/)[0] ?? "").replace(/\/{2,}/g, "/")
  } catch {
    return null
  }
}

/**
 * Whether a request needs the token: every RPC (`/rpc` and what lies under it), every WebSocket
 * and everything that is not a plain read. The web interface's own files (a plain GET or HEAD)
 * do not: the page that loads them has the token, not the request for them. `path` is
 * `routedPathOf` the request's; one that cannot be decoded (`null`) needs it.
 */
export const needsAccess = (request: {
  readonly method: string
  readonly path: string | null
  readonly upgrade: string | undefined
}): boolean => {
  const { method, path, upgrade } = request
  if (path === null || path === CORE_RPC_PATH || path.startsWith(`${CORE_RPC_PATH}/`)) return true
  return !((method === "GET" || method === "HEAD") && upgrade === undefined)
}

/** The link that opens the interface at `url` with `token`: what the command prints. */
export const linkOf = (url: string, token: Redacted.Redacted<string>): string =>
  `${url.replace(/\/+$/, "")}/#${ACCESS_LINK_KEY}=${Redacted.value(token)}`
