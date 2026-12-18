/**
 * The desk: the home of the app, every thing that waits for me in one ranked list (`routes.ts`),
 * its entry at the top of the sidebar with their count (`nav.ts`), and that count, which the
 * shell puts in the window's title with the time of the next stop, and the tab's icon, which
 * is the hourglass (`DeskSignals`).
 */
export { DeskSignals } from "./components/DeskSignals.tsx"
export { deskItemsAtom, waitingCountAtom } from "./data/desk.ts"
export { useTabMark } from "./data/useTabMark.ts"
export { DeskWebMessages } from "./messages.ts"
export { withWaitingMark } from "./model/desk.ts"
export { noticeHasLine } from "./model/signals.ts"
