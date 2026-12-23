import type { Duplex } from "node:stream"
import { NodeHttpServerRequest } from "@effect/platform-node"
import type { HttpServerRequest } from "effect/http"

/** The connection under `request`, when a Node server serves it. */
export const socketOf = (request: HttpServerRequest.HttpServerRequest): Duplex | null => {
  try {
    return NodeHttpServerRequest.toIncomingMessage(request).socket
  } catch {
    return null
  }
}
