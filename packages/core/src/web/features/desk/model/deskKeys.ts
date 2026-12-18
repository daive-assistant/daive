/**
 * What a key does on the desk (and, later, over any page): the same pure function for the page,
 * whose letters come through the shortcuts' registry, and for a dialog, which reads its own keys.
 * A key held down never counts, and `d` rests right after an answer (`answerPace.ts`).
 */

/** A key pressed, as the desk reads it. */
export interface DeskPress {
  readonly key: string
  /** Cmd on a Mac, Ctrl elsewhere. */
  readonly mod: boolean
  readonly alt: boolean
  readonly shift: boolean
  /** A repeat of a key held down. */
  readonly repeat: boolean
  /** An answer was just sent: the keys that answer rest. */
  readonly settling: boolean
  /** The focus is on a line itself, not inside its card. */
  readonly onRow: boolean
  /** The focus is where I type (a field of a card). */
  readonly typing: boolean
}

/**
 * - `next` / `previous`: `j` / `k`, and the arrows on a line;
 * - `toggle`: `Enter` on a line (elsewhere it presses its button);
 * - `openPage`: `Shift+Enter`, the page of the thing;
 * - `done`: `d` (dismiss, mark read or hide; nothing on an answer);
 * - `snooze`: `s`, then `1` `2` `3` in its menu (`snooze.ts`);
 * - `admit`: `u`, the lines held above come in;
 * - `toCard`: `Escape` in a field, back to its card; `close`: `Escape` elsewhere.
 */
export type DeskKeyAction =
  | "next"
  | "previous"
  | "toggle"
  | "openPage"
  | "done"
  | "snooze"
  | "admit"
  | "toCard"
  | "close"

export const deskKeyAction = (press: DeskPress): DeskKeyAction | null => {
  if (press.repeat) return null
  if (press.key === "Escape") return press.typing ? "toCard" : "close"
  if (press.mod || press.alt || press.typing) return null
  if (press.key === "Enter") return press.shift ? "openPage" : press.onRow ? "toggle" : null
  if (press.shift) return null
  switch (press.key) {
    case "j":
      return "next"
    case "k":
      return "previous"
    case "ArrowDown":
      return press.onRow ? "next" : null
    case "ArrowUp":
      return press.onRow ? "previous" : null
    case "d":
      return press.settling ? null : "done"
    case "s":
      return press.settling ? null : "snooze"
    case "u":
      return "admit"
    default:
      return null
  }
}
