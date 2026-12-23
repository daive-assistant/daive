import {
  type AloneSight,
  AUTOMATIONS_PER_RULE_DAY,
  type AutomationsView,
  aloneSightOf,
  CLOCK_DUE_EVENT,
  cursorOf,
  type DaiveEvent,
  type EventCursor,
  EventsMessages,
  type Firing,
  GATHER_MS,
  isEventName,
  type Launchable,
  needsNoTarget,
  Refused,
  RULE_ID_PATTERN,
  type Rule,
  type RuleFellBack,
  type RuleSpec,
  type RuleView,
  ruleMatches,
  seenOf,
  standingOf,
  subjectKey,
  TriggersMessages,
} from "@daive/sdk/contracts"
import { Clock, Context, Effect, Layer, Stream, SubscriptionRef } from "effect"
import { Home } from "../../platform/index.ts"
import { type HeldEvents, withHeld, withoutHeld } from "../domain/gather.ts"
import {
  allowedRule,
  changedRule,
  FIRINGS_FILE_NAME,
  FIRINGS_FILE_SPEC,
  gatheringOf,
  prunedFirings,
  RULES_FILE_NAME,
  RULES_FILE_SPEC,
  replacedRules,
  ruleIn,
  settledAfter,
  stampedFirings,
  twiceIn,
  withEditorChecked,
  withFellBack,
  withGathering,
  withRule,
  withRules,
  withShadow,
} from "../domain/rules.ts"
import { ActionsNow } from "../ports/ActionsNow.ts"

/**
 * How a rule I save starts (`SaveRule`): alone, `seen` the fingerprint of what I saw; `null`, it
 * asks me first; `undefined`, my yes stays as it was.
 */
export type StartChoice = { readonly seen: string } | null | undefined

/**
 * Each rule, where it stands now and what it would start alone, with the actions of `actions`, and
 * how many events `gathering` holds for it.
 */
export const ruleViewsOf = (
  rules: ReadonlyArray<Rule>,
  actions: ReadonlyMap<string, Launchable>,
  gathering: ReadonlyArray<HeldEvents>,
): ReadonlyArray<RuleView> =>
  rules.map((rule) => {
    const sight = aloneSightOf(rule, actions.get(subjectKey(rule.subject)) ?? null)
    const held = gathering
      .filter((one) => one.owner === rule.owner && one.rule === rule.id)
      .reduce((count, one) => count + one.count, 0)
    return {
      ...rule,
      standing: standingOf(rule.allowed, sight, rule.shadow ?? null),
      sight,
      ...(held === 0 ? {} : { held }),
    }
  })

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
     * only when it is a page of Daive; my yes to its starting alone, and whether it starts as a dry
     * run, are kept as they were (a new one is a dry run when `spec.start` says so), unless `start`
     * says how it starts (`SaveRule`, my gesture): then it is saved and allowed, or asks first, in
     * one go, live either way, nothing saved when `allow` would refuse.
     */
    readonly save: (
      owner: string,
      spec: RuleSpec,
      start?: StartChoice,
    ) => Effect.Effect<Rule, Refused>
    /**
     * The rule `id` of `owner` starts alone, on my gesture: `seen` must be the fingerprint of what
     * it would start alone at this very moment (`seenOf`), else refused (`refused.seenChanged`);
     * refused too when it is gone or its action unknown.
     */
    readonly allow: (owner: string, id: string, seen: string) => Effect.Effect<void, Refused>
    /**
     * The rule `id` of `owner` asks me first again (a dry run, it goes live so); refused when it is
     * gone.
     */
    readonly askFirst: (owner: string, id: string) => Effect.Effect<void, Refused>
    /**
     * The rule `id` of `owner` starts as a dry run again, from now, my yes to its starting alone
     * dropped ("Dry run again", the Undo of Go live); a dry run already, it stays as it is.
     * Refused when it is gone. Its runs that wait for my go-ahead are the engine's to change.
     */
    readonly dryRunAgain: (owner: string, id: string) => Effect.Effect<Rule, Refused>
    /**
     * I looked at the dry runs of the rule `id` of `owner` launched up to `upTo`: its `seenAt`
     * moves there, never back. Nothing for a rule that is live. Refused when it is gone.
     */
    readonly seen: (owner: string, id: string, upTo: number) => Effect.Effect<void, Refused>
    /**
     * The rule `id` of `owner`, a rule that starts at a time, asks first again after its runs
     * alone failed in a row (`Rule.fellBack`), as `askFirst` does: my yes given at `allowedAt` is
     * taken back. Nothing, `false`, when it is gone, or no longer holds that yes (I gave another,
     * or took it back, meanwhile); `true` when it fell back.
     */
    readonly fallBack: (
      owner: string,
      id: string,
      allowedAt: number,
      fellBack: RuleFellBack,
    ) => Effect.Effect<boolean>
    /**
     * A rule allowed before Daive kept what I saw (`saw: null`) adopts `saw`, what the engine sees
     * at its first start alone; any other rule is left as it is.
     */
    readonly adopt: (owner: string, id: string, saw: AloneSight) => Effect.Effect<void>
    /**
     * The rules of `owner` become `specs`: those not given are removed (the engine cancels the
     * runs they left in the queue, `TriggerEngine.forget`).
     */
    readonly replace: (
      owner: string,
      specs: ReadonlyArray<RuleSpec>,
    ) => Effect.Effect<ReadonlyArray<Rule>, Refused>
    /** Removes the rule `id` of `owner`; nothing when there is none. Its firings stay. */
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
    /**
     * What the Automations page shows, at once and on every change: each rule with where it stands
     * now (its action of now, `ActionsNow`) and what it holds, and the latest firings.
     */
    readonly view: Stream.Stream<AutomationsView>
    /** Where the engine stopped reading the events; `null` before its first start. */
    readonly readUpTo: Effect.Effect<EventCursor | null>
    /** The engine read up to `cursor`: written now when `now` is true, else from time to time. */
    readonly advance: (cursor: EventCursor, now: boolean) => Effect.Effect<void>
    /** The events held for the rules that gather them (`RuleSpec.gather`). */
    readonly gathering: Effect.Effect<ReadonlyArray<HeldEvents>>
    readonly gatheringChanges: Stream.Stream<ReadonlyArray<HeldEvents>>
    /**
     * `event` is held for each of `rules` that still fires on it, and the reading goes past it, in
     * one write: a stop in between neither loses nor doubles it. `workspace`: the one of the run it
     * happened in, `null` for none.
     */
    readonly hold: (
      rules: ReadonlyArray<Rule>,
      event: DaiveEvent,
      workspace: string | null,
    ) => Effect.Effect<void>
    /** What was held as `held` fired: it is held no more. */
    readonly letGo: (held: HeldEvents) => Effect.Effect<void>
    /**
     * Keeps a new firing, before anything comes of it; one of the same id set aside leaves the
     * firings set aside.
     */
    readonly keep: (firing: Firing) => Effect.Effect<void>
    /** The firing `id` never left: it is kept no more, what it stood for being held still. */
    readonly takeBack: (id: string) => Effect.Effect<void>
    /** Changes the firing `id` with `f`, when it is kept. */
    readonly settle: (id: string, f: (firing: Firing) => Firing) => Effect.Effect<void>
    /**
     * The firings of an older home that waited for my go-ahead, set aside when its file was read
     * (`firingsFileV2toV3`): still to launch, each as a run that waits for it.
     */
    readonly setAside: Effect.Effect<ReadonlyArray<Firing>>
  }
>()("@daive/core/server/triggers/Rules") {
  static readonly layer = Layer.effect(
    Rules,
    Effect.gen(function* () {
      const home = yield* Home
      const actionsNow = yield* ActionsNow
      const rulesFile = yield* home.file(RULES_FILE_NAME, RULES_FILE_SPEC)
      const firingsFile = yield* home.file(FIRINGS_FILE_NAME, FIRINGS_FILE_SPEC)
      const rules = yield* SubscriptionRef.make((yield* rulesFile.read).rules)
      const gathering = yield* SubscriptionRef.make(gatheringOf(yield* rulesFile.read))
      /** What is held as the file has it now, read under the ref's own lock: never an older one. */
      const syncGathering = SubscriptionRef.updateEffect(gathering, () =>
        Effect.map(rulesFile.read, gatheringOf),
      )
      const firings = yield* SubscriptionRef.make((yield* firingsFile.read).firings)
      let setAside = (yield* firingsFile.read).setAside
      let cursor = (yield* rulesFile.read).readUpTo
      let cursorWrittenAt = 0

      const checked = (spec: RuleSpec) =>
        Effect.gen(function* () {
          if (!RULE_ID_PATTERN.test(spec.id)) {
            return yield* new Refused({
              message: TriggersMessages.text("refused.id", { id: spec.id }),
            })
          }
          // A rule that starts at a time with no workspace would wait for one at each due time,
          // unless its action works in none. One the catalog does not have yet is not judged.
          if (spec.schedule !== undefined && (spec.workspace ?? "") === "") {
            const action = yield* actionsNow.get(spec.subject)
            if (action !== null && !needsNoTarget(action)) {
              return yield* new Refused({
                message: TriggersMessages.text("refused.scheduleWorkspace"),
              })
            }
          }
          // A rule on events never matches a due time: only a scheduled one does.
          if (spec.schedule === undefined && spec.on.includes(CLOCK_DUE_EVENT)) {
            return yield* new Refused({
              message: TriggersMessages.text("refused.dueOnEvents"),
            })
          }
          const { gather, perDay } = spec
          if (spec.schedule !== undefined && (gather !== undefined || perDay !== undefined)) {
            return yield* new Refused({ message: TriggersMessages.text("refused.gatherSchedule") })
          }
          const within = (value: number, bounds: { readonly min: number; readonly max: number }) =>
            Number.isInteger(value) && value >= bounds.min && value <= bounds.max
          if (
            gather !== undefined &&
            !(
              within(gather.quietMs, GATHER_MS) &&
              within(gather.atMostMs, GATHER_MS) &&
              gather.quietMs <= gather.atMostMs
            )
          ) {
            return yield* new Refused({ message: TriggersMessages.text("refused.gather") })
          }
          if (perDay !== undefined && !within(perDay, AUTOMATIONS_PER_RULE_DAY)) {
            const { min, max } = AUTOMATIONS_PER_RULE_DAY
            return yield* new Refused({
              message: TriggersMessages.text("refused.perDay", { min, max }),
            })
          }
          const wrong =
            spec.schedule === undefined ? spec.on.find((name) => !isEventName(name)) : undefined
          if (wrong !== undefined) {
            return yield* new Refused({
              message: EventsMessages.text("refused.name", { name: wrong }),
            })
          }
        })

      /**
       * Writes the rules with `f`, the cursor as it is now, and what is still held for them; nothing when `f` gives no rules
       * (a refusal). The rules in memory change with the file, under one lock (the rules' own): two
       * changes never leave the older one in memory.
       */
      const changeRules = <A>(
        f: (held: ReadonlyArray<Rule>, now: number) => readonly [A, ReadonlyArray<Rule> | null],
      ) =>
        SubscriptionRef.modifyEffect(rules, (current) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const [result, next] = f(current, now)
            if (next === null) return [result, current] as const
            const written = yield* rulesFile.update((content) => ({
              ...withRules(content, next),
              readUpTo: cursor,
            }))
            cursorWrittenAt = now
            yield* syncGathering
            return [result, written.rules] as const
          }),
        )

      /** Why my yes to `rule` starting alone, given on `seen`, is refused now; `null`: it holds. */
      const refusedAlone = (
        rule: Rule | undefined,
        action: Launchable | null,
        subject: string,
        seen: string,
      ): Refused | null => {
        if (rule === undefined) {
          return new Refused({ message: TriggersMessages.text("release.ruleGone") })
        }
        // The action read is that of another subject: the rule moved meanwhile.
        if (subjectKey(rule.subject) !== subject) {
          return new Refused({ message: TriggersMessages.text("refused.seenChanged") })
        }
        const sight = aloneSightOf(rule, action)
        if (sight === null) {
          return new Refused({ message: TriggersMessages.text("refused.actionUnknown") })
        }
        if (seenOf(sight) !== seen) {
          return new Refused({ message: TriggersMessages.text("refused.seenChanged") })
        }
        return null
      }

      const sightNow = (rule: Rule, action: Launchable | null): AloneSight | null =>
        aloneSightOf(rule, action)

      /**
       * Writes the firings with `f`, pruned, each one that moved given its own moment of settling
       * (`stampedFirings`); those set aside whose id they now hold leave the firings set aside. The
       * firings in memory change with the file, under one lock.
       */
      const changeFirings = (
        f: (held: ReadonlyArray<Firing>, now: number) => ReadonlyArray<Firing>,
      ) =>
        SubscriptionRef.modifyEffect(firings, () =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const written = yield* firingsFile.update((content) => {
              const next = f(content.firings, now)
              const ids = new Set(next.map((one) => one.id))
              return {
                ...content,
                firings: prunedFirings(stampedFirings(content.firings, next, now), now),
                setAside: content.setAside.filter((one) => !ids.has(one.id)),
              }
            })
            setAside = written.setAside
            return [undefined, written.firings] as const
          }),
        )

      const save = Effect.fn("triggers.Rules.save")(function* (
        owner: string,
        given: RuleSpec,
        start?: StartChoice,
      ) {
        yield* checked(given)
        const spec = withEditorChecked(given)
        const action = start == null ? null : yield* actionsNow.get(spec.subject)
        const [saved, refused] = yield* changeRules<readonly [Rule, Refused | null]>(
          (held, now) => {
            const { rule, rules: next } = withRule(held, owner, spec, now)
            if (start === undefined) return [[rule, null] as const, next]
            if (start === null) {
              const asking = withShadow({ ...rule, allowed: null }, null)
              return [[asking, null] as const, allowedRule(next, owner, spec.id, null)]
            }
            const refusal = refusedAlone(rule, action, subjectKey(spec.subject), start.seen)
            if (refusal !== null) return [[rule, refusal] as const, null]
            const allowed = { at: now, saw: sightNow(rule, action) }
            return [
              [withShadow({ ...rule, allowed }, null), null] as const,
              allowedRule(next, owner, spec.id, allowed),
            ]
          },
        )
        if (refused !== null) return yield* refused
        return saved
      })

      const allow = Effect.fn("triggers.Rules.allow")(function* (
        owner: string,
        id: string,
        seen: string,
      ) {
        const found = ruleIn(yield* SubscriptionRef.get(rules), owner, id)
        if (found === undefined) {
          return yield* new Refused({ message: TriggersMessages.text("release.ruleGone") })
        }
        const subject = subjectKey(found.subject)
        const action = yield* actionsNow.get(found.subject)
        const refused = yield* changeRules<Refused | null>((held, now) => {
          const rule = ruleIn(held, owner, id)
          const refusal = refusedAlone(rule, action, subject, seen)
          if (refusal !== null || rule === undefined) return [refusal, null]
          return [null, allowedRule(held, owner, id, { at: now, saw: sightNow(rule, action) })]
        })
        if (refused !== null) return yield* refused
      })

      const askFirst = Effect.fn("triggers.Rules.askFirst")(function* (owner: string, id: string) {
        const gone = yield* changeRules<boolean>((held) => {
          const rule = ruleIn(held, owner, id)
          if (rule === undefined) return [true, null]
          if (rule.allowed === null && (rule.shadow ?? null) === null) return [false, null]
          return [false, allowedRule(held, owner, id, null)]
        })
        if (gone) {
          return yield* new Refused({ message: TriggersMessages.text("release.ruleGone") })
        }
      })

      const fallBack = Effect.fn("triggers.Rules.fallBack")(function* (
        owner: string,
        id: string,
        allowedAt: number,
        fellBack: RuleFellBack,
      ) {
        return yield* changeRules<boolean>((held) => {
          const rule = ruleIn(held, owner, id)
          if (rule?.allowed == null || rule.allowed.at !== allowedAt) return [false, null]
          return [
            true,
            changedRule(held, owner, id, (one) =>
              withFellBack(withShadow({ ...one, allowed: null }, null), fellBack),
            ),
          ]
        })
      })

      const gone = () => new Refused({ message: TriggersMessages.text("release.ruleGone") })

      const dryRunAgain = Effect.fn("triggers.Rules.dryRunAgain")(function* (
        owner: string,
        id: string,
      ) {
        const found = yield* changeRules<Rule | undefined>((held, now) => {
          const rule = ruleIn(held, owner, id)
          if (rule === undefined) return [undefined, null]
          if ((rule.shadow ?? null) !== null) return [rule, null]
          const next = withShadow({ ...rule, allowed: null }, { since: now, seenAt: now })
          return [next, changedRule(held, owner, id, () => next)]
        })
        if (found === undefined) return yield* gone()
        return found
      })

      const seen = Effect.fn("triggers.Rules.seen")(function* (
        owner: string,
        id: string,
        upTo: number,
      ) {
        const found = yield* changeRules<boolean>((held) => {
          const rule = ruleIn(held, owner, id)
          if (rule === undefined) return [false, null]
          const shadow = rule.shadow ?? null
          if (shadow === null || upTo <= shadow.seenAt) return [true, null]
          return [
            true,
            changedRule(held, owner, id, (one) => withShadow(one, { ...shadow, seenAt: upTo })),
          ]
        })
        if (!found) return yield* gone()
      })

      const adopt = Effect.fn("triggers.Rules.adopt")(function* (
        owner: string,
        id: string,
        saw: AloneSight,
      ) {
        yield* changeRules((held) => {
          const rule = ruleIn(held, owner, id)
          if (rule?.allowed == null || rule.allowed.saw !== null) return [undefined, null]
          return [undefined, allowedRule(held, owner, id, { at: rule.allowed.at, saw })]
        })
      })

      /** The actions of the catalog by subject, each time what a rule's sight reads of them moves. */
      const actionsByKey = actionsNow.changes.pipe(
        Stream.map((snapshot) => {
          const byKey = new Map<string, Launchable>()
          for (const one of [...snapshot.launchables, ...snapshot.unlisted]) {
            byKey.set(subjectKey(one.subject), one)
          }
          return byKey
        }),
        Stream.changesWith(
          (a, b) =>
            a.size === b.size && [...a].every(([key, one]) => b.get(key)?.digest === one.digest),
        ),
      )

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
        return saved
      })

      const remove = Effect.fn("triggers.Rules.remove")(function* (owner: string, id: string) {
        const held = yield* SubscriptionRef.get(rules)
        if (!held.some((rule) => rule.owner === owner && rule.id === id)) return
        yield* changeRules((all) => [
          undefined,
          all.filter((rule) => !(rule.owner === owner && rule.id === id)),
        ])
      })

      const follow = (owner: string, after: number | null) =>
        Stream.unwrap(
          Effect.sync(() => {
            // Each firing once per status it settles in: a launch under way is not read yet, and a
            // firing settled again (a cut launch launched at the next start) comes again, its
            // `settledAt` later.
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

      const hold = Effect.fn("triggers.Rules.hold")(function* (
        given: ReadonlyArray<Rule>,
        event: DaiveEvent,
        workspace: string | null,
      ) {
        const now = yield* Clock.currentTimeMillis
        yield* rulesFile.update((content) => {
          // As they are now: one turned off or saved with other events meanwhile holds nothing.
          const theirs = given.flatMap(({ owner, id }) => ruleIn(content.rules, owner, id) ?? [])
          const held = theirs
            .filter((rule) => ruleMatches(rule, event))
            .reduce((all, rule) => withHeld(all, rule, event, workspace), gatheringOf(content))
          // Moved with the write: a rule saved meanwhile never writes a cursor of before or after.
          cursor = cursorOf(event)
          return { ...withGathering(content, held), readUpTo: cursor }
        })
        cursorWrittenAt = now
        yield* syncGathering
      })

      const letGo = Effect.fn("triggers.Rules.letGo")(function* (held: HeldEvents) {
        yield* rulesFile.update((content) =>
          withGathering(content, withoutHeld(gatheringOf(content), held)),
        )
        yield* syncGathering
      })

      return Rules.of({
        save,
        allow,
        askFirst,
        fallBack,
        dryRunAgain,
        seen,
        adopt,
        replace,
        remove,
        list: SubscriptionRef.get(rules),
        changes: SubscriptionRef.changes(rules),
        firings: SubscriptionRef.get(firings),
        firingsChanges: SubscriptionRef.changes(firings),
        follow,
        view: Stream.zipLatestAll(
          SubscriptionRef.changes(rules),
          SubscriptionRef.changes(firings),
          actionsByKey,
          SubscriptionRef.changes(gathering),
        ).pipe(
          Stream.map(([all, fired, actions, held]) => ({
            rules: ruleViewsOf(all, actions, held),
            firings: fired.slice(0, FIRINGS_SHOWN),
          })),
        ),
        readUpTo: Effect.sync(() => cursor),
        advance,
        gathering: SubscriptionRef.get(gathering),
        gatheringChanges: SubscriptionRef.changes(gathering),
        hold,
        letGo,
        takeBack: Effect.fn("triggers.Rules.takeBack")(function* (id: string) {
          yield* changeFirings((held) => held.filter((one) => one.id !== id))
        }),
        keep: Effect.fn("triggers.Rules.keep")(function* (firing: Firing) {
          yield* changeFirings((held) => [firing, ...held.filter((one) => one.id !== firing.id)])
        }),
        settle: Effect.fn("triggers.Rules.settle")(function* (
          id: string,
          f: (firing: Firing) => Firing,
        ) {
          yield* changeFirings((held) => held.map((one) => (one.id === id ? f(one) : one)))
        }),
        setAside: Effect.sync(() => setAside),
      })
    }),
  )
}
