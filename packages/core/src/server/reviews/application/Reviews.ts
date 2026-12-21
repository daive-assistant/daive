import { sep } from "node:path"
import {
  Annotation,
  type CheckoutDiff,
  Deny,
  linesOfText,
  numberNotes,
  PLAN_REVIEW_LENGTH_LIMIT,
  type PlanReview,
  planTextOf,
  QUOTE_LINES_LIMIT,
  REVIEW_LENGTH_LIMIT,
  REVIEW_NOTES_LIMIT,
  Refused,
  type ReviewBase,
  type ReviewDelivery,
  type ReviewNote,
  ReviewRound,
  ReviewsMessages,
  reviewHeaderLine,
  reviewMessageOf,
  type Session,
  type SessionReview,
  type Snapshot,
  type Text,
} from "@daive/sdk/contracts"
import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { Redactor } from "../../platform/index.ts"
import { HeldSessions } from "../../sessions/index.ts"
import { GitReads, GitSnapshots } from "../../workspaces/index.ts"
import { claimsOf } from "../domain/claims.ts"
import {
  anchorAt,
  type FileRead,
  fromOf,
  isPlainRelative,
  placeOf,
  refusalOfNote,
} from "../domain/notes.ts"
import {
  blockRankOf,
  blocksOfRequest,
  placedOnPlan,
  planNotesOf,
  previousPlanOf,
  waitingPlanOf,
  withoutPlanNote,
  withPlanNote,
} from "../domain/plans.ts"
import {
  nextRoundNumber,
  type ReviewFile,
  roundIdOf,
  withNote,
  withoutNote,
  withRound,
  withRoundChanged,
} from "../domain/reviewFile.ts"
import {
  type AnsweredReview,
  followsNote,
  lastAnsweredOf,
  linesMovedOf,
  openNotesOf,
  withClaims,
} from "../domain/rounds.ts"
import { ReviewStore } from "./ReviewStore.ts"

/** A file of the checkout is read whole up to 1 MiB, and one read looks at 100 files at most. */
const FILE_BYTES = 1024 * 1024
const FILES_READ = 100

/** The header of a round, as its message starts. */
const headerOf = (round: ReviewRound): string =>
  reviewHeaderLine({
    id: round.id,
    round: round.number,
    notes: round.notes.length,
    files: new Set(
      round.notes.flatMap((one) =>
        one.note.anchor._tag === "Block" ? [] : [one.note.anchor.path],
      ),
    ).size,
  })

/** Whether a message sent to `session` now starts a turn at once, rather than waiting in its queue. */
const startsAtOnce = (session: Session): boolean =>
  session.status !== "running" &&
  session.status !== "waiting" &&
  session.queued.length === 0 &&
  (session.awaitsPlace ?? null) === null

const refused = (message: Text) => new Refused({ message })

/**
 * My review of what Claude changed in a session: notes kept as a draft on the server, placed on
 * the file of today, sent in one message (`reviewMessageOf`), and what became of each round I sent.
 * A fiber reads the sessions' events: a round's message entering the conversation marks it
 * delivered, and the end of the turn after it marks it answered.
 */
export class Reviews extends Context.Service<
  Reviews,
  {
    readonly read: (session: string, base: ReviewBase) => Effect.Effect<SessionReview, Refused>
    readonly saveNote: (session: string, note: Annotation) => Effect.Effect<void, Refused>
    readonly removeNote: (session: string, note: string) => Effect.Effect<void, Refused>
    readonly saveSummary: (session: string, text: string) => Effect.Effect<void, Refused>
    readonly discard: (session: string) => Effect.Effect<void, Refused>
    readonly send: (
      session: string,
      base: ReviewBase,
      tree: string | null,
    ) => Effect.Effect<ReviewRound, Refused>
    readonly restore: (session: string, round: string) => Effect.Effect<void, Refused>
    /** Marks `tree`, what the page showed, as my last look at `session`'s changes. */
    readonly markSeen: (session: string, tree: string) => Effect.Effect<void, Refused>
    /**
     * Settles note `n` of the delivered round `round`: resolved, reopened (a new note of the
     * draft follows it, on the lines of today, with `reply` or its own words), or open again.
     */
    readonly settle: (
      session: string,
      round: string,
      n: number,
      state: "resolved" | "reopened" | "open",
      reply: string | undefined,
    ) => Effect.Effect<void, Refused>
    /**
     * The last round of each session held that Claude answered and that has notes I did not
     * settle: what the desk tells. At once, then on every change.
     */
    readonly answered: Stream.Stream<ReadonlyArray<AnsweredReview>>
    /** My notes on the plan `request` waits on, placed on its blocks, and my last round on another. */
    readonly readPlan: (session: string, request: string) => Effect.Effect<PlanReview, Refused>
    /** Answers the plan `request` with `Deny`, its reason my notes and `reply`; never allows it. */
    readonly sendPlan: (
      session: string,
      request: string,
      reply: string,
    ) => Effect.Effect<ReviewRound, Refused>
  }
>()("@daive/core/server/reviews/Reviews") {
  static readonly layer = Layer.effect(
    Reviews,
    Effect.gen(function* () {
      const sessions = yield* HeldSessions
      const git = yield* GitReads
      const snapshots = yield* GitSnapshots
      const store = yield* ReviewStore
      const fs = yield* FileSystem.FileSystem
      const redactor = yield* Redactor
      /** What the desk tells of each session's review, by session. */
      const desk = yield* SubscriptionRef.make<ReadonlyMap<string, AnsweredReview>>(new Map())

      /** The rounds whose sending is under way: they are `queued` until it ends. */
      const sending = new Set<string>()
      /**
       * The rounds sent while their session did nothing: they entered the conversation at once,
       * and what Claude found then is what they were placed on. One sent while a turn worked is
       * placed again when it enters (what Claude changed before reading it is no answer).
       */
      const atOnce = new Set<string>()
      const locks = new Map<string, Semaphore.Semaphore>()
      const lockOf = (session: string) => {
        const known = locks.get(session)
        if (known !== undefined) return known
        const made = Semaphore.makeUnsafe(1)
        locks.set(session, made)
        return made
      }

      /** The snapshots each session's page was shown lately, by tree: what `seen` keeps of one. */
      const shown = new Map<string, Map<string, Snapshot>>()
      const SHOWN_KEPT = 8
      const remember = (session: string, snapshot: Snapshot) => {
        const known = shown.get(session) ?? new Map<string, Snapshot>()
        known.delete(snapshot.tree)
        known.set(snapshot.tree, snapshot)
        while (known.size > SHOWN_KEPT) known.delete(known.keys().next().value ?? "")
        shown.set(session, known)
      }

      /** The checkout of `root` now, in the session's store; `null` when it could not be taken. */
      const takeNow = (id: string, root: string) =>
        snapshots.take(root, id).pipe(
          Effect.map((snapshot): Snapshot | null => snapshot),
          Effect.catchCause((cause) =>
            Effect.as(Effect.logWarning("A snapshot of a checkout was not taken", cause), null),
          ),
        )

      /**
       * The snapshot of `tree`, a page showed: the one taken, or one rebuilt from the tree when the
       * store still holds it (Daive restarted since); `null` when it holds it no longer.
       */
      const snapshotOf = (id: string, root: string, tree: string) =>
        Effect.gen(function* () {
          const known = shown.get(id)?.get(tree)
          if (known !== undefined && known.root === root) return known
          if (!(yield* snapshots.has(root, id, tree))) return null
          const at = yield* Clock.currentTimeMillis
          return { tree, head: null, root, at, skipped: 0 } satisfies Snapshot
        })

      /** Whether HEAD moved off the commit `from`: rebased, or another branch. */
      const rewrittenSince = (id: string, root: string, from: string | null, to: string | null) =>
        from === null || to === null || from === to
          ? Effect.succeed(false)
          : snapshots
              .run(root, id, ["merge-base", "--is-ancestor", from, to], { okExitCodes: [0, 1] })
              .pipe(
                Effect.map((out) => out.exitCode !== 0),
                Effect.orElseSucceed(() => true),
              )

      /** The checkout the session works in: its top, where git's paths start from. */
      const rootOf = (session: Session) =>
        Effect.gen(function* () {
          const root = yield* git.root(session.worktree?.path ?? session.cwd)
          if (root === null) return yield* refused(ReviewsMessages.text("notRepository"))
          return root
        })

      /** Reads files of the checkout at `root`, each once, 100 at most, never outside it. */
      const readerOf = (root: string) =>
        Effect.gen(function* () {
          const realRoot = yield* fs.realPath(root).pipe(Effect.orElseSucceed(() => root))
          const inside = (real: string) => real === realRoot || real.startsWith(`${realRoot}${sep}`)
          const known = new Map<string, FileRead>()
          const unread = (key: "tooLarge" | "unreadable" | "outside" | "tooMany"): FileRead => ({
            _tag: "Unread",
            reason: ReviewsMessages.text(`unread.${key}`),
          })
          const readFresh = (path: string): Effect.Effect<FileRead> =>
            Effect.gen(function* () {
              if (!isPlainRelative(path)) return unread("outside")
              if (known.size >= FILES_READ) return unread("tooMany")
              const absolute = `${root}/${path}`
              const info = yield* Effect.result(fs.stat(absolute))
              if (info._tag === "Failure") {
                return info.failure.reason._tag === "NotFound"
                  ? { _tag: "Missing" as const }
                  : unread("unreadable")
              }
              const real = yield* Effect.option(fs.realPath(absolute))
              if (real._tag === "None") return unread("unreadable")
              if (!inside(real.value)) return unread("outside")
              if (info.success.type !== "File") return unread("unreadable")
              if (Number(info.success.size) > FILE_BYTES) return unread("tooLarge")
              const text = yield* Effect.option(fs.readFileString(absolute))
              return text._tag === "None"
                ? unread("unreadable")
                : { _tag: "Lines" as const, lines: linesOfText(text.value) }
            })
          return (path: string): Effect.Effect<FileRead> =>
            Effect.gen(function* () {
              const cached = known.get(path)
              if (cached !== undefined) return cached
              const read = yield* readFresh(path)
              known.set(path, read)
              return read
            })
        })

      /** Whether a path names a place inside the checkout, a file to come or gone included. */
      const insideCheckout = (root: string, path: string) =>
        Effect.gen(function* () {
          if (!isPlainRelative(path)) return false
          const realRoot = yield* fs.realPath(root).pipe(Effect.orElseSucceed(() => root))
          // The closest existing folder of the path (or the path itself) decides.
          const parts = path.split("/")
          for (let length = parts.length; length >= 0; length--) {
            const at = [root, ...parts.slice(0, length)].join("/")
            const real = yield* Effect.option(fs.realPath(at))
            if (real._tag === "Some") {
              return real.value === realRoot || real.value.startsWith(`${realRoot}${sep}`)
            }
          }
          return false
        })

      /** How far a round got, from its file and what the session holds now. */
      const deliveryOf = (round: ReviewRound, session: Session): ReviewDelivery => {
        if (round.deliveredAt !== null) return "delivered"
        if (sending.has(round.id)) return "queued"
        const header = headerOf(round)
        return session.queued.some((message) => message.text.includes(header)) ? "queued" : "lost"
      }

      const held = (id: string) => sessions.get(id)

      const fileOf = (id: string) =>
        Effect.gen(function* () {
          yield* held(id)
          return yield* store.fileOf(id)
        })

      /** The draft's notes placed on the files of today, and the files' order the page shows. */
      const placed = (
        notes: ReadonlyArray<Annotation>,
        read: (path: string) => Effect.Effect<FileRead>,
      ) =>
        Effect.forEach(notes, (note) =>
          Effect.gen(function* () {
            const file: FileRead =
              note.anchor._tag === "Block" ? { _tag: "Missing" } : yield* read(note.anchor.path)
            return { note, place: placeOf(note.anchor, file), file }
          }),
        )

      /** Where the changes against `base` start from: my last look, the start, or neither. */
      const baseOf = (root: string, content: ReviewFile, base: ReviewBase) => {
        const seen = content.seen?.root === root ? content.seen : null
        const start = content.baseline?.root === root ? content.baseline : null
        const from = base === "seen" && seen !== null ? seen : start
        const used = from === null ? null : from === seen ? ("seen" as const) : ("start" as const)
        return { from, used }
      }

      /**
       * The changes of `root` against `base`: since the start of the session ("all") or my last
       * look ("seen", the start when I never looked), from a snapshot of now. Against HEAD when
       * there is no start, or when a snapshot cannot be read.
       */
      const changesOf = (id: string, root: string, content: ReviewFile, base: ReviewBase) =>
        Effect.gen(function* () {
          const now = yield* takeNow(id, root)
          if (now !== null) remember(id, now)
          const { from, used } = baseOf(root, content, base)
          if (now !== null && from !== null && used !== null) {
            const diff = yield* Effect.option(snapshots.diff(root, id, from.tree, now.tree))
            if (diff._tag === "Some") {
              return {
                base: {
                  used,
                  at: from.at,
                  rewritten: yield* rewrittenSince(id, root, from.head, now.head),
                },
                now,
                diff: diff.value,
              }
            }
          }
          const diff: CheckoutDiff = yield* git.diff(root, {})
          return { base: { used: "head" as const, at: null, rewritten: false }, now, diff }
        })

      const read = Effect.fn("reviews.Reviews.read")(function* (id: string, base: ReviewBase) {
        const session = yield* held(id)
        const root = yield* rootOf(session)
        const content = yield* (yield* store.fileOf(id)).read
        const changes = yield* changesOf(id, root, content, base)
        const reader = yield* readerOf(root)
        const draft = yield* placed(content.draft.notes, reader)
        // A round on a plan is told on the plan's card, not in the Changes tab.
        const onChanges = content.rounds.filter((round) => round.kind === "changes")
        const rounds = yield* Effect.forEach(onChanges.toReversed(), (round) =>
          Effect.gen(function* () {
            const delivery = deliveryOf(round, session)
            const now: Record<
              string,
              { place: ReturnType<typeof placeOf>; fileChanged: boolean | null }
            > = {}
            if (delivery === "delivered") {
              // What changed since Claude got it, when both ends were taken.
              const changed =
                round.tree === null || changes.now === null
                  ? null
                  : yield* snapshots
                      .changedFiles(root, id, round.tree, changes.now.tree)
                      .pipe(Effect.orElseSucceed(() => null))
              for (const one of round.notes) {
                if (one.settled !== null) continue
                const anchor = one.from
                const place =
                  anchor === null
                    ? ({ _tag: "Gone" } as const)
                    : placeOf(
                        anchor,
                        anchor._tag === "Block" ? { _tag: "Missing" } : yield* reader(anchor.path),
                      )
                const path = one.note.anchor._tag === "Block" ? null : one.note.anchor.path
                now[String(one.n)] = {
                  place,
                  fileChanged: changed === null || path === null ? null : changed.has(path),
                }
              }
            }
            return { round, delivery, now }
          }),
        )
        return {
          base: changes.base,
          tree: changes.now?.tree ?? null,
          skipped: changes.now?.skipped ?? 0,
          diff: changes.diff,
          draft: {
            notes: draft.map(({ note, place }) => ({ note, place })),
            summary: content.draft.summary,
          },
          rounds,
        }
      })

      /** The plan `request` of `session` while it waits; refused once it no longer does. */
      const waitingPlan = (session: Session, request: string) => {
        const plan = waitingPlanOf(session.pending, request)
        return plan === null ? refused(ReviewsMessages.text("planGone")) : Effect.succeed(plan)
      }

      /** A note on a block of the plan that waits: no checkout needed, a session without one has plans. */
      const savePlanNote = (id: string, session: Session, note: Annotation) =>
        Effect.gen(function* () {
          if (note.anchor._tag !== "Block") return
          if (note.suggestion !== null) {
            return yield* refused(ReviewsMessages.text("suggestionNewOnly"))
          }
          yield* waitingPlan(session, note.anchor.request)
          const file = yield* store.fileOf(id)
          const request = note.anchor.request
          yield* lockOf(id).withPermits(1)(
            Effect.gen(function* () {
              const notes = planNotesOf(yield* file.read, request)
              const isNew = !notes.some((one) => one.id === note.id)
              if (isNew && notes.length >= REVIEW_NOTES_LIMIT) {
                return yield* refused(
                  ReviewsMessages.text("tooManyNotes", { count: notes.length + 1 }),
                )
              }
              yield* file.update((content) => withPlanNote(content, note))
            }),
          )
        })

      const readPlan = Effect.fn("reviews.Reviews.readPlan")(function* (
        id: string,
        request: string,
      ) {
        const session = yield* held(id)
        const content = yield* (yield* store.fileOf(id)).read
        const plan = waitingPlanOf(session.pending, request)
        return {
          notes:
            plan === null
              ? []
              : placedOnPlan(planNotesOf(content, request), blocksOfRequest(plan)).map(
                  ({ note, place }) => ({ note, place }),
                ),
          previous: previousPlanOf(content, request),
        } satisfies PlanReview
      })

      const sendPlan = Effect.fn("reviews.Reviews.sendPlan")(function* (
        id: string,
        request: string,
        reply: string,
      ) {
        return yield* lockOf(id).withPermits(1)(
          Effect.gen(function* () {
            const session = yield* held(id)
            const plan = yield* waitingPlan(session, request)
            const file = yield* store.fileOf(id)
            const content = yield* file.read
            const notes = planNotesOf(content, request)
            if (notes.length === 0) return yield* refused(ReviewsMessages.text("nothingToSend"))
            if (notes.length > REVIEW_NOTES_LIMIT) {
              return yield* refused(ReviewsMessages.text("tooManyNotes", { count: notes.length }))
            }
            // In the order of the plan's blocks; a note whose block is gone comes last.
            const placed = placedOnPlan(notes, blocksOfRequest(plan))
              .map((one, index) => ({ ...one, index }))
              .toSorted((a, b) => blockRankOf(a.place) - blockRankOf(b.place) || a.index - b.index)
              .map((one, index) => ({ n: index + 1, note: one.note, place: one.place }))
            const roundId = roundIdOf(crypto.getRandomValues(new Uint8Array(10)))
            const number = nextRoundNumber(content)
            const summary = reply.trim()
            const text = reviewMessageOf({
              id: roundId,
              round: number,
              summary,
              notes: placed,
              kind: "plan",
            })
            if (text.length > PLAN_REVIEW_LENGTH_LIMIT) {
              return yield* refused(ReviewsMessages.text("planTooLong", { length: text.length }))
            }
            // The answer first: refused, nothing is written and the notes stay on the plan.
            yield* sessions.answer(id, request, new Deny({ reason: text }))
            const at = yield* Clock.currentTimeMillis
            const round = new ReviewRound({
              id: roundId,
              number,
              kind: "plan",
              summary,
              notes: placed.map(
                (one): ReviewNote => ({
                  n: one.n,
                  note: one.note,
                  from: one.place._tag === "Gone" ? null : one.note.anchor,
                  claim: null,
                  settled: null,
                }),
              ),
              sentAt: at,
              deliveredAt: at,
              answeredAt: null,
              restoredAt: null,
              tree: null,
              plan: planTextOf(plan.input),
            })
            yield* file.update((before) => ({ ...withRound(before, round), plan: null }))
            return round
          }),
        )
      })

      const saveNote = Effect.fn("reviews.Reviews.saveNote")(function* (
        id: string,
        note: Annotation,
      ) {
        const session = yield* held(id)
        if (note.anchor._tag === "Block") return yield* savePlanNote(id, session, note)
        const refusal = refusalOfNote(note)
        if (refusal !== null) return yield* refused(refusal)
        const root = yield* rootOf(session)
        if (!(yield* insideCheckout(root, note.anchor.path))) {
          return yield* refused(ReviewsMessages.text("outsideFolder"))
        }
        const file = yield* store.fileOf(id)
        yield* lockOf(id).withPermits(1)(
          Effect.gen(function* () {
            const { draft } = yield* file.read
            const isNew = !draft.notes.some((one) => one.id === note.id)
            if (isNew && draft.notes.length >= REVIEW_NOTES_LIMIT) {
              return yield* refused(
                ReviewsMessages.text("tooManyNotes", { count: draft.notes.length + 1 }),
              )
            }
            yield* file.update((content) => withNote(content, note))
          }),
        )
      })

      const changeDraft = (id: string, change: (content: ReviewFile) => ReviewFile) =>
        Effect.gen(function* () {
          const file = yield* fileOf(id)
          yield* lockOf(id).withPermits(1)(file.update(change))
        })

      /**
       * The files in the order the page listed them: the changes against `base` up to `tree`, what
       * it showed; against HEAD when it showed no tree or that diff cannot be read.
       */
      const shownPaths = (
        id: string,
        root: string,
        content: ReviewFile,
        base: ReviewBase,
        tree: string | null,
      ) =>
        Effect.gen(function* () {
          const { from } = baseOf(root, content, base)
          if (tree !== null && from !== null) {
            const shown = yield* Effect.option(snapshots.changedFiles(root, id, from.tree, tree))
            if (shown._tag === "Some") return [...shown.value]
          }
          const diff = yield* git.diff(root, {})
          return diff.files.map((one) => one.path)
        })

      const send = Effect.fn("reviews.Reviews.send")(function* (
        id: string,
        base: ReviewBase,
        tree: string | null,
      ) {
        return yield* lockOf(id).withPermits(1)(
          Effect.gen(function* () {
            const session = yield* held(id)
            const file = yield* store.fileOf(id)
            const content = yield* file.read
            const { notes, summary } = content.draft
            if (notes.length === 0 && summary.trim() === "") {
              return yield* refused(ReviewsMessages.text("nothingToSend"))
            }
            if (notes.length > REVIEW_NOTES_LIMIT) {
              return yield* refused(ReviewsMessages.text("tooManyNotes", { count: notes.length }))
            }
            const root = yield* rootOf(session)
            const reader = yield* readerOf(root)
            const places = yield* placed(notes, reader)
            const numbered = numberNotes(places, yield* shownPaths(id, root, content, base, tree))
            const bytes = crypto.getRandomValues(new Uint8Array(10))
            const roundId = roundIdOf(bytes)
            const number = nextRoundNumber(content)
            const text = reviewMessageOf({ id: roundId, round: number, summary, notes: numbered })
            if (text.length > REVIEW_LENGTH_LIMIT) {
              return yield* refused(ReviewsMessages.text("tooLong", { length: text.length }))
            }
            // What the page showed becomes my last look; what Claude gets is the checkout now,
            // when it reads it at once (else when it enters the conversation).
            const seen = tree === null ? null : yield* snapshotOf(id, root, tree)
            const atOnceNow = startsAtOnce(session)
            const got = atOnceNow ? yield* takeNow(id, root) : null
            const sentAt = yield* Clock.currentTimeMillis
            const round = new ReviewRound({
              id: roundId,
              number,
              kind: "changes",
              summary,
              notes: numbered.map(
                (one): ReviewNote => ({
                  n: one.n,
                  note: one.note,
                  from: fromOf(one.note.anchor, one.place, one.file),
                  claim: null,
                  settled: null,
                }),
              ),
              sentAt,
              deliveredAt: null,
              answeredAt: null,
              restoredAt: null,
              tree: got?.tree ?? null,
              plan: null,
            })
            if (atOnceNow) atOnce.add(roundId)
            sending.add(roundId)
            // One write: the round, the draft emptied. Should the session refuse it, the round
            // stays, lost, and a click puts its notes back in the draft.
            yield* file.update((before) => ({
              ...withRound(before, round),
              draft: { notes: [], summary: "" },
              seen: seen ?? before.seen,
            }))
            yield* sessions
              .send(id, text, { by: "me" })
              .pipe(Effect.ensuring(Effect.sync(() => sending.delete(roundId))))
            return round
          }),
        )
      })

      const restore = Effect.fn("reviews.Reviews.restore")(function* (id: string, roundId: string) {
        const session = yield* held(id)
        const file = yield* store.fileOf(id)
        yield* lockOf(id).withPermits(1)(
          Effect.gen(function* () {
            const content = yield* file.read
            const round = content.rounds.find((one) => one.id === roundId)
            if (round === undefined) return yield* refused(ReviewsMessages.text("roundUnknown"))
            const delivery = deliveryOf(round, session)
            if (delivery === "delivered") {
              return yield* refused(ReviewsMessages.text("roundDelivered"))
            }
            if (delivery === "queued") return yield* refused(ReviewsMessages.text("roundQueued"))
            if (round.restoredAt !== null) return
            const at = yield* Clock.currentTimeMillis
            yield* file.update((before) => {
              const kept = new Set(before.draft.notes.map((note) => note.id))
              const back = round.notes.map((one) => one.note).filter((note) => !kept.has(note.id))
              const restored = withRoundChanged(
                before,
                roundId,
                (one) => new ReviewRound({ ...one, restoredAt: at }),
              )
              return {
                ...restored,
                draft: {
                  notes: [...before.draft.notes, ...back],
                  summary: before.draft.summary === "" ? round.summary : before.draft.summary,
                },
              }
            })
          }),
        )
      })

      /** A message of mine entered the conversation of `id`: the round it is, if one, is delivered. */
      const delivered = (id: string, text: string, at: number) =>
        Effect.gen(function* () {
          if (!text.includes("<review id=") || !(yield* store.has(id))) return
          const file = yield* store.fileOf(id)
          const content = yield* file.read
          const round = content.rounds.find(
            (one) => one.deliveredAt === null && text.includes(headerOf(one)),
          )
          if (round === undefined) return
          // Placed again on what Claude finds now, when it waited behind a turn.
          let notes = round.notes
          let tree = round.tree
          if (!atOnce.has(round.id)) {
            const session = yield* Effect.option(held(id))
            const root =
              session._tag === "None" ? null : yield* Effect.option(rootOf(session.value))
            if (root !== null && root._tag === "Some") {
              const reader = yield* readerOf(root.value)
              notes = yield* Effect.forEach(round.notes, (one) =>
                Effect.gen(function* () {
                  const anchor = one.note.anchor
                  const read: FileRead =
                    anchor._tag === "Block" ? { _tag: "Missing" } : yield* reader(anchor.path)
                  return { ...one, from: fromOf(anchor, placeOf(anchor, read), read) }
                }),
              )
              tree = (yield* takeNow(id, root.value))?.tree ?? null
            }
          }
          atOnce.delete(round.id)
          yield* lockOf(id).withPermits(1)(
            file.update((before) =>
              withRoundChanged(
                before,
                round.id,
                (one) => new ReviewRound({ ...one, notes, tree, deliveredAt: at }),
              ),
            ),
          )
        })

      /** A turn of `id` ended: the last round delivered before it and not answered yet is answered. */
      const answered = (id: string, at: number) =>
        Effect.gen(function* () {
          if (!(yield* store.has(id))) return
          const file = yield* store.fileOf(id)
          const content = yield* file.read
          const round = content.rounds.findLast(
            (one) => one.deliveredAt !== null && one.answeredAt === null && one.deliveredAt <= at,
          )
          if (round === undefined) return
          yield* lockOf(id).withPermits(1)(
            file.update((before) =>
              withRoundChanged(
                before,
                round.id,
                (one) => new ReviewRound({ ...one, answeredAt: one.answeredAt ?? at }),
              ),
            ),
          )
          yield* refreshDesk(id)
        })

      /**
       * What the desk tells of the review of `id`: its last round answered, when notes of it are
       * open, with how many of those have lines that moved since Claude got them; `null` otherwise.
       */
      const deskOf = (id: string) =>
        Effect.gen(function* () {
          if (!(yield* store.has(id))) return null
          const content = yield* (yield* store.fileOf(id)).read
          const round = lastAnsweredOf(content)
          if (round === null || round.answeredAt === null) return null
          const open = openNotesOf(round)
          if (open.length === 0) return null
          const session = yield* Effect.option(held(id))
          const root = session._tag === "None" ? null : yield* Effect.option(rootOf(session.value))
          let changed = 0
          if (root !== null && root._tag === "Some") {
            const reader = yield* readerOf(root.value)
            for (const one of open) {
              const { from } = one
              const read: FileRead =
                from === null || from._tag === "Block"
                  ? { _tag: "Missing" }
                  : yield* reader(from.path)
              const place = from === null ? ({ _tag: "Gone" } as const) : placeOf(from, read)
              if (linesMovedOf(from, place) === true) changed++
            }
          }
          return {
            session: id,
            id: round.id,
            round: round.number,
            answeredAt: round.answeredAt,
            open: open.length,
            changed,
          } satisfies AnsweredReview
        })

      /** Reads again what the desk tells of the review of `id`. */
      const refreshDesk = (id: string) =>
        deskOf(id).pipe(
          Effect.flatMap((line) =>
            SubscriptionRef.update(desk, (before) => {
              const next = new Map(before)
              if (line === null) next.delete(id)
              else next.set(id, line)
              return next
            }),
          ),
          Effect.catchCause((cause) =>
            Effect.logWarning("What the desk tells of a review was not read", cause),
          ),
        )

      /**
       * Claude said something in `id`: its claims on the notes of the last round it got (`#2:
       * done`) are kept, the last word winning, its words scrubbed of every secret first.
       */
      const claimed = (id: string, text: string, at: number) =>
        Effect.gen(function* () {
          const found = claimsOf(text)
          if (found.size === 0 || !(yield* store.has(id))) return
          const scrub = yield* redactor.scrubber
          const claims = new Map(
            [...found].map(([n, claim]) => [n, { ...claim, words: scrub(claim.words) }] as const),
          )
          const file = yield* store.fileOf(id)
          yield* lockOf(id).withPermits(1)(
            Effect.gen(function* () {
              const before = yield* file.read
              if (withClaims(before, claims, at) === before) return
              yield* file.update((content) => withClaims(content, claims, at))
            }),
          )
        })

      yield* Effect.forkScoped(
        Stream.runForEach(sessions.events, ({ sessionId, entry }) => {
          // A conversation rebuilt from Claude Code's transcript tells nothing new.
          if (entry.rebuilt === true) return Effect.void
          const { event } = entry
          const handled =
            event._tag === "UserMessage"
              ? delivered(sessionId, event.text, entry.at)
              : event._tag === "AssistantText"
                ? claimed(sessionId, event.text, entry.at)
                : event._tag === "TurnFinished"
                  ? answered(sessionId, entry.at)
                  : Effect.void
          return handled.pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("A review could not follow its session", cause),
            ),
          )
        }),
      )

      // The files of sessions long gone go; what the desk tells is read for those held. First, the
      // snapshots of the sessions no longer held: only the stores the reviews own (a key with a
      // review's file, read before that file may go) are swept, since `GitSnapshots` is shared and
      // another context's keys (`radar-<workspace>`) are its own to forget.
      yield* Effect.forkScoped(
        Effect.gen(function* () {
          const all = yield* sessions.list
          const held = new Set(all.map((one) => one.id))
          for (const key of yield* snapshots.keys) {
            if (!held.has(key) && (yield* store.has(key))) yield* snapshots.forget(key)
          }
          yield* store.sweep(held)
          yield* Effect.forEach(all, (one) => refreshDesk(one.id), { discard: true })
        }).pipe(Effect.ignore),
      )

      const settle = Effect.fn("reviews.Reviews.settle")(function* (
        id: string,
        roundId: string,
        n: number,
        state: "resolved" | "reopened" | "open",
        reply: string | undefined,
      ) {
        const session = yield* held(id)
        const file = yield* store.fileOf(id)
        yield* lockOf(id).withPermits(1)(
          Effect.gen(function* () {
            const content = yield* file.read
            const round = content.rounds.find((one) => one.id === roundId)
            if (round === undefined) return yield* refused(ReviewsMessages.text("roundUnknown"))
            if (round.deliveredAt === null) {
              return yield* refused(ReviewsMessages.text("roundNotDelivered"))
            }
            const note = round.notes.find((one) => one.n === n)
            if (note === undefined) return yield* refused(ReviewsMessages.text("noteUnknown"))
            const at = yield* Clock.currentTimeMillis
            const dropFollower = (draft: ReviewFile["draft"]) => ({
              ...draft,
              notes: draft.notes.filter((one) => !followsNote(one, round.number, n)),
            })
            if (state === "open") {
              yield* file.update((before) => ({
                ...withRoundChanged(
                  before,
                  roundId,
                  (one) =>
                    new ReviewRound({
                      ...one,
                      notes: one.notes.map((it) => (it.n === n ? { ...it, settled: null } : it)),
                    }),
                ),
                draft: dropFollower(before.draft),
              }))
              return
            }
            if (state === "reopened" && note.note.anchor._tag === "Block") {
              return yield* refused(ReviewsMessages.text("planNote"))
            }
            // Where its lines are now: frozen in the round, and the anchor of a reopened note.
            const { from } = note
            let read: FileRead = { _tag: "Missing" }
            if (from !== null && from._tag !== "Block") {
              const root = yield* rootOf(session)
              read = yield* (yield* readerOf(root))(from.path)
            }
            const placement = from === null ? ({ _tag: "Gone" } as const) : placeOf(from, read)
            const settled = { state, at, placement }
            let follower: Annotation | null = null
            if (state === "reopened") {
              const anchor =
                from !== null &&
                from._tag === "Lines" &&
                from.side === "new" &&
                read._tag === "Lines" &&
                (placement._tag === "Here" || placement._tag === "Changed")
                  ? anchorAt(
                      from.path,
                      read.lines,
                      placement.start,
                      Math.min(placement.end, placement.start + QUOTE_LINES_LIMIT - 1),
                    )
                  : note.note.anchor
              const words = reply?.trim() ?? ""
              follower = new Annotation({
                id: crypto.randomUUID().replaceAll("-", "").slice(0, 20),
                anchor,
                body: words === "" ? note.note.body : words,
                suggestion: null,
                follows: { round: round.number, n },
                createdAt: at,
                updatedAt: at,
              })
              const kept = content.draft.notes.filter((one) => !followsNote(one, round.number, n))
              if (kept.length >= REVIEW_NOTES_LIMIT) {
                return yield* refused(
                  ReviewsMessages.text("tooManyNotes", { count: kept.length + 1 }),
                )
              }
            }
            yield* file.update((before) => {
              const draft = dropFollower(before.draft)
              return {
                ...withRoundChanged(
                  before,
                  roundId,
                  (one) =>
                    new ReviewRound({
                      ...one,
                      notes: one.notes.map((it) => (it.n === n ? { ...it, settled } : it)),
                    }),
                ),
                draft: follower === null ? draft : { ...draft, notes: [...draft.notes, follower] },
              }
            })
          }),
        )
        yield* refreshDesk(id)
      })

      const markSeen = Effect.fn("reviews.Reviews.markSeen")(function* (id: string, tree: string) {
        const session = yield* held(id)
        const root = yield* rootOf(session)
        const snapshot = yield* snapshotOf(id, root, tree)
        if (snapshot === null) return yield* refused(ReviewsMessages.text("treeUnknown"))
        const file = yield* store.fileOf(id)
        yield* lockOf(id).withPermits(1)(file.update((content) => ({ ...content, seen: snapshot })))
      })

      // The store of a session's snapshots goes once the session is no longer held.
      yield* Effect.forkScoped(
        Effect.gen(function* () {
          const all = new Set((yield* sessions.list).map((one) => one.id))
          let before = all
          yield* Stream.runForEach(sessions.changes, (list) =>
            Effect.gen(function* () {
              const now = new Set(list.map((one) => one.id))
              for (const id of before) {
                if (!now.has(id)) {
                  shown.delete(id)
                  yield* SubscriptionRef.update(desk, (lines) => {
                    if (!lines.has(id)) return lines
                    const next = new Map(lines)
                    next.delete(id)
                    return next
                  })
                  yield* snapshots.forget(id)
                }
              }
              before = now
            }),
          )
        }).pipe(Effect.ignore),
      )

      return Reviews.of({
        read,
        markSeen,
        settle,
        answered: SubscriptionRef.changes(desk).pipe(Stream.map((lines) => [...lines.values()])),
        saveNote,
        removeNote: Effect.fn("reviews.Reviews.removeNote")(function* (id: string, note: string) {
          yield* changeDraft(id, (content) => withoutPlanNote(withoutNote(content, note), note))
        }),
        saveSummary: Effect.fn("reviews.Reviews.saveSummary")(function* (id: string, text: string) {
          yield* changeDraft(id, (content) => ({
            ...content,
            draft: { ...content.draft, summary: text },
          }))
        }),
        discard: Effect.fn("reviews.Reviews.discard")(function* (id: string) {
          yield* changeDraft(id, (content) => ({ ...content, draft: { notes: [], summary: "" } }))
        }),
        send,
        restore,
        readPlan,
        sendPlan,
      })
    }),
  )
}
