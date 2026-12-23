import { defineMessages } from "@daive/sdk/i18n"

/** Settings › Functions, namespace `web.functions`. */
export const FunctionsWebMessages = defineMessages("web.functions", {
  en: {
    title: "Functions",
    intro: "What the plugins of this project let my scripts and my workflows call.",
    search: "Name, input or output",
    from: "Where they come from",
    all: "All",
    does: "What they do",
    reads: "Reads",
    writes: "Writes",
    error: "The functions could not be read",
    empty: "No function yet",
    emptyHelp: "The plugins of this project offer none.",
    noMatch: "No function matches",
    clear: "Clear the filters",

    // One function.
    read: "Reads",
    write: "Writes",
    copyName: "Copy its name",
    worksOn: (p: { kind: string }) => `Works on: ${p.kind}`,
    noTarget: "Takes no target",
    inputs: "Inputs",
    noInputs: "None",
    outputs: "Outputs",
    noOutputs: "None",
    optional: "optional",
    byDefault: (p: { value: string }) => `${p.value} by default`,
    maybeNone: "may be empty",
    asks: "Each call asks me first, on a card of exactly what leaves, unless I allowed it in the script or the workflow that makes it.",
  },
})
