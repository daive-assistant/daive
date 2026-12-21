import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * The words of the wall, as its spec writes them: its header, its tiles, its keys' footer,
 * its shelf, its menu, its empty and failed states, and what a screen reader is told.
 */
export const MultiplexMessages = defineMessages("multiplex", {
  en: {
    title: "Multiplex",
    nav: "Multiplex",
    openFromHeader: "Open Multiplex",
    working: (p: { count: number }) => `${p.count} working`,
    needsMe: (p: { count: number }) =>
      p.count === 1 ? `${p.count} needs me` : `${p.count} need me`,
    follow: "Follow",
    followingPaused: "Following, paused",
    followHelp: "The wall opens what needs me, else what moves.",
    needsMostHere: "Open what needs me most",
    nothingNeedsMe: "Nothing needs me",
    release: "Release to close",
    enterAllows: "Enter to allow",
    enterAnswers: "Enter to answer",
    enterWrites: "Enter to stay and write",
    allowed: "Allowed",
    answeredElsewhere: "Answered elsewhere",
    readAndAnswer: "Read and answer",
    quiet: (p: { for: string }) => `quiet ${p.for}`,
    endedAt: (p: { at: string }) => `ended ${p.at}`,
    doneOf: (p: { done: number; total: number }) => `${p.done} of ${p.total} done`,
    ended: "Ended",
    fresh: "New",
    upNext: "Up next",
    asleep: "Asleep",
    off: "Off the wall",
    putBack: "Put back",
    openQueue: "Open the queue",
    /** Why a run waits in `Up next`, in the queue page's words (the spec's list has none). */
    placesTaken: (p: { count: number }) =>
      p.count === 1 ? "The one place is taken" : `All ${p.count} places are taken`,
    /** A run held until a time of mine (`RunStart.NotBefore`), in the queue page's words. */
    notBefore: (p: { at: number }, f: Formatters) => `Not before ${f.time(p.at)}`,
    wakeNow: "Wake now",
    startNow: "Start now",
    openPage: "Open its page",
    swapSeat: "Swap seat",
    takeOff: "Take it off the wall",
    /** The menu's words the spec's list does not carry (`⋯`, Écran 4). */
    stop: "Stop",
    closeSession: "Close the session",
    launchAction: "Launch an action",
    takeOffHelp: "It keeps working. It comes back when it needs me.",
    takeOffRefused: "It needs me: answer it first.",
    emptyTitle: "Nothing works right now",
    emptyHelp:
      "Every session and every run takes a tile here, by itself. Hold its number to look at it.",
    asOf: (p: { at: string }) => `As of ${p.at}`,
    reconnecting: "Reconnecting",
    loadFailed: "I could not read what is running.",
    seatNeedsMe: (p: { title: string; seat: number }) => `${p.title} needs me, seat ${p.seat}`,
    seatName: (p: { seat: number; title: string; state: string }) =>
      `Seat ${p.seat}, ${p.title}, ${p.state}`,
    glanceHere: (p: { seat: number }) => `Seat ${p.seat} · release to close`,
    noSeat: (p: { seat: number }) => `No tile has seat ${p.seat}`,
  },
})

export default [MultiplexMessages]
