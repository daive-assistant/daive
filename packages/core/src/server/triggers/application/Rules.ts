import {
  type AutomationsView,
  type EventCursor,
  EventsMessages,
  type Firing,
  isEventName,
  Refused,
  RULE_ID_PATTERN,
  type Rule,
  type RuleSpec,
  TriggersMessages,
} from "@daive/sdk/contracts"
import { Clock, Context, Effect, Layer, Stream, SubscriptionRef } from "effect"
import { Home } from "../../platform/index.ts"
import {
  dismissedFirings,
  FIRINGS_FILE_NAME,
  FIRINGS_FILE_SPEC,
  orphanedFirings,
  prunedFirings,
  RULES_FILE_NAME,
  RULES_FILE_SPEC,
  recoveredFirings,
  replacedRules,
  settledAfter,
  stampedFirings,
  twiceIn,
  withEditorChecked,
  withRule,
} from "../domain/rules.ts"

/** How many firings the Automations page shows: the newest. */
const FIRINGS_SHOWN = 200

/** How often, at most, the place the engine read up to is written when nothing fired. */
const CURSOR_WRITE_MS = 5_000

/**
 * The rules and the firings of the engine, in `rules.json` and `firings.json` of the home. The
 * person saves the core's own (owner `core`) on the Automations page, a plugin saves and reads its
 * own (the `Rules` facet); the engine reads every rule, keeps each firing before it launches, and
 * where it stopped reading the events.
 */
export class Rules extends Context.Service<
  Rules,
  {
    /**
     * Saves the rule `spec` of `owner`: new, or over the one of the same id. Its `editor` is kept
     * only when it is a page of Daive.
     */
    readonly save: (owner: string, spec: RuleSpec) => Effect.Effect<Rule, Refused>
    /**
     * The rules of `owner` become `specs`: those not given are removed, and their firings that
     * wait for my go-ahead are dismissed with them.
     */
    readonly replace: (
      owner: string,
      specs: ReadonlyArray<RuleSpec>,
    ) => Effect.Effect<ReadonlyArray<Rule>, Refused>
    /**
     * Removes the rule `id` of `owner`; nothing when there is none. Its firings stay, those that
     * wait for my go-ahead dismissed: with no rule, nothing can launch them.
     */
    readonly remove: (owner: string, id: string) => Effect.Effect<void>
    /** Every rule, of every owner, as saved. */
    readonly list: Effect.Effect<ReadonlyArray<Rule>>
    readonly changes: Stream.Stream<ReadonlyArray<Rule>>
    /** The firings kept, the newest first. */
    readonly firings: Effect.Effect<ReadonlyArray<Firing>>
    /** Every firing kept, the newest first, at once and on every change. */
    readonly firingsChanges: Stream.Stream<ReadonlyArray<Firing>>
    /**
     * The firings of `owner` that reached their status after `after` (a `settledAt`), the oldest
     * first, then each one as it settles: what its owner reads from where it stopped.
     */
    readonly follow: (owner: string, after: number | null) => Stream.Stream<Firing>
    /** What the Automations page shows, at once and on every change. */
    readonly view: Stream.Stream<AutomationsView>
    /** Where the engine stopped reading the events; `null` before its first start. */
    readonly readUpTo: Effect.Effect<EventCursor | null>
    /** The engine read up to `cursor`: written now when `now` is true, else from time to time. */
    readonly advance: (cursor: EventCursor, now: boolean) => Effect.Effect<void>
    /** Keeps a new firing, before anything comes of it. */
    readonly keep: (firing: Firing) => Effect.Effect<void>
    /** Changes the firing `id` with `f`, when it is kept. */
    readonly settle: (id: string, f: (firing: Firing) => Firing) => Effect.Effect<void>
    /**
     * The firings `ids` of `owner` that still wait for my go-ahead no longer do: skipped, with
     * why (`dismissedFirings`). The others are left as they are. `null`: of any owner, for me,
     * who drains every queue on the Automations page.
     */
    readonly dismiss: (owner: string | null, ids: ReadonlyArray<string>) => Effect.Effect<void>
    /**
     * At start: each firing whose launch a stop cut is settled launched when `runOf` finds the
     * run launched for it, and waits for me otherwise (`recoveredFirings`).
     */
    readonly recover: (
      runOf: (firing: Firing) => Effect.Effect<string | null>,
    ) => Effect.Effect<void>
  }
>()("@daive/core/server/triggers/Rules") {
  static readonly layer = Layer.effect(
    Rules,
    Effect.gen(function* () {
      const home = yield* Home
      const rulesFile = yield* home.file(RULES_FILE_NAME, RULES_FILE_SPEC)
      const firingsFile = yield* home.file(FIRINGS_FILE_NAME, FIRINGS_FILE_SPEC)
      const rules = yield* SubscriptionRef.make((yield* rulesFile.read).rules)
      const firings = yield* SubscriptionRef.make((yield* firingsFile.read).firings)
      let cursor = (yield* rulesFile.read).readUpTo
      let cursorWrittenAt = 0

      const checked = (spec: RuleSpec) =>
        Effect.gen(function* () {
          if (!RULE_ID_PATTERN.test(spec.id)) {
            return yield* new Refused({
              message: TriggersMessages.text("refused.id", { id: spec.id }),
            })
          }
          const wrong = spec.on.find((name) => !isEventName(name))
          if (wrong !== undefined) {
            return yield* new Refused({
              message: EventsMessages.text("refused.name", { name: wrong }),
            })
          }
        })

      /**
       * Writes the rules with `f`, and the cursor as it is now. The rules in memory change with
       * the file, under one lock (the rules' own): two changes never leave the older one in memory.
       */
      const changeRules = <A>(
        f: (held: ReadonlyArray<Rule>, now: number) => readonly [A, ReadonlyArray<Rule>],
      ) =>
        SubscriptionRef.modifyEffect(rules, () =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            let result: A | undefined
            const written = yield* rulesFile.update((content) => {
              const [a, next] = f(content.rules, now)
              result = a
              return { ...content, rules: next, readUpTo: cursor }
            })
            cursorWrittenAt = now
            return [result as A, written.rules] as const
          }),
        )

      /**
       * Writes the firings with `f`, pruned, each one that moved given its own moment of settling
       * (`stampedFirings`). The firings in memory change with the file, under one lock.
       */
      const changeFirings = (
        f: (held: ReadonlyArray<Firing>, now: number) => ReadonlyArray<Firing>,
      ) =>
        SubscriptionRef.modifyEffect(firings, () =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const written = yield* firingsFile.update((content) => ({
              ...content,
              firings: prunedFirings(
                stampedFirings(content.firings, f(content.firings, now), now),
                now,
              ),
            }))
            return [undefined, written.firings] as const
          }),
        )

      const dismissed = (owner: string | null, ids: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const held = yield* SubscriptionRef.get(firings)
          const waiting = held.some(
            (one) =>
              (owner === null || one.owner === owner) &&
              one.status === "queued" &&
              ids.includes(one.id),
          )
          if (!waiting) return
          yield* changeFirings((all, now) => dismissedFirings(all, owner, ids, now))
        })

      /** The firings of `owner` that wait for a rule it no longer has, dismissed. */
      const orphansDismissed = (owner: string) =>
        Effect.gen(function* () {
          const left = yield* SubscriptionRef.get(rules)
          const held = yield* SubscriptionRef.get(firings)
          yield* dismissed(owner, orphanedFirings(held, owner, left))
        })

      const save = Effect.fn("triggers.Rules.save")(function* (owner: string, given: RuleSpec) {
        yield* checked(given)
        const spec = withEditorChecked(given)
        return yield* changeRules((held, now) => {
          const { rule, rules: next } = withRule(held, owner, spec, now)
          return [rule, next] as const
        })
      })

      const replace = Effect.fn("triggers.Rules.replace")(function* (
        owner: string,
        specs: ReadonlyArray<RuleSpec>,
      ) {
        for (const spec of specs) yield* checked(spec)
        const twice = twiceIn(specs)
        if (twice !== undefined) {
          return yield* new Refused({
            message: TriggersMessages.text("refused.twice", { id: twice }),
          })
        }
        const saved = yield* changeRules((held, now) => {
          const next = replacedRules(held, owner, specs.map(withEditorChecked), now)
          return [next.filter((rule) => rule.owner === owner), next] as const
        })
        yield* orphansDismissed(owner)
        return saved
      })

      const remove = Effect.fn("triggers.Rules.remove")(function* (owner: string, id: string) {
        const held = yield* SubscriptionRef.get(rules)
        if (!held.some((rule) => rule.owner === owner && rule.id === id)) return
        yield* changeRules((all) => [
          undefined,
          all.filter((rule) => !(rule.owner === owner && rule.id === id)),
        ])
        yield* orphansDismissed(owner)
      })

      const follow = (owner: string, after: number | null) =>
        Stream.unwrap(
          Effect.sync(() => {
            // Each firing once per status it settles in: a launch under way is not read yet, and a
            // firing that waited comes again once I gave the go-ahead (a later `settledAt`).
            const seen = new Set<string>()
            const keyOf = (one: Firing) => `${one.id}@${one.settledAt}`
            return SubscriptionRef.changes(firings).pipe(
              Stream.flatMap((held) => {
                const fresh = settledAfter(held, owner, after).filter(
                  (one) => !seen.has(keyOf(one)),
                )
                for (const one of fresh) seen.add(keyOf(one))
                return Stream.fromIterable(fresh)
              }),
            )
          }),
        )

      const advance = Effect.fn("triggers.Rules.advance")(function* (
        next: EventCursor,
        now: boolean,
      ) {
        cursor = next
        const at = yield* Clock.currentTimeMillis
        if (!now && at - cursorWrittenAt < CURSOR_WRITE_MS) return
        cursorWrittenAt = at
        yield* rulesFile.update((content) => ({ ...content, readUpTo: next }))
      })

      return Rules.of({
        save,
        replace,
        remove,
        list: SubscriptionRef.get(rules),
        changes: SubscriptionRef.changes(rules),
        firings: SubscriptionRef.get(firings),
        firingsChanges: SubscriptionRef.changes(firings),
        follow,
        view: Stream.zipLatest(
          SubscriptionRef.changes(rules),
          SubscriptionRef.changes(firings),
        ).pipe(
          Stream.map(([all, fired]) => ({ rules: all, firings: fired.slice(0, FIRINGS_SHOWN) })),
        ),
        readUpTo: Effect.sync(() => cursor),
        advance,
        keep: Effect.fn("triggers.Rules.keep")(function* (firing: Firing) {
          yield* changeFirings((held) => [firing, ...held.filter((one) => one.id !== firing.id)])
        }),
        settle: Effect.fn("triggers.Rules.settle")(function* (
          id: string,
          f: (firing: Firing) => Firing,
        ) {
          yield* changeFirings((held) => held.map((one) => (one.id === id ? f(one) : one)))
        }),
        dismiss: Effect.fn("triggers.Rules.dismiss")(function* (
          owner: string | null,
          ids: ReadonlyArray<string>,
        ) {
          yield* dismissed(owner, ids)
        }),
        recover: Effect.fn("triggers.Rules.recover")(function* (
          runOf: (firing: Firing) => Effect.Effect<string | null>,
        ) {
          const cut = (yield* SubscriptionRef.get(firings)).filter(
            (one) => one.status === "launching",
          )
          if (cut.length === 0) return
          const runs = new Map<string, string | null>()
          for (const one of cut) runs.set(one.id, yield* runOf(one))
          yield* changeFirings((all, now) => recoveredFirings(all, runs, now))
        }),
      })
    }),
  )
}
