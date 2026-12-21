/**
 * What the side does when VS Code beside the conversation stops. Pure.
 */

import type { Beside } from "../../shared/index.ts"

/**
 * Whether VS Code stopped while this side showed it: it was ready and stopped by hand or by
 * itself, never for idleness (nobody looked: that stop shows nothing).
 */
export const stoppedWhileLooking = (previous: Beside["_tag"] | null, now: Beside | null): boolean =>
  previous === "Ready" && now?._tag === "Stopped" && !now.idle

/**
 * Whether showing the side starts VS Code again: it stopped while nobody looked, it did not stop
 * under my eyes, and the page is seen.
 */
export const startsWhenShown = (
  beside: Beside | null,
  stoppedHere: boolean,
  visible: boolean,
): boolean => beside?._tag === "Stopped" && beside.idle && !stoppedHere && visible
