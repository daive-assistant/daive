/**
 * The desk: the home of the app, every thing that waits for me in one ranked list (`routes.ts`),
 * its entry at the top of the sidebar with their count (`nav.ts`), and that count, which the
 * shell puts in the window's title with the time of the next stop, and the tab's icon, which
 * is the hourglass (`DeskSignals`); the desk over any page (`DeskOverlay`, `Mod+.`), and the way
 * back to it from the page it opened (`deskReturnAtom`, `backToDeskOf`).
 */
export { DeskOverlay } from "./components/DeskOverlay.tsx"
export { DeskSignals } from "./components/DeskSignals.tsx"
export {
  deskItemsAtom,
  deskOverlayAtom,
  deskReturnAtom,
  thingLookupAtom,
  waitingCountAtom,
} from "./data/desk.ts"
export { useTabMark } from "./data/useTabMark.ts"
export { DeskWebMessages } from "./messages.ts"
export { withWaitingMark } from "./model/desk.ts"
export { backToDeskOf } from "./model/deskReturn.ts"
export { noticeHasLine } from "./model/signals.ts"
