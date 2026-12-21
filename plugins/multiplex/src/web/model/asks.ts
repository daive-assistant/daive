import type { PermissionRequest, Session } from "@daive/sdk/contracts"

/**
 * What I answer from a tile without opening it (`askOf` of the SDK): `simple` when its compact
 * card shows all a yes allows, `read` otherwise.
 */
export type Ask = "simple" | "read"

/** The request a tile asks me, and the session that asks it. */
export interface Asking {
  readonly session: Session
  readonly request: PermissionRequest
}

/**
 * The request a tile shows: its own session's oldest, else the oldest of the child that speaks for
 * it (its face), `null` when neither asks. Pure.
 */
export const askingOf = (own: Session | null, face: Session | null): Asking | null => {
  for (const session of [own, face]) {
    const request = session?.pending[0]
    if (session !== null && session !== undefined && request !== undefined)
      return { session, request }
  }
  return null
}

/**
 * What `Enter` does during a press, as the tile's footer says it: it allows a simple request, it
 * answers any other (the tile stays open, the focus on the card), and with nothing asked it stays
 * and writes. Pure.
 */
export const enterOf = (ask: Ask | null): "allow" | "answer" | "write" =>
  ask === null ? "write" : ask === "simple" ? "allow" : "answer"

/**
 * Where the focus goes once a press ended with its tile kept open: on the card when `Enter` came
 * during it and something is still asked (a request it did not allow), else in the field. Pure.
 */
export const keptFocusOf = (enter: boolean, asked: boolean): "request" | "composer" =>
  enter && asked ? "request" : "composer"
