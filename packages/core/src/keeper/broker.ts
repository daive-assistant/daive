import { maskBytes, maskText, needlesOf } from "./mask.ts"
import { addressOf } from "./origins.ts"
import { fill, namesIn } from "./placeholders.ts"
import { type BrokeredAnswer, RefusedError } from "./protocol.ts"

/** The most of an answer that is read. */
export const ANSWER_BYTES = 64 * 1024 * 1024

const MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])

export const isRead = (method: string): boolean => method === "GET" || method === "HEAD"

/** What the connection says for itself, or what no longer holds once the body was read. */
const OURS = new Set([
  "connection",
  "content-length",
  "expect",
  "host",
  "keep-alive",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
])
const DECODED = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "transfer-encoding",
])

export interface Sending {
  readonly method: string
  readonly url: string
  /** As written, each secret by its placeholder. */
  readonly headers: Readonly<Record<string, string>>
  readonly body: Uint8Array | null
  readonly values: ReadonlyMap<string, string>
  readonly signal: AbortSignal
  readonly fetch: typeof globalThis.fetch
}

export interface Answered extends BrokeredAnswer {
  readonly body: Buffer
}

const codeOf = (error: unknown): string => {
  const cause = error instanceof Error ? (error.cause ?? error) : error
  if (typeof cause === "object" && cause !== null) {
    if ("code" in cause && typeof cause.code === "string") return cause.code
    if ("name" in cause && typeof cause.name === "string") return cause.name
  }
  return "unknown"
}

const readAll = async (response: Response): Promise<Buffer> => {
  if (response.body === null) return Buffer.alloc(0)
  const chunks: Array<Uint8Array> = []
  let size = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength
    if (size > ANSWER_BYTES) throw new RefusedError({ code: "too-large", left: true })
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/**
 * Sends a request with its secrets in place, and gives the answer with none of them in it. A
 * redirect within the origin is followed as any client does. One to another origin is followed for
 * a read, without the headers that hold a secret; a write stops there, its answer given as it is.
 */
export const sendWith = async (sending: Sending): Promise<Answered> => {
  const { signal, values } = sending
  const filled = Object.entries(sending.headers)
    .filter(([name]) => !OURS.has(name.toLowerCase()))
    .map(([name, text]) => ({
      name,
      secret: namesIn(text).length > 0,
      value: fill(text, (one) => values.get(one) ?? ""),
    }))
  // What was encoded with a secret in it tells it as well.
  const encoded = filled.flatMap(({ secret, value }) =>
    secret && value.startsWith("Basic ") ? [value.slice("Basic ".length)] : [],
  )
  const needles = needlesOf([...values.values(), ...encoded])
  const first = new URL(sending.url)
  let url = first
  let method = sending.method
  let body = isRead(method) ? null : sending.body
  let withSecrets = true
  for (let hop = 0; ; hop++) {
    let response: Response
    try {
      response = await sending.fetch(url, {
        method,
        headers: filled
          .filter(({ secret }) => withSecrets || !secret)
          .map(({ name, value }): [string, string] => [name, value]),
        ...(body === null ? {} : { body: body as Uint8Array<ArrayBuffer> }),
        redirect: "manual",
        signal,
      })
    } catch (error) {
      throw new RefusedError({ code: "network", detail: codeOf(error), left: true })
    }
    const location = response.headers.get("location")
    if (REDIRECTS.has(response.status) && location !== null) {
      const next = URL.canParse(location, url.href) ? new URL(location, url.href) : null
      const away = next === null || next.origin !== first.origin
      const reads = isRead(method)
      if (next !== null && addressOf(next.href) !== null && (reads || !away)) {
        if (hop >= MAX_REDIRECTS) throw new RefusedError({ code: "too-many-redirects", left: true })
        await response.body?.cancel()
        // Once away, a way back does not get the secret again: who sent it there chose the address.
        if (away) withSecrets = false
        if (!reads && response.status !== 307 && response.status !== 308) {
          method = "GET"
          body = null
        }
        url = next
        continue
      }
    }
    try {
      const read = await readAll(response)
      return {
        status: response.status,
        headers: Object.fromEntries(
          [...response.headers]
            .filter(([name]) => !DECODED.has(name))
            .map(([name, value]) => [name, maskText(value, needles)]),
        ),
        body: maskBytes(read, needles),
      }
    } catch (error) {
      if (error instanceof RefusedError) throw error
      throw new RefusedError({ code: "network", detail: codeOf(error), left: true })
    }
  }
}
