import {
  ACCESS_CHECK_PATH,
  ACCESS_LINK_KEY,
  ACCESS_PROTOCOL,
  ACCESS_TOKEN_PROTOCOL_PREFIX,
} from "../contracts/index.ts"

/**
 * The access token of the run this page talks to: it came in the link the `daive` command printed
 * (`#access=<token>`), and is kept for this origin (one port: no other local server reads it), so
 * that a reload or another tab of the run stays in. Every WebSocket of the page offers it
 * (`accessProtocols`); the server refuses an RPC without it.
 */

const STORAGE_KEY = "daive.access"

const stored = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

/**
 * Takes the token out of the page's address, where the link put it, and keeps it: the address is
 * left with the route alone (`#/`), so that the token shows nowhere on the page. Call it before
 * the router reads the hash. Gives whether the address held one.
 */
export const adoptAccessLink = (): boolean => {
  const prefix = `#${ACCESS_LINK_KEY}=`
  const { hash, pathname, search } = window.location
  if (!hash.startsWith(prefix)) return false
  const token = hash.slice(prefix.length)
  try {
    if (token !== "") localStorage.setItem(STORAGE_KEY, token)
  } catch {}
  window.history.replaceState(null, "", `${pathname}${search}#/`)
  return true
}

/** The subprotocols a WebSocket of this page offers: the server answers with the first. */
export const accessProtocols = (): Array<string> => {
  const token = stored()
  return token === null
    ? [ACCESS_PROTOCOL]
    : [ACCESS_PROTOCOL, `${ACCESS_TOKEN_PROTOCOL_PREFIX}${token}`]
}

/** How the page stands with the server: let in, refused (no token, or another run's), or unknown. */
export type AccessState = "granted" | "refused" | "unreachable"

/** Asks the server whether the token this page holds is the run's (`ACCESS_CHECK_PATH`). */
export const checkAccess = async (): Promise<AccessState> => {
  const token = stored()
  if (token === null) return "refused"
  try {
    const answer = await fetch(ACCESS_CHECK_PATH, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    })
    if (answer.status === 204) return "granted"
    return answer.status === 401 ? "refused" : "unreachable"
  } catch {
    return "unreachable"
  }
}

/** Calls `changed` when another tab of this origin keeps a new token (the person opened a link). */
export const onAccessChange = (changed: () => void): (() => void) => {
  const listener = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) changed()
  }
  window.addEventListener("storage", listener)
  return () => window.removeEventListener("storage", listener)
}
