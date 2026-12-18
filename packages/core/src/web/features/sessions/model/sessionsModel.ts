import {
  type Effort,
  isPaused,
  isUnderWay,
  type PermissionMode,
  type QueuedMessage,
  requestKindOf,
  requestWaitOf,
  type Session,
  type SessionStatusLook,
  sessionActivityOf,
  sessionStatusLookOf,
  worksInBackground,
} from "@daive/sdk/contracts"
import type { SessionsWebMessages } from "../messages.ts"
import { questionsOf } from "./requests.ts"

type MessageKey = keyof (typeof SessionsWebMessages)["messages"]["en"]

/**
 * The tones of a status, as `@daive/sdk/ui` names them: `waiting` (orange)
 * waits for me, `warning` (amber) was cut short.
 */
export type StatusTone = "neutral" | "working" | "waiting" | "warning" | "success" | "danger"

/**
 * A status as the interface names it (a key of `web.sessions`) and its tone. A status is never
 * told by its tone alone: the label (or its icon's accessible name) goes with it.
 */
export const STATUS: Readonly<
  Record<SessionStatusLook, { readonly label: MessageKey; readonly tone: StatusTone }>
> = {
  new: { label: "statusNew", tone: "neutral" },
  idle: { label: "statusIdle", tone: "success" },
  running: { label: "statusRunning", tone: "working" },
  waiting: { label: "statusWaiting", tone: "waiting" },
  parked: { label: "statusParked", tone: "waiting" },
  failed: { label: "statusFailed", tone: "danger" },
  interrupted: { label: "statusInterrupted", tone: "warning" },
  stopped: { label: "statusStopped", tone: "warning" },
  paused: { label: "statusPaused", tone: "neutral" },
}

/** When the turn of a session paused for Claude's usage limit resumes, `null` when it is not paused. */
export const pausedUntilOf = (session: Pick<Session, "status" | "pause">): number | null =>
  session.status === "running" && session.pause !== undefined && session.pause !== null
    ? session.pause.until
    : null

/** Since when the requests of a session that waits on parked ones are parked, the oldest. */
export const parkedSinceOf = (session: Pick<Session, "pending">): number | null => {
  const times = session.pending.flatMap((request) =>
    request.parkedAt === undefined ? [] : [request.parkedAt],
  )
  return times.length === 0 ? null : Math.min(...times)
}

/** The sessions that wait for the person, which the sidebar counts. */
export const waitingCount = (sessions: ReadonlyArray<Session>): number =>
  sessions.filter((session) => sessionActivityOf(session) === "waiting").length

/** Waiting for me first, then working, then the rest. */
const rankOf = (session: Session) => {
  const activity = sessionActivityOf(session)
  return activity === "waiting" ? 0 : activity === "working" ? 1 : 2
}

/**
 * The sessions the sidebar lists under Sessions: those under way, waiting for me or
 * with a live process; waiting for me first, then working, then idle; by title within a group.
 */
export const openSessions = (sessions: ReadonlyArray<Session>): ReadonlyArray<Session> =>
  sessions
    .filter((session) => isUnderWay(session.status) || session.live || session.pending.length > 0)
    .toSorted((a, b) => rankOf(a) - rankOf(b) || a.title.localeCompare(b.title))

/** The filters of the sessions list, as `?state=` names them. */
export const LIST_TABS = ["all", "waiting", "working", "done"] as const
export type ListTab = (typeof LIST_TABS)[number]

export const isListTab = (value: string | null): value is ListTab =>
  value !== null && (LIST_TABS as ReadonlyArray<string>).includes(value)

const inTab = (session: Session, tab: ListTab): boolean => {
  const activity = sessionActivityOf(session)
  switch (tab) {
    case "all":
      return true
    case "waiting":
      return activity === "waiting"
    case "working":
      return activity === "working"
    case "done":
      // A session that never had a message did not end: it is in "All" only.
      return activity !== "waiting" && activity !== "working" && session.started
  }
}

export interface ListFilter {
  readonly tab: ListTab
  readonly search: string
  /** A workspace id, `null` for all. */
  readonly workspace: string | null
  /** The names of the workspaces, by id: the search finds a session by its workspace's name. */
  readonly names?: ReadonlyMap<string, string> | undefined
}

const matches = (session: Session, search: string, workspaceName?: string) => {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const haystack = [
    session.title,
    session.cwd,
    session.workspace ?? "",
    session.worktree?.branch ?? "",
    session.origin?.label ?? "",
    workspaceName ?? "",
  ]
    .join(" ")
    .toLowerCase()
  return words.every((word) => haystack.includes(word))
}

/** The sessions the list shows: filtered, waiting for me first, then working, then the latest. */
export const listed = (
  sessions: ReadonlyArray<Session>,
  filter: ListFilter,
): ReadonlyArray<Session> =>
  sessions
    .filter(
      (session) =>
        inTab(session, filter.tab) &&
        (filter.workspace === null || session.workspace === filter.workspace) &&
        matches(session, filter.search, filter.names?.get(session.workspace ?? "")),
    )
    .toSorted((a, b) => rankOf(a) - rankOf(b) || b.updatedAt - a.updatedAt)

/** How many sessions each tab holds, whatever the search. */
export const tabCounts = (
  sessions: ReadonlyArray<Session>,
  workspace: string | null,
): Readonly<Record<ListTab, number>> => {
  const inWorkspace = sessions.filter(
    (session) => workspace === null || session.workspace === workspace,
  )
  return Object.fromEntries(
    LIST_TABS.map((tab) => [tab, inWorkspace.filter((session) => inTab(session, tab)).length]),
  ) as Record<ListTab, number>
}

/** The modes in plain words ("Ask me", "Auto", "Plan first"). */
export const MODES: ReadonlyArray<{
  readonly value: PermissionMode
  readonly label: MessageKey
  readonly description: MessageKey
}> = [
  { value: "default", label: "modeDefault", description: "modeDefaultHint" },
  { value: "acceptEdits", label: "modeAcceptEdits", description: "modeAcceptEditsHint" },
  { value: "auto", label: "modeAuto", description: "modeAutoHint" },
  { value: "plan", label: "modePlan", description: "modePlanHint" },
]

/** The models offered; `default` is Claude Code's own choice. */
export const MODELS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: "opus", label: "Opus" },
  { value: "sonnet", label: "Sonnet" },
  { value: "haiku", label: "Haiku" },
]

export const DEFAULT_MODEL = "default"

/** The model a session's menu shows: an alias it knows, else Claude Code's default. */
export const modelChoiceOf = (model: string | null): string => {
  if (model === null) return DEFAULT_MODEL
  const known = MODELS.find((one) => model.toLowerCase().includes(one.value))
  return known?.value ?? DEFAULT_MODEL
}

export const EFFORTS: ReadonlyArray<Effort> = ["low", "medium", "high", "xhigh", "max"]

/** An effort in words. */
export const EFFORT_LABELS: Readonly<Record<Effort, MessageKey>> = {
  low: "effortLow",
  medium: "effortMedium",
  high: "effortHigh",
  xhigh: "effortXhigh",
  max: "effortMax",
}

/** The options a change of the model sends: Haiku drops the effort it cannot take. */
export const modelOptionsOf = (
  model: string,
): { readonly model: string | null; readonly effort?: Effort | null } => {
  const chosen = model === DEFAULT_MODEL ? null : model
  return takesEffort(model) ? { model: chosen } : { model: chosen, effort: null }
}

/** What "Close" offers: the worktree choice only for a worktree Daive made. */
export const closeChoiceOf = (
  session: Pick<Session, "worktree" | "status" | "pending" | "background">,
): { readonly asksWorktree: boolean; readonly refused: MessageKey | null } => ({
  asksWorktree: session.worktree?.owned === true,
  // As the server refuses it: a turn under way, or tasks in its background (closing would end
  // them); a request parked aside does not count.
  refused:
    session.status === "running" ||
    worksInBackground(session) ||
    (session.status === "waiting" &&
      session.pending.some((request) => request.parkedAt === undefined))
      ? "closeWhileWorking"
      : null,
})

/** Whether a model takes an effort: Haiku does not. */
export const takesEffort = (model: string) => model !== "haiku"

/**
 * What the composer offers: whether it sends, and the words of its field and button.
 */
export interface ComposerState {
  readonly enabled: boolean
  readonly placeholder: MessageKey
  readonly send: MessageKey
  /** Why it cannot send now, when it cannot. */
  readonly reason: MessageKey | null
  /** While Claude works: Esc and "Stop" stop it. */
  readonly stoppable: boolean
}

export const composerStateOf = (view: {
  readonly session: Pick<Session, "status" | "pending" | "started"> | null
  readonly connected: boolean
}): ComposerState => {
  const { session, connected } = view
  if (session === null) {
    return {
      enabled: false,
      placeholder: "placeholderLoading",
      send: "send",
      reason: null,
      stoppable: false,
    }
  }
  const working = session.status === "running" || session.status === "waiting"
  return {
    enabled: true,
    placeholder: !session.started
      ? "placeholderFirst"
      : working
        ? "placeholderQueue"
        : "placeholderIdle",
    send: working ? "queue" : "send",
    reason: connected ? null : "disconnected",
    stoppable: working,
  }
}

/** The tab of a session's page its route shows: `/sessions/<id>/changes` is its Changes. */
export const sessionTabOf = (route: string): "conversation" | "changes" =>
  route.endsWith("/changes") ? "changes" : "conversation"

/** The route of a session's page on one of its tabs. */
export const sessionTabRoute = (id: string, tab: "conversation" | "changes"): string =>
  tab === "changes" ? `/sessions/${id}/changes` : `/sessions/${id}`

/**
 * What the composer holds once a turn is stopped:
 * the queued texts, oldest first, then what I was typing.
 */
export const putBack = (queued: ReadonlyArray<QueuedMessage>, typing: string): string =>
  [...queued.map((message) => message.text), typing]
    .filter((text) => text.trim() !== "")
    .join("\n\n")

/**
 * The queued messages taken out of the queue, one after the other, oldest first: only those
 * `remove` took (`null`, no failure) come back to the field. One it could not take (sent
 * meanwhile, or the connection lost) stays where it is, never doubled.
 */
export const takeQueued = async <E>(
  queued: ReadonlyArray<QueuedMessage>,
  remove: (id: string) => Promise<E | null>,
): Promise<ReadonlyArray<QueuedMessage>> => {
  const taken: Array<QueuedMessage> = []
  for (const message of queued) {
    if ((await remove(message.id)) === null) taken.push(message)
  }
  return taken
}

/** The first line of a message, for a chip. */
export const firstLine = (text: string): string =>
  text
    .split("\n")
    .find((line) => line.trim() !== "")
    ?.trim() ?? ""

/** A group of the sessions list: one workspace's sessions, or those outside my workspaces. */
export interface SessionGroup {
  /** The workspace's id, `null` for the sessions in none. */
  readonly workspace: string | null
  readonly sessions: ReadonlyArray<Session>
}

/**
 * The sessions of the list by workspace, each group in the order `listed` gave,
 * the groups by their most recent session, the sessions outside my workspaces last.
 */
export const groupedByWorkspace = (
  sessions: ReadonlyArray<Session>,
): ReadonlyArray<SessionGroup> => {
  const groups = new Map<string | null, Array<Session>>()
  for (const session of sessions) {
    const group = groups.get(session.workspace)
    if (group === undefined) groups.set(session.workspace, [session])
    else group.push(session)
  }
  const latest = (list: ReadonlyArray<Session>) => Math.max(...list.map((one) => one.updatedAt))
  return [...groups.entries()]
    .map(([workspace, list]) => ({ workspace, sessions: list }))
    .toSorted(
      (a, b) =>
        Number(a.workspace === null) - Number(b.workspace === null) ||
        latest(b.sessions) - latest(a.sessions),
    )
}

/**
 * What a session waits on, by its first request: my approval of a call ("Waiting for my
 * go-ahead · Bash npm test"), my answer to a question, a plan, or a call acting outside. Never a
 * tool's id but a permission's, which names what it runs.
 */
export type Awaited =
  | { readonly kind: "permission"; readonly tool: string; readonly subject: string }
  | { readonly kind: "question"; readonly subject: string }
  | { readonly kind: "plan" }
  | { readonly kind: "confirm"; readonly subject: string }

/** What a row of the list says a session does now, when it matters. */
export type RowDetail =
  | { readonly kind: "waiting"; readonly awaited: Awaited }
  | { readonly kind: "parked"; readonly awaited: Awaited; readonly since: number }
  | { readonly kind: "working" }
  | { readonly kind: "paused"; readonly until: number }
  | { readonly kind: "failed" }
  | { readonly kind: "interrupted" }
  | { readonly kind: "stopped"; readonly at: number }

/** One line of what a call was given (`inputSummary`'s keys), for a row. */
const subjectOf = (input: unknown): string => {
  if (typeof input !== "object" || input === null) return typeof input === "string" ? input : ""
  const record = input as Readonly<Record<string, unknown>>
  for (const key of ["command", "file_path", "path", "pattern", "url", "query", "description"]) {
    const value = record[key]
    if (typeof value === "string" && value !== "") return value.split("\n")[0] ?? ""
  }
  return ""
}

/** What `request` waits on, in the words of its card. */
export const awaitedOf = (request: Session["pending"][number]): Awaited => {
  switch (requestKindOf(request)) {
    case "question": {
      const [first] = questionsOf(request.input)
      return {
        kind: "question",
        subject:
          first === undefined
            ? ""
            : first.header === ""
              ? first.question
              : `${first.header}\u00a0: ${first.question}`,
      }
    }
    case "plan":
      return { kind: "plan" }
    case "confirm":
    case "secret":
      return { kind: "confirm", subject: request.title ?? "" }
    case "permission":
      return {
        kind: "permission",
        tool: request.tool,
        subject: request.title ?? subjectOf(request.input),
      }
  }
}

export const rowDetailOf = (session: Session): RowDetail | null => {
  const [first] = session.pending
  if (first !== undefined) {
    const since = parkedSinceOf(session)
    if (sessionStatusLookOf(session) === "parked" && since !== null) {
      return { kind: "parked", awaited: awaitedOf(first), since }
    }
    return { kind: "waiting", awaited: awaitedOf(first) }
  }
  // Its turn over, tasks still run in its background: it works.
  if (session.status === "idle" && worksInBackground(session)) return { kind: "working" }
  switch (session.status) {
    case "running": {
      const until = pausedUntilOf(session)
      return until === null ? { kind: "working" } : { kind: "paused", until }
    }
    case "failed":
      return { kind: "failed" }
    case "interrupted":
      return { kind: "interrupted" }
    default:
      return session.stoppedAt === undefined || session.stoppedAt === null || !session.started
        ? null
        : { kind: "stopped", at: session.stoppedAt }
  }
}

/**
 * What the active sessions menu sums up: how many, how many work, how many wait, and
 * what for, in the words of every other surface: my approval (tools), my answer (a question or a
 * session with no request), or both (`mixed`).
 */
export const activeSummaryOf = (
  sessions: ReadonlyArray<Session>,
): {
  readonly total: number
  readonly working: number
  readonly waiting: number
  readonly waitingFor: "approval" | "answer" | "mixed"
} => {
  const waiting = sessions.filter((session) => sessionActivityOf(session) === "waiting")
  const kinds = new Set(
    waiting.map((session) => {
      const [request] = session.pending
      return request !== undefined && requestWaitOf(request)._tag === "permission"
        ? "approval"
        : "answer"
    }),
  )
  return {
    total: sessions.length,
    // A turn that waits for Claude's usage limit under way, but does not work.
    working: sessions.filter(
      (session) => sessionActivityOf(session) === "working" && !isPaused(session),
    ).length,
    waiting: waiting.length,
    waitingFor: kinds.size > 1 ? "mixed" : kinds.has("answer") ? "answer" : "approval",
  }
}

const slugOf = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")

/**
 * Where a session works, for its line in the active sessions menu: its worktree's branch, its
 * workspace, who opened it. A branch named after the session ("rename-get-user", or
 * "daive/rename-get-user") says nothing more than its name: then its workspace, or nothing.
 */
export const placeOf = (
  session: Pick<Session, "title" | "worktree" | "workspace" | "origin">,
): { readonly text: string; readonly mono: boolean } | null => {
  const branch = session.worktree?.branch
  if (branch !== undefined) {
    const last = branch.split("/").at(-1) ?? branch
    const echoes =
      slugOf(last) === slugOf(session.title) || slugOf(branch) === slugOf(session.title)
    if (!echoes) return { text: branch, mono: true }
  }
  return session.workspace !== null
    ? { text: session.workspace, mono: false }
    : session.origin?.label === undefined
      ? null
      : { text: session.origin.label, mono: false }
}
