import { Effect } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"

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
 * This stops a careless caller, not a local process that means harm, which can set any header:
 * hardening, not a boundary.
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

/** `localhost`, `127.0.0.1` or `[::1]`, with any port. */
const isLoopbackHost = (host: string | undefined): boolean =>
  host !== undefined && loopbackUrl(`http://${host}`) !== undefined

/** `http://localhost`, `http://127.0.0.1` or `http://[::1]`, with any port: Daive serves no https. */
const isLoopbackOrigin = (origin: string): boolean => loopbackUrl(origin)?.protocol === "http:"

/** What a request says of itself, as far as `LocalOnly` reads it. */
export interface Caller {
  readonly method: string
  readonly host: string | undefined
  readonly origin: string | undefined
  readonly upgrade: string | undefined
  readonly fetchSite: string | undefined
}

/** Whether `caller` is the local web UI, as far as its headers tell. */
export const isLocal = ({ method, host, origin, upgrade, fetchSite }: Caller): boolean => {
  if (!isLoopbackHost(host)) return false
  if (origin !== undefined) return isLoopbackOrigin(origin)
  // Only a plain read may come without an origin, and never from another site's page.
  const plainRead = (method === "GET" || method === "HEAD") && upgrade === undefined
  return (
    plainRead && (fetchSite === undefined || fetchSite === "same-origin" || fetchSite === "none")
  )
}

export const LocalOnly = HttpRouter.middleware(
  (httpEffect) =>
    Effect.gen(function* () {
      const { headers, method } = yield* HttpServerRequest.HttpServerRequest
      const caller: Caller = {
        method,
        host: headers.host,
        origin: headers.origin,
        upgrade: headers.upgrade,
        fetchSite: headers["sec-fetch-site"],
      }
      if (!isLocal(caller)) {
        yield* Effect.logWarning("Rejected non-local request", caller)
        return HttpServerResponse.text("Forbidden", { status: 403 })
      }
      return yield* httpEffect
    }),
  { global: true },
)
