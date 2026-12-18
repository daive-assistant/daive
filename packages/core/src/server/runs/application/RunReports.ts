import { isEnded, type Run, runReportMessageOf, type Session } from "@daive/sdk/contracts"
import { Effect, Layer, Semaphore, Stream, SubscriptionRef } from "effect"
import { englishReader } from "../domain/launchTexts.ts"
import { endNoticeOf } from "../domain/notices.ts"
import { dueLetters, reportedRuns } from "../domain/sessionRuns.ts"
import { LinkedSessions } from "../ports/LinkedSessions.ts"
import { RunNotices } from "../ports/RunNotices.ts"
import { RunStore } from "./RunStore.ts"

/** How long the runs are let settle before what is owed is looked at: a batch ends together. */
export const REPORT_AFTER = "2 seconds"

/** The sender of the letters of the runs, and the key of one: `runs:<id>,<id>`. */
const SENDER = "runs"
const keyOf = (runs: ReadonlyArray<string>) => `${SENDER}:${runs.join(",")}`
const runsOfKey = (key: string): ReadonlyArray<string> =>
  key.startsWith(`${SENDER}:`) ? key.slice(SENDER.length + 1).split(",") : []

/** Whether a letter `alone` of `session` will not start a turn by itself: I stopped it, or it broke. */
const holdsLetters = (session: Session) =>
  (session.stoppedAt ?? null) !== null ||
  session.status === "failed" ||
  session.status === "interrupted"

/**
 * What the runs launched from a session owe it, given: once the runs settled (`REPORT_AFTER`), the
 * ends each session is owed (`dueLetters`) go to it as one `runs` letter (`runReportMessageOf`),
 * posted through `LinkedSessions.post` (`outside` when one of them read outside text), in place of
 * the one before; a session no longer owed has its letter withdrawn. Once a letter left
 * (`LinkedSessions.sent`), its runs are `told`. When the letter will not leave alone (the session
 * is stopped, failed, interrupted or closed, or it waits for my next message), the end's notice is
 * sent here (`endNoticeOf`), once per run. What is owed lives in the runs: after a restart it is
 * posted again, and a crash between the letter and `told` may tell an end twice, never lose it.
 */
export const RunReportsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* RunStore
    const sessions = yield* LinkedSessions
    const notices = yield* RunNotices
    const english = englishReader()
    const one = yield* Semaphore.make(1)
    /** The key of the letter posted to each session, until it left or changed. */
    const posted = new Map<string, string>()
    /** The runs whose letter left, until they are marked `told`. */
    const leaving = new Set<string>()
    /** The runs whose end's notice was sent here. */
    const noticed = new Set<string>()

    /** Posts what each session is owed now, withdraws what it no longer is. */
    const pass = one.withPermits(1)(
      Effect.gen(function* () {
        const all = yield* SubscriptionRef.get(store.runs)
        const due = dueLetters([...all.values()].filter((run) => !leaving.has(run.id)))
        const held = new Map((yield* sessions.list).map((session) => [session.id, session]))
        const owed = new Set(due.map((letter) => letter.session))
        for (const session of [...posted.keys()]) {
          if (owed.has(session)) continue
          posted.delete(session)
          yield* sessions.withdraw(session, SENDER)
        }
        for (const letter of due) {
          const runs = letter.runs.flatMap((id) => {
            const run = all.get(id)
            return run === undefined ? [] : [run]
          })
          const session = held.get(letter.session)
          if (!letter.alone || session === undefined || holdsLetters(session)) {
            yield* noticeEnds(runs)
          }
          if (session === undefined) continue
          const key = keyOf(letter.runs)
          if (posted.get(letter.session) === key) continue
          posted.set(letter.session, key)
          yield* sessions.post(letter.session, {
            key,
            text: runReportMessageOf(reportedRuns(runs, english)),
            outside: runs.some((run) => run.readOutside),
            alone: letter.alone,
          })
        }
      }),
    )

    /** The notice of each end of `runs` not told yet, once per run. */
    const noticeEnds = (runs: ReadonlyArray<Run>) =>
      Effect.forEach(
        runs,
        (run) =>
          Effect.gen(function* () {
            if (noticed.has(run.id)) return
            noticed.add(run.id)
            const notice = endNoticeOf(run)
            if (notice !== null) yield* notices.notify(notice)
          }),
        { discard: true },
      )

    /** The letter `key` left for `session`: its runs are told. */
    const left = (session: string, key: string) =>
      one.withPermits(1)(
        Effect.gen(function* () {
          if (posted.get(session) === key) posted.delete(session)
          const ids = runsOfKey(key)
          for (const id of ids) leaving.add(id)
          yield* Effect.forEach(
            ids,
            (id) =>
              store
                .update(id, (run) =>
                  isEnded(run.status) && run.tell !== null ? { ...run, tell: "told" } : run,
                )
                .pipe(Effect.ignore),
            { discard: true },
          )
          for (const id of ids) leaving.delete(id)
        }),
      )

    yield* Effect.forkScoped(
      sessions.sent.pipe(
        Stream.filter(({ key }) => key.startsWith(`${SENDER}:`)),
        Stream.runForEach(({ session, key }) => left(session, key)),
      ),
    )
    // What the letters depend on: the runs launched from a session, as far as their ends go, and
    // the sessions held and those that hold their letters. Nothing else wakes the pass.
    const ofRuns = SubscriptionRef.changes(store.runs).pipe(
      Stream.map((all) =>
        [...all.values()]
          .filter((run) => run.launchedBy._tag === "Session")
          .map((run) => `${run.id}:${run.status}:${run.tell}:${run.waitingForMe}:${run.group}`)
          .join(" "),
      ),
      Stream.changes,
    )
    const ofSessions = sessions.changes.pipe(
      Stream.map((all) => all.map((session) => `${session.id}:${holdsLetters(session)}`).join(" ")),
      Stream.changes,
    )
    yield* Effect.forkScoped(
      Stream.merge(ofRuns, ofSessions).pipe(
        Stream.debounce(REPORT_AFTER),
        Stream.runForEach(() =>
          pass.pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("What the runs owe their sessions was not given.", cause),
            ),
          ),
        ),
      ),
    )
  }),
)
