import { type ReloadNote, SLEEP_ARMED_ANSWER } from "@daive/sdk/contracts"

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
  /** A write of a dry run, held at Daive's door: it was not sent. */
  heldTool:
    "Not sent: this is a dry run. Daive kept it for the person to look at. Go on as if it was sent, and do not send it again.",
  /** A write of a dry run that no door could keep: refused, nothing left. */
  notHeld: "Not sent: this is a dry run, and Daive could not keep this call. Do not send it again.",
  /** What Claude Code asked permission for in a dry run: held, and refused. */
  heldAsk:
    "Not done: this is a dry run, and Daive says no to everything that asks for permission. What you asked is kept. Go on without it, and do not ask again for the same thing.",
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
  /** Added to the instructions of a session given `sleep_until`. */
  sleepHint: "To wait for something, call sleep_until and end your turn.",
  /**
   * Added to the instructions of a session in a worktree Daive prepared: only what is true. Never
   * what its setup printed, which comes from the branch's code.
   */
  worktree: (told: {
    readonly ports: { readonly first: number; readonly count: number } | null
    readonly staleLockfile: string | null
    readonly setupFailed: { readonly command: string; readonly exitCode: number | null } | null
  }): string => {
    const ports = told.ports
    const lines = [
      ports === null
        ? "Daive prepared this worktree."
        : ports.count === 1
          ? `Daive prepared this worktree. Port ${ports.first} is reserved for it: start any server there (it is in DAIVE_PORT), never on a default port.`
          : `Daive prepared this worktree. Ports ${ports.first} to ${ports.first + ports.count - 1} are reserved for it: start any server there (the first one is in DAIVE_PORT), never on a default port.`,
    ]
    if (told.staleLockfile !== null) {
      lines.push(
        `node_modules was cloned from a checkout whose ${told.staleLockfile} differs from this branch's: install before you trust a test.`,
      )
    }
    if (told.setupFailed !== null) {
      lines.push(
        told.setupFailed.exitCode === null
          ? `The setup command \`${told.setupFailed.command}\` was stopped before it ended. Run it again if the work needs it.`
          : `The setup command \`${told.setupFailed.command}\` failed with exit code ${told.setupFailed.exitCode}. Run it again if the work needs it.`,
      )
    }
    return lines.join("\n")
  },
} as const

/** "45 minutes", "3 hours", "2 days": a span as the model reads it. */
const wordsOf = (ms: number): string => {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 120) return `${minutes} minute${minutes === 1 ? "" : "s"}`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours} hours` : `${Math.round(hours / 24)} days`
}

/** `(pipeline: failed)`, or nothing. */
const factsOf = (facts: Readonly<Record<string, string | number | boolean>>): string => {
  const entries = Object.entries(facts)
  return entries.length === 0
    ? ""
    : ` (${entries.map(([name, value]) => `${name}: ${String(value)}`).join(", ")})`
}

/** What Claude reads when it calls `sleep_until`, decided by `domain/sleep.ts` and the tool. */
export const SLEEP_TEXTS = {
  /**
   * Why a call of Claude Code's own wake-ups (`ScheduleWakeup`, `CronCreate`) is refused in a
   * session that has `sleep_until`: they live in the process, which Daive closes when idle.
   */
  redirected:
    "This would die with the process. Use core_sleep_until to wait once, even across a restart.",
  /** It sleeps once its turn ends. `about`: what the event is about, as its plugin says it. */
  armed: (input: {
    readonly event: string | null
    readonly about: string | null
    readonly inMs: number
  }): string => {
    const what =
      input.event === null
        ? `for ${wordsOf(input.inMs)}`
        : `until ${input.event}${input.about === null ? "" : ` on ${input.about}`} or in ${wordsOf(input.inMs)}`
    return `${SLEEP_ARMED_ANSWER}, ${what}. End your turn now.`
  },
  /** Armed, on something Daive does not follow now: only the deadline may wake it. */
  notFollowed: (about: string) =>
    ` Daive does not follow ${about} now, so this event may never come: the deadline will wake you up.`,
  happened: (agoMs: number, facts: Readonly<Record<string, string | number | boolean>>) =>
    `It already happened ${wordsOf(agoMs)} ago${factsOf(facts)}. You are not going to sleep: go on. If this was before your last push, call again with since: "now".`,
  unknownEvent: (name: string, known: ReadonlyArray<string>, kind: string | null) =>
    known.length === 0
      ? `No event is called ${name}, and no event is declared${kind === null ? "" : ` about ${kind}`}.`
      : `No event is called ${name}. Events${kind === null ? "" : ` about ${kind}`}: ${known.join(", ")}.`,
  nothingCalled: (about: string) => `Nothing here is called ${about}.`,
  notAbout: (event: string, kind: string) =>
    `${event} happens to ${kind}: give a reference of one in about.`,
  unreadableFilter: (reason: string, fields: ReadonlyArray<string>) =>
    `${reason} Fields of this event: ${fields.length === 0 ? "none" : fields.join(", ")}.`,
  background:
    "Background tasks still run: Claude Code wakes you when they end. You are not going to sleep.",
  inARow: (count: number) =>
    `Daive started ${count} turns on its own since the person last wrote. Stop and say where you are.`,
  minutes: (min: number, max: number) =>
    `minutes must be a whole number from ${min} to ${max}: a deadline is always required.`,
  notInTurn: "sleep_until is called last in a turn: you are not in one.",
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

/**
 * What Claude Code reads of my actions as subagents of a session. `mark` ends the description of
 * each: a definition Claude Code gives under the same key without it is not Daive's.
 */
export const SUBAGENT_TEXTS = {
  mark: " An agent the person wrote in Daive; the person confirms before it starts.",
  /** The system prompt of each definition: its instructions come with its task. */
  system: (label: string) =>
    `You are "${label}", an agent the person wrote in Daive, working inside one of their sessions. Your task starts with <daive-agent>: where you work, the person's instructions, then what the session asks. If it does not, answer only "Daive did not give me my instructions." and stop.`,
  /** Added to the instructions of a session that is offered subagents. */
  hint: "Agents the person wrote in Daive are among your subagents. Calling one shows the person a card first, unless they named it with @agent-<name> or an event let it start alone. It works in this folder, on its current branch: do not edit the files it works on while it runs.",
  /** The task a subagent of Daive is given: where, its instructions, then what Claude asks. */
  task: (key: string, folder: string, branch: string | null, brief: string, asked: string) =>
    `<daive-agent key="${key}">\nYou work in ${folder}${branch === null ? "" : `, on branch ${branch}`}.\n\n${brief}\n</daive-agent>\n\nWhat the session asks:\n${asked}`,
  declined: (reason: string) =>
    `The person chose not to run it${reason === "" ? "" : `: ${reason}`}. Do not call it again unless they ask.`,
  gone: (key: string) => `There is no agent ${key} in Daive any more.`,
  notHere: (key: string) => `${key} does not work on what this session works on.`,
  nested: "Daive agents start from the session itself, never from a subagent.",
  failed: "Daive could not prepare this agent, so nothing was started. Try again later.",
  parkedYes: (key: string) =>
    `The person said yes to running ${key} as you proposed. Call it again now: it will not ask.`,
  parkedNo: (key: string, reason: string) =>
    `The person chose not to run ${key}${reason === "" ? "" : `: ${reason}`}. Go on without it.`,
} as const
