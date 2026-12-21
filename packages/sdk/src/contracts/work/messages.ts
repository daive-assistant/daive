import { defineMessages, type Formatters } from "../../i18n/index.ts"
import type { WorkKind, WorkState } from "./WorkState.ts"

/**
 * What the work context says, namespace `core.work`: the word of each state a session, a run or
 * a step of either is in (one set for every page and every plugin), the more precise words some
 * of them take, the names of the kinds of work, and how far one went.
 */
export const WorkMessages = defineMessages("core.work", {
  en: {
    "state.held": "Held",
    "state.working": "Working",
    "state.needsMe": "Needs me",
    "state.waiting": "Waiting",
    "state.done": "Done",
    "state.failed": "Failed",
    "state.stopped": "Stopped",
    /** A session that never had a message: `held`, in its own word. */
    "session.new": "New",
    /** A session whose every request I set aside: it still needs me. */
    "session.parked": "Parked",
    /** A session whose turn waits for Claude's usage limit to reset. */
    "session.paused": "Paused",
    /** A session Claude put to sleep: no process, it waits for an event or a deadline. */
    "session.asleep": "Asleep",
    "kind.run": "Run",
    "kind.session": "Session",
    "kind.agent": "Agent",
    "kind.shell": "Command",
    "kind.workflow": "Workflow",
    "kind.monitor": "Monitor",
    "kind.step": "Step",
    "kind.other": "Work",
    /** How far a piece of work went, beside its row: "3 of 5". */
    progress: (p: { done: number; total: number }, f: Formatters) =>
      `${f.number(p.done)} of ${f.number(p.total)}`,
    /** Why a step of a run works: a write about to leave. */
    stepSending: "Sending",
    /** Why a step of a run is done: it had nothing to do. */
    stepSkipped: "Skipped",
    /** Why a session works: the call Claude waits on, `label` its command, as a literal. */
    runningOn: (p: { label: string }) => `Running ${p.label}`,
    /** Why a session works: the agent Claude waits on, which calls nothing, `label` its own. */
    agentWorking: (p: { label: string }) => `${p.label} is working`,
    asksToUse: (p: { tool: string }) => `Asks to use ${p.tool}`,
    asksQuestion: "Asks a question",
    asksPlan: "Asks to approve a plan",
    compacting: "Making room in the conversation",
    retrying: (p: { attempt: number; of: number }, f: Formatters) =>
      `Claude did not answer. Trying again, ${f.number(p.attempt)} of ${f.number(p.of)}`,
    /** `time`: when Claude's usage limit resets (epoch ms). */
    limited: (p: { time: number }, f: Formatters) =>
      `Claude's limit is reached · back at ${f.time(p.time)}`,
    /** Why a session waits: Claude put it to sleep until an event, or `time` at the latest. */
    asleepUntil: (p: { time: number }, f: Formatters) => `Asleep until ${f.dateTime(p.time)}`,
    /** The Stop of a run whose processes close with `count` background tasks. */
    stopWith: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `Stop · and ${p.count} background task`,
        other: `Stop · and ${p.count} background tasks`,
      }),
    /** The Pause of a run whose processes close with `count` background tasks. */
    pauseWith: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `Pause · ${p.count} background task stops`,
        other: `Pause · ${p.count} background tasks stop`,
      }),
    unknownNode: "This work is no longer known.",
    cannotStop: "It already ended.",
  },
})

type WorkKey = keyof (typeof WorkMessages)["messages"]["en"]

/** The key of a state's word: `state.working`. */
export const workStateKey = (state: WorkState): WorkKey => `state.${state}`

/** The key of a kind's name: `kind.shell`. */
export const workKindKey = (kind: WorkKind): WorkKey => `kind.${kind}`
