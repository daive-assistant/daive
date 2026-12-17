import { defineMessages } from "@daive/sdk/i18n"

/** The words of the test plugin Tally: its data source, its event, its notices and its targets. */
export const TallyMessages = defineMessages("tally", {
  en: {
    sourceLabel: "Ticks",
    readFailed: "The counter could not be read.",
    tickAddedEvent: "Tick added",
    tickAddedLabel: "New tick",
    tickAddedHelp: "The counter went up.",
    digestLabel: "Digest",
    digestHelp: "A summary nobody asked for.",
    tickLabel: "Tick",
    tickPlural: "Ticks",
    tickMissing: "This tick is not in the store.",
    nowhere: "A tick belongs to no workspace.",
    parityLabel: "Parity",
    squareLabel: "Square",
    noteLabel: "Note",
    parityOperation: "Read the parity",
    flipOperation: "Flip the parity",
  },
})

export default [TallyMessages]
