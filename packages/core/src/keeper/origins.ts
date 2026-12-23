/** Where a secret may go: an origin (protocol, host, port), never a pattern. */

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"])

export const isLoopback = (url: URL): boolean =>
  LOOPBACK.has(url.hostname) || url.hostname.endsWith(".localhost")

/** `https`, or this very machine. */
export const isSafe = (url: URL): boolean =>
  url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url))

/** The address `text` writes; `null` when it is not an `http(s)` one, or holds an account. */
export const addressOf = (text: string): URL | null => {
  if (!URL.canParse(text)) return null
  const url = new URL(text)
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  return url.username === "" && url.password === "" ? url : null
}

/** The origin I typed or a request goes to; `null` when a secret may never go there. */
export const originOf = (text: string): string | null => {
  const url = addressOf(text.trim())
  return url !== null && isSafe(url) ? url.origin : null
}
