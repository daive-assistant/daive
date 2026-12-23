/**
 * Where a page is, and how its address is written down. Pure: the server judges every gesture with
 * it, and the web shows the same answer.
 */

/** `local`: my machine. `trusted`: an origin I listed. `outside`: everything else. */
export type Place = "local" | "trusted" | "outside"

const parsed = (url: string): URL | null => {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

const isWeb = (url: URL) => url.protocol === "http:" || url.protocol === "https:"

/** An address the browser may be sent to: http or https, nothing else (never a file of mine). */
export const isWebAddress = (url: string): boolean => {
  const read = parsed(url)
  return read !== null && isWeb(read)
}

/** The page a browser shows before it is sent anywhere. */
export const BLANK = "about:blank"

/**
 * localhost, *.localhost, 127.0.0.0/8 and [::1], http or https, any port, and the blank page.
 * Nothing else: not my network, not a name that only resolves here.
 */
export const isLocalAddress = (url: string): boolean => {
  if (url === BLANK) return true
  const read = parsed(url)
  if (read === null || !isWeb(read)) return false
  const host = read.hostname
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "[::1]" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
  )
}

/**
 * What I typed in the address bar, as an address: without a scheme it is `http` on my machine and
 * `https` elsewhere. `null` for what is no web address.
 */
export const addressOf = (typed: string): string | null => {
  const text = typed.trim()
  if (text === "" || /\s/.test(text)) return null
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return isWebAddress(text) ? text : null
  const local = isLocalAddress(`http://${text}`)
  const address = `${local ? "http" : "https"}://${text}`
  return isWebAddress(address) ? address : null
}

/** The scheme, host and port of a web address; `null` of anything else. */
export const originOf = (url: string): string | null => {
  const read = parsed(url)
  return read !== null && isWeb(read) ? read.origin : null
}

/** `trusted`: its origin is in my list, to the letter. */
export const placeOf = (url: string, trusted: ReadonlyArray<string>): Place => {
  if (isLocalAddress(url)) return "local"
  const origin = originOf(url)
  return origin !== null && trusted.includes(origin) ? "trusted" : "outside"
}

/** An address as Daive writes it down: no user, no password, no fragment, its query's values cut. */
export const shownUrl = (url: string): string => {
  const read = parsed(url)
  if (read === null || !isWeb(read)) return url === BLANK ? BLANK : ""
  const query = [...read.searchParams.keys()]
  return `${read.origin}${read.pathname}${
    query.length === 0 ? "" : `?${query.map((key) => `${encodeURIComponent(key)}=…`).join("&")}`
  }`
}
