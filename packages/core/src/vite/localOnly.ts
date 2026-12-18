import type { Plugin } from "vite"

/**
 * Vite serves the interface of `daive dev` and of a sandbox, and through `/@fs/` every file of the
 * project and of the clone: a page of another local server (a notebook, a dev server) is loopback
 * too, and must neither read them nor open one as a page of Daive's origin, where the access token
 * is kept. So, as the server's `LocalOnly` does for what it serves itself, a request is let in only
 * from Daive's own page or typed by me: its `Origin`, when it has one, is this port's, and its
 * `Sec-Fetch-Site`, when the browser sends one, is `same-origin` or `none` (another port of
 * `localhost` is `same-site`). Vite itself checks the `Host` (`server.allowedHosts`).
 */

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"])

/** What a request to Vite says of itself, as far as `isOwnRequest` reads it. */
export interface ViteCaller {
  readonly origin: string | undefined
  readonly fetchSite: string | undefined
  /** The port it came in on: Vite's. */
  readonly port: number | undefined
}

/** `http://localhost`, `http://127.0.0.1` or `http://[::1]` on `port`. */
const isOwnOrigin = (origin: string, port: number | undefined): boolean => {
  try {
    const url = new URL(origin)
    return (
      url.protocol === "http:" &&
      LOOPBACK_HOSTNAMES.has(url.hostname) &&
      port !== undefined &&
      Number(url.port === "" ? 80 : url.port) === port
    )
  } catch {
    return false
  }
}

/** Whether `caller` is Daive's own page, or me typing its address. */
export const isOwnRequest = ({ origin, fetchSite, port }: ViteCaller): boolean => {
  if (origin !== undefined && !isOwnOrigin(origin, port)) return false
  return fetchSite === undefined || fetchSite === "same-origin" || fetchSite === "none"
}

/** The plugin that refuses, with a 403, every request `isOwnRequest` does not let in. */
export const localOnly = (): Plugin => ({
  name: "daive:local-only",
  configureServer: (server) => {
    server.middlewares.use((request, response, next) => {
      const fetchSite = request.headers["sec-fetch-site"]
      const caller: ViteCaller = {
        origin: request.headers.origin,
        fetchSite: Array.isArray(fetchSite) ? fetchSite[0] : fetchSite,
        port: request.socket.localPort,
      }
      if (isOwnRequest(caller)) return next()
      response.statusCode = 403
      response.end("Forbidden")
    })
  },
})
