import {
  isPaused,
  isRunUnderWay,
  plainLine,
  type RunSummary,
  type Session,
  sessionActivityOf,
  type Text,
} from "@daive/sdk/contracts"

/** What works for me: how many lines are shown at most, the rest only counted. */
export const WORK_SHOWN = 6

/** How long a title or a detail may be on a line. */
const LINE_MAX = 120

/** One thing that works on its own: a root run with its steps, or a session without a run. */
export interface WorkLine {
  /** `run:<id>` or `session:<id>`. */
  readonly id: string
  readonly kind: "run" | "session"
  /** The title as written: a session's own, or a run's action on its targets. */
  readonly title: string
  /** What it does now (a session's last tool), `null` for none. */
  readonly detail: string | null
  readonly href: string
  /** Since when a run works, for its elapsed time; `null` for a session. */
  readonly since: number | null
  /** A session in a turn: Claude is writing. */
  readonly writing: boolean
}

/** What works for me, the first lines of it, and how many in all. */
export interface Work {
  readonly lines: ReadonlyArray<WorkLine>
  readonly total: number
}

/** A run that works on its own: under way, not queued (that is Up next), and asking nothing of me. */
const isWorking = (run: Pick<RunSummary, "status" | "waitingForMe" | "parent">): boolean =>
  run.parent === null && run.status !== "queued" && isRunUnderWay(run.status) && !run.waitingForMe

/**
 * The things that work for me, one line each, the oldest first: the root runs under way that ask
 * nothing of me, and the sessions in a turn (or with tasks in the background) that no such run
 * already carries, but not a turn paused for Claude's usage limit. `show` writes a `Text` in words. Pure.
 */
export const workOf = (
  sessions: ReadonlyArray<Session>,
  runs: ReadonlyArray<RunSummary>,
  show: (text: Text) => string,
  shown: number = WORK_SHOWN,
): Work => {
  const byId = new Map(runs.map((run) => [run.id, run] as const))
  const rootOf = (id: string): string => {
    let current = id
    for (let depth = 0; depth < 16; depth++) {
      const parent = byId.get(current)?.parent ?? null
      if (parent === null) return current
      current = parent
    }
    return current
  }
  const working = runs.filter(isWorking)
  const carried = new Set(working.map((run) => run.id))
  const lines: Array<{ readonly at: number; readonly line: WorkLine }> = working.map((run) => ({
    at: run.startedAt ?? run.createdAt,
    line: {
      id: `run:${run.id}`,
      kind: "run",
      title: plainLine(
        [
          show(run.label),
          Object.values(run.targets)
            .flat()
            .map((ref) => ref.label)
            .join(", "),
        ]
          .filter((part) => part !== "")
          .join(" on "),
        LINE_MAX,
      ),
      detail: null,
      href: `/runs/${run.id}`,
      since: run.startedAt ?? run.createdAt,
      writing: false,
    },
  }))
  for (const session of sessions) {
    // A turn paused for Claude's usage limit does not work: it waits for the reset.
    if (sessionActivityOf(session) !== "working" || isPaused(session)) continue
    if (session.run !== null && carried.has(rootOf(session.run))) continue
    const last = session.lastTool
    lines.push({
      at: session.updatedAt,
      line: {
        id: `session:${session.id}`,
        kind: "session",
        title: plainLine(session.title, LINE_MAX),
        detail:
          last === null
            ? null
            : plainLine(
                last.target === null ? last.tool : `${last.tool} · ${last.target}`,
                LINE_MAX,
              ),
        href: `/sessions/${session.id}`,
        since: null,
        writing: session.status === "running",
      },
    })
  }
  const ordered = lines.toSorted((a, b) => a.at - b.at).map((one) => one.line)
  return { lines: ordered.slice(0, shown), total: ordered.length }
}
