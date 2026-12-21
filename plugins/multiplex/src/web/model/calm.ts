/** How long the wall waits after my last gesture before its geometry may change. */
export const CALM_MS = 2_000

/** What my hand does on the wall, kept in a `ref`: moving the mouse redraws nothing. */
export interface Hand {
  /** A button or a key is down on the wall. */
  readonly pressed: boolean
  /** How many digits are held. */
  readonly held: number
  /** The focus is in a field of the wall. */
  readonly typing: boolean
  /** When I last moved, clicked or pressed a key on the wall. */
  readonly movedAt: number
}

/** A hand that never touched the wall. */
export const IDLE_HAND: Hand = { pressed: false, held: 0, typing: false, movedAt: 0 }

/** I am using the wall: nothing changes its geometry but me. Pure. */
export const isStill = (hand: Hand, now: number): boolean =>
  hand.pressed || hand.held > 0 || hand.typing || now - hand.movedAt < CALM_MS

/** When the calm comes back, `null` while a key or a button is down or I type. Pure. */
export const calmAt = (hand: Hand): number | null =>
  hand.pressed || hand.held > 0 || hand.typing ? null : hand.movedAt + CALM_MS
