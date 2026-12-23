import {
  type ActionKindInfo,
  effectiveBindings,
  type FieldType,
  fenceUntrusted,
  type HoldReason,
  isEnded,
  isRequired,
  type Launchable,
  type Need,
  type ReportedRun,
  type Run,
  type RunSummary,
  type Session,
  subjectKey,
  type TargetRef,
  type Value,
  WORKSPACE_KIND,
  worksAsSubagentOf,
} from "@daive/sdk/contracts"
import { type English, LAUNCH_TEXTS } from "./launchTexts.ts"
import { SESSION_KIND } from "./notices.ts"

/**
 * What the core's tools of a session give Claude of the actions and the runs (`core_find_actions`,
 * `core_runs`), and how long they wait: pure, in English, JSON a model reads.
 */

/** Seconds a call waits for its runs: by default, at most, and at most in all per run. */
export const WAIT = { default: 30, most: 90, perRun: 180 } as const
/** A launch card is put aside after this long at most, so that its call ends in time. */
export const LAUNCH_PARK_MS = 8 * 60_000
/** The actions one `core_find_actions` gives at most. */
export const FOUND_AT_MOST = 20
/** The runs one `core_runs` gives at most. */
export const RUNS_AT_MOST = 20
/** The characters of outputs one answer gives (`read`, `reportAll`), and one run of a report. */
export const OUTPUT_CHARS = { read: 20_000, report: 4_000, reportAll: 20_000 } as const

/** An action as Claude reads it. */
export interface ActionForModel {
  readonly action: string
  readonly label: string
  readonly description: string
  readonly inputs: ReadonlyArray<{
    readonly name: string
    readonly type: string
    readonly required: boolean
    readonly description?: string
  }>
  readonly worksOn: ReadonlyArray<string>
  readonly writesOutside: boolean
  /** The names of the only workspaces it runs in; absent: in every one. */
  readonly onlyIn?: ReadonlyArray<string>
  readonly problems?: ReadonlyArray<string>
}

/** A run's state, as Claude reads it. */
export type StatusForModel =
  | "queued"
  | "working"
  | "needs_person"
  | "succeeded"
  | "failed"
  | "stopped"
  | "interrupted"

/** A run as Claude reads it. */
export interface RunForModel {
  readonly run: string
  readonly action: string
  readonly target?: string
  readonly page: string
  readonly status: StatusForModel
  readonly why?: string
  readonly summary?: string
  readonly verdict?: "ok" | "blocked" | "failed"
  readonly outputs?: Readonly<Record<string, Value>>
  readonly error?: string
  readonly cut?: true
  /**
   * What came of a run that read text written by others (its target, summary, verdict, outputs
   * and error), fenced as data (`fenceUntrusted`), in place of those fields.
   */
  readonly data?: string
}

/** A field type as one word, or its JSON (`{"choice":["small","large"]}`). */
const typeOf = (type: FieldType): string => (typeof type === "string" ? type : JSON.stringify(type))

/** `launchable` as `core_find_actions` gives it. */
export const actionForModel = (
  launchable: Launchable,
  { englishOf, issueEnglish }: English,
): ActionForModel => {
  const problems = launchable.issues.map(issueEnglish)
  return {
    action: subjectKey(launchable.subject),
    label: englishOf(launchable.label),
    description: englishOf(launchable.description),
    inputs: launchable.inputs.map((input) => ({
      name: input.name,
      type: typeOf(input.type),
      required: isRequired(input) && input.default === undefined,
      ...(input.help === undefined ? {} : { description: englishOf(input.help) }),
    })),
    worksOn: [...new Set(launchable.bindings.map((binding) => binding.kind))],
    writesOutside: launchable.effects === "external",
    ...(launchable.workspaces === undefined
      ? {}
      : { onlyIn: launchable.workspaces.map((one) => one.name) }),
    ...(problems.length === 0 ? {} : { problems }),
  }
}

/**
 * Whether Claude may find and launch `launchable` from a session: never the core's `session`
 * kind (a session it opened would have the tools in turn), never a kind whose definitions work as
 * subagents (`kinds`, `ActionKindInfo.subagents`): from a session, those work in its conversation,
 * never apart. The unlisted actions are not in `launchables` at all.
 */
export const launchableFromSession = (
  launchable: Pick<Launchable, "subject">,
  kinds: ReadonlyArray<ActionKindInfo>,
): boolean =>
  launchable.subject.kind !== SESSION_KIND && !worksAsSubagentOf(kinds, launchable.subject.kind)

/**
 * What an action launched from `session` works on when no target is named: the session's workspace,
 * when the action works on one and the session is in one; else `null`.
 */
export const workspaceTargetOf = (
  launchable: Pick<Launchable, "bindings" | "placement">,
  session: Pick<Session, "workspace">,
): TargetRef | null =>
  session.workspace !== null &&
  effectiveBindings(launchable).some((binding) => binding.kind === WORKSPACE_KIND)
    ? { kind: WORKSPACE_KIND, id: session.workspace }
    : null

/**
 * Whether the launch card asks me `need` as a field (a value, the workspace, a read, a target to
 * read again or to pick, when it is a workspace) instead of refusing the draft to Claude. The rest
 * (the definition's problems, a target it is not offered on, too many) Claude corrects itself.
 */
export const cardAsks = (need: Need): boolean => {
  switch (need._tag) {
    case "Input":
    case "Workspace":
    case "Reading":
    case "TargetGone":
      return true
    case "Target":
      return need.kind === WORKSPACE_KIND
    default:
      return false
  }
}

/**
 * What `core_find_actions` gives for `query`: the actions whose name, label and description hold
 * every word of it (all of them without one), sorted by label, `FOUND_AT_MOST` at most, and how
 * many matched. Only those Claude may launch from a session (`launchableFromSession`, on `kinds`).
 */
export const foundActions = (
  launchables: ReadonlyArray<Launchable>,
  kinds: ReadonlyArray<ActionKindInfo>,
  query: string | undefined,
  english: English,
): { readonly actions: ReadonlyArray<ActionForModel>; readonly total: number } => {
  const words = (query ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== "")
  const found = launchables
    .filter((launchable) => launchableFromSession(launchable, kinds))
    .map((launchable) => actionForModel(launchable, english))
    .filter((action) => {
      const text = `${action.action} ${action.label} ${action.description}`.toLowerCase()
      return words.every((word) => text.includes(word))
    })
    .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0))
  return { actions: found.slice(0, FOUND_AT_MOST), total: found.length }
}

/** `run`'s status as Claude reads it. */
export const statusForModel = (
  run: Pick<RunSummary, "status" | "waitingForMe">,
): StatusForModel => {
  switch (run.status) {
    case "queued":
      return "queued"
    case "waiting":
      return run.waitingForMe ? "needs_person" : "working"
    case "preparing":
    case "running":
      return "working"
    case "cancelled":
      return "stopped"
    default:
      return run.status
  }
}

/**
 * Why each queued run waits now, as the queue's gate deduces it (`admit(...).held`); a run it would
 * start has none. Absent: what the gate says is not known, and each run's `hold` alone is read.
 */
export type HeldReasons = ReadonlyMap<string, ReadonlyArray<HoldReason>>

/** The reasons `run` waits for, by the gate's `held`, else by its own `hold`. */
const reasonsOf = (
  run: Pick<RunSummary, "id" | "status" | "hold">,
  held: HeldReasons | undefined,
): ReadonlyArray<HoldReason> => {
  if (run.status !== "queued") return []
  if (held !== undefined) return held.get(run.id) ?? []
  const hold = run.hold
  if (hold === null) return []
  return [
    ...(hold.approval ? [{ _tag: "Approval" as const, note: hold.note }] : []),
    ...(hold.notBefore === null
      ? []
      : [{ _tag: "Later" as const, at: hold.notBefore, note: hold.note }]),
  ]
}

/** What only the person or time moves: a wait on a run held by one of them is over. */
const HELD_FOR_LONG: ReadonlySet<HoldReason["_tag"]> = new Set([
  "Approval",
  "Quota",
  "Later",
  "Paused",
])

/** One reason a run waits, in English. */
const reasonEnglish = (reason: HoldReason, { englishOf }: English): string => {
  const at = (ms: number) => new Date(ms).toISOString()
  switch (reason._tag) {
    case "Approval":
      return "the person's yes to start it"
    case "Later":
      return `not before ${at(reason.at)}`
    case "Paused":
      if (reason.only === "all") return "the person paused the queue"
      return reason.until === undefined
        ? "the person paused the automations"
        : `the person holds automatic work until ${at(reason.until)}`
    case "Quota":
      return reason.yielding === null
        ? `Claude's usage limit is reached until ${at(reason.resetsAt)}`
        : `the person's own work goes first until ${at(reason.resetsAt)}`
    case "Unreachable":
      return reason.note === null ? "its target does not answer" : englishOf(reason.note)
    case "KindMissing":
      return "its plugin is not here"
    case "Reloading":
      return "its plugin is being reloaded"
    case "Target":
      return `run ${reason.run} works on the same target`
    case "Folder":
      return `run ${reason.run} writes in the same folder`
    case "Slot":
      return "other runs go first"
  }
}

/**
 * Why a queued run waits its turn, in English (the first reason the gate gives in `held`, else its
 * own `hold`); `null` when it does not.
 */
export const heldWhy = (
  run: Pick<RunSummary, "id" | "status" | "hold">,
  english: English,
  held?: HeldReasons,
): string | null => {
  if (run.status !== "queued") return null
  const [first] = reasonsOf(run, held)
  if (first !== undefined) return reasonEnglish(first, english)
  const note = run.hold?.note ?? null
  return note === null ? "other runs go first" : english.englishOf(note)
}

/**
 * Whether a wait on `runs` is over: each ended or interrupted, or one needs the person, or one
 * is held by what only the person or time moves (their yes, a later start, Claude's limit, the
 * pause of the automations), as the gate says it in `held`.
 */
export const waitIsOver = (
  runs: ReadonlyArray<Pick<RunSummary, "id" | "status" | "waitingForMe" | "hold">>,
  held?: HeldReasons,
): boolean =>
  runs.every((run) => isEnded(run.status) || run.status === "interrupted") ||
  runs.some(
    (run) =>
      statusForModel(run) === "needs_person" ||
      reasonsOf(run, held).some((reason) => HELD_FOR_LONG.has(reason._tag)),
  )

/**
 * The seconds a call may still wait: what it asked (`fallback` without it), within `0..WAIT.most`,
 * and within what is left of `WAIT.perRun` for the run that waited the most already (`spentMs`).
 */
export const waitSecondsOf = (asked: number | undefined, fallback: number, spentMs: number) => {
  const wanted = Math.max(0, Math.min(WAIT.most, Math.round(asked ?? fallback)))
  const left = Math.max(0, WAIT.perRun - Math.ceil(spentMs / 1000))
  return Number.isFinite(wanted) ? Math.min(wanted, left) : 0
}

/** The first target of `run`, by its label. */
const targetOf = (run: Pick<RunSummary, "targets">): string | undefined =>
  Object.values(run.targets).flat()[0]?.label

/**
 * `run` as Claude reads it. Its outputs are given when `room` characters hold their JSON, else
 * left out and the run marked `cut`.
 */
export const runForModel = (
  run: Run,
  english: English,
  room: number,
  held?: HeldReasons,
): RunForModel => {
  const status = statusForModel(run)
  const why =
    heldWhy(run, english, held) ?? (status === "needs_person" ? "it waits for the person" : null)
  const target = targetOf(run)
  const outputs = Object.keys(run.outputs).length === 0 ? null : JSON.stringify(run.outputs)
  const fits = outputs === null || outputs.length <= room
  return {
    run: run.id,
    action: subjectKey(run.subject),
    ...(target === undefined ? {} : { target }),
    page: `/runs/${run.id}`,
    status,
    ...(why === null ? {} : { why }),
    ...(run.result === null ? {} : { summary: run.result.summary, verdict: run.result.verdict }),
    ...(outputs !== null && fits ? { outputs: run.outputs } : {}),
    ...(run.error === null ? {} : { error: english.englishOf(run.error) }),
    ...(fits ? {} : { cut: true as const }),
  }
}

/**
 * `runs` as `core_runs` gives them: each with its outputs while `OUTPUT_CHARS.read` holds them, a
 * queued one with why it waits (`held`), one that read text written by others fenced
 * (`fencedForModel`).
 */
export const runsForModel = (
  runs: ReadonlyArray<Run>,
  english: English,
  held?: HeldReasons,
): ReadonlyArray<RunForModel> => {
  let room: number = OUTPUT_CHARS.read
  return runs.slice(0, RUNS_AT_MOST).map((run) => {
    const one = runForModel(run, english, room, held)
    if (one.outputs !== undefined) room -= JSON.stringify(one.outputs).length
    return run.readOutside ? fencedForModel(one) : one
  })
}

/**
 * `one`, of a run that read text written by others, as Claude may read it: what came of it
 * fenced as data under `data`, as the `runs` letter fences it; how it stands left as is.
 */
export const fencedForModel = (one: RunForModel): RunForModel => {
  const { run, action, page, status, why, cut, data: _data, ...came } = one
  if (Object.keys(came).length === 0) return one
  return {
    run,
    action,
    page,
    status,
    ...(why === undefined ? {} : { why }),
    ...(cut === undefined ? {} : { cut }),
    data: fenceUntrusted(JSON.stringify(came), "outside"),
  }
}

/**
 * The runs `core_runs` reads when Claude names none: those still working, and those ended whose
 * end it was not told yet (`tell` `wake` or `next`).
 */
export const runsToRead = (
  runs: ReadonlyArray<Pick<RunSummary, "id" | "status" | "tell">>,
): ReadonlyArray<string> =>
  runs
    .filter((run) => !isEnded(run.status) || run.tell === "wake" || run.tell === "next")
    .map((run) => run.id)

/** The sentence that tells Claude what to do next, chosen by the state of `runs`. */
export const nextOf = (runs: ReadonlyArray<RunForModel>): string => {
  if (runs.some((run) => run.status === "needs_person")) return LAUNCH_TEXTS.needsPerson
  const held = runs.find((run) => run.status === "queued")
  if (held !== undefined) return LAUNCH_TEXTS.held(held.why ?? "other runs go first")
  if (runs.some((run) => run.status === "working")) return LAUNCH_TEXTS.working
  if (runs.some((run) => run.status === "interrupted")) return LAUNCH_TEXTS.interrupted
  return LAUNCH_TEXTS.ended
}

/** Whether `run` still moves without me: neither ended, interrupted, nor waiting for me. */
const movesAlone = (run: Pick<RunSummary, "status" | "waitingForMe">): boolean =>
  !isEnded(run.status) && run.status !== "interrupted" && !run.waitingForMe

/** What one session should read now: the runs whose ends it is owed, and whether that wakes it. */
export interface DueLetter {
  readonly session: string
  /** Oldest end first. */
  readonly runs: ReadonlyArray<string>
  /** One of them owes a turn of its own (`tell: "wake"`). */
  readonly alone: boolean
}

/**
 * What each session should read now: one `runs` letter per session at most. A batch (`group`, or
 * a run alone) is told at once, when nothing in it moves alone any more: every run ended, or what
 * is left waits for my answer or my resume, and keeps its debt. Only the ends still owed (`tell`
 * `wake` or `next`) are in it, never one told already; `alone` when one of them is `wake`.
 */
export const dueLetters = (runs: ReadonlyArray<RunSummary>): ReadonlyArray<DueLetter> => {
  const batches = new Map<string, Array<RunSummary>>()
  for (const run of runs) {
    if (run.launchedBy._tag !== "Session") continue
    const key = JSON.stringify([run.launchedBy.session, run.group ?? `run:${run.id}`])
    const batch = batches.get(key)
    if (batch === undefined) batches.set(key, [run])
    else batch.push(run)
  }
  const bySession = new Map<string, Array<RunSummary>>()
  for (const batch of batches.values()) {
    if (batch.some(movesAlone)) continue
    const owed = batch.filter(
      (run) => isEnded(run.status) && (run.tell === "wake" || run.tell === "next"),
    )
    const [first] = batch
    if (owed.length === 0 || first === undefined || first.launchedBy._tag !== "Session") continue
    const session = first.launchedBy.session
    bySession.set(session, [...(bySession.get(session) ?? []), ...owed])
  }
  return [...bySession.entries()]
    .map(([session, owed]) => ({
      session,
      runs: owed
        .toSorted((a, b) => (a.endedAt ?? a.updatedAt) - (b.endedAt ?? b.updatedAt))
        .map((run) => run.id),
      alone: owed.some((run) => run.tell === "wake"),
    }))
    .toSorted((a, b) => (a.session < b.session ? -1 : a.session > b.session ? 1 : 0))
}

/**
 * `runs`, ended, as their report tells them (`runReportMessageOf`): each with what Claude reads of
 * it, its outputs within `OUTPUT_CHARS.report` and all of them within `OUTPUT_CHARS.reportAll`.
 */
export const reportedRuns = (
  runs: ReadonlyArray<Run>,
  english: English,
): ReadonlyArray<ReportedRun> => {
  let room: number = OUTPUT_CHARS.reportAll
  return runs.map((run) => {
    const {
      run: id,
      action,
      status,
      page: _page,
      ...data
    } = runForModel(run, english, Math.min(room, OUTPUT_CHARS.report))
    if (data.outputs !== undefined) room -= JSON.stringify(data.outputs).length
    return {
      id,
      action,
      label: english.englishOf(run.label),
      status,
      data,
      outside: run.readOutside,
    }
  })
}
