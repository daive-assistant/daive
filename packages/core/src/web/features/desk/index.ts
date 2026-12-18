/**
 * The desk: the home of the app, every thing that waits for me in one ranked list (`routes.ts`),
 * its entry at the top of the sidebar with their count (`nav.ts`), and that count, which the
 * shell puts in the window's title.
 */
export { waitingCountAtom } from "./data/desk.ts"
export { DeskWebMessages } from "./messages.ts"
export { withWaitingCount } from "./model/desk.ts"
