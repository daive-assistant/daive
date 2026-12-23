import {
  canMove,
  type DrawnOutput,
  type Hold,
  isEnded,
  isLiteral,
  isWaitForMe,
  type LabelledRef,
  type Launchable,
  type Run,
  type RunFilter,
  type RunIndexLine,
  RunMessages,
  type RunStatus,
  type RunSummary,
  subjectKey,
  type TargetRef,
  type Text,
  type TextParam,
  type Value,
  type Wait,
} from "@daive/sdk/contracts"
import { cutChange, cutNote } from "./gate.ts"

/** How many lines `runs.json` keeps, the newest. */
export const INDEX_LIMIT = 2000

/** The list fields of a run. */
export const summaryOf = (run: Run): RunSummary => {
  const {
    request: _request,
    inputs: _inputs,
    outputs: _outputs,
    outputForm: _outputForm,
    fromParent: _fromParent,
    continues: _continues,
    page: _page,
    grant,
    checks: _checks,
    ...summary
  } = run
  return grant.shadow ? { ...summary, shadow: true } : summary
}

/**
 * Whether two lists say the same of the same runs. By every field, never by `updatedAt` alone: a run
 * may change twice within a millisecond. A run that did not change keeps the values of its fields.
 */
export const sameList = (a: ReadonlyArray<RunSummary>, b: ReadonlyArray<RunSummary>): boolean =>
  a.length === b.length &&
  a.every((run, i) => {
    const other = b[i]
    if (other === undefined) return false
    const keys = Object.keys(run) as ReadonlyArray<keyof RunSummary>
    return keys.length === Object.keys(other).length && keys.every((key) => run[key] === other[key])
  })

/** The checkout's branch, `null` for the main folder: the worktree end of its `produced` links. */
export const branchOf = (run: Run): string | null => {
  const checkout = run.placement.checkout
  switch (checkout._tag) {
    case "Main":
      return null
    case "Existing":
    case "Isolated":
    case "Branch":
      return checkout.branch
  }
}

/** The line of `runs.json`: ids, refs, states and times only, never text. */
export const indexLineOf = (run: Run): RunIndexLine => ({
  id: run.id,
  subject: run.subject,
  targets: Object.values(run.targets)
    .flat()
    .map(({ kind, id }) => ({ kind, id })),
  workspace: run.placement.workspace,
  branch: branchOf(run),
  launchedBy: run.launchedBy,
  parent: run.parent,
  status: run.status,
  produced: run.produced.map(({ kind, id }) => ({ kind, id })),
  at: run.updatedAt,
})

/** The refs it ran on. */
export const targetRefsOf = (run: Pick<Run, "targets">): ReadonlyArray<TargetRef> =>
  Object.values(run.targets)
    .flat()
    .map(({ kind, id }) => ({ kind, id }))

const sameRef = (a: TargetRef, b: TargetRef) => a.kind === b.kind && a.id === b.id

/**
 * Whether a run is in "waiting for me" with `status` and `waits`, unless the person dismissed it:
 * `waiting` on a wait for me (a session's request, a reply, a kind's wait `forMe`; a `waiting` run
 * with no wait at all too), or `failed` / `interrupted` until dismissed.
 */
export const waitsForMe = (
  status: RunStatus,
  waits: ReadonlyArray<Wait>,
  dismissed: boolean,
): boolean =>
  status === "waiting"
    ? waits.length === 0 || waits.some(isWaitForMe)
    : (status === "failed" || status === "interrupted") && !dismissed

/**
 * Whether `run` is in "waiting for me" with `status` and `waits`: as `waitsForMe`, and `queued`
 * while it waits for my go-ahead (`Hold.approval`); never for a child run (its parent carries its
 * waits, `Wait.Child`, and is the one line).
 */
export const forMeOf = (
  run: Pick<Run, "parent" | "hold">,
  status: RunStatus,
  waits: ReadonlyArray<Wait>,
  dismissed: boolean,
): boolean =>
  run.parent === null &&
  (status === "queued" ? run.hold?.approval === true : waitsForMe(status, waits, dismissed))

/** `run` with `hold`, at `at`: "waiting for me" follows my go-ahead it waits for, or not. */
export const withHold = (run: Run, hold: Hold | null, at: number): Run => ({
  ...run,
  hold,
  waitingForMe: forMeOf({ parent: run.parent, hold }, run.status, run.waits, false),
  updatedAt: at,
})

/** What a queued run kept without one wants: its turn by its creation, nothing else. */
export const holdOf = (run: Pick<Run, "createdAt">): Hold => ({
  since: run.createdAt,
  rank: run.createdAt,
  notBefore: null,
  approval: false,
  tries: 0,
  note: null,
  changes: [],
})

/**
 * `run` as the store reads it: a `queued` run with no `hold` (kept by a Daive that queued nothing,
 * cut between two lines) waits for its turn by its creation; itself otherwise.
 */
export const repairedHold = (run: Run): Run =>
  run.status === "queued" && run.hold === null ? { ...run, hold: holdOf(run) } : run

/**
 * `run` moved to `status` at `at`: its times and "waiting for me" follow; `more` comes with it, or
 * alone when the run already has that status. A move the status machine forbids leaves the run as
 * it is, `more` included (the caller asked for something already past: a cancelled run takes no
 * error). `paused` holds only while `interrupted` (and keeps it out of "waiting for me"),
 * `abandoning` only while `running` or `waiting`.
 */
export const moved = (
  run: Run,
  status: RunStatus,
  at: number,
  more: Partial<Pick<Run, "error" | "placement" | "waits" | "exit" | "paused" | "abandoning">> = {},
): Run => {
  if (run.status === status) {
    const next = { ...run, ...more }
    return more.abandoning === undefined && more.paused === undefined
      ? next
      : { ...next, updatedAt: at }
  }
  if (!canMove(run.status, status)) return run
  const waits = more.waits ?? run.waits
  const paused = status === "interrupted" && (more.paused ?? false)
  return {
    ...run,
    ...more,
    status,
    // It left the queue: what I wanted of it there is over.
    hold: status === "queued" ? run.hold : null,
    paused,
    abandoning: isLive(status) && (more.abandoning ?? run.abandoning),
    waitingForMe: forMeOf(run, status, waits, paused),
    startedAt: status === "running" && run.startedAt === null ? at : run.startedAt,
    endedAt: isEnded(status) ? at : status === "running" ? null : run.endedAt,
    updatedAt: at,
  }
}

/** Whether two waits are the same: by id, and a kind's wait by what it says too (it may be replaced). */
const sameWait = (a: Wait, b: Wait | undefined): boolean => {
  if (b === undefined || a.id !== b.id || a._tag !== b._tag) return false
  // A pause Claude refused again moves its time.
  if (a._tag === "Limit" && b._tag === "Limit") return a.until === b.until
  // A question I answered.
  if (a._tag === "Ask" && b._tag === "Ask") return a.answer === b.answer
  if (a._tag !== "Kind" || b._tag !== "Kind") return true
  return (
    a.forMe === b.forMe &&
    a.until === b.until &&
    JSON.stringify(a.reason) === JSON.stringify(b.reason)
  )
}

/**
 * `run` with `waits`: `waiting` while there is one, `running` again when none is left; "waiting
 * for me" while one of them is for me.
 */
export const withWaits = (run: Run, waits: ReadonlyArray<Wait>, at: number): Run => {
  const same =
    waits.length === run.waits.length && waits.every((wait, i) => sameWait(wait, run.waits[i]))
  if (same) return run
  const next = { ...run, waits, updatedAt: at }
  if (waits.length > 0 && run.status === "running") return moved(next, "waiting", at)
  if (waits.length === 0 && run.status === "waiting") return moved(next, "running", at)
  if (run.status === "waiting")
    return { ...next, waitingForMe: forMeOf(run, "waiting", waits, false) }
  return next
}

/** The trigger `trigger` of the plugin `plugin`, as its runs name it (`LaunchedBy.Trigger`). */
export const triggerKeyOf = (plugin: string, trigger: string): string => `${plugin}/${trigger}`

/** The characters of a target's label that the line of a write keeps. */
const WRITE_LABEL_MAX = 200

/**
 * How the lines of a write name it: the function, and its target by its label (on one line,
 * whatever its source put in it: a label never writes a line of its own; its first
 * `WRITE_LABEL_MAX` characters).
 */
const writeNamed = (id: string, target: LabelledRef | null): string => {
  const label = Array.from(target?.label.replace(/[\s\p{Cc}]+/gu, " ").trim() ?? "")
  const shown =
    label.length > WRITE_LABEL_MAX ? `${label.slice(0, WRITE_LABEL_MAX).join("")}…` : label.join("")
  return target === null ? `write ${id}` : `write ${id} on ${shown}`
}

/**
 * The line a write a body made leaves in its run's log before it is sent: the write, and who said
 * yes. Never what it sent.
 */
export const writeLineOf = (
  id: string,
  target: LabelledRef | null,
  approvedBeforehand: boolean,
): string =>
  `${writeNamed(id, target)}: ${approvedBeforehand ? "approved beforehand" : "confirmed"}\n`

/**
 * The line a write of a dry run leaves in its run's log instead: held, never sent. Never what it
 * would have sent: the run's page shows that.
 */
export const writeHeldLineOf = (id: string, target: LabelledRef | null): string =>
  `${writeNamed(id, target)}: dry run, not sent\n`

/**
 * The line that follows it when the call then fails (the service or its plugin refused it, or it
 * broke off): the write was not made, or not whole. Never what it sent, nor why: the run's error,
 * or what the body does with the failure, says that.
 */
export const writeFailedLineOf = (id: string, target: LabelledRef | null): string =>
  `${writeNamed(id, target)}: failed\n`

/** The id of the wait a child run puts on its parent. */
export const childWaitId = (child: string) => `child:${child}`

/**
 * The wait `child` puts on its parent while it waits for me (a wait for me, its status `waiting`),
 * else `null`. Since its oldest wait for me.
 */
export const childWaitOf = (child: Run): Wait | null => {
  if (child.status !== "waiting") return null
  const mine = child.waits.filter(isWaitForMe)
  if (mine.length === 0) return null
  return {
    _tag: "Child",
    id: childWaitId(child.id),
    since: Math.min(...mine.map((wait) => wait.since)),
    run: child.id,
    reason: RunMessages.text("childWaits", { action: child.label }),
  }
}

/**
 * `parent` with the wait of `child` as it stands (`childWaitOf`): set, replaced or taken away. A
 * parent that is not live takes none.
 */
export const withChildWait = (parent: Run, child: Run, at: number): Run => {
  const id = childWaitId(child.id)
  const held = parent.waits.find((wait) => wait._tag === "Child" && wait.id === id)
  const wait = childWaitOf(child)
  if (wait === null) {
    return held === undefined
      ? parent
      : withWaits(
          parent,
          parent.waits.filter((it) => it !== held),
          at,
        )
  }
  if (!isLive(parent.status)) return parent
  if (held !== undefined) return parent
  return withWaits(parent, [...parent.waits, wait], at)
}

/** The statuses whose waits follow the sessions. */
export const isLive = (status: RunStatus): boolean => status === "running" || status === "waiting"

/** A failed run with its error. */
export const failedWith = (run: Run, error: Text, at: number): Run =>
  moved(run, "failed", at, { error })

/** Whether `summary` passes `filter`. */
export const matches = (filter: RunFilter, summary: RunSummary): boolean =>
  (filter.status === undefined || filter.status.includes(summary.status)) &&
  (filter.subject === undefined || subjectKey(summary.subject).startsWith(filter.subject)) &&
  (filter.target === undefined ||
    targetRefsOf(summary).some(
      (ref) => filter.target !== undefined && sameRef(ref, filter.target),
    )) &&
  (filter.workspace === undefined || summary.placement.workspace === filter.workspace) &&
  (filter.waitingForMe === undefined || summary.waitingForMe === filter.waitingForMe) &&
  (filter.parent === undefined || summary.parent === filter.parent) &&
  (filter.session === undefined ||
    (summary.launchedBy._tag === "Session" && summary.launchedBy.session === filter.session)) &&
  (filter.rule === undefined || launchedByRule(summary.launchedBy, filter.rule))

/** Whether a run was launched by the rule `rule.id` of `rule.owner`, or by any of its rules. */
const launchedByRule = (
  by: RunSummary["launchedBy"],
  rule: { readonly owner: string; readonly id?: string },
): boolean =>
  by._tag === "Rule" &&
  (rule.id === undefined
    ? by.rule.startsWith(`${rule.owner}/`)
    : by.rule === `${rule.owner}/${rule.id}`)

/** Newest first. */
export const byNewest = (a: RunSummary, b: RunSummary) => b.createdAt - a.createdAt

/** The runs that pass `filter`, newest first, at most `filter.limit`. */
export const listed = (runs: Iterable<Run>, filter: RunFilter): ReadonlyArray<RunSummary> =>
  [...runs]
    .map(summaryOf)
    .filter((summary) => matches(filter, summary))
    .sort(byNewest)
    .slice(0, Math.max(0, filter.limit))

/** Whether `ref` is one of its targets or of what it produced: what ran there for certain. */
export const ranOn = (run: Run, ref: TargetRef): boolean =>
  targetRefsOf(run).some((it) => sameRef(it, ref)) || run.produced.some((it) => sameRef(it, ref))

/**
 * The index of `runs`: every run that has not ended (a queue as long as it is, so that a restart
 * finds it whole), then the newest ended, `INDEX_LIMIT` in all when the open ones leave room.
 */
export const indexOf = (runs: Iterable<Run>): ReadonlyArray<RunIndexLine> => {
  const newest = [...runs].sort((a, b) => b.createdAt - a.createdAt)
  const open = newest.filter((run) => !isEnded(run.status))
  const ended = newest
    .filter((run) => isEnded(run.status))
    .slice(0, Math.max(0, INDEX_LIMIT - open.length))
  const kept = new Set([...open, ...ended])
  return newest.filter((run) => kept.has(run)).map(indexLineOf)
}

/**
 * What a run of `launchable` that succeeded drew its output with: its form and its specs as they
 * are; `null` for a launchable that declares no form, or a run that gave none of its outputs back
 * (an action whose fields are all optional): there is nothing to draw. No view has a version yet:
 * nothing draws one.
 */
export const drawnOutputOf = (
  launchable: (Pick<Launchable, "outputs"> & Partial<Pick<Launchable, "output">>) | undefined,
  given: Readonly<Record<string, Value>>,
): DrawnOutput | null =>
  launchable?.output === undefined ||
  !launchable.outputs.some((spec) => (given[spec.name] ?? null) !== null)
    ? null
    : { form: launchable.output, specs: launchable.outputs, version: null }

/**
 * The step of the next child of `parent` launched by a numbered call, `<prefix>#<n>` (`review#2`):
 * one past the highest of that prefix among its children in `runs` and the steps `taken` (launches
 * under way). Read from the runs themselves, it goes on counting after a resume or a restart.
 */
export const nextStepOf = (
  runs: Iterable<Pick<Run, "parent" | "launchedBy">>,
  parent: string,
  prefix: string,
  taken: Iterable<string> = [],
): string => {
  const head = `${prefix}#`
  let highest = 0
  const count = (step: string) => {
    if (!step.startsWith(head)) return
    const n = Number(step.slice(head.length))
    if (Number.isSafeInteger(n) && n > highest) highest = n
  }
  for (const run of runs) {
    if (run.parent === parent && run.launchedBy._tag === "Run") count(run.launchedBy.step)
  }
  for (const step of taken) count(step)
  return `${head}${highest + 1}`
}

/**
 * `run` as its linked sessions leave it: their pending requests as its `Session` waits and their
 * paused turns as its `Limit` waits, its kind's own waits kept; marked `readOutside` once one of
 * them read outside text, and never unmarked, whatever marked it.
 */
export const followingSessions = (
  run: Run,
  fromSessions: ReadonlyArray<Wait>,
  sessionsRead: boolean,
  at: number,
): Run => {
  const kept = run.waits.filter((wait) => wait._tag !== "Session" && wait._tag !== "Limit")
  const next = withWaits(run, [...fromSessions, ...kept], at)
  const readOutside = run.readOutside || sessionsRead
  return next.readOutside === readOutside ? next : { ...next, readOutside, updatedAt: at }
}

/** What scrubs a text of the secrets the `Redactor` knows (`Redactor.scrubber`). */
export type Scrub = (text: string) => string

const scrubbedParam = (param: TextParam, scrub: Scrub): TextParam =>
  typeof param === "string"
    ? scrub(param)
    : typeof param === "number"
      ? param
      : scrubbedText(param, scrub)

/** `text` with its literal, or every text among its params, through `scrub`; itself when none changed. */
export const scrubbedText = (text: Text, scrub: Scrub): Text => {
  if (isLiteral(text)) {
    const literal = scrub(text.literal)
    return literal === text.literal ? text : { literal }
  }
  if (text.params === undefined) return text
  let changed = false
  const params = Object.fromEntries(
    Object.entries(text.params).map(([name, param]) => {
      const scrubbed = scrubbedParam(param, scrub)
      if (scrubbed !== param) changed = true
      return [name, scrubbed]
    }),
  )
  return changed ? { key: text.key, params } : text
}

/** Every string of `value`, however deep, through `scrub`; itself when none changed. */
export const scrubbedValue = (value: Value, scrub: Scrub): Value => {
  if (typeof value === "string") return scrub(value)
  if (value === null || typeof value !== "object") return value
  if (Array.isArray(value)) {
    const items = value.map((one: Value) => scrubbedValue(one, scrub))
    return items.every((one, i) => one === value[i]) ? value : items
  }
  let changed = false
  const fields = Object.fromEntries(
    Object.entries(value).map(([name, one]) => {
      const scrubbed = scrubbedValue(one as Value, scrub)
      if (scrubbed !== one) changed = true
      return [name, scrubbed]
    }),
  )
  return changed ? fields : value
}

/**
 * `wait` with the text it shows through `scrub` (a question's title and what it shows too); a
 * confirmation as it is: it shows what leaves.
 */
const scrubbedWait = (wait: Wait, scrub: Scrub): Wait => {
  switch (wait._tag) {
    case "Kind":
    case "Reply":
    case "Child": {
      const reason = scrubbedText(wait.reason, scrub)
      return reason === wait.reason ? wait : { ...wait, reason }
    }
    case "Ask": {
      // What it shows and asks may come from outside; my answer is mine.
      const title = scrubbedText(wait.form.title, scrub)
      const shown = wait.form.show === null ? null : scrubbedValue(wait.form.show.value, scrub)
      return title === wait.form.title && shown === (wait.form.show?.value ?? null)
        ? wait
        : {
            ...wait,
            form: {
              ...wait.form,
              title,
              show: wait.form.show === null ? null : { ...wait.form.show, value: shown },
            },
          }
    }
    case "Session":
    case "Confirm":
    case "Limit":
      return wait
  }
}

/**
 * `after` as the store keeps and serves it: every text it carries that may come from outside (its
 * error, its outputs, the reasons of its waits) through `scrub`, so that no secret of the vault is
 * kept in its file nor shown. What did not change since `before` was scrubbed when it was stored
 * and is kept as it is; `after` itself when nothing changed. A confirmation's preview is kept as
 * it is: it shows the text that will leave, as it will leave, for me to say yes or no to.
 */
export const scrubbedRun = (before: Run | undefined, after: Run, scrub: Scrub): Run => {
  const error =
    after.error === null || after.error === before?.error
      ? after.error
      : scrubbedText(after.error, scrub)
  const outputs =
    after.outputs === before?.outputs
      ? after.outputs
      : (scrubbedValue(after.outputs, scrub) as Run["outputs"])
  let waits = after.waits
  if (after.waits !== before?.waits) {
    const scrubbed = after.waits.map((wait) => scrubbedWait(wait, scrub))
    if (scrubbed.some((wait, i) => wait !== after.waits[i])) waits = scrubbed
  }
  const hold =
    after.hold === null || after.hold === before?.hold
      ? after.hold
      : scrubbedHold(after.hold, scrub)
  return error === after.error &&
    outputs === after.outputs &&
    waits === after.waits &&
    hold === after.hold
    ? after
    : { ...after, error, outputs, waits, hold }
}

/**
 * `hold` with its note through `scrub`, then cut (a text from outside, to `NOTE_MAX` characters),
 * and each value of its changes scrubbed then cut to `CHANGE_MAX` characters; itself when nothing
 * changed. Cut once scrubbed: a cut never leaves a piece of a secret the scrub would not know.
 */
const scrubbedHold = (hold: Hold, scrub: Scrub): Hold => {
  const note = hold.note === null ? null : cutNote(scrubbedText(hold.note, scrub))
  const changes = hold.changes.map((change) => {
    const before = cutChange(scrub(change.before))
    const after = cutChange(scrub(change.after))
    return before === change.before && after === change.after
      ? change
      : { ...change, before, after }
  })
  return note === hold.note && changes.every((change, i) => change === hold.changes[i])
    ? hold
    : { ...hold, note, changes }
}
