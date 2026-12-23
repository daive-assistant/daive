import type { OutputFormKey } from "../actions/OutputForm.ts"
import { CORE_SOURCE } from "../notifications/Notification.ts"
import { RunStatus } from "../runs/Run.ts"
import type { RecordFieldType } from "../values/FieldType.ts"
import { type EventKind, eventOwnerOf } from "./Event.ts"
import { EventsMessages } from "./messages.ts"

/**
 * The owner of the core's own events: `core.run.*`, `core.session.*`, `core.workspace.*`,
 * `core.space.*`, `core.clock.*`.
 */
export const CORE_EVENTS_OWNER = CORE_SOURCE

type Fields = Readonly<Record<string, RecordFieldType>>

/** The names the catalog has a label for: `run.failed` for the message `kind.run.failed`. */
type CoreKindName =
  Extract<keyof typeof EventsMessages.messages.en, `kind.${string}`> extends `kind.${infer Name}`
    ? Name
    : never
type RunKindName = CoreKindName extends infer Name
  ? Name extends `run.${infer Rest}`
    ? Rest
    : never
  : never
type SessionKindName = CoreKindName extends infer Name
  ? Name extends `session.${infer Rest}`
    ? Rest
    : never
  : never

const kindOf = (
  name: CoreKindName,
  description: string,
  fields: Fields,
  required: ReadonlyArray<string>,
): EventKind => ({
  name: `${CORE_EVENTS_OWNER}.${name}`,
  owner: CORE_EVENTS_OWNER,
  label: EventsMessages.text(`kind.${name}`),
  description,
  data: { record: fields, required },
  version: 1,
})

/** What every run event says of its run. */
const RUN: Fields = {
  run: "string",
  action: "string",
  actionKind: "string",
  targets: { list: { target: "*" } },
  status: { choice: [...RunStatus.literals] },
  parent: "string",
  reason: "string",
}
const RUN_REQUIRED = ["run", "action", "actionKind", "status"]

const RUN_COMMON =
  "Data: run (its id), action (the action's name), actionKind (the action's kind), targets, status, parent (the run it is a step of, if any), reason (why, when there is one)."

const run = (name: RunKindName, what: string, more = "", fields: Fields = {}) =>
  kindOf(
    `run.${name}`,
    `${what} ${RUN_COMMON}${more === "" ? "" : ` ${more}`}`,
    { ...RUN, ...fields },
    RUN_REQUIRED,
  )

/** Every way an action draws its outputs, as one scalar (`outputFormKey`). */
const OUTPUT_FORMS = ["fields", "text", "view"] as const satisfies ReadonlyArray<OutputFormKey>

const OUTPUTS =
  "Also outputs (the run's outputs, untyped) when it has some; a value too long is cut and the data says truncated. And outputForm (fields, text or view: how its action draws them) when it drew some."

/** How a run that ended drew its outputs. */
const OUTPUT_FORM: Fields = { outputForm: { choice: [...OUTPUT_FORMS] } }

/** What every session event says of its session. */
const SESSION: Fields = { session: "string" }

const session = (
  name: SessionKindName,
  what: string,
  fields: Fields = {},
  required: ReadonlyArray<string> = [],
) =>
  kindOf(
    `session.${name}`,
    `${what} Data: session (its id)${Object.keys(fields).length === 0 ? "" : `, ${Object.keys(fields).join(", ")}`}. References and counts only, never a text: what was said is read in the session.`,
    { ...SESSION, ...fields },
    ["session", ...required],
  )

/**
 * The core's own kinds of events, as the core lists its notices: those of its runs (recorded by
 * the server as a run moves), of its sessions (recorded from what `Sessions` publishes), of its
 * workspaces' collisions (recorded by the radar) and of its clock (`core.clock.slept`, `core.clock.due`). Their
 * scope says the run, its root and the session. In the contracts so that a rule may fire on one
 * and a plugin may wait for one. None carries a text: Daive stores no copy of a conversation.
 */
/** A collision of two worktrees appeared, as the radar shows it. */
export const COLLISION_STARTED_EVENT = `${CORE_EVENTS_OWNER}.workspace.collisionStarted`
/** A collision of two worktrees ended: it was settled, or one of its sides is gone. */
export const COLLISION_CLEARED_EVENT = `${CORE_EVENTS_OWNER}.workspace.collisionCleared`

/** How many paths a collision's event names at most. */
export const COLLISION_EVENT_PATHS = 20

/** What both events of a collision say of it: references and counts, and the paths it clashes on. */
const COLLISION: Fields = {
  collision: "string",
  workspace: "string",
  a: "string",
  b: "string",
  files: "number",
  paths: { list: "string" },
}
const COLLISION_REQUIRED = ["collision", "workspace", "a", "b", "files"]

const COLLISION_COMMON = `Data: collision (its id), workspace, a and b (the lead session of each side), files (how many files clash), paths (at most ${COLLISION_EVENT_PATHS} of them, as git gives them). One event per collision, never one per side. Its key is <collision>@<since>:started or :cleared.`

/** What the events of a space say: which space, which target, its stage now. */
const SPACE: Fields = { space: "string", target: { target: "*" }, stage: "string" }
const SPACE_REQUIRED = ["space", "target"]
const SPACE_COMMON =
  "Data: space (its id), target, stage (the id of its most urgent stage, absent when it has none)."

export const CORE_EVENT_KINDS: ReadonlyArray<EventKind> = [
  run("queued", "A run was launched and waits for its turn."),
  run("started", "A run left the queue: it prepares its place, then runs."),
  run("waiting", "A run waits: for me, a step, an event or a time."),
  run("waitingForMe", "A run waits for me (an answer, a confirmation)."),
  run("resumed", "A run that waited or was interrupted runs again."),
  run("succeeded", "A run ended well.", OUTPUTS, OUTPUT_FORM),
  run("failed", "A run ended on an error."),
  run("cancelled", "A run was cancelled."),
  run("interrupted", "A run was cut (a restart of Daive, its kind), not by my pause."),
  run("paused", "I paused a run."),
  run("abandoned", "I abandoned a run: its kind's cancel runs, then it ends cancelled."),
  run(
    "childLaunched",
    "A run launched a step, a run of its own. The data is the step's; the scope's run is its parent.",
  ),
  run(
    "returned",
    "A step ended (succeeded, failed or cancelled) and returns to its parent. The data is the step's; the scope's run is its parent.",
    OUTPUTS,
    OUTPUT_FORM,
  ),
  session("started", "A session of Claude Code was opened in Daive."),
  session("prompted", "A message was sent to Claude in a session: length (its characters).", {
    length: "number",
  }),
  session(
    "toolUsed",
    "Claude called a tool: toolUse (the call's id), tool (its name).",
    { toolUse: "string", tool: "string" },
    ["toolUse", "tool"],
  ),
  session(
    "toolAnswered",
    "A tool answered Claude: toolUse, tool, isError.",
    { toolUse: "string", tool: "string", isError: "boolean" },
    ["toolUse", "isError"],
  ),
  session(
    "permissionAsked",
    "Claude asks to use a tool: request (its id), tool.",
    { request: "string", tool: "string" },
    ["request", "tool"],
  ),
  session(
    "askUserQuestion",
    "Claude asks me questions (AskUserQuestion): request, questions (how many).",
    { request: "string", questions: "number" },
    ["request"],
  ),
  session(
    "planProposed",
    "Claude proposes a plan (ExitPlanMode): request.",
    { request: "string" },
    ["request"],
  ),
  session(
    "permissionAnswered",
    "A request of Claude was answered: request, allowed.",
    { request: "string", allowed: "boolean" },
    ["request", "allowed"],
  ),
  session(
    "turnFinished",
    "An answer of Claude ended: failed (it ended on an error), costUsd (the session's total so far), durationMs, stopped (I stopped it), limit (the limit it reached).",
    {
      failed: "boolean",
      costUsd: "number",
      durationMs: "number",
      stopped: "boolean",
      limit: "string",
    },
  ),
  session("waiting", "A session waits for an answer: requests (how many).", {
    requests: "number",
  }),
  session("failed", "A session's last answer ended on an error (its turnFinished says which)."),
  session("interrupted", "A session's answer was cut by a restart of Daive."),
  session("closed", "A session was closed."),
  kindOf(
    "workspace.collisionStarted",
    `Two of my sessions change the same lines in two worktrees of one repository: a merge of their branches would stop on them. ${COLLISION_COMMON}`,
    COLLISION,
    COLLISION_REQUIRED,
  ),
  kindOf(
    "workspace.collisionCleared",
    `A collision of two worktrees ended. ${COLLISION_COMMON} Also reason: resolved (the lines no longer clash) or gone (a side has no worktree or no session left).`,
    { ...COLLISION, reason: { choice: ["resolved", "gone"] } },
    [...COLLISION_REQUIRED, "reason"],
  ),
  kindOf(
    "space.arrived",
    `A target arrived in a space of the Focus mode. ${SPACE_COMMON}`,
    SPACE,
    SPACE_REQUIRED,
  ),
  kindOf(
    "space.moved",
    `A target of a space moved to another stage. ${SPACE_COMMON} Also was (the stage before).`,
    { ...SPACE, was: "string" },
    SPACE_REQUIRED,
  ),
  kindOf(
    "space.left",
    `A target left a space: closed, merged, or no longer followed. ${SPACE_COMMON}`,
    SPACE,
    SPACE_REQUIRED,
  ),
  kindOf(
    "clock.slept",
    "Daive's clock saw the machine sleep (or the server stop answering) between two looks. Data: from and to (epoch milliseconds).",
    { from: "number", to: "number" },
    ["from", "to"],
  ),
  kindOf(
    "clock.due",
    "A due time of an automation that starts at a time, run or missed; its key is <alarm>@<dueAt>. Data: rule (its key, <owner>/<id>), dueAt (epoch milliseconds), lateMinutes, missed (the earlier due times it stands for), why (onTime, off: Daive was off, asleep: the machine slept), run (false: too late to run).",
    {
      rule: "string",
      dueAt: "number",
      lateMinutes: "number",
      missed: "number",
      why: { choice: ["onTime", "off", "asleep"] },
      run: "boolean",
    },
    ["rule", "dueAt", "lateMinutes", "missed", "why", "run"],
  ),
]

/** The core's kind named `name`, if it is one. */
export const coreEventKindOf = (name: string): EventKind | undefined =>
  eventOwnerOf(name) === CORE_EVENTS_OWNER
    ? CORE_EVENT_KINDS.find((kind) => kind.name === name)
    : undefined
