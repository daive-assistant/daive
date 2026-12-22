import { CORE_SOURCE, literal, type Run, type Session, type SpendOwner } from "@daive/sdk/contracts"
import { Clock, Effect, Layer, Ref, Stream, SubscriptionRef } from "effect"
import { RunStore } from "../runs/index.ts"
import { HeldSessions, QuotaSpend, SPEND_WITHIN_MS, type Spend } from "../sessions/index.ts"

/** How far up a chain of runs and the sessions that launched them the owner is looked for. */
const OWNER_DEPTH = 20

/** The run at the root of `id`'s tree, or `undefined` when it is not kept. */
const rootRunOf = (runs: ReadonlyMap<string, Run>, id: string): Run | undefined => {
  let run = runs.get(id)
  for (let depth = 0; run !== undefined && run.parent !== null && depth < OWNER_DEPTH; depth++) {
    const parent = runs.get(run.parent)
    if (parent === undefined) break
    run = parent
  }
  return run
}

/**
 * Who a session's spending is for: the root of the run that opened it (my launch, a rule, a
 * plugin's trigger; a run a session launched, that session's owner), else the plugin that opened
 * it, else me, by its title. Pure.
 */
export const spendOwnerOf = (
  session: Pick<Session, "id" | "title" | "run" | "origin">,
  runs: ReadonlyMap<string, Run>,
  sessions: ReadonlyMap<string, Pick<Session, "id" | "title" | "run" | "origin">>,
  depth = 0,
): SpendOwner => {
  const root = session.run === null ? undefined : rootRunOf(runs, session.run)
  if (root !== undefined) {
    const by = root.launchedBy
    switch (by._tag) {
      case "Rule": {
        const name = by.name ?? by.rule.slice(by.rule.indexOf("/") + 1)
        return { _tag: "Rule", rule: by.rule, label: literal(name) }
      }
      case "Trigger": {
        const cut = by.trigger.indexOf("/")
        return { _tag: "Plugin", plugin: cut < 0 ? by.trigger : by.trigger.slice(0, cut) }
      }
      case "Session": {
        const from = sessions.get(by.session)
        if (from !== undefined && from.id !== session.id && depth < OWNER_DEPTH) {
          return spendOwnerOf(from, runs, sessions, depth + 1)
        }
        return { _tag: "MyRun", run: root.id, label: root.label }
      }
      case "Me":
      case "Run":
        return { _tag: "MyRun", run: root.id, label: root.label }
    }
  }
  // What the core opened for me (the author of a schema) is mine.
  if (session.origin !== null && session.origin.plugin !== CORE_SOURCE) {
    return { _tag: "Plugin", plugin: session.origin.plugin }
  }
  return { _tag: "Mine", session: session.id, title: session.title }
}

/**
 * What Daive spent of Claude lately (`QuotaSpend`), from the sessions it holds: each rise of a
 * session's cost (`costUsd`, Claude Code's estimate, counted when a turn ends) is a spend, owned as
 * `spendOwnerOf` says, kept `SPEND_WITHIN_MS` in memory. A drop (a new process starts its count
 * again) counts nothing, and neither do the costs a session already had when it was first seen.
 * The app wires it: the sessions know nothing of the runs.
 */
export const QuotaSpendLive = Layer.effect(
  QuotaSpend,
  Effect.gen(function* () {
    const held = yield* HeldSessions
    const store = yield* RunStore
    const spends = yield* Ref.make<ReadonlyArray<Spend>>([])
    /** The cost each session had when last seen; `null` before the first list. */
    let costs: Map<string, number> | null = null
    const watch = (all: ReadonlyArray<Session>) =>
      Effect.gen(function* () {
        const before = costs
        costs = new Map(all.map((session) => [session.id, session.costUsd]))
        if (before === null) return
        const risen = all.flatMap((session) => {
          const was = before.get(session.id) ?? 0
          return session.costUsd > was ? [{ session, usd: session.costUsd - was }] : []
        })
        if (risen.length === 0) return
        const now = yield* Clock.currentTimeMillis
        const runs = yield* SubscriptionRef.get(store.runs)
        const byId = new Map(all.map((session) => [session.id, session]))
        const added = risen.map(
          ({ session, usd }): Spend => ({
            owner: spendOwnerOf(session, runs, byId),
            usd,
            at: now,
          }),
        )
        yield* Ref.update(spends, (kept) => [
          ...kept.filter((spend) => now - spend.at <= SPEND_WITHIN_MS),
          ...added,
        ])
      })
    yield* Effect.forkScoped(Stream.runForEach(held.changes, watch))
    return QuotaSpend.of({
      recent: Effect.flatMap(Clock.currentTimeMillis, (now) =>
        Effect.map(Ref.get(spends), (kept) =>
          kept.filter((spend) => now - spend.at <= SPEND_WITHIN_MS),
        ),
      ).pipe(Effect.withSpan("app.QuotaSpend.recent")),
    })
  }),
)
