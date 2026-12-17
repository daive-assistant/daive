import { NodeHttpServerRequest } from "@effect/platform-node"
import { Effect } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { AccessToken, needsAccess, tokenOf } from "./AccessToken.ts"

/**
 * This server drives Claude Code, which reads, writes and runs commands on this machine, and
 * runs the code of the plugins: only the local web UI may talk to it. Binding to 127.0.0.1 keeps
 * the network out, but a web page open in the browser can still reach localhost:
 *  - DNS rebinding points an attacker's domain at 127.0.0.1: rejected on the `Host` header.
 *  - Browsers apply no CORS to WebSockets, so any site could open `/rpc`: rejected on `Origin`,
 *    which a WebSocket always carries; one without is rejected too.
 *  - A page of another site could read a file with a plain GET: rejected on `Origin` when the
 *    browser sends one, and on `Sec-Fetch-Site` otherwise. A GET of the UI itself carries no
 *    `Origin`, which is why only the rest requires one.
 *  - Another local server's page (a dev server, a notebook) is loopback too: the `Host` and the
 *    `Origin` must name a port of this Daive, the one the request came in on or the one its
 *    interface is served on by Vite (`webPort`), never any other.
 * Headers alone stop a careless caller, not a local process that means harm, which can set any
 * header. So every RPC, every WebSocket and every request that is not a plain read must also
 * carry this run's access token (`AccessToken`), which only the page opened from the link the
 * command printed holds: without it, or with another, the answer is 401.
 */

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"])

const loopbackUrl = (url: string): URL | undefined => {
  try {
    const parsed = new URL(url)
    return LOOPBACK_HOSTNAMES.has(parsed.hostname) ? parsed : undefined
  } catch {
    return undefined
  }
}

/** The port `url` names, its scheme's own when it names none. */
const portOf = (url: URL): number =>
  url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port)

/** `localhost`, `127.0.0.1` or `[::1]`, on one of `ports`. */
const isOwnHost = (host: string | undefined, ports: ReadonlySet<number>): boolean => {
  const url = host === undefined ? undefined : loopbackUrl(`http://${host}`)
  return url !== undefined && ports.has(portOf(url))
}

/**
 * `http://localhost`, `http://127.0.0.1` or `http://[::1]`, on one of `ports`: Daive serves no
 * https.
 */
const isOwnOrigin = (origin: string, ports: ReadonlySet<number>): boolean => {
  const url = loopbackUrl(origin)
  return url?.protocol === "http:" && ports.has(portOf(url))
}

/** What a request says of itself, as far as `LocalOnly` reads it. */
export interface Caller {
  readonly method: string
  readonly host: string | undefined
  readonly origin: string | undefined
  readonly upgrade: string | undefined
  readonly fetchSite: string | undefined
  /** The ports of this Daive: the one the request came in on, and its interface's (`webPort`). */
  readonly ports: ReadonlySet<number>
}

/** Whether `caller` is the local web UI, as far as its headers tell. */
export const isLocal = ({ method, host, origin, upgrade, fetchSite, ports }: Caller): boolean => {
  if (!isOwnHost(host, ports)) return false
  if (origin !== undefined) return isOwnOrigin(origin, ports)
  // Only a plain read may come without an origin, and never from another site's page.
  const plainRead = (method === "GET" || method === "HEAD") && upgrade === undefined
  return (
    plainRead && (fetchSite === undefined || fetchSite === "same-origin" || fetchSite === "none")
  )
}

/**
 * Lets in only the local web UI of this Daive, and only with this run's token where one is
 * needed (`needsAccess`). `webPort` is the port its interface is served on when this server does
 * not serve it (Vite's, which forwards the RPCs here); `null` otherwise.
 */
export const LocalOnly = (webPort: number | null) =>
  HttpRouter.middleware(
    Effect.gen(function* () {
      const access = yield* AccessToken
      return (httpEffect) =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest
          const { headers, method } = request
          const arrived = NodeHttpServerRequest.toIncomingMessage(request).socket.localPort
          const ports = new Set<number>()
          if (arrived !== undefined) ports.add(arrived)
          if (webPort !== null) ports.add(webPort)
          const caller: Caller = {
            method,
            host: headers.host,
            origin: headers.origin,
            upgrade: headers.upgrade,
            fetchSite: headers["sec-fetch-site"],
            ports,
          }
          if (!isLocal(caller)) {
            yield* Effect.logWarning("Rejected non-local request", { ...caller, ports: [...ports] })
            return HttpServerResponse.text("Forbidden", { status: 403 })
          }
          // The path as asked, without its query; `//rpc` is `/rpc`.
          const path = (request.url.split(/[?#]/)[0] ?? "").replace(/\/{2,}/g, "/")
          if (needsAccess({ method, path, upgrade: headers.upgrade })) {
            const given = tokenOf({
              authorization: headers.authorization,
              protocols: headers["sec-websocket-protocol"],
            })
            if (!(yield* access.check(given))) {
              // Never what was sent: it may be a token of another run, or this one's mistyped.
              yield* Effect.logWarning("Refused a request without this run's access token", {
                method,
                path,
                carried: given !== null,
              })
              return HttpServerResponse.text("Unauthorized", { status: 401 })
            }
          }
          return yield* httpEffect
        })
    }),
    { global: true },
  )
