import {
  type CatalogSnapshot,
  CORE_SOURCE,
  type DaiveEvent,
  type EventKind,
  isEnded,
  launchableIn,
  ME_GRANT,
  Refused,
  type RunSummary,
  SessionOrigin,
  SessionSpec,
  SPACE_LIMITS,
  SPACE_SESSION_KIND,
  type SpaceSummary,
  SpacesMessages,
  type SpaceTarget,
  type SpaceView,
  type Subject,
  spaceRoute,
  subjectKey,
  type Text,
  targetKey,
} from "@daive/sdk/contracts"
import { sessionTool } from "@daive/sdk/server"
import {
  Clock,
  Context,
  Effect,
  Layer,
  Option,
  Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { Catalog, Links } from "../../catalog/index.ts"
import { EventKinds, Events } from "../../events/index.ts"
import { Home } from "../../platform/index.ts"
import { englishReader, RunStore, summaryOf } from "../../runs/index.ts"
import { HeldSessions, ToolRegistry } from "../../sessions/index.ts"
import { Workspaces } from "../../workspaces/index.ts"
import { buddyInstructions, SPACE_TOOL, SPACE_TOOL_NAME, spaceForModel } from "../domain/buddy.ts"
import { askedOf, type Members, membersOf } from "../domain/members.ts"
import { changesOf, heardIn, isTellable, type Look, lookOf, newsOf } from "../domain/news.ts"
import { type KeptSpace, spaceOf } from "../domain/spacesFile.ts"
import { worksOf } from "../domain/works.ts"
import { readPublished } from "./readMembers.ts"
import { SpaceStore } from "./SpaceStore.ts"

/** How long the links and the runs stay quiet before the spaces are counted again. */
const QUIET = "200 millis"
/** How far back the news of a space goes. */
const NEWS_FOR_MS = 7 * 24 * 3_600_000
/** The events the news is read from, in memory: the oldest go first. */
const EVENTS_HELD = 2_000
/** After I changed what a space follows, what arrives is what I asked for, never news. */
const SETTLING_MS = 90_000

/** What a space holds now. */
interface Counted {
  readonly space: KeptSpace
  readonly targets: ReadonlyArray<SpaceTarget>
  readonly linked: Members["linked"]
  readonly runs: ReadonlyArray<RunSummary>
}

const refused = (message: Text) => new Refused({ message })

const noop = () => undefined

const same = <A>(a: A, b: A) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The spaces, live: one fiber counts what each holds (its targets, from what the plugins publish
 * and the links; its runs) on every change of my spaces, of the links or of the runs, for the
 * bar, the pages and Buddy alike. From one count to the next it tells the kinds what they must
 * keep reading (`Catalog.follow`), and records what arrived, moved or left (`core.space.*`), so
 * that a colleague's merge request is news here even when its plugin tells me nothing of it. What
 * a space holds when the server starts, and what comes just after I changed what it follows, is
 * no news. A space put aside follows nothing and tells nothing.
 */
export class Spaces extends Context.Service<
  Spaces,
  {
    readonly summaries: Stream.Stream<ReadonlyArray<SpaceSummary>>
    readonly view: (id: string) => Stream.Stream<SpaceView, Refused>
    /**
     * What of `events` each Buddy should hear: those about a target of its space, put under the
     * label the target has now, when the event's data does not name it.
     */
    readonly hearing: (events: ReadonlyArray<DaiveEvent>) => Effect.Effect<
      ReadonlyArray<{
        readonly buddy: string
        readonly awake: boolean
        readonly events: ReadonlyArray<DaiveEvent>
      }>
    >
    /** Buddy's session of the space `id`: the one it has, else a new one (always when `fresh`). */
    readonly buddy: (id: string, fresh: boolean) => Effect.Effect<string, Refused>
    /**
     * Lets Buddy start `subject` alone in `id` as the action is now (`digest`, what I saw), or
     * makes it ask again (`null`).
     */
    readonly letAlone: (
      id: string,
      subject: Subject,
      digest: string | null,
    ) => Effect.Effect<void, Refused>
    readonly setBuddy: (
      id: string,
      awake: boolean,
      alonePerDay: number,
    ) => Effect.Effect<void, Refused>
  }
>()("@daive/core/server/spaces/Spaces") {
  static readonly layer = Layer.effect(
    Spaces,
    Effect.gen(function* () {
      const store = yield* SpaceStore
      const catalog = yield* Catalog
      const links = yield* Links
      const runs = yield* RunStore
      const events = yield* Events
      const kinds = yield* EventKinds
      const sessions = yield* HeldSessions
      const workspaces = yield* Workspaces
      const registry = yield* ToolRegistry
      const home = yield* Home
      const { englishOf } = englishReader()

      const counted = yield* SubscriptionRef.make<ReadonlyArray<Counted> | null>(null)
      const counting = yield* Semaphore.make(1)
      const known = yield* SubscriptionRef.make<CatalogSnapshot | null>(null)

      // ——— The count ———

      /** What each space held at the last count, and since when what it follows is as it is. */
      const looks = new Map<string, { look: Look; follows: string; quietUntil: number }>()

      /** Records what changed in `one` since the last count. */
      const tell = (one: Counted, now: number) =>
        Effect.gen(function* () {
          const { id } = one.space
          const follows = JSON.stringify(one.space.follows)
          const look = lookOf(one.targets)
          const before = looks.get(id)
          const settling = before !== undefined && before.follows !== follows
          const quietUntil =
            before === undefined || settling ? now + SETTLING_MS : before.quietUntil
          looks.set(id, { look, follows, quietUntil })
          if (before === undefined || settling) return
          for (const change of changesOf(before.look, look)) {
            // What I asked for is still coming in: only a move of what was here is news.
            if (now < quietUntil && change.name !== "core.space.moved") continue
            yield* events
              .dispatch({
                name: change.name,
                data: {
                  space: id,
                  target: change.target,
                  ...(change.stage === null ? {} : { stage: change.stage }),
                  ...(change.was === null ? {} : { was: change.was }),
                },
                source: { owner: CORE_SOURCE, ref: `space:${id}`, href: spaceRoute(id) },
                // References and states only.
                trust: "own",
              })
              .pipe(
                Effect.catch((error) =>
                  Effect.logError(`The event ${change.name} of a space was refused`, error),
                ),
              )
          }
        })

      const count = Effect.gen(function* () {
        const snapshot = yield* SubscriptionRef.get(known)
        if (snapshot === null) return
        const spaces = yield* store.list
        const published = yield* readPublished(links, snapshot)
        const all = [...(yield* SubscriptionRef.get(runs.runs)).values()].map(summaryOf)
        const next = spaces.map((space): Counted => {
          const { targets, linked } = membersOf(space.parked ? [] : space.follows, published)
          return {
            space,
            targets,
            linked,
            runs: worksOf(all, {
              keys: new Set(targets.map(({ target }) => targetKey(target.ref))),
              kept: new Set(space.runs),
              buddy: space.buddy,
            }),
          }
        })
        yield* SubscriptionRef.set(counted, next)
        yield* catalog.follow(
          askedOf(
            next
              .filter((one) => !one.space.parked)
              .map((one) => ({ follows: one.space.follows, linked: one.linked })),
          ),
        )
        const now = yield* Clock.currentTimeMillis
        for (const one of next) if (!one.space.parked) yield* tell(one, now)
        for (const id of [...looks.keys()]) {
          if (!next.some((one) => one.space.id === id && !one.space.parked)) looks.delete(id)
        }
      }).pipe(counting.withPermits(1), Effect.withSpan("spaces.Spaces.count"))

      yield* Stream.mergeAll(
        [
          // My own gesture shows at once.
          Stream.map(store.changes, noop),
          Stream.mergeAll(
            [
              Stream.mapEffect(catalog.snapshot, (snapshot) =>
                SubscriptionRef.set(known, snapshot),
              ),
              links.changes,
              Stream.map(SubscriptionRef.changes(runs.runs), noop),
            ],
            { concurrency: "unbounded" },
          ).pipe(
            // A count reads everything as it is: of a burst, one more is enough.
            Stream.buffer({ capacity: 1, strategy: "sliding" }),
            Stream.throttle({ cost: () => 1, units: 1, duration: QUIET, strategy: "shape" }),
          ),
        ],
        { concurrency: "unbounded" },
      ).pipe(
        Stream.runForEach(() => count),
        Effect.forkScoped,
      )

      // ——— What happened ———

      const held = yield* SubscriptionRef.make<ReadonlyArray<DaiveEvent>>([])
      const since = (yield* Clock.currentTimeMillis) - NEWS_FOR_MS
      yield* events.follow({ at: since, id: "" }).pipe(
        Stream.filter(isTellable),
        Stream.groupedWithin(500, "100 millis"),
        Stream.runForEach((some) =>
          SubscriptionRef.update(held, (all) => [...all, ...some].slice(-EVENTS_HELD)),
        ),
        Effect.forkScoped,
      )

      const live = SubscriptionRef.changes(counted).pipe(
        Stream.filter((all): all is ReadonlyArray<Counted> => all !== null),
      )

      const view = (id: string): Stream.Stream<SpaceView, Refused> =>
        Stream.unwrap(
          Effect.as(
            store.get(id),
            Stream.zipLatestAll(live, SubscriptionRef.changes(held), kinds.changes).pipe(
              Stream.debounce("50 millis"),
              Stream.map(([all, happened, declared]) => {
                const one = all.find((it) => it.space.id === id)
                return one === undefined ? null : viewOf(one, happened, declared)
              }),
              // Just made and not counted yet, or removed.
              Stream.filter((view): view is SpaceView => view !== null),
              Stream.changesWith(same),
            ),
          ),
        )

      // ——— Buddy ———

      /** The space whose Buddy is the session `session`. */
      const spaceOfBuddy = (session: string) =>
        Effect.map(store.list, (all) => all.find((one) => one.buddy === session))

      yield* registry.register(
        CORE_SOURCE,
        sessionTool({
          name: SPACE_TOOL,
          description:
            "Reads the space of this conversation as it is now: its issues, merge requests and other targets (stage, who has it, what each is linked to) and the runs that work on them. Reads only.",
          parameters: Schema.Struct({}),
          handler: (_, call) =>
            Effect.gen(function* () {
              const space = yield* spaceOfBuddy(call.session.id)
              const one = (yield* SubscriptionRef.get(counted))?.find(
                (it) => it.space.id === space?.id,
              )
              if (one === undefined) {
                return yield* Effect.fail({
                  message: "This conversation is no longer the one of a space.",
                })
              }
              // What people outside wrote stays out: a tool of its plugin reads it, fenced.
              const outside = new Set<string>()
              for (const { target } of one.targets) {
                const now = yield* links.published(target.ref)
                if (now?.outside === true) outside.add(targetKey(target.ref))
              }
              return spaceForModel(one.space, one, yield* SubscriptionRef.get(known), {
                englishOf,
                outside,
              })
            }),
        }),
      )

      const buddy = Effect.fn("spaces.Spaces.buddy")(function* (id: string, fresh: boolean) {
        const space = yield* store.get(id)
        if (!fresh && space.buddy !== null) {
          const there = yield* Effect.option(sessions.get(space.buddy))
          if (Option.isSome(there)) return space.buddy
        }
        const place = space.workspace === null ? null : yield* workspaces.get(space.workspace)
        const session = yield* sessions.create(
          new SessionSpec({
            cwd: place === null ? yield* home.folder(`spaces/${id}`) : place.path,
            ...(place === null ? {} : { workspace: place.id }),
            title: `Buddy · ${space.name}`,
            grant: ME_GRANT,
            subagents: true,
            tools: [SPACE_TOOL_NAME],
            instructions: buddyInstructions(space),
            origin: new SessionOrigin({
              plugin: CORE_SOURCE,
              kind: SPACE_SESSION_KIND,
              label: space.name,
              href: spaceRoute(id),
              panel: true,
            }),
          }),
        )
        yield* store.change(id, { buddy: session.id })
        return session.id
      })

      return Spaces.of({
        summaries: live.pipe(
          Stream.map((all) => all.map(summaryOfSpace)),
          Stream.changesWith(same),
        ),
        view,
        hearing: Effect.fn("spaces.Spaces.hearing")((some: ReadonlyArray<DaiveEvent>) =>
          Effect.map(SubscriptionRef.get(counted), (all) =>
            (all ?? []).flatMap(({ space, targets }) => {
              if (space.buddy === null || space.parked) return []
              const heard = heardIn(some, space.id, targets)
              return heard.length === 0
                ? []
                : [{ buddy: space.buddy, awake: space.awake, events: heard }]
            }),
          ),
        ),
        buddy,
        letAlone: Effect.fn("spaces.Spaces.letAlone")(function* (
          id: string,
          subject: Subject,
          digest: string | null,
        ) {
          const space = yield* store.get(id)
          const others = space.alone.filter(
            (one) => subjectKey(one.subject) !== subjectKey(subject),
          )
          if (digest === null) return yield* store.change(id, { alone: others })
          const snapshot = yield* SubscriptionRef.get(known)
          const action = snapshot === null ? null : launchableIn(snapshot, subject)
          if (action === null) return yield* refused(SpacesMessages.text("refused.action"))
          if (action.digest !== digest)
            return yield* refused(SpacesMessages.text("refused.changed"))
          const kind = yield* catalog.kindOf(subject)
          if (
            action.issues.length > 0 ||
            (kind.unapproved !== undefined && (yield* kind.unapproved(subject.name)))
          ) {
            return yield* refused(SpacesMessages.text("refused.unapproved"))
          }
          const at = yield* Clock.currentTimeMillis
          yield* store.change(id, { alone: [...others, { subject, digest, at }] })
        }),
        setBuddy: Effect.fn("spaces.Spaces.setBuddy")(function* (
          id: string,
          awake: boolean,
          alonePerDay: number,
        ) {
          if (alonePerDay < 1 || alonePerDay > SPACE_LIMITS.alonePerDay) {
            return yield* refused(
              SpacesMessages.text("refused.perDay", { max: SPACE_LIMITS.alonePerDay }),
            )
          }
          yield* store.change(id, { awake, alonePerDay })
        }),
      })
    }),
  )
}

const summaryOfSpace = ({ space, targets, runs }: Counted): SpaceSummary => {
  const alive = runs.filter((run) => !isEnded(run.status) || run.waitingForMe)
  return {
    space: spaceOf(space),
    targets: targets.length,
    runs: alive.map((run) => run.id),
    sessions: [...new Set(alive.flatMap((run) => run.sessions))],
  }
}

const viewOf = (
  { space, targets, runs }: Counted,
  events: ReadonlyArray<DaiveEvent>,
  kinds: ReadonlyArray<EventKind>,
): SpaceView => {
  const labels = new Map(kinds.map((kind) => [kind.name, kind.label]))
  return {
    targets: targets.slice(0, SPACE_LIMITS.targets),
    total: targets.length,
    runs,
    news: newsOf(events, {
      id: space.id,
      targets,
      runs,
      labelOf: (name) => labels.get(name) ?? null,
    }),
  }
}
