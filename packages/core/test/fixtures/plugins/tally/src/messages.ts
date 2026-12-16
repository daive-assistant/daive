import { defineMessages } from "@daive/sdk/i18n"

/** The words of the test plugin Tally: its data source, its event and its notices. */
export const TallyMessages = defineMessages("tally", {
  en: {
    sourceLabel: "Ticks",
    readFailed: "The counter could not be read.",
    tickAddedEvent: "Tick added",
    tickAddedLabel: "New tick",
    tickAddedHelp: "The counter went up.",
    digestLabel: "Digest",
    digestHelp: "A summary nobody asked for.",
  },
})

export default [TallyMessages]
