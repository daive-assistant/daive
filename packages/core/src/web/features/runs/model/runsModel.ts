import {
  canAbandon,
  canPause,
  type FieldType,
  type InputSpec,
  isListType,
  isRunUnderWay,
  isTextKey,
  isWaitForMe,
  isWorkAlive,
  type LaunchRequest,
  launchableIn,
  Refused,
  type Run,
  type RunSummary,
  type Subject,
  subjectKey,
  type TargetRef,
  type Text,
  textOf,
  type Value,
  type WorkNode,
} from "@daive/sdk/contracts"

/** The core's own action kind, a plain session: its runs hide from the list unless asked. */
export const SESSION_KIND = "session"

/** The tabs of the runs list, with the statuses each shows. */
export const RUN_TABS = ["all", "waiting", "running", "ended", "failed", "interrupted"] as const
export type RunTab = (typeof RUN_TABS)[number]

const IN_TAB: Readonly<Record<RunTab, (run: RunSummary) => boolean>> = {
  all: () => true,
  waiting: (run) => run.waitingForMe,
  running: (run) =>
    run.status === "queued" ||
    run.status === "preparing" ||
    run.status === "running" ||
    (run.status === "waiting" && !run.waitingForMe),
  ended: (run) => run.status === "succeeded" || run.status === "cancelled",
  failed: (run) => run.status === "failed",
  interrupted: (run) => run.status === "interrupted",
}

/** A run of the core's plain session action: hidden from the list unless asked. */
export const isPlainSession = (run: Pick<RunSummary, "subject">): boolean =>
  run.subject.kind === SESSION_KIND

/** The last runs of one action kind, newest first, `limit` at most ("Recent runs"). */
export const recentRunsOf = (
  runs: ReadonlyArray<RunSummary>,
  kind: string,
  limit: number,
): ReadonlyArray<RunSummary> =>
  runs
    .filter((run) => run.parent === null && run.subject.kind === kind)
    .toSorted(byNewest)
    .slice(0, limit)

/** The filters of the runs list, as the URL holds them (`?status=&kind=&action=&q=`). */
export interface RunsFilter {
  readonly tab: RunTab
  /** Only the runs of this action kind; `null`: every kind but plain sessions. */
  readonly kind: string | null
  /** Only the runs of this action; `null`: every action. */
  readonly action?: Subject | null | undefined
  /** Words the action, a target or the workspace holds. */
  readonly q?: string | undefined
}

/** `agent:fix-ci` as an action filter; `null` for anything else. */
export const actionFilterOf = (text: string | null): Subject | null => {
  const found = text === null ? null : /^([^:/\s]+):([^:/\s]+)$/.exec(text)
  return found === null ? null : { kind: found[1] ?? "", name: found[2] ?? "" }
}

export const filterOf = (query: URLSearchParams): RunsFilter => {
  const status = query.get("status")
  const tab = RUN_TABS.find((one) => one === status) ?? "all"
  const action = actionFilterOf(query.get("action"))
  const kind = query.get("kind") ?? ""
  const q = query.get("q") ?? ""
  return {
    tab,
    kind: kind === "" ? null : kind,
    ...(action === null ? {} : { action }),
    ...(q === "" ? {} : { q }),
  }
}

export const queryOf = (filter: RunsFilter): string => {
  const params = new URLSearchParams()
  if (filter.tab !== "all") params.set("status", filter.tab)
  if (filter.kind !== null) params.set("kind", filter.kind)
  if (filter.action != null) params.set("action", subjectKey(filter.action))
  if (filter.q !== undefined && filter.q.trim() !== "") params.set("q", filter.q)
  // `agent:fix-ci` reads better with its colon, which a query may hold as is.
  const text = params.toString().replaceAll("%3A", ":")
  return text === "" ? "" : `?${text}`
}

/** Whether `run` is a run of `action`, or any run without one. */
const ofAction = (run: Pick<RunSummary, "subject">, action: Subject | null | undefined) =>
  action == null || subjectKey(run.subject) === subjectKey(action)

/** The label of the runs of `action`: the last one's, as it was launched (it may be gone since). */
export const actionLabelOf = (runs: ReadonlyArray<RunSummary>, action: Subject): Text | null =>
  runs.find((run) => ofAction(run, action))?.label ?? null

const byNewest = (a: RunSummary, b: RunSummary) => b.createdAt - a.createdAt

/** Waiting for me first, then the newest. */
const byAttention = (a: RunSummary, b: RunSummary) =>
  Number(b.waitingForMe) - Number(a.waitingForMe) || byNewest(a, b)

/** Lower case, without accents: "Résumé" matches "resu". */
const folded = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

/** The words a search finds a run by: its label as shown, its targets, its workspace and branch. */
const wordsOf = (run: RunSummary, labelOf: (run: RunSummary) => string): string =>
  [
    labelOf(run),
    ...Object.values(run.targets)
      .flat()
      .map((ref) => ref.label),
    run.placement.workspace,
    run.placement.checkout._tag === "Main" ? "" : run.placement.checkout.branch,
  ].join(" ")

/** The top runs of the kind filter and the action filter, before status and search. */
const keptOf = (
  runs: ReadonlyArray<RunSummary>,
  kind: string | null,
  action: Subject | null | undefined,
) =>
  runs.filter(
    (run) =>
      run.parent === null &&
      ofAction(run, action) &&
      (kind === null
        ? // Plain sessions hide unless asked, or unless I asked for the runs of one action.
          action != null || !isPlainSession(run)
        : run.subject.kind === kind),
  )

/** Every word typed is in the run's words (case and accents ignored). */
const matches = (run: RunSummary, q: string, labelOf: (run: RunSummary) => string) => {
  const wanted = folded(q)
    .split(/\s+/)
    .filter((word) => word !== "")
  if (wanted.length === 0) return true
  const words = folded(wordsOf(run, labelOf))
  return wanted.every((word) => words.includes(word))
}

/** The rows of the list: the kind's, tab's and search's top runs, waiting for me first. */
export const runsShown = (
  runs: ReadonlyArray<RunSummary>,
  filter: RunsFilter,
  labelOf: (run: RunSummary) => string = () => "",
): ReadonlyArray<RunSummary> =>
  keptOf(runs, filter.kind, filter.action)
    .filter(IN_TAB[filter.tab])
    .filter((run) => matches(run, filter.q ?? "", labelOf))
    .toSorted(byAttention)

/** How many runs each tab would show, with the same kind, action and search. */
export const tabCounts = (
  runs: ReadonlyArray<RunSummary>,
  filter: Omit<RunsFilter, "tab">,
  labelOf: (run: RunSummary) => string = () => "",
): Readonly<Record<RunTab, number>> => {
  const kept = keptOf(runs, filter.kind, filter.action).filter((run) =>
    matches(run, filter.q ?? "", labelOf),
  )
  const count = (tab: RunTab) => kept.filter(IN_TAB[tab]).length
  return {
    all: count("all"),
    waiting: count("waiting"),
    running: count("running"),
    ended: count("ended"),
    failed: count("failed"),
    interrupted: count("interrupted"),
  }
}

/** The sidebar's count: the top runs under way or waiting for me; `waiting` while one waits for me. */
export const badgeOf = (
  runs: ReadonlyArray<RunSummary>,
): { readonly count: number; readonly waiting: boolean } | null => {
  const top = runs.filter((run) => run.parent === null)
  const waiting = top.filter((run) => run.waitingForMe).length
  const count = top.filter((run) => run.waitingForMe || isRunUnderWay(run.status)).length
  return count === 0 ? null : { count, waiting: waiting > 0 }
}

/**
 * The action kinds of the top runs, with how many each has, in the order of `order` (the
 * catalog's), then the others by name.
 */
export const kindCounts = (
  runs: ReadonlyArray<RunSummary>,
  order: ReadonlyArray<string> = [],
): ReadonlyArray<{ readonly kind: string; readonly count: number }> => {
  const counts = new Map<string, number>()
  for (const run of runs) {
    if (run.parent !== null) continue
    counts.set(run.subject.kind, (counts.get(run.subject.kind) ?? 0) + 1)
  }
  const rank = (kind: string) => (order.includes(kind) ? order.indexOf(kind) : order.length)
  return [...counts.keys()]
    .toSorted((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((kind) => ({ kind, count: counts.get(kind) ?? 0 }))
}

/** How long it took, or has taken so far; `null` before it started. A cut run stopped counting. */
export const durationOf = (run: RunSummary, now: number): number | null =>
  run.startedAt === null
    ? null
    : (run.endedAt ?? (isRunUnderWay(run.status) ? now : run.updatedAt)) - run.startedAt

/** What a run's kind can do, as the catalog says it (`ActionKindInfo`). */
export interface KindMoves {
  /** It has `resume`: a run I pause can be taken up again. */
  readonly resumes?: boolean | undefined
  /** It has `cancel`: its abandon path. */
  readonly cancels?: boolean | undefined
}

/** What I can do on a run now. */
export interface Moves {
  readonly stop: boolean
  readonly pause: boolean
  readonly abandon: boolean
  readonly resume: boolean
  readonly again: boolean
  readonly dismiss: boolean
  /** "Check again": its checks failed it; they run again, never its body (`ResumeRun`). */
  readonly checkAgain: boolean
}

/**
 * What I can do on a run now. Pause while it runs or waits, when its kind resumes. Abandon from
 * running, waiting, failed and interrupted when its kind has an abandon path, and then Stop (the
 * same thing) is not offered beside it; for a kind without one, Stop does it, and Abandon is
 * offered only for a failed run, which Stop refuses. During an abandon, only Stop, which ends it
 * at once. Check again for a run its checks failed.
 */
export const movesOf = (run: RunSummary, kind: KindMoves = {}): Moves => {
  const cancels = kind.cancels === true
  const abandon = !run.abandoning && (cancels ? canAbandon(run) : run.status === "failed")
  const stoppable = isRunUnderWay(run.status) || run.status === "interrupted"
  return {
    stop: run.abandoning || (stoppable && !(cancels && abandon)),
    pause: kind.resumes === true && canPause(run),
    abandon,
    resume: run.status === "interrupted",
    again: run.status !== "queued" && run.status !== "preparing" && run.status !== "running",
    dismiss: run.waitingForMe && (run.status === "failed" || run.status === "interrupted"),
    checkAgain: run.status === "failed" && run.checked?.state === "failed",
  }
}

/** "Run again": what the launch dialog opens with, prefilled with what was confirmed. */
export const againOf = (
  run: Pick<Run, "request">,
): {
  readonly targets: ReadonlyArray<TargetRef>
  readonly subject: Subject
  readonly prefill: LaunchRequest
} => {
  // A dry run's request launches for real: "Dry run" is a button of the dialog, never a prefill.
  const { shadow: _shadow, ...prefill } = run.request
  return {
    targets: Object.values(run.request.targets).flat(),
    subject: run.request.subject,
    prefill,
  }
}

/** Whether a run asks something of me: it waits for me, or (a step) one of its waits does. */
export const asksMe = (run: Pick<RunSummary, "waitingForMe" | "parent" | "waits">): boolean =>
  run.waitingForMe || (run.parent !== null && run.waits.some(isWaitForMe))

/** How far a run went: what it started directly, ended, waiting (on me or the world), and in all. */
export interface RunProgress {
  readonly done: number
  readonly total: number
  readonly waiting: number
}

/** How far a run went, from the nodes it started directly (`undefined` for one not read); `null` for none. Pure. */
export const progressOf = (
  children: ReadonlyArray<Pick<WorkNode, "state"> | undefined>,
): RunProgress | null => {
  const known = children.filter((child) => child !== undefined)
  if (known.length === 0) return null
  return {
    done: known.filter((child) => !isWorkAlive(child.state)).length,
    total: known.length,
    waiting: known.filter((child) => child.state === "needsMe" || child.state === "waiting").length,
  }
}

/** A row of a tree of runs: the run and how deep it sits. */
export interface RunTreeRow {
  readonly run: RunSummary
  readonly depth: number
}

/**
 * What ran on a target, nested: a step under the run it belongs to, newest first at each level. A
 * step whose run is not in the list stays on top.
 */
export const ranHereRows = (runs: ReadonlyArray<RunSummary>): ReadonlyArray<RunTreeRow> => {
  const known = new Set(runs.map((run) => run.id))
  const children = new Map<string, Array<RunSummary>>()
  const roots: Array<RunSummary> = []
  for (const run of runs) {
    if (run.parent !== null && known.has(run.parent)) {
      children.set(run.parent, [...(children.get(run.parent) ?? []), run])
    } else roots.push(run)
  }
  const rows: Array<RunTreeRow> = []
  const visit = (run: RunSummary, depth: number) => {
    rows.push({ run, depth })
    for (const child of (children.get(run.id) ?? []).toSorted(byNewest)) visit(child, depth + 1)
  }
  for (const run of roots.toSorted(byNewest)) visit(run, 0)
  return rows
}

/**
 * A value as the run page shows it: text as it is, targets by their label, files by name, the rest as
 * JSON. Its `type`, when the action still declares it, says which is which.
 */
export const valueText = (value: Value, type?: FieldType): string => {
  if (value === null) return "—"
  if (typeof value === "string") return value === "" ? "—" : value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (!Array.isArray(value)) return textOf(value, type)
  const item = type !== undefined && isListType(type) ? type.list : undefined
  return value.length === 0 ? "—" : value.map((one) => valueText(one, item)).join(", ")
}

/** The run the server does not keep: `WatchRun` refused it with `core.run.unknown`. */
export const isUnknownRun = (error: unknown): boolean =>
  error instanceof Refused && isTextKey(error.message) && error.message.key === "core.run.unknown"

/** An action of the catalog, as far as its inputs' labels and types. */
interface LabelledInputs {
  readonly subject: Subject
  readonly inputs: ReadonlyArray<Pick<InputSpec, "name" | "label" | "type">>
}

/**
 * The input `name` of a run of `subject`, as its action declares it now; `null` when the action is
 * gone or no longer has it (the page then shows the name the run kept).
 */
export const declaredInputOf = (
  catalog: {
    readonly launchables: ReadonlyArray<LabelledInputs>
    readonly unlisted: ReadonlyArray<LabelledInputs>
  } | null,
  subject: Subject,
  name: string,
): Pick<InputSpec, "label" | "type"> | null =>
  (catalog === null ? null : launchableIn(catalog, subject))?.inputs.find(
    (input) => input.name === name,
  ) ?? null

/** A piece of a run's log: text as written, or a line that names one of the run's sessions. */
export type LogPart =
  | { readonly _tag: "Text"; readonly text: string }
  | { readonly _tag: "Session"; readonly session: string }

/**
 * The log cut where a line says `session <id>` of a session the run opened: that line shows as a
 * link to the session, never as its raw id; the rest stays as written.
 */
export const logPartsOf = (
  log: string,
  sessions: ReadonlyArray<string>,
): ReadonlyArray<LogPart> => {
  const parts: Array<LogPart> = []
  let text = ""
  for (const line of log.split(/(?<=\n)/)) {
    const id = /^session (\S+)\n?$/.exec(line)?.[1]
    if (id !== undefined && sessions.includes(id)) {
      if (text !== "") parts.push({ _tag: "Text", text })
      text = ""
      parts.push({ _tag: "Session", session: id })
    } else {
      text += line
    }
  }
  if (text !== "") parts.push({ _tag: "Text", text })
  return parts
}

/** The log as the run page prints it: the lines that name one of its sessions left out (its card says it). */
export const printedOf = (log: string, sessions: ReadonlyArray<string>): string =>
  logPartsOf(log, sessions)
    .map((part) => (part._tag === "Text" ? part.text : ""))
    .join("")

/** The route of a run's page. */
export const runRoute = (id: string): string => `/runs/${encodeURIComponent(id)}`

/** The run a notification leads to, by its `href` (`/runs/<id>`), still encoded; `null` for none. */
export const runOfHref = (href: string | null | undefined): string | null =>
  href == null ? null : (/^\/runs\/([^/?#]+)$/.exec(href)?.[1] ?? null)

/**
 * The id of a session's side that shows one of its targets: `target:<kind>:<id>`, as the session
 * page keeps it (never a plugin's own side id).
 */
export const targetSideIdOf = (target: TargetRef): string => `target:${target.kind}:${target.id}`

/** The first stage of a target, as its kind declares it; `null` without one. */
export const stageOf = <S extends { readonly id: string }>(
  stages: ReadonlyArray<string>,
  declared: ReadonlyArray<S> | undefined,
): S | null => {
  const [first] = stages
  return first === undefined ? null : (declared?.find((one) => one.id === first) ?? null)
}

/** The badge tone of a stage's tone. */
export const stageToneOf = (
  tone: "ok" | "warn" | "danger" | "neutral",
): "success" | "waiting" | "danger" | "neutral" =>
  tone === "ok" ? "success" : tone === "warn" ? "waiting" : tone
