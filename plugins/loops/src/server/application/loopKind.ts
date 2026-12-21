import {
  type ActionDef,
  type CheckRound,
  contextTokensOf,
  fenceUntrusted,
  type InputSpec,
  issueText,
  literal,
  modeAtMost,
  PermissionMode,
  SessionKindMessages,
  type SessionSummary,
  type Text,
  type Trust,
} from "@daive/sdk/contracts"
import {
  type ActionKind,
  Catalog,
  type OwnSession,
  RunFailed,
  type RunScope,
  type RunSessionSpec,
  Sessions,
} from "@daive/sdk/server"
import {
  Clock,
  Effect,
  Fiber,
  FileSystem,
  Option,
  Queue,
  Ref,
  Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { LoopsMessages } from "../../messages.ts"
import { LOOP_LIMITS } from "../../shared/limits.ts"
import {
  isPlan,
  LOOP_INPUTS,
  type LoopPlan,
  type LoopRun,
  lastRoundOf,
  type Measure,
  markOf,
  type Next,
  nextOf,
  planOf,
  type Round,
  stoppedError,
  withGoOn,
  withRound,
  withWords,
} from "../../shared/loop.ts"
import { LoopsPlugin } from "../../shared/plugin.ts"
import { measuredValue, untilText } from "../../shared/until.ts"
import { advanceFollow, type Follow, followFrom, roundLabel } from "../domain/follow.ts"
import {
  firstMessage,
  type Goal,
  INSTRUCTIONS,
  namedValue,
  nextMessage,
  ROUND_RESULT,
  roundWordsOf,
} from "../domain/roundText.ts"
import { type CheckAnswer, LoopRuns, type Order, type Waiting } from "./LoopRuns.ts"

/** The kind of action this plugin brings, global and singular: a loop's subject is `loop:new`. */
export const LOOP_KIND = "loop"

const t = LoopsMessages.text

/** The modes a loop's session offers, as the core's `session:new` lists them. */
const MODES: ReadonlyArray<PermissionMode> = ["default", "acceptEdits", "plan", "auto"]

const isMode = Schema.is(PermissionMode)

const input = (spec: InputSpec): InputSpec => spec

/** The one action of the kind: Claude starts over until a check I chose says it is done. */
export const LOOP_DEF: ActionDef = {
  name: "new",
  label: t("label"),
  description: t("description"),
  inputs: [
    input({
      name: "goal",
      type: "text",
      label: t("input.goal"),
      help: t("input.goal.help"),
      required: true,
      multiline: true,
    }),
    input({
      name: "check",
      type: "string",
      label: t("input.check"),
      help: t("input.check.help"),
      required: false,
    }),
    input({
      name: "until",
      type: "string",
      label: t("input.until"),
      help: t("input.until.help"),
      required: false,
    }),
    input({
      name: "every",
      type: "number",
      label: t("input.every"),
      help: t("input.every.help"),
      required: false,
    }),
    input({
      name: "rounds",
      type: "number",
      label: t("input.rounds"),
      help: t("input.rounds.help"),
      required: false,
      default: LOOP_INPUTS.rounds.default,
      more: true,
    }),
    input({
      name: "hours",
      type: "number",
      label: t("input.hours"),
      help: t("input.hours.help"),
      required: false,
      default: LOOP_INPUTS.hours.default,
      more: true,
    }),
    input({
      name: "dollars",
      type: "number",
      label: t("input.dollars"),
      help: t("input.dollars.help"),
      required: false,
      default: LOOP_INPUTS.dollars.default,
      more: true,
    }),
    input({
      name: "mode",
      type: { choice: [...MODES] },
      label: t("input.mode"),
      required: false,
      default: "acceptEdits",
      choiceLabels: Object.fromEntries(
        MODES.map((mode) => [mode, SessionKindMessages.text(`input.mode.${mode}`)]),
      ),
      more: true,
    }),
    input({
      name: "isolated",
      type: "boolean",
      label: t("input.isolated"),
      help: t("input.isolated.help"),
      required: false,
      default: false,
      more: true,
    }),
  ],
  outputs: [
    {
      name: "rounds",
      type: "number",
      label: t("out.rounds"),
      description: "How many rounds it took.",
    },
    {
      name: "value",
      type: "number",
      label: t("out.value"),
      required: false,
      description: "The last number the check gave.",
    },
  ],
  // A workspace, or anything: the copy, when it has one, is named after the target.
  bindings: [{ kind: "workspace" }, { kind: "*" }],
  placement: { _tag: "Isolated", when: "isolated" },
  effects: "local",
  issues: [],
}

/** A measure and the end of what the check printed. */
export interface Measured {
  readonly measure: Measure
  readonly tail: string
}

/**
 * What one round of `scope.check` says, read: `Exited` gives the exit, `TimedOut` and `NotStarted`
 * give `why`, `null` (I said no) gives `refused`. The value is read in what it wrote out, then in
 * what it wrote as errors; the tail keeps the last `tailChars` of both. Pure.
 */
export const measuredOf = (
  plan: LoopPlan,
  round: CheckRound | null,
  at: number,
  ms: number,
): Measured => {
  const attempt = round?.attempts[0]
  if (round === null || attempt === undefined) {
    return { measure: { at, ms, exit: null, why: "refused", value: null }, tail: "" }
  }
  const end = attempt.end
  const exit = end._tag === "Exited" ? end.code : null
  const why = end._tag === "TimedOut" ? "timedOut" : end._tag === "NotStarted" ? "notStarted" : null
  const value =
    plan.until === null || why !== null
      ? null
      : (measuredValue(attempt.stdout, plan.until, null) ??
        measuredValue(attempt.stderr, plan.until, exit))
  const both = [attempt.stdout, attempt.stderr].filter((one) => one.trim() !== "").join("\n")
  return {
    measure: { at, ms, exit, why, value },
    tail: (end._tag === "NotStarted" && both === "" ? end.reason : both).slice(
      -LOOP_LIMITS.tailChars,
    ),
  }
}

/** The share of its context window a session fills, `null` when it is not known. */
export const contextShareOf = (summary: SessionSummary | null): number | null => {
  const context = summary?.context ?? null
  if (context === null || context.windowTokens === null || context.windowTokens <= 0) return null
  return contextTokensOf(context) / context.windowTokens
}

/** The last round that was measured, if any. */
const lastMeasured = (loop: LoopRun): Round | undefined =>
  loop.beats.findLast((beat): beat is Round => beat._tag === "Round" && beat.measure !== null)

/** The title of what a loop asks me (`Ask`), as the run's wait says it. */
const askTitle = (plan: LoopPlan, loop: LoopRun, next: Extract<Next, { _tag: "Ask" }>): Text => {
  switch (next.why) {
    case "stalled":
      return t("ask.stalled")
    case "stuck":
      return t("ask.stuck")
    case "measure":
      return t("ask.measure")
    case "stopped":
      return t("ask.stopped", { n: Number(next.detail) })
    case "bound":
      return next.detail === "hours"
        ? t("ask.bound.hours", { n: plan.hours + loop.more.hours })
        : next.detail === "dollars"
          ? t("ask.bound.dollars", { n: plan.dollars + loop.more.dollars })
          : t("ask.bound.rounds", { n: plan.rounds + loop.more.rounds })
  }
}

const failed = (message: Text) => new RunFailed({ message })

/** The `loop` kind: `definitions` is its one action; `start`, `reattach` and `resume` all `drive`. */
export const makeLoopKind = Effect.gen(function* () {
  const loops = yield* LoopRuns
  const sessions = yield* Sessions
  const fs = yield* FileSystem.FileSystem

  /**
   * The loop of `scope`'s run, from where its file stands: round 0 measures without Claude (already
   * good, the run ends); then, as `nextOf` says, a round, a rest, a wait for me, or the end.
   */
  const drive = (scope: RunScope) =>
    Effect.gen(function* () {
      if (scope.run.grant.shadow) return yield* failed(t("run.dry"))
      const parsed = planOf(scope.inputs)
      if (!isPlan(parsed)) {
        const [first] = parsed
        return yield* failed(first === undefined ? t("issue.goal") : issueText(first))
      }
      const plan = parsed
      if (!(yield* fs.exists(scope.cwd).pipe(Effect.orElseSucceed(() => false)))) {
        return yield* failed(t("run.folderGone"))
      }
      const run = scope.run.id
      const inputOf = (name: string) => scope.inputs.find((one) => one.name === name)
      const goalTrust: Trust = inputOf("goal")?.trust ?? "own"
      const goal: Goal = { text: plan.goal, trust: goalTrust }
      const askedMode = inputOf("mode")?.value
      const mode = modeAtMost(
        isMode(askedMode) ? askedMode : "acceptEdits",
        scope.run.grant.maxMode,
      )
      let marked = scope.run.readOutside

      const now = Clock.currentTimeMillis
      yield* loops.open(run, yield* now)

      // Two measures never run at once: the round's and Claude's own (`loops_check`).
      const lock = yield* Semaphore.make(1)
      const check = plan.check
      const measureNow: Effect.Effect<Measured | null> =
        check === null
          ? Effect.succeed(null)
          : lock.withPermits(1)(
              Effect.gen(function* () {
                const at = yield* now
                const round = yield* scope.check({
                  commands: [{ name: "check", run: check, timeout: LOOP_LIMITS.checkSeconds }],
                })
                return measuredOf(plan, round, at, (yield* now) - at)
              }),
            )

      const waiting = yield* Ref.make<Waiting>(null)
      const orders = yield* Queue.unbounded<Order>()
      const working = yield* Ref.make<string | null>(null)
      const forClaude: Effect.Effect<CheckAnswer, { readonly message: string }> = Effect.gen(
        function* () {
          const measured = yield* measureNow
          if (measured === null) return yield* Effect.fail({ message: "This loop has no check." })
          return {
            exit: measured.measure.exit,
            value: measured.measure.value,
            goal: plan.until === null ? null : untilText(plan.until),
            output: fenceUntrusted(measured.tail, "team"),
          }
        },
      )
      yield* loops.live(run, { waiting, orders, session: working, measure: forClaude })

      /** The session the loop works in now, and what it reads of it. */
      const held: { current: Held | null } = { current: null }

      const followOf = (own: OwnSession, since: number, cost: number) =>
        Effect.gen(function* () {
          const follow = yield* SubscriptionRef.make(followFrom(since, cost))
          const fiber = yield* own.watch.pipe(
            Stream.runForEach((entry) =>
              Effect.gen(function* () {
                const [next, mine] = advanceFollow(yield* SubscriptionRef.get(follow), entry)
                yield* SubscriptionRef.set(follow, next)
                if (mine !== null) {
                  yield* loops.update(run, (loop) => withWords(loop, mine.text, mine.at))
                }
              }),
            ),
            Effect.ignore,
            Effect.ensuring(SubscriptionRef.update(follow, (one) => ({ ...one, lost: true }))),
            Effect.forkScoped,
          )
          held.current = { own, follow, fiber }
          yield* Ref.set(working, own.id)
        })

      const release = Effect.gen(function* () {
        const was = held.current
        if (was === null) return
        held.current = null
        yield* Ref.set(working, null)
        yield* Fiber.interrupt(was.fiber)
        yield* was.own.close("keep").pipe(Effect.ignore)
      })

      /** The session the file names, followed again from the end of its history; `null` when it is gone. */
      const attach = (id: string) =>
        Effect.gen(function* () {
          const own = yield* Effect.option(sessions.own(id))
          if (Option.isNone(own)) return false
          const summary = yield* Effect.option(own.value.summary)
          if (Option.isNone(summary)) return false
          yield* own.value.watch.pipe(Stream.runHead, Effect.ignore)
          yield* followOf(own.value, yield* now, summary.value.costUsd)
          return true
        })

      const open = (newTack: boolean) =>
        Effect.gen(function* () {
          yield* release
          const spec: RunSessionSpec = {
            title: `Loop: ${plan.goal.split("\n")[0]?.slice(0, 60) ?? ""}`,
            permissionMode: mode,
            instructions: INSTRUCTIONS,
            tools: [LoopsPlugin.tools.check.fullName],
            maxTurns: LOOP_LIMITS.roundTurns,
            result: ROUND_RESULT,
            canSleep: true,
            quiet: true,
          }
          const own = yield* scope
            .openSession(spec)
            .pipe(Effect.mapError((refused) => failed(refused.message)))
          yield* scope.log(`session ${own.id}${newTack ? " (new tack)" : ""}`)
          yield* followOf(own, 0, 0)
          return own
        })

      const followNow = Effect.gen(function* () {
        return held.current === null ? null : yield* SubscriptionRef.get(held.current.follow)
      })

      /** Waits until what the session's follower knows passes `test`. */
      const until = (test: (follow: Follow) => boolean) =>
        held.current === null
          ? Effect.never
          : SubscriptionRef.changes(held.current.follow).pipe(
              Stream.filter(test),
              Stream.runHead,
              Effect.asVoid,
            )

      /** Waits for the session to rest, then two minutes after my last message of this round. */
      const settle = (n: number, since: number) =>
        Effect.gen(function* () {
          for (let tries = 0; tries < 1_000; tries++) {
            const session = held.current
            if (session === null) return
            yield* until((follow) => !follow.busy || follow.lost)
            const summary = yield* Effect.option(session.own.summary)
            if (Option.isSome(summary) && isTurning(summary.value)) {
              yield* Effect.sleep("500 millis")
              continue
            }
            const follow = yield* SubscriptionRef.get(session.follow)
            if (follow.lost || follow.mineAt === null || follow.mineAt < since) return
            const at = follow.mineAt + LOOP_LIMITS.handsOffMs
            if ((yield* now) >= at) return
            const id = `hands-${n}`
            yield* Effect.raceAll([
              scope.sleepUntil({ id, at, reason: t("rest.hands") }).pipe(Effect.asVoid),
              until((one) => one.busy || one.mineAt !== follow.mineAt || one.lost),
            ])
            yield* scope.unwait(id)
          }
        })

      /** Writes the round `round`, ended: its mark against the loop before it, empty rounds folded. */
      const closeRound = (round: Round, measured: Measured | null) =>
        loops.update(run, (loop) => {
          const last = loop.beats.at(-1)
          const before =
            last?._tag === "Round" && last.n === round.n
              ? { ...loop, beats: loop.beats.slice(0, -1) }
              : loop
          const marked: Round = { ...round, mark: markOf(plan, before, round) }
          const tails =
            measured === null ? loop.tails : [...loop.tails, { n: round.n, text: measured.tail }]
          return { ...withRound(before, marked), tails }
        })

      /** Round 0: where it starts, measured without Claude. */
      const roundZero = Effect.gen(function* () {
        yield* scope.now(t("now.start"))
        const startedAt = yield* now
        const measured = yield* measureNow
        const round: Round = {
          ...blankRound(0, startedAt),
          endedAt: yield* now,
          measure: measured?.measure ?? null,
        }
        yield* closeRound(round, measured)
      })

      /** One round of Claude: kept or new session, the loop's message, its turn followed, measured. */
      const doRound = (next: Extract<Next, { _tag: "Round" }>, n: number) =>
        Effect.gen(function* () {
          let loop = yield* loops.open(run, yield* now)
          let fresh = next.session === "new" || held.current === null
          if (!fresh && held.current !== null && held.current.own.id !== loop.session) fresh = true
          if (
            !fresh &&
            held.current !== null &&
            (yield* SubscriptionRef.get(held.current.follow)).lost
          ) {
            fresh = true
          }
          const own = fresh ? yield* open(next.newTack) : (held.current?.own as OwnSession)
          const startedAt = yield* now
          const round: Round = {
            ...blankRound(n, startedAt),
            session: own.id,
            newTack: fresh && next.newTack,
          }
          loop = yield* loops.update(run, (one) => ({
            ...withRound(one, round),
            session: own.id,
            sessionRounds: (fresh ? 0 : one.sessionRounds) + 1,
            resting: null,
          }))
          const last = lastMeasured(loop)
          const tail =
            last === undefined
              ? null
              : (loop.tails.findLast((one) => one.n === last.n)?.text ?? null)
          const measure = last?.measure ?? null
          const text = fresh
            ? firstMessage({ plan, goal, loop, n, newTack: round.newTack, measure, tail })
            : nextMessage({ plan, loop, n, measure, tail })
          const value = measure?.value ?? null
          yield* scope.now(
            value === null
              ? t("now.round", { n })
              : t("now.roundAt", { n, value: namedValue(plan, value) }),
          )
          const sent = yield* own.send(text, { label: roundLabel(n) }).pipe(Effect.option)
          if (Option.isNone(sent)) {
            yield* closeRound(
              { ...round, endedAt: yield* now, error: t("round.sessionLost") },
              null,
            )
            yield* release
            return
          }

          // Its turn, 90 minutes at most: then it is stopped, and what it did is measured.
          let error: Text | null = null
          const ended = yield* until((one) => one.ended?.n === n || one.lost).pipe(
            Effect.timeoutOption(LOOP_LIMITS.roundMs),
          )
          if (Option.isNone(ended)) {
            error = t("round.tooLong")
            yield* own.interrupt.pipe(Effect.ignore)
            yield* until((one) => one.ended?.n === n || one.lost).pipe(
              Effect.timeoutOption("1 minute"),
            )
          }
          const follow = yield* followNow
          const end = follow?.ended?.n === n ? follow.ended : null
          if (end === null) {
            error ??= t("round.sessionLost")
          } else {
            yield* scope.addUsage({
              costUsd: end.usd,
              durationMs: end.finished.durationMs ?? 0,
              turns: 1,
            })
            if (error === null && end.finished.limit === "turns") error = t("round.turns")
            else if (error === null && end.finished.stopped === true) error = stoppedError(n)
            else if (error === null && end.finished.error !== null) {
              error = literal(end.finished.error)
            }
          }
          const asleep = end?.finished.asleep === true
          if (!asleep && end !== null) yield* settle(n, startedAt)
          const summary = yield* Effect.option(own.summary)
          const outside = Option.isSome(summary) && summary.value.readOutside
          if (outside && !marked) {
            yield* scope.markOutside
            marked = true
          }
          const sleep =
            asleep && Option.isSome(summary) && summary.value.sleep != null
              ? { deadline: summary.value.sleep.deadline, reason: "" }
              : null
          const words = roundWordsOf(end?.declared?.data ?? null)
          // A round I stopped is not measured: the loop waits for me.
          const measured =
            asleep || (error !== null && end?.finished.stopped === true) ? null : yield* measureNow
          yield* closeRound(
            {
              ...round,
              endedAt: yield* now,
              outcome: words.outcome,
              did: words.did,
              learned: words.learned,
              outside,
              sleep,
              measure: measured?.measure ?? null,
              usd: end?.usd ?? 0,
              error,
            },
            measured,
          )
          if (end === null) yield* release
        })

      /** A rest, until its time, my `Round now`, or a message of mine. */
      const rest = (next: Extract<Next, { _tag: "Rest" }>, n: number) =>
        Effect.gen(function* () {
          const since = yield* now
          yield* loops.update(run, (loop) => ({
            ...loop,
            resting: { since, until: next.until, why: next.why },
          }))
          yield* Queue.clear(orders)
          yield* Ref.set(waiting, "rest")
          const mineBefore = (yield* followNow)?.mineAt ?? null
          const id = `rest-${n}`
          const woke = yield* Effect.raceAll([
            scope
              .sleepUntil({ id, at: next.until, reason: t(`rest.${next.why}`) })
              .pipe(Effect.as("time" as const)),
            takeOrder("now").pipe(Effect.as("now" as const)),
            until((one) => one.mineAt !== mineBefore).pipe(Effect.as("mine" as const)),
          ])
          yield* Ref.set(waiting, null)
          yield* scope.unwait(id)
          const end = Math.max(yield* now, woke === "time" ? next.until : 0)
          const planned = next.why === "every" || next.why === "watch" || next.why === "retry"
          yield* loops.update(run, (loop) => ({
            ...loop,
            resting: null,
            restedMs:
              loop.restedMs +
              (planned ? Math.min(Math.max(0, end - since), next.until - since) : 0),
          }))
          // Its time came, or I said `Round now`: the next decision is taken as at its end.
          return woke === "mine" ? 0 : next.until
        })

      /** The next order of mine of the kind `order`; an earlier one of another kind is dropped. */
      const takeOrder = (order: Order): Effect.Effect<void> =>
        Queue.take(orders).pipe(
          Effect.flatMap((taken) => (taken === order ? Effect.void : takeOrder(order))),
        )

      /** A wait for me: only `Go on` ends it, or my answer when Claude said it was blocked. */
      const ask = (next: Extract<Next, { _tag: "Ask" }>) =>
        Effect.gen(function* () {
          const at = yield* now
          const last = (yield* loops.open(run, at)).beats.findLast(
            (beat): beat is Round => beat._tag === "Round",
          )
          const blocked = next.why === "stuck" && next.detail === "blocked"
          const loop = yield* loops.update(run, (one) =>
            one.ask !== null
              ? one
              : {
                  ...one,
                  resting: null,
                  ask: {
                    why: next.why,
                    detail: next.detail,
                    words: blocked ? last?.learned || last?.did || null : null,
                    at,
                  },
                },
          )
          yield* scope.wait({ id: "ask", reason: askTitle(plan, loop, next), forMe: true })
          yield* Queue.clear(orders)
          yield* Ref.set(waiting, "ask")
          const askedAt = loop.ask?.at ?? at
          const answerable = loop.ask?.why === "stuck" && loop.ask.words !== null
          const answer = yield* Effect.raceAll([
            takeOrder("goOn").pipe(Effect.as("goOn" as const)),
            answerable
              ? until((one) => one.mineAt !== null && one.mineAt > askedAt).pipe(
                  Effect.as("answer" as const),
                )
              : Effect.never,
          ])
          yield* Ref.set(waiting, null)
          yield* scope.unwait("ask")
          yield* loops.update(run, (one) =>
            answer === "goOn" ? withGoOn(one) : { ...one, ask: null },
          )
        })

      /** The end: its outputs, its session let go. Never `scope.result`: Claude does not say it is done. */
      const finish = Effect.gen(function* () {
        const loop = yield* loops.open(run, yield* now)
        yield* scope.output("rounds", lastRoundOf(loop))
        const value = lastMeasured(loop)?.measure?.value ?? null
        if (value !== null) yield* scope.output("value", value)
        yield* scope.now(null)
        yield* release
      })

      // Where the file stands: a round a restart cut is measured, then done again under its number.
      let loop = yield* loops.open(run, yield* now)
      if (loop.session !== null) yield* attach(loop.session)
      let redo: number | null = null
      const cut = loop.beats.at(-1)
      if (cut?._tag === "Round" && cut.endedAt === null) {
        if (cut.n === 0) {
          yield* roundZero
        } else {
          const measured = yield* measureNow
          yield* closeRound(
            { ...cut, endedAt: yield* now, measure: measured?.measure ?? null },
            measured,
          )
          redo = cut.n
        }
      } else if (loop.beats.length === 0 && check !== null) {
        yield* roundZero
      }

      let floor = 0
      for (;;) {
        loop = yield* loops.open(run, yield* now)
        const at = Math.max(yield* now, floor)
        const summary =
          held.current === null
            ? null
            : Option.getOrNull(yield* Effect.option(held.current.own.summary))
        const next = nextOf(plan, loop, { at, context: contextShareOf(summary) })
        switch (next._tag) {
          case "Done":
            return yield* finish
          case "Ask":
            yield* ask(next)
            break
          case "Rest":
            // Claude's sleep is past and nothing woke it here: the next round goes on with it.
            if (next.why === "claude" && next.until <= at) {
              yield* doRound(
                { _tag: "Round", newTack: false, session: "same" },
                lastRoundOf(loop) + 1,
              )
              break
            }
            floor = Math.max(floor, yield* rest(next, lastRoundOf(loop) + 1))
            break
          case "Round":
            yield* doRound(next, redo ?? lastRoundOf(loop) + 1)
            redo = null
            break
        }
      }
    })

  const kind: ActionKind = {
    kind: LOOP_KIND,
    label: t("kind"),
    plural: t("kindPlural"),
    definitions: Stream.succeed([LOOP_DEF]).pipe(Stream.concat(Stream.never)),
    start: drive,
    reattach: drive,
    resume: drive,
    forget: (runId) => loops.forget(runId),
  }
  return kind
})

/** The session a loop works in, and what it reads of it. */
interface Held {
  readonly own: OwnSession
  readonly follow: SubscriptionRef.SubscriptionRef<Follow>
  readonly fiber: Fiber.Fiber<void>
}

/** Whether a turn of the session is under way, a request of it included. */
const isTurning = (summary: SessionSummary): boolean =>
  summary.status === "running" || summary.status === "waiting"

/** A round that has just started, with nothing yet. */
const blankRound = (n: number, startedAt: number): Round => ({
  _tag: "Round",
  n,
  session: null,
  newTack: false,
  by: "loop",
  startedAt,
  endedAt: null,
  lateMs: 0,
  outcome: null,
  did: "",
  learned: "",
  outside: false,
  sleep: null,
  measure: null,
  mark: null,
  usd: 0,
  error: null,
})

/** Registers the `loop` kind for as long as the plugin is loaded. */
export const registerLoopKind = Effect.gen(function* () {
  const catalog = yield* Catalog
  const kind = yield* makeLoopKind
  yield* catalog.registerActionKind(kind)
})
