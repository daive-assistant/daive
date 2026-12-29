import {
  type CatalogSnapshot,
  fingerprint,
  isEnded,
  Refused,
  type Rule,
  type RuleSpec,
  type Value,
} from "@daive/sdk/contracts"
import { Catalog, type FileTooNew, PluginFiles, Rules, Runs, Workspaces } from "@daive/sdk/server"
import { Effect, type Scope, Semaphore, Stream, SubscriptionRef } from "effect"
import { KnowledgeMessages as M } from "../../../messages.ts"
import {
  canFeed,
  FEEDING_RULE,
  type Feeding,
  KnowledgePlugin,
  PER_DAY,
  PLUGIN_ID,
} from "../../../shared/index.ts"
import type { English } from "./english.ts"
import { FEEDING_FILE, FEEDING_SPEC } from "./files.ts"
import type { Inbox } from "./inbox.ts"
import { agentIn, catalogNow } from "./keepers.ts"

/**
 * The base fed by itself: a rule of the core's automations, which launches the agent I chose once
 * what arrives in the inbox is quiet. The plugin has no queue and no engine of its own. The core
 * asks me before each start until I let it start alone. Only an event starts a rule: what waits
 * already is told again when the feeding is turned on, and when a run leaves some of it behind.
 */
export interface Feed {
  readonly now: Effect.Effect<Feeding | null>
  /** At once, then on every change. */
  readonly changes: Stream.Stream<Feeding | null>
  /** `null`: the base is no longer fed by itself. */
  readonly save: (feeding: Feeding | null) => Effect.Effect<void, Refused>
  /** Why nothing reads the inbox by itself now; `null`: the agent does. */
  readonly idle: Effect.Effect<"unset" | "paused" | "unfit" | null>
  /** The run `run` took something out of the inbox: what it leaves there is for the next one. */
  readonly took: (run: string | null) => Effect.Effect<void>
}

const QUIET_MS = 10 * 60_000
const AT_MOST_MS = 60 * 60_000

/** The rule of `feeding`. Off while I paused it, and while its agent cannot feed the base (`fits`). */
const ruleOf = (feeding: Feeding, name: string, fits: boolean): RuleSpec => ({
  id: FEEDING_RULE,
  name,
  enabled: !feeding.paused && fits,
  on: [KnowledgePlugin.events.arrived.name],
  where: {},
  subject: { kind: "agent", name: feeding.agent },
  inputs: {},
  workspace: feeding.workspace,
  editor: `/p/${PLUGIN_ID}`,
  gather: { quietMs: QUIET_MS, atMostMs: AT_MOST_MS },
  perDay: feeding.perDay,
  // The home page says what came of it.
  quiet: true,
})

const isOn = (rules: ReadonlyArray<Pick<Rule, "id" | "enabled">>): boolean =>
  rules.some(({ id, enabled }) => id === FEEDING_RULE && enabled)

/** Whether `saved` already says `specs`: then nothing is replaced. */
const isSaved = (specs: ReadonlyArray<RuleSpec>, saved: ReadonlyArray<Rule>): boolean =>
  specs.length === saved.length &&
  specs.every((spec) => {
    const rule = saved.find(({ id }) => id === spec.id)
    if (rule === undefined) return false
    return Object.entries(spec).every(
      ([key, value]) =>
        fingerprint(value as Value) === fingerprint((rule[key as keyof Rule] ?? null) as Value),
    )
  })

export const makeFeed = (parts: {
  /** The rule's name is a plain string, shown among my automations. */
  readonly english: English
  readonly inbox: Pick<Inbox, "remind">
}): Effect.Effect<
  Feed,
  FileTooNew,
  Catalog | PluginFiles | Rules | Runs | Scope.Scope | Workspaces
> =>
  Effect.gen(function* () {
    const { english, inbox } = parts
    const name = english.say(M.text("agent.feeding.rule"))
    const catalog = yield* Catalog
    const rules = yield* Rules
    const runs = yield* Runs
    const workspaces = yield* Workspaces
    const file = yield* (yield* PluginFiles).file(FEEDING_FILE, FEEDING_SPEC)
    const held = yield* SubscriptionRef.make((yield* file.read).feeding)
    const lock = yield* Semaphore.make(1)

    /** One nobody knows is not known to be unfit: the core says why it does not start. */
    const fits = (snapshot: CatalogSnapshot | null, name: string): boolean => {
      const agent = snapshot === null ? undefined : agentIn(snapshot, name)
      return agent === undefined || canFeed(agent)
    }
    const snapshotNow = Effect.provideService(catalogNow, Catalog, catalog)

    const give = (feeding: Feeding | null) =>
      Effect.gen(function* () {
        const saved = yield* rules.list
        const specs =
          feeding === null ? [] : [ruleOf(feeding, name, fits(yield* snapshotNow, feeding.agent))]
        if (isSaved(specs, saved)) return
        yield* rules.replace(specs)
        if (isOn(specs) && !isOn(saved)) yield* inbox.remind
      })

    const sync = lock.withPermit(
      Effect.flatMap(SubscriptionRef.get(held), give).pipe(
        Effect.catch(({ message }) =>
          Effect.logWarning("The rule that feeds the knowledge base was refused", message),
        ),
      ),
    )
    yield* sync
    // The agent I chose may lose its tools, or have them back.
    yield* catalog.changes.pipe(
      Stream.mapEffect((snapshot) =>
        Effect.map(SubscriptionRef.get(held), (feeding) =>
          feeding === null ? true : fits(snapshot, feeding.agent),
        ),
      ),
      Stream.changes,
      Stream.runForEach(() => sync),
      Effect.forkScoped,
    )

    /** The runs under way that took something out of the inbox. */
    const taking = new Set<string>()
    yield* runs.changes.pipe(
      Stream.runForEach((all) =>
        Effect.gen(function* () {
          const over = all.filter(({ id, status }) => taking.has(id) && isEnded(status))
          for (const { id } of over) taking.delete(id)
          // One I stopped does not start again by itself.
          if (!over.some(({ status }) => status !== "cancelled")) return
          if (isOn(yield* rules.list)) yield* inbox.remind
        }),
      ),
      Effect.forkScoped,
    )

    return {
      took: (run) => Effect.sync(() => void (run === null || taking.add(run))),
      now: SubscriptionRef.get(held),
      changes: SubscriptionRef.changes(held),
      idle: Effect.gen(function* () {
        const feeding = yield* SubscriptionRef.get(held)
        if (feeding === null) return "unset"
        if (feeding.paused) return "paused"
        return fits(yield* snapshotNow, feeding.agent) ? null : "unfit"
      }),
      save: Effect.fn("knowledge.Feed.save")(function* (feeding) {
        if (feeding !== null) {
          const snapshot = yield* snapshotNow
          const agent = snapshot === null ? undefined : agentIn(snapshot, feeding.agent)
          if (agent === undefined) {
            return yield* new Refused({ message: M.text("agent.feeding.noAgent") })
          }
          if (!canFeed(agent)) {
            return yield* new Refused({ message: M.text("agent.feeding.unfit") })
          }
          if (feeding.perDay < PER_DAY.min || feeding.perDay > PER_DAY.max) {
            return yield* new Refused({ message: M.text("agent.feeding.perDay", PER_DAY) })
          }
          yield* workspaces.get(feeding.workspace)
        }
        yield* lock.withPermit(
          Effect.gen(function* () {
            // The rule first: refused, nothing is said to be fed.
            yield* give(feeding)
            yield* file.write({ version: 1, feeding })
            yield* SubscriptionRef.set(held, feeding)
          }),
        )
      }),
    }
  })
