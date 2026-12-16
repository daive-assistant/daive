import { extname, join, normalize, resolve, sep } from "node:path"
import { Effect, FileSystem, Layer, Option } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".otf": "font/otf",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
}

/**
 * The built web interface in `directory`, for a Daive that runs without Vite: a file when the
 * path names one, the page itself otherwise, whose route is in its hash.
 */
export const webFrom = (given: string) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      // Without a trailing separator: `<folder>/` would hold none of its own files.
      const directory = resolve(given)
      return HttpRouter.add("GET", "/*", (request) =>
        Effect.gen(function* () {
          // A path that does not decode (a lone `%`) names no file: the page is served.
          const pathname = new URL(request.url, "http://localhost").pathname
          const asked = normalize(
            yield* Effect.try(() => decodeURIComponent(pathname)).pipe(
              Effect.orElseSucceed(() => "/"),
            ),
          )
          const file = join(directory, asked)
          // Never above the folder, whatever the path says.
          const inside = file === directory || file.startsWith(directory + sep)
          const isFile =
            inside &&
            (yield* fs.stat(file).pipe(
              Effect.map((info) => info.type === "File"),
              Effect.orElseSucceed(() => false),
            ))
          const served = isFile ? file : join(directory, "index.html")
          const body = yield* fs.readFile(served)
          return HttpServerResponse.uint8Array(body, {
            contentType: CONTENT_TYPES[extname(served)] ?? "application/octet-stream",
          })
        }).pipe(
          Effect.catch(() => Effect.succeed(HttpServerResponse.text("Not found", { status: 404 }))),
        ),
      )
    }),
  )

/** The web interface of `DaiveConfig.webDist`, when there is one; nothing otherwise (Vite serves it). */
export const WebDist = (directory: Option.Option<string>) =>
  Option.match(directory, { onNone: () => Layer.empty, onSome: webFrom })
