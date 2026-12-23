import type { AppMode } from "@daive/sdk/contracts"
import type { Socket } from "effect/socket"

/**
 * A plugin asked for a connection it may not open. It says why and never where: the address of a
 * connection may carry the ticket that opens it.
 */
export class SocketRefused extends Error {
  override readonly name = "SocketRefused"
}

const refusal = (url: string, mode: AppMode): string | null => {
  if (!URL.canParse(url)) return "The address of a plugin's connection is not one."
  const { protocol, hostname } = new URL(url)
  if (protocol === "wss:") return null
  if (protocol === "ws:" && hostname === "127.0.0.1" && mode !== "production") return null
  return mode === "production"
    ? "A plugin opens its connections to a wss: address alone."
    : "A plugin opens its connections to a wss: address, or here to a ws: one of 127.0.0.1."
}

/**
 * What a plugin opens its connections with (`Socket.makeWebSocket`): `open`, for a `wss:` address
 * alone, so that nothing it says travels in clear; and, in a sandbox and in tests, for a fake
 * service of this machine too (`ws://127.0.0.1`).
 */
export const pluginSockets =
  (
    open: Socket.WebSocketConstructor["Service"],
    mode: AppMode,
  ): Socket.WebSocketConstructor["Service"] =>
  (url, options) => {
    const refused = refusal(url, mode)
    if (refused !== null) throw new SocketRefused(refused)
    return open(url, options)
  }
