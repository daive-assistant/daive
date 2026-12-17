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
 * left with the home route (`#/`), so that the token shows nowhere on the page. Call it before
 * the router reads the hash; `onAccessChange` calls it again when the link is opened in a tab
 * already on the app, whose page does not load again. Gives whether the address held one.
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
  // `replaceState` tells nobody: a router that already read the link's hash reads the route again.
  window.dispatchEvent(new Event("hashchange"))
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

/**
 * Calls `changed` when the token this page holds may have changed: another tab of this origin kept
 * a new one, or the person opened the link in this tab, already on the app, where only the hash
 * changes: that link is adopted (`adoptAccessLink`), which leaves the home route.
 */
export const onAccessChange = (changed: () => void): (() => void) => {
  const kept = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) changed()
  }
  const linked = () => {
    if (adoptAccessLink()) changed()
  }
  window.addEventListener("storage", kept)
  window.addEventListener("hashchange", linked)
  return () => {
    window.removeEventListener("storage", kept)
    window.removeEventListener("hashchange", linked)
  }
}
