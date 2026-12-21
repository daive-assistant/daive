import { Context, type Effect, type Scope, type Stream } from "effect"
import type { Refused } from "../contracts/index.ts"

/**
 * A door on `127.0.0.1` in front of a local service of a plugin (an editor served in a frame, an
 * application's preview): the service listens on a Unix socket alone, and the door lets through
 * only what its secret path, its own origin and the cookies the plugin admits allow (`passOf`).
 * Its origin is never Daive's: nothing behind it reads Daive's access token, and Daive's own
 * server (`LocalOnly`) refuses what comes from its port.
 *
 * A plugin's server side never listens on a port of its own: it opens a door
 * (`test/architecture/listens.rules.ts`). A Unix socket stays its own.
 */
export class LoopbackGate extends Context.Service<
  LoopbackGate,
  {
    /**
     * Opens a door to `options.upstream`, until the scope closes (or the plugin's, whichever comes
     * first): then it stops listening and every connection through it is cut. Refused when no
     * port of `127.0.0.1` can be listened on.
     */
    readonly open: (
      options: LoopbackGateOptions,
    ) => Effect.Effect<OpenLoopbackGate, Refused, Scope.Scope>
  }
>()("@daive/sdk/server/LoopbackGate") {}

export interface LoopbackGateOptions {
  /** The Unix socket the requests that pass go to, streamed, WebSockets included. */
  readonly upstream: string
  /**
   * The port to listen on: the one it had last, which the caller keeps (`gate.json`), so that a
   * page that knew it finds it again. Taken by another, the system gives one.
   */
  readonly port?: number | undefined
  /**
   * The names of the cookies that pass, as patterns where `*` is any run of characters
   * (`["vscode-*", "code-server*"]`). Every other cookie of the request stays at the door.
   */
  readonly cookies?: ReadonlyArray<string> | undefined
}

/** A door that is open. */
export interface OpenLoopbackGate {
  /** The port of `127.0.0.1` it listens on. */
  readonly port: number
  /** The first segment of every path it lets through: 32 random bytes, base64url, new at each open. */
  readonly secret: string
  /** `http://127.0.0.1:<port>/<secret>/`: where a page frames what is behind it. */
  readonly url: string
  /**
   * How many exchanges are going through it, at once and then at every change: a request until
   * its answer ends, an open WebSocket as one until it closes.
   */
  readonly connections: Stream.Stream<number>
}

/** A request as it reaches the door: its method, its target as written, its headers (lower case). */
export interface GateRequest {
  readonly method: string
  readonly url: string
  readonly headers: Readonly<Record<string, string | ReadonlyArray<string> | undefined>>
  /** Whether it asks to become a WebSocket (an `Upgrade`). */
  readonly websocket: boolean
}

/** What a door is: its port, its secret, the cookies it admits. */
export interface GateRules {
  readonly port: number
  readonly secret: string
  readonly cookies: ReadonlyArray<string>
}

/** What the door does with a request. */
export type GateDecision =
  /** Answered at the door with `status` and no body: 403 (wrong host or origin), 404 (any other path). */
  | { readonly _tag: "Refused"; readonly status: 403 | 404 }
  /** Sent on: to `path` (the secret stripped), with `headers` (`Host` as it came, cookies filtered). */
  | {
      readonly _tag: "Passed"
      readonly path: string
      readonly headers: Readonly<Record<string, string | ReadonlyArray<string>>>
    }

/** What every answer of a door carries: no referrer leaves it, and only a page of this machine frames it. */
export const GATE_HEADERS: Readonly<Record<string, string>> = {
  "referrer-policy": "no-referrer",
  "content-security-policy": "frame-ancestors http://127.0.0.1:* http://localhost:*",
}

/** The names the door's `Host` may have: a page of another name is a DNS rebinding. */
const LOCAL_NAMES: ReadonlyArray<string> = ["127.0.0.1", "localhost"]

/** `a` and `b` compared in a time that depends on their lengths only, never on where they differ. */
const sameText = (a: string, b: string): boolean => {
  let differ = a.length ^ b.length
  // A character past the end of `a` reads as NaN, which `^` takes as 0: the lengths already differ.
  for (let i = 0; i < b.length; i++) differ |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return differ === 0
}

/** A header's one value: `undefined` when it is missing or sent twice. */
const single = (value: string | ReadonlyArray<string> | undefined): string | undefined =>
  typeof value === "string" ? value : value?.length === 1 ? value[0] : undefined

/** A pattern of cookie names as a test: `*` is any run of characters, anything else itself. */
const nameMatches = (pattern: string, name: string): boolean =>
  new RegExp(
    `^${pattern
      .split("*")
      .map((part) => part.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"))
      .join(".*")}$`,
  ).test(name)

/** The cookies of `header` whose names one of `patterns` admits, as a `Cookie` header; `undefined` for none. */
export const admittedCookies = (
  header: string | ReadonlyArray<string> | undefined,
  patterns: ReadonlyArray<string>,
): string | undefined => {
  const all = typeof header === "string" ? [header] : (header ?? [])
  const kept = all
    .flatMap((line) => line.split(";"))
    .map((pair) => pair.trim())
    .filter((pair) => {
      const equals = pair.indexOf("=")
      const name = (equals === -1 ? pair : pair.slice(0, equals)).trim()
      return name !== "" && patterns.some((pattern) => nameMatches(pattern, name))
    })
  return kept.length === 0 ? undefined : kept.join("; ")
}

/** Whether a segment of a path is `.` or `..`, written plainly or percent-encoded. */
const isDotSegment = (segment: string): boolean =>
  /^(?:\.|%2e){1,2}$/i.test(segment)

/**
 * What the door does with `request`, in this order:
 *
 * 1. `Host` is `127.0.0.1:<port>` or `localhost:<port>`, else 403: what stops a DNS rebinding.
 * 2. The path starts with `/<secret>/` (compared in constant time) and holds no `.` nor `..`
 *    segment, else 404 with no body.
 * 3. A WebSocket, or a request that is neither `GET` nor `HEAD`, carries an `Origin` equal to
 *    `http://<Host>`, else 403.
 * 4. The prefix is stripped; `Host` is kept as it came (the service may compare it to `Origin`).
 * 5. Of `Cookie`, only the names `rules.cookies` admits pass.
 *
 * The answer, whatever it is, carries `GATE_HEADERS` (`responseHeadersOf`).
 */
export const passOf = (request: GateRequest, rules: GateRules): GateDecision => {
  const host = single(request.headers.host)?.toLowerCase()
  if (host === undefined || !LOCAL_NAMES.some((name) => host === `${name}:${rules.port}`)) {
    return { _tag: "Refused", status: 403 }
  }
  const url = request.url
  const slash = url.indexOf("/", 1)
  const queryAt = url.search(/[?#]/)
  const pathname = queryAt === -1 ? url : url.slice(0, queryAt)
  if (
    !url.startsWith("/") ||
    slash === -1 ||
    (queryAt !== -1 && queryAt < slash) ||
    !sameText(url.slice(1, slash), rules.secret) ||
    pathname.split("/").some(isDotSegment)
  ) {
    return { _tag: "Refused", status: 404 }
  }
  const method = request.method.toUpperCase()
  if (request.websocket || (method !== "GET" && method !== "HEAD")) {
    const origin = single(request.headers.origin)?.toLowerCase()
    if (origin !== `http://${host}`) return { _tag: "Refused", status: 403 }
  }
  const headers: Record<string, string | ReadonlyArray<string>> = {}
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined && name.toLowerCase() !== "cookie") headers[name.toLowerCase()] = value
  }
  const cookie = admittedCookies(request.headers.cookie, rules.cookies)
  if (cookie !== undefined) headers.cookie = cookie
  return { _tag: "Passed", path: url.slice(slash), headers }
}

/**
 * The headers of an answer that leaves the door: the service's, with `Referrer-Policy` replaced
 * by `no-referrer`, and the door's `Content-Security-Policy` added to the service's own (a browser
 * holds a page to every policy it is given).
 */
export const responseHeadersOf = (
  headers: Readonly<Record<string, string | ReadonlyArray<string> | number | undefined>>,
): Record<string, string | ReadonlyArray<string> | number> => {
  const out: Record<string, string | ReadonlyArray<string> | number> = {}
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined) out[name.toLowerCase()] = value
  }
  const own = out["content-security-policy"]
  const policy = GATE_HEADERS["content-security-policy"] ?? ""
  out["content-security-policy"] =
    own === undefined
      ? policy
      : [...(typeof own === "object" ? own : [String(own)]), policy]
  out["referrer-policy"] = GATE_HEADERS["referrer-policy"] ?? "no-referrer"
  return out
}
