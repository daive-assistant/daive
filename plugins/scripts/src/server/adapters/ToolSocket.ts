import { chmod } from "node:fs/promises"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { Effect, FiberSet, Layer, type Scope } from "effect"
import { SCRIPT_LIMITS } from "../../shared/script.ts"
import { type ToolAnswer, type ToolAsk, ToolServer } from "../ports/ToolServer.ts"

/** The one path a script calls Daive on (the runtime's `TOOLS_PATH`). */
export const TOOLS_PATH = "/call"

/** What reading a call's body gives: its text, or that it was larger than a call may be. */
type Body = { readonly _tag: "Text"; readonly text: string } | { readonly _tag: "TooLarge" }

/**
 * Reads a call's body, at most `SCRIPT_LIMITS.callBytes`: past that, the rest is read and dropped,
 * so that the call is still answered (with why not) on the connection it came on.
 */
const readBody = (request: IncomingMessage) =>
  new Promise<Body | null>((resolve) => {
    const chunks: Array<Buffer> = []
    let size = 0
    request.on("data", (chunk: Buffer) => {
      size += chunk.length
      if (size <= SCRIPT_LIMITS.callBytes) chunks.push(chunk)
    })
    request.on("end", () =>
      resolve(
        size > SCRIPT_LIMITS.callBytes
          ? { _tag: "TooLarge" }
          : { _tag: "Text", text: Buffer.concat(chunks).toString("utf8") },
      ),
    )
    request.on("error", () => resolve(null))
  })

/** `text` read as `{ tool, args }`, or `null` when it is not one. */
export const toolAskOf = (text: string): ToolAsk | null => {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null
    const { tool, args } = parsed as { tool?: unknown; args?: unknown }
    return typeof tool === "string" && tool !== "" ? { tool, args: args ?? {} } : null
  } catch {
    return null
  }
}

const send = (response: ServerResponse, answer: ToolAnswer) => {
  if (response.writableEnded || response.destroyed) return
  let body: string | undefined
  try {
    body = JSON.stringify(answer)
  } catch {
    body = undefined
  }
  const text =
    body ?? JSON.stringify({ ok: false, error: "Daive's answer cannot be written as JSON." })
  response.writeHead(200, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(text),
  })
  response.end(text)
}

/**
 * The server of one execution. A call may be held for as long as its answer takes (a
 * confirmation, a run to end, up to 900 s for a question to Claude): nothing of Node's own cuts
 * it. `requestTimeout` (the time to receive a request, 300 s by default) and the idle timeout of a
 * socket are off; a call's body still has `headersTimeout` to start.
 */
const makeServer = (listener: (request: IncomingMessage, response: ServerResponse) => void) => {
  const server = createServer({ requestTimeout: 0, keepAliveTimeout: 1_000 }, listener)
  server.timeout = 0
  return server
}

/**
 * Answers the calls of one execution on the Unix socket `socketPath` (in the execution's own
 * temporary folder, which only this user can open; the socket itself is made `0700`), until the
 * scope closes: then every connection is closed and a call under way is interrupted, its answer
 * "the script ended". HTTP, one `POST /call` per call; nothing else.
 */
export const serveTools = Effect.fn("scripts.ToolServer.serve")(function* (
  socketPath: string,
  answer: (ask: ToolAsk) => Effect.Effect<ToolAnswer>,
): Effect.fn.Return<void, Error, Scope.Scope> {
  const run = yield* FiberSet.makeRuntimePromise<never, ToolAnswer, never>()
  const listener = (request: IncomingMessage, response: ServerResponse) => {
    if (request.method !== "POST" || request.url !== TOOLS_PATH) {
      request.resume()
      response.writeHead(404).end()
      return
    }
    void readBody(request).then((body) => {
      if (body === null) return
      if (body._tag === "TooLarge") {
        send(response, {
          ok: false,
          error: `A call to Daive carries ${SCRIPT_LIMITS.callBytes} bytes at most.`,
        })
        return
      }
      const ask = toolAskOf(body.text)
      if (ask === null) {
        send(response, { ok: false, error: "Daive reads a call as JSON: { tool, args }." })
        return
      }
      run(answer(ask)).then(
        (answered) => send(response, answered),
        () => send(response, { ok: false, error: "The script ended during the call." }),
      )
    })
  }
  yield* Effect.acquireRelease(
    Effect.callback<Server, Error>((resume) => {
      const server = makeServer(listener)
      server.once("error", (error) => resume(Effect.fail(error)))
      server.listen(socketPath, () => {
        chmod(socketPath, 0o700).then(
          () => resume(Effect.succeed(server)),
          (error: Error) => {
            server.close()
            resume(Effect.fail(error))
          },
        )
      })
    }),
    (server) =>
      Effect.callback<void>((resume) => {
        server.closeAllConnections()
        server.close(() => resume(Effect.void))
      }),
  )
})

/** `ToolServer` on Unix sockets. */
export const ToolSocketLive = Layer.succeed(ToolServer, ToolServer.of({ serve: serveTools }))
