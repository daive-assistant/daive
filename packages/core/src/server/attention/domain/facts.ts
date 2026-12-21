import {
  type AttentionItem,
  AttentionMessages,
  CORE_SOURCE,
  type Collision,
  isRealClash,
  isRunUnderWay,
  isUnderWay,
  isWaitForMe,
  literal,
  type Notification,
  type PermissionRequest,
  plainLine,
  type ReceiptSummary,
  type Run,
  requestKindOf,
  type Session,
  sessionActivityOf,
  type Text,
  type Wait,
} from "@daive/sdk/contracts"

/**
 * A line before it is ranked: an `AttentionItem` without its place nor its snooze. `flagged`: what
 * Daive saw of the work asks to be read first (its receipt says `stale` or `failed`); it puts the
 * line ahead of the others of its place, and goes no further.
 */
export type Fact = Omit<AttentionItem, "tier" | "snoozedUntil"> & { readonly flagged: boolean }

/**
 * A review of mine that Claude answered, as the reviews read it in its file: its last round
 * answered (`id`, its number `round`), how many of its notes I did not settle (`open`), and how
 * many of those have lines that moved since Claude got them (`changed`).
 */
export interface AnsweredReviewInput {
  readonly session: string
  readonly id: string
  readonly round: number
  readonly answeredAt: number
  readonly open: number
  readonly changed: number
}

/**
 * What the desk is computed from: the sessions held, the runs, the core's unread notices, the
 * reviews Claude answered, and the collisions the radar shows.
 */
export interface AttentionInputsValue {
  readonly sessions: ReadonlyArray<Session>
  readonly runs: ReadonlyArray<Run>
  readonly notices: ReadonlyArray<Notification>
  readonly reviews: ReadonlyArray<AnsweredReviewInput>
  readonly collisions: ReadonlyArray<Collision>
}

/** How long a title may be on a line. */
export const TITLE_MAX = 160

/** How deep a chain of child runs is followed to the one that waits. */
export const CHILD_DEPTH = 16

const SESSION_NOTICE_KEY = "session:"
const RUN_NOTICE_KEY = "run:"
const SESSION_FAILED = "session.failed"
const SESSION_FINISHED = "session.finished"
const RUN_SUCCEEDED = "run.succeeded"

/** The id of a collision's line: hiding it holds until it ends and starts again (its `since` moves). */
export const collisionLineId = (collision: Pick<Collision, "id" | "since">): string =>
  `collision:${collision.id}@${collision.since}`

const sessionHref = (id: string): string => `/sessions/${id}`
const runHref = (id: string): string => `/runs/${id}`

const titleOfSession = (session: Session): Text => literal(plainLine(session.title, TITLE_MAX))

/** A run's title: its action, on the targets it was launched on. */
const titleOfRun = (run: Run): Text =>
  AttentionMessages.text("title.run", {
    action: run.label,
    targets: plainLine(
      Object.values(run.targets)
        .flat()
        .map((ref) => ref.label)
        .join(", "),
      TITLE_MAX,
    ),
  })

/** Where a session works: its workspace, and the branch of its worktree. */
const whereOf = (session: Session): Text | null =>
  session.workspace === null
    ? null
    : AttentionMessages.text("context.where", {
        workspace: plainLine(session.workspace, TITLE_MAX),
        branch: plainLine(session.worktree?.branch ?? "", TITLE_MAX),
      })

/** The `why` of a request, by the card that answers it. */
const whyOfRequest = (request: PermissionRequest): Text => {
  const kind = requestKindOf(request)
  return kind === "permission"
    ? AttentionMessages.text("why.permission", { tool: plainLine(request.tool, TITLE_MAX) })
    : AttentionMessages.text(`why.${kind}`)
}

/** The `why` of a run's wait for me that is not a session's request. */
const whyOfWait = (wait: Exclude<Wait, { readonly _tag: "Session" | "Child" }>): Text =>
  wait._tag === "Confirm"
    ? AttentionMessages.text("why.runConfirm")
    : wait._tag === "Ask"
      ? AttentionMessages.text("why.runAsk")
      : wait._tag === "Reply"
        ? AttentionMessages.text("why.runReply")
        : AttentionMessages.text("why.runKind")

/** The id of the run of which `id` is a step, as far as the runs held say, else `id`. */
const rootIdOf = (runs: ReadonlyMap<string, Run>, id: string): string => {
  let current = id
  for (let depth = 0; depth < CHILD_DEPTH; depth++) {
    const parent = runs.get(current)?.parent ?? null
    if (parent === null) return current
    current = parent
  }
  return current
}

/**
 * The waits that end a chain of children from `run`: `[leaf run, its wait]`. A leaf on a session's
 * request gives nothing (its request is its line); a child not found, or deeper than
 * `CHILD_DEPTH`, gives nothing either.
 */
const leavesOf = (
  runs: ReadonlyMap<string, Run>,
  run: Run,
  depth: number,
): ReadonlyArray<readonly [Run, Wait]> =>
  run.waits.filter(isWaitForMe).flatMap((wait): ReadonlyArray<readonly [Run, Wait]> => {
    if (wait._tag === "Session") return []
    if (wait._tag !== "Child") return [[run, wait]]
    const child = runs.get(wait.run)
    return child === undefined || depth >= CHILD_DEPTH ? [] : leavesOf(runs, child, depth + 1)
  })

/** Whether a chain of children from `run` ends on a session's request. */
const waitsOnASession = (runs: ReadonlyMap<string, Run>, run: Run, depth: number): boolean =>
  run.waits.filter(isWaitForMe).some((wait) => {
    if (wait._tag === "Session") return true
    if (wait._tag !== "Child") return false
    const child = runs.get(wait.run)
    return child !== undefined && depth < CHILD_DEPTH && waitsOnASession(runs, child, depth + 1)
  })

/** Whether what Daive saw of the work asks to be read first: an edit after the last check, a check that failed. */
const flaggedBy = (receipt: ReceiptSummary | null): boolean =>
  receipt !== null && (receipt.signal === "stale" || receipt.signal === "failed")

/** The `why` of a result ready to be read, with the reason its receipt adds when it flags it. */
const whyOfResult = (
  base: "sessionFinished" | "runSucceeded",
  receipt: ReceiptSummary | null,
): Text =>
  receipt?.signal === "stale"
    ? AttentionMessages.text(`why.${base}Stale`)
    : receipt?.signal === "failed"
      ? AttentionMessages.text(`why.${base}Failed`)
      : AttentionMessages.text(`why.${base}`)

/** The id `key` names after `prefix`, `null` when it is not one of those. */
const afterPrefix = (key: string | null, prefix: string): string | null =>
  key?.startsWith(prefix) === true ? key.slice(prefix.length) : null

/**
 * The lines of the desk before they are ranked, from the sessions, the runs and the core's unread
 * notices. A thing is a root run with its sessions, or a session without a run: one thing, one
 * line, except for its requests, one each.
 *
 * 1. Each request of a session: live, it expires when it parks; parked, it blocks since then.
 * 2. A root run that waits for me: each wait of its chain of children that is not a session's
 *    request (those are rule 1's); none listed, one line that opens its page.
 * 3. A run held for my go-ahead (queued, `hold.approval`): it starts on my yes.
 * 4. A root run failed or interrupted, not dismissed.
 * 5. A session whose last answer failed (its unread notice), or that a restart cut (unless I hid
 *    it, `hidden`).
 * 6. What is done and unread: a run's result, a session's answer (while it does not work again).
 *    A result whose receipt says `stale` or `failed` says so in its `why` and is `flagged`: it
 *    goes ahead of the others of its place.
 * 7. Rules 4 to 6 give a session nothing when its root run has a line or works still; a thing
 *    with a request has no line of rules 5 and 6.
 * 8. A review Claude answered, with notes I did not settle, while its session does not work and
 *    has no request (unless I hid it): it is the session's line, which then has none of rule 6.
 * 9. A collision of two worktrees (unless I hid it) while I did not tell both, or I did and the
 *    sessions of both sides rest: told, it is in their hands, and comes back only if it is still
 *    there when they stop.
 */
export const factsOf = (
  inputs: AttentionInputsValue,
  hidden: ReadonlySet<string> = new Set(),
): ReadonlyArray<Fact> => {
  const runs = new Map(inputs.runs.map((run) => [run.id, run] as const))
  const sessions = new Map(inputs.sessions.map((session) => [session.id, session] as const))
  const thingOf = (session: Session): string =>
    session.run === null ? `session:${session.id}` : `run:${rootIdOf(runs, session.run)}`
  const facts: Array<Fact> = []

  // 1. The requests.
  const asking = new Set<string>()
  for (const session of inputs.sessions) {
    if (session.pending.length === 0) continue
    asking.add(thingOf(session))
    const root = session.run === null ? undefined : runs.get(rootIdOf(runs, session.run))
    const context =
      root === undefined
        ? whereOf(session)
        : AttentionMessages.text("context.forRun", { run: titleOfRun(root) })
    for (const request of session.pending) {
      const parked = request.parkedAt !== undefined
      const expiresAt = parked ? null : (request.parksAt ?? null)
      const since = parked
        ? (request.parkedAt ?? session.updatedAt)
        : (request.askedAt ?? request.parksAt ?? session.updatedAt)
      facts.push({
        id: `request:${session.id}:${request.id}`,
        group: "answer",
        source: { _tag: "Request", session: session.id, request: request.id },
        title: titleOfSession(session),
        context,
        why: whyOfRequest(request),
        since,
        expiresAt,
        href: `${sessionHref(session.id)}?request=${encodeURIComponent(request.id)}`,
        done: null,
        flagged: false,
      })
    }
  }

  // 2, 3 and 4. The root runs.
  const runLines = new Set<string>()
  for (const run of inputs.runs) {
    if (run.parent !== null) continue
    if (run.status === "waiting" && run.waitingForMe) {
      const leaves = leavesOf(runs, run, 0)
      for (const [leaf, wait] of leaves) {
        if (wait._tag === "Session" || wait._tag === "Child") continue
        runLines.add(run.id)
        facts.push({
          id: `run:${leaf.id}:${wait.id}`,
          group: "answer",
          source: { _tag: "Run", id: leaf.id, wait: wait.id },
          title: titleOfRun(run),
          // A question says what it asks.
          context: wait._tag === "Ask" ? wait.form.title : null,
          why: whyOfWait(wait),
          since: wait.since,
          expiresAt: null,
          href: runHref(leaf.id),
          done: null,
          flagged: false,
        })
      }
      if (leaves.length === 0 && !waitsOnASession(runs, run, 0)) {
        runLines.add(run.id)
        facts.push({
          id: `run:${run.id}:waiting`,
          group: "answer",
          source: { _tag: "Run", id: run.id, wait: null },
          title: titleOfRun(run),
          context: null,
          why: AttentionMessages.text("why.runWaiting"),
          since: run.updatedAt,
          expiresAt: null,
          href: runHref(run.id),
          done: null,
          flagged: false,
        })
      }
    }
    if (run.status === "queued" && run.hold?.approval === true) {
      runLines.add(run.id)
      facts.push({
        id: `run:${run.id}:approval`,
        group: "approve",
        source: { _tag: "Run", id: run.id, wait: null },
        title: titleOfRun(run),
        context: null,
        why: run.hold.note ?? AttentionMessages.text("why.held"),
        since: run.hold.since,
        expiresAt: null,
        href: runHref(run.id),
        done: null,
        flagged: false,
      })
    }
    if ((run.status === "failed" || run.status === "interrupted") && run.waitingForMe) {
      const at = run.endedAt ?? run.updatedAt
      runLines.add(run.id)
      facts.push({
        id: `run:${run.id}:${run.status}@${at}`,
        group: "broken",
        source: { _tag: "Run", id: run.id, wait: null },
        title: titleOfRun(run),
        context: null,
        why: AttentionMessages.text(run.status === "failed" ? "why.runFailed" : "why.runCut"),
        since: at,
        expiresAt: null,
        href: runHref(run.id),
        done: "dismiss",
        flagged: false,
      })
    }
  }

  // 6. A run's result, unread.
  const notices = inputs.notices.filter(
    (notice) => notice.source === CORE_SOURCE && notice.readAt === null,
  )
  for (const notice of notices) {
    if (notice.kind !== RUN_SUCCEEDED) continue
    const run = runs.get(afterPrefix(notice.key, RUN_NOTICE_KEY) ?? "")
    if (run === undefined || run.parent !== null || asking.has(`run:${run.id}`)) continue
    runLines.add(run.id)
    facts.push({
      id: `notice:${notice.id}`,
      group: "review",
      source: { _tag: "Run", id: run.id, wait: null },
      title: titleOfRun(run),
      context: null,
      why: whyOfResult("runSucceeded", run.receipt),
      since: notice.at,
      expiresAt: null,
      href: notice.href ?? runHref(run.id),
      done: "read",
      flagged: flaggedBy(run.receipt),
    })
  }

  // 7. A session whose thing has a request, or whose root run has a line or works, has none.
  const quiet = (session: Session): boolean => {
    if (asking.has(thingOf(session))) return true
    if (session.run === null) return false
    const rootId = rootIdOf(runs, session.run)
    const root = runs.get(rootId)
    return runLines.has(rootId) || (root !== undefined && isRunUnderWay(root.status))
  }
  const sessionLine = (
    session: Session,
    fact: Pick<Fact, "id" | "group" | "why" | "since" | "done"> & { readonly flagged?: boolean },
  ): Fact => ({
    flagged: false,
    ...fact,
    source: { _tag: "Session", id: session.id },
    title: titleOfSession(session),
    context: whereOf(session),
    expiresAt: null,
    href: sessionHref(session.id),
  })

  // 8. The reviews Claude answered.
  const reviewed = new Set<string>()
  for (const review of inputs.reviews) {
    const session = sessions.get(review.session)
    if (session === undefined || review.open === 0) continue
    if (asking.has(thingOf(session)) || sessionActivityOf(session) !== "ready") continue
    const id = `review:${session.id}:${review.id}@${review.answeredAt}`
    reviewed.add(session.id)
    if (hidden.has(id)) continue
    facts.push({
      ...sessionLine(session, {
        id,
        group: "review",
        why: AttentionMessages.text("why.reviewAnswered", {
          changed: review.changed,
          open: review.open,
        }),
        since: review.answeredAt,
        done: "hide",
      }),
      source: { _tag: "Review", session: session.id, round: review.round },
      href: `${sessionHref(session.id)}/changes`,
    })
  }

  // 9. The collisions of two worktrees.
  const sessionOfSide = (side: Collision["a"]): ReadonlyArray<Session> =>
    side.sessions.flatMap((id) => {
      const held = sessions.get(id)
      return held === undefined ? [] : [held]
    })
  // A side works while a turn is under way or a request waits: its open process alone does not.
  const works = (side: Collision["a"]): boolean =>
    sessionOfSide(side).some((one) => isUnderWay(one.status) || one.pending.length > 0)
  for (const collision of inputs.collisions) {
    const id = collisionLineId(collision)
    if (hidden.has(id)) continue
    if (collision.told !== null && (works(collision.a) || works(collision.b))) continue
    const first = collision.files.find(isRealClash) ?? collision.files[0]
    const titleOfSide = (side: Collision["a"]): string => {
      const lead = sessions.get(side.sessions[0] ?? "")
      return plainLine(lead?.title ?? side.branch ?? side.folder.split("/").at(-1) ?? "", TITLE_MAX)
    }
    facts.push({
      id,
      group: "review",
      source: { _tag: "Collision", id: collision.id },
      title: AttentionMessages.text("title.collision"),
      context: AttentionMessages.text("context.collision", {
        a: titleOfSide(collision.a),
        b: titleOfSide(collision.b),
        path: plainLine(first?.path ?? "", TITLE_MAX),
        more: Math.max(0, collision.files.length + collision.moreFiles - 1),
      }),
      why: AttentionMessages.text(collision.told === null ? "why.collision" : "why.collisionTold"),
      since: collision.since,
      expiresAt: null,
      href: `${sessionHref(collision.a.sessions[0] ?? "")}/changes`,
      done: "hide",
      flagged: false,
    })
  }

  // 5 and 6. The sessions: failed, cut, done.
  for (const notice of notices) {
    if (notice.kind !== SESSION_FAILED && notice.kind !== SESSION_FINISHED) continue
    const session = sessions.get(afterPrefix(notice.key, SESSION_NOTICE_KEY) ?? "")
    if (session === undefined || quiet(session)) continue
    const activity = sessionActivityOf(session)
    if (notice.kind === SESSION_FAILED && activity === "failed") {
      facts.push(
        sessionLine(session, {
          id: `notice:${notice.id}`,
          group: "broken",
          why: AttentionMessages.text("why.sessionFailed"),
          since: notice.at,
          done: "read",
        }),
      )
    }
    if (notice.kind === SESSION_FINISHED && activity === "ready" && !reviewed.has(session.id)) {
      facts.push(
        sessionLine(session, {
          id: `notice:${notice.id}`,
          group: "review",
          why: whyOfResult("sessionFinished", session.receipt),
          since: notice.at,
          done: "read",
          flagged: flaggedBy(session.receipt),
        }),
      )
    }
  }
  for (const session of inputs.sessions) {
    if (sessionActivityOf(session) !== "interrupted" || quiet(session)) continue
    const id = `session-cut:${session.id}@${session.updatedAt}`
    if (hidden.has(id)) continue
    facts.push(
      sessionLine(session, {
        id,
        group: "broken",
        why: AttentionMessages.text("why.sessionCut"),
        since: session.updatedAt,
        done: "hide",
      }),
    )
  }
  return facts
}

/** What "done" does to the lines it is asked of: the runs to dismiss, notices to read, ids to hide. */
export interface DoneOf {
  readonly dismiss: ReadonlyArray<string>
  readonly read: ReadonlyArray<string>
  readonly hide: ReadonlyArray<string>
}

/**
 * What "done" on the lines `ids` does, from the lines as they are (`facts`) and what they were
 * computed from: a broken run is dismissed, a notice read, a session a restart cut hidden. A line
 * of a run also reads the unread notices of the run and of its sessions (one thing, one line: a
 * finished agent told twice). A line no longer there, or whose `done` is `null`, gives nothing.
 */
export const doneOf = (
  inputs: AttentionInputsValue,
  facts: ReadonlyArray<Fact>,
  ids: ReadonlyArray<string>,
): DoneOf => {
  const lines = new Map(facts.map((fact) => [fact.id, fact] as const))
  const runs = new Map(inputs.runs.map((run) => [run.id, run] as const))
  const dismiss = new Set<string>()
  const read = new Set<string>()
  const hide = new Set<string>()
  const unread = inputs.notices.filter(
    (notice) => notice.source === CORE_SOURCE && notice.readAt === null,
  )
  for (const id of ids) {
    const fact = lines.get(id)
    if (fact === undefined || fact.done === null) continue
    if (fact.done === "dismiss" && fact.source._tag === "Run") dismiss.add(fact.source.id)
    if (fact.done === "read") {
      const notice = afterPrefix(fact.id, "notice:")
      if (notice !== null) read.add(notice)
    }
    if (fact.done === "hide") hide.add(fact.id)
    if (fact.source._tag !== "Run") continue
    const root = fact.source.id
    const keys = new Set([
      `${RUN_NOTICE_KEY}${root}`,
      ...inputs.sessions
        .filter((session) => session.run !== null && rootIdOf(runs, session.run) === root)
        .map((session) => `${SESSION_NOTICE_KEY}${session.id}`),
    ])
    for (const notice of unread)
      if (notice.key !== null && keys.has(notice.key)) read.add(notice.id)
  }
  return { dismiss: [...dismiss], read: [...read], hide: [...hide] }
}
