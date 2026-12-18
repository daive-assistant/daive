import type { ReloadNote } from "@daive/sdk/contracts"

/**
 * What a model reads in a session, not the person: denial reasons and sentences told to Claude, in
 * English (beside `platform/ModelTexts.ts`, which holds those of the whole server). What the person
 * reads is a `Text` of `core.sessions`.
 */
export const SESSION_MODEL_TEXTS = {
  /** A request nobody answered in time: the turn stops there, the request waits for the person. */
  parked:
    "Nobody answered this permission request in time. Stop here: the person will answer it later, and the session will resume.",
  /** A confirmed tool the person declined. */
  declined: (reason: string) =>
    reason.trim() === ""
      ? "The person declined this call."
      : `The person declined this call: ${reason}`,
  /** A secret the person chose not to type now ("Later"). */
  secretDeclined:
    "The person chose not to give this secret now: nothing was saved. Do not ask for it again unless they want to; tell them where to set it later.",
  /** A confirmed tool whose preview could not be made. */
  previewFailed: (reason: string) =>
    `The preview of this call could not be made, so nothing was done: ${reason}`,
  /** A write called in a session nobody is behind (`Grant.behind`). */
  nobodyBehindWrite:
    "This call writes outside Daive, and nobody launched the run this session belongs to: Daive refuses it, so nothing was done. Do not retry it; say in your answer what you would have written.",
  /** A call of a tool of Daive that Claude Code cancelled (its turn stopped, its process closed). */
  cancelled: "This call was stopped before it answered.",
  /** A confirmed tool's request that parked. */
  notConfirmed: "Nobody confirmed this call in time, so nothing was done.",
  /** The default reason of a denial when the person gave none. */
  denied: "The person denied this call.",
  /** The person stopped answering the questions. */
  questionsDeclined: "The person chose not to answer these questions.",
  /**
   * The person ran the command of this call themselves ("Run it myself"): what it printed
   * follows, in Claude Code's format for a `!` command.
   */
  ranByPerson:
    "The person ran this command themselves, in their own shell and environment, from the session's folder, instead of letting you run it. Use its output below as the result of this call; do not run it again unless asked.",
} as const

/** What a program a tool of Daive runs reads when it calls another tool of the session. */
export const SESSION_TOOL_TEXTS = {
  /** It named a tool this session is not given. */
  notGiven: (name: string) =>
    `This session is not given Daive's tool ${name}: is its plugin listed in the project, and may this session use it?`,
} as const

/** A duration as the model reads it: "12 s", "4 min". */
const spanOf = (ms: number): string =>
  ms < 60_000 ? `${Math.max(0, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`

/** "1 run", "2 runs and 1 call": what of a plugin works. */
const busyCountOf = (busy: ReloadNote["busy"]): string => {
  const runs = busy.filter((one) => one.kind === "run").length
  const calls = busy.filter((one) => one.kind === "call").length
  return [
    runs === 0 ? null : `${runs} run${runs === 1 ? "" : "s"}`,
    calls === 0 ? null : `${calls} call${calls === 1 ? "" : "s"}`,
  ]
    .filter((part) => part !== null)
    .join(" and ")
}

/**
 * What the model reads with the result of its own write of a file of a plugin Daive reloads
 * (`ReloadNote`), at `now`: one line, and the store's when its declaration changed. The error is
 * the plugin's own code's, quoted.
 */
export const reloadLineOf = (note: ReloadNote, now: number): string => {
  const plugin = `the plugin ${note.plugin}`
  switch (note.outcome) {
    case "reloaded":
      return `Daive reloaded ${plugin} with this change in ${note.ms ?? 0} ms: the running app now uses it (types are not checked).${
        note.storeChanged
          ? " Its store declaration changed: its cached rows were emptied and are read again in full."
          : ""
      }`
    case "kept":
      return `Daive could not load ${plugin} with this change: "${note.error ?? "it did not load"}". The previous version still runs.`
    case "held": {
      const what = note.busy
        .map((one) => `${one.label}, running for ${spanOf(now - one.since)}`)
        .join("; ")
      return `Daive will reload ${plugin} once ${busyCountOf(note.busy)} of it ${
        note.busy.length === 1 ? "ends" : "end"
      } (${what}). Until then the previous version runs.`
    }
    case "failed":
      return `Daive loaded neither this change nor the previous version of ${plugin}: "${note.error ?? "it did not load"}". Its pages and tools are off until it loads.`
    case "reloading":
      return `Daive is still reloading ${plugin} (${spanOf(note.ms ?? 0)} so far).`
  }
}
