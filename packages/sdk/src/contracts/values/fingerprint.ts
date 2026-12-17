import type { Value } from "./Value.ts"

/** JSON with object keys sorted and no spaces: two equal values give the same text. */
export const canonicalJson = (value: Value): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  const record = value as { readonly [key: string]: Value | undefined }
  const entries = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key] as Value)}`)
  return `{${entries.join(",")}}`
}

/** The UTF-8 bytes of `text`, without `TextEncoder`, so that every runtime reads the same. */
const utf8 = (text: string): ReadonlyArray<number> => {
  const bytes: number[] = []
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x80) bytes.push(code)
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      )
    }
  }
  return bytes
}

const FNV_PRIME = 0x01000193
/** The standard FNV-1a offset, and a second one for the other lane. */
const OFFSETS = [0x811c9dc5, 0x050c5d1f] as const

const fnv1a = (bytes: ReadonlyArray<number>, offset: number): string => {
  let hash = offset
  for (const byte of bytes) {
    hash ^= byte
    hash = Math.imul(hash, FNV_PRIME)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

/**
 * A short stable digest of a JSON value: canonical JSON (object keys sorted, no spaces) hashed with
 * FNV-1a over two 32-bit lanes with different offsets, as 16 hex characters. No Node API, so the web
 * and the server compute the same. Used for `seen` (what a launch dialog showed) and
 * `Launchable.digest`. Not a security hash.
 */
export const fingerprint = (value: Value): string => {
  const bytes = utf8(canonicalJson(value))
  return OFFSETS.map((offset) => fnv1a(bytes, offset)).join("")
}
