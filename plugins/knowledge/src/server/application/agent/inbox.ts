import {
  fingerprint,
  isSleeping,
  newDraftId,
  type SessionSummary,
  type SessionTurn,
  type TargetRef,
  type Trust,
  targetKey,
  worksInBackground,
} from "@daive/sdk/contracts"
import {
  Catalog,
  Events,
  PluginFiles,
  PluginSettings,
  Redactor,
  type Runs,
  Sessions,
  SessionTexts,
  Workspaces,
} from "@daive/sdk/server"
import {
  Clock,
  Effect,
  Option,
  Random,
  type Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { type InboxItem, KnowledgePlugin } from "../../../shared/index.ts"
import type { OntologyFile } from "../../ports.ts"
import {
  INBOX_FILE,
  INBOX_SPEC,
  type InboxState,
  openedLate,
  SAID_SPEC,
  saidFile,
  type WaitingItem,
} from "./files.ts"
import { catalogNow, makeIsKeepersRun } from "./keepers.ts"
import { readTarget, titleOf, trustOf } from "./targets.ts"

/** A session is over once nothing was said in it for this long. */
export const IDLE_MS = 30 * 60_000
/** A target is gone once it was not published for this long: its plugin may be reading it again. */
const GONE_MS = 2 * 60_000
/** More targets gone at once than this: I changed what is copied, nothing was closed. */
const GONE_AT_ONCE = 20
/** The most items that wait: past it, the oldest go, never a note. */
const ITEMS_AT_MOST = 300
/** The most notes that wait. */
const NOTES_AT_MOST = 200

/** The session writes the base: whatever it says, it is never news. */
const NEVER = { turns: 0, at: Number.MAX_SAFE_INTEGER, mark: "" }

/** A note a session leaves. */
export interface NewNote {
  readonly text: string
  readonly about: ReadonlyArray<string>
  readonly session: string
  readonly outside: boolean
}

/** What an item says, and who wrote it. */
export interface ReadItem {
  readonly text: string
  readonly trust: Trust
}

export interface Took {
  /** Those that did wait. */
  readonly taken: ReadonlyArray<string>
  /** Of those, the sessions that said more since they were read: that part waits. */
  readonly wentOn: ReadonlyArray<string>
}

/**
 * What waits for the agent: the sessions that ended, the targets of the ontology that were closed,
 * the notes left for the base. It is looked at every minute, and as soon as a session starts, ends
 * or goes; what is new is told by one event each (`knowledge.arrived`), which feeds the base.
 */
export interface Inbox {
  readonly now: Effect.Effect<ReadonlyArray<InboxItem>>
  /** At once, then on every change. */
  readonly changes: Stream.Stream<ReadonlyArray<InboxItem>>
  /** Looks for what is new. */
  readonly look: Effect.Effect<void>
  readonly find: (id: string) => Effect.Effect<WaitingItem | null>
  readonly read: (item: WaitingItem) => Effect.Effect<ReadItem, { readonly message: string }>
  /** `false`: too many notes wait already. */
  readonly keep: (note: NewNote) => Effect.Effect<boolean>
  /** Takes these items out, as the agent read them. */
  readonly take: (ids: ReadonlyArray<string>) => Effect.Effect<Took>
  /** I take the item `id` out, whatever it says. */
  readonly skip: (id: string) => Effect.Effect<void>
  /** Tells again that something waits, when something does: nothing new may come to say it. */
  readonly remind: Effect.Effect<void>
  /** The session `id` writes the base: what is said in it never comes here. */
  readonly neverTake: (id: string) => Effect.Effect<void>
  /** Whether a session writes the base, itself or for an agent that does. */
  readonly isOwn: (session: Pick<SessionSummary, "id" | "run">) => Effect.Effect<boolean>
  /** Whether I left the workspace of a session out. */
  readonly isLeftOut: (session: Pick<SessionSummary, "workspace" | "cwd">) => Effect.Effect<boolean>
}

const rowOf = ({ id, what, title, at, outside }: WaitingItem): InboxItem => ({
  id,
  what,
  title,
  at,
  outside,
})

const keyOf = ({ id, at }: InboxItem): string => `${id}@${at}`

const folderPath = (path: string): string => path.replace(/\/+$/, "")

/** What the last messages of `turns` say. Never when: a conversation read again has other times. */
const markOf = (turns: ReadonlyArray<SessionTurn>): string =>
  fingerprint(turns.slice(-2).map(({ who, text }) => [who, text]))

/**
 * What of `turns` was said after `taken`. Claude Code may have made the conversation shorter since,
 * which shows once Daive starts again: the place is then where the same last messages are, and all
 * of it is new when they are not there any more.
 */
const freshIn = (
  turns: ReadonlyArray<SessionTurn>,
  taken: InboxState["taken"][string] | undefined,
): ReadonlyArray<SessionTurn> => {
  if (taken === undefined) return turns
  const endsAt = (count: number) => markOf(turns.slice(0, count)) === taken.mark
  if (taken.turns <= turns.length && endsAt(taken.turns)) return turns.slice(taken.turns)
  for (let count = turns.length; count > 0; count -= 1) {
    if (endsAt(count)) return turns.slice(count)
  }
  return turns
}

export const makeInbox = (
  ontology: OntologyFile,
): Effect.Effect<
  Inbox,
  never,
  | Catalog
  | Events
  | PluginFiles
  | PluginSettings
  | Redactor
  | Runs
  | Scope.Scope
  | Sessions
  | SessionTexts
  | Workspaces
> =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const events = yield* Events
    const files = yield* PluginFiles
    const settings = yield* PluginSettings
    const redactor = yield* Redactor
    const sessions = yield* Sessions
    const texts = yield* SessionTexts
    const workspaces = yield* Workspaces
    const isKeepersRun = yield* makeIsKeepersRun
    const file = yield* openedLate(files, INBOX_FILE, INBOX_SPEC)
    const revision = yield* SubscriptionRef.make(0)
    const rows = Effect.map(file.read, ({ items }) => items.map(rowOf))
    const changing = yield* Semaphore.make(1)
    const looking = yield* Semaphore.make(1)

    /** Replaces the state, one change at a time; the same one given back writes nothing. */
    const change = (f: (state: InboxState) => InboxState) =>
      changing.withPermit(
        Effect.gen(function* () {
          const before = yield* file.read
          const next = f(before)
          if (next === before) return
          yield* file.write(next)
          yield* SubscriptionRef.update(revision, (count) => count + 1)
          for (const { of } of before.items) {
            if (
              of._tag === "Session" &&
              !next.items.some((one) => one.of._tag === "Session" && one.of.session === of.session)
            ) {
              yield* files.remove(saidFile(of.session))
            }
          }
        }),
      )

    /** What was said in `session` and waits to be read; `null` for a file of a later Daive. */
    const said = (session: string) =>
      Effect.orElseSucceed(files.file(saidFile(session), SAID_SPEC), () => null)

    const isLeftOut: Inbox["isLeftOut"] = ({ workspace, cwd }) =>
      Effect.gen(function* () {
        const { skipWorkspaces } = yield* settings.read(KnowledgePlugin.settings)
        const named = new Set(
          skipWorkspaces.map((one) => folderPath(one.trim()).toLowerCase()).filter((one) => one),
        )
        if (named.size === 0) return false
        return (yield* workspaces.list).some(({ id, name, path }) => {
          const isIn = id === workspace || cwd === path || cwd.startsWith(`${folderPath(path)}/`)
          return isIn && [id, name, folderPath(path)].some((one) => named.has(one.toLowerCase()))
        })
      })

    /** Whether what `summary` says may come here: neither this plugin's own work nor left out. */
    const isNews = (summary: SessionSummary) =>
      Effect.gen(function* () {
        if (summary.origin?.plugin === KnowledgePlugin.id) return false
        if (yield* isKeepersRun(summary.run)) return false
        return !(yield* isLeftOut(summary))
      })

    /** The sessions as they were last seen, by id. */
    let seen: ReadonlyMap<string, SessionSummary> = new Map()
    /** Those that were closed since the last look, as they were: their texts are still read. */
    const closed = new Map<string, SessionSummary>()

    /** Told of each change: a run closes its session as soon as it ends, long before a look. */
    const follow = (all: ReadonlyArray<SessionSummary>) => {
      const now = new Map(all.map((one) => [one.id, one]))
      for (const [id, one] of seen) if (!now.has(id)) closed.set(id, one)
      for (const id of now.keys()) closed.delete(id)
      seen = now
    }

    const isIdle = (summary: SessionSummary, now: number): boolean =>
      summary.status !== "running" &&
      summary.status !== "waiting" &&
      !isSleeping(summary.sleep) &&
      !worksInBackground(summary) &&
      now - summary.updatedAt >= IDLE_MS

    /** The sessions that ended, with all they said and what of it was not given yet. */
    const endedSessions = (state: InboxState, now: number, gone: ReadonlyArray<SessionSummary>) =>
      Effect.gen(function* () {
        const held = yield* sessions.list
        const idle = held.filter((one) => isIdle(one, now))
        const left = gone.filter(({ id }) => !held.some((one) => one.id === id))
        const ended: Array<{
          readonly summary: SessionSummary
          readonly turns: ReadonlyArray<SessionTurn>
          readonly fresh: ReadonlyArray<SessionTurn>
        }> = []
        for (const summary of [...idle, ...left]) {
          const taken = state.taken[summary.id]
          if (summary.updatedAt <= (taken?.at ?? state.since ?? now)) continue
          if (!(yield* isNews(summary))) continue
          const read = yield* Effect.option(texts.read(summary.id))
          if (Option.isNone(read)) continue
          ended.push({ summary, turns: read.value, fresh: freshIn(read.value, taken) })
        }
        return ended
      })

    /** When a target was first seen missing, by its key. */
    const missing = new Map<string, number>()

    /**
     * The targets that were published and are no more because they are over: closed, merged, done.
     * One is when its kind says where its targets stand and it stands nowhere any more. Another left
     * for a filter I changed or for a colleague: nobody is done with it.
     */
    const closedTargets = (state: InboxState, kinds: ReadonlyArray<string>, now: number) =>
      Effect.gen(function* () {
        const infos = (yield* catalogNow.pipe(Effect.provideService(Catalog, catalog)))?.targetKinds
        const published: Record<string, ReadonlyArray<string>> = {}
        const over: Array<WaitingItem> = []
        for (const kind of kinds) {
          const before = state.published[kind]
          const info = infos?.find((one) => one.kind === kind)
          // Its plugin is not there now: what it published is still to compare.
          if (info === undefined) {
            if (before !== undefined) published[kind] = before
            continue
          }
          const held = new Set((yield* catalog.targets(kind)).map(({ ref }) => ref.id))
          const gone = (before ?? []).filter((id) => !held.has(id))
          for (const id of held) missing.delete(targetKey({ kind, id }))
          const waited: Array<string> = []
          for (const id of gone.length > GONE_AT_ONCE ? [] : gone) {
            const ref: TargetRef = { kind, id }
            const key = targetKey(ref)
            const since = missing.get(key) ?? now
            missing.set(key, since)
            if (now - since < GONE_MS) {
              waited.push(id)
              continue
            }
            missing.delete(key)
            const found = yield* catalog.resolve(ref).pipe(
              Effect.catchTags({
                TargetMissing: () => Effect.succeed(null),
                TargetUnreachable: () => Effect.succeed("later" as const),
              }),
            )
            if (found === "later") waited.push(id)
            else if (found !== null && info.stages.length > 0 && found.stages.length === 0) {
              over.push({
                id: `target:${key}`,
                what: "target",
                title: titleOf(found),
                at: now,
                outside: trustOf(info, found) === "outside",
                of: { _tag: "Target", ref },
              })
            }
          }
          published[kind] = [...held, ...waited].toSorted()
        }
        return { over, published }
      })

    /** `key` names what came: told once. */
    const tell = ({ what }: InboxItem, waiting: number, key?: string) =>
      events
        .dispatch(KnowledgePlugin.events.arrived, {
          data: { what, waiting },
          key,
        })
        .pipe(
          Effect.catch(({ message }) =>
            Effect.logWarning("What arrived for the knowledge base was not told", message),
          ),
        )

    const look = looking.withPermit(
      Effect.gen(function* () {
        const document = Option.getOrNull(yield* Effect.option(ontology.usable))
        // A session closed before there is an ontology is not news.
        if (document === null) return closed.clear()
        const now = yield* Clock.currentTimeMillis
        const state = yield* file.read
        const gone = [...closed.values()]
        const kinds = document.types.flatMap(({ from }) => from ?? [])
        const { over: overTargets, published } = yield* closedTargets(state, kinds, now)
        // The first time, all of it was there before.
        if (state.since === null) {
          yield* change((held) => ({ ...held, since: now, published }))
          return closed.clear()
        }
        const ended = yield* endedSessions(state, now, gone)
        const taken: Record<string, InboxState["taken"][string]> = {}
        const over: Array<WaitingItem> = []
        for (const { summary, turns, fresh } of ended) {
          const id = `session:${summary.id}`
          const kept = yield* said(summary.id)
          if (kept === null) continue
          taken[summary.id] = { turns: turns.length, at: summary.updatedAt, mark: markOf(turns) }
          if (fresh.length === 0) continue
          const waits = state.items.some((one) => one.id === id)
          yield* kept.update((held) =>
            waits
              ? { ...held, turns: [...held.turns, ...fresh] }
              : { version: 1 as const, turns: fresh },
          )
          over.push({
            id,
            what: "session",
            title: summary.title,
            at: now,
            outside: summary.readOutside,
            of: {
              _tag: "Session",
              session: summary.id,
              workspace: summary.workspace,
              cwd: summary.cwd,
            },
          })
        }
        const leftOut = new Set<string>()
        for (const { id, of } of state.items) {
          if (of._tag === "Session" && (yield* isLeftOut(of))) leftOut.add(id)
        }
        const found = [...over, ...overTargets]
        const listed = new Set((yield* sessions.list).map(({ id }) => id))
        // One that closes during this look is still to be judged by the next.
        const isKnown = (id: string) => listed.has(id) || seen.has(id) || closed.has(id)
        yield* change((before) => {
          const waiting = before.items.filter(({ id }) => !leftOut.has(id))
          const more = found.filter((one) => !waiting.some(({ id }) => id === one.id))
          // A session that goes on while it waits is still one item, outside if any of it is.
          const grown = waiting.map((one) =>
            over.some(({ id, outside }) => id === one.id && outside)
              ? { ...one, outside: true }
              : one,
          )
          const next: InboxState = {
            ...before,
            items: bounded([...grown, ...more]),
            taken: Object.fromEntries(
              Object.entries({ ...before.taken, ...taken }).filter(
                ([id, { at }]) => isKnown(id) || (at !== NEVER.at && now - at < KEPT_MS),
              ),
            ),
            published,
          }
          return JSON.stringify(next) === JSON.stringify(before) ? before : next
        })
        for (const one of gone) if (closed.get(one.id) === one) closed.delete(one.id)
        const { items } = yield* file.read
        const kept = new Set(items.map(({ id }) => id))
        // Past the bound, a session that ended is not kept, nor is what was said in it.
        yield* Effect.forEach(
          over.filter(({ id }) => !kept.has(id)),
          ({ of }) => (of._tag === "Session" ? files.remove(saidFile(of.session)) : Effect.void),
        )
        const waited = new Set(state.items.map(({ id }) => id))
        yield* Effect.forEach(
          found.filter(({ id }) => kept.has(id) && !waited.has(id)),
          (item) => tell(item, items.length, keyOf(item)),
        )
      }),
    )

    // Each session that starts, ends or goes; and the time that passes.
    const moved = sessions.changes.pipe(
      Stream.tap((all) => Effect.sync(() => follow(all))),
      Stream.map((all) =>
        all
          .map(({ id, status }) => `${id} ${status}`)
          .toSorted()
          .join("\n"),
      ),
      Stream.changes,
    )
    yield* Stream.merge(Stream.merge(moved, ontology.changes), Stream.tick("1 minute")).pipe(
      Stream.debounce("200 millis"),
      Stream.runForEach(() =>
        Effect.catchCause(look, (cause) =>
          Effect.logWarning("What is new for the knowledge base was not looked at", cause),
        ),
      ),
      Effect.forkScoped,
    )

    const drop = (ids: ReadonlyArray<string>) =>
      change((state) => {
        const items = state.items.filter(({ id }) => !ids.includes(id))
        return items.length === state.items.length ? state : { ...state, items }
      })

    // Never during a look, which adds to what a session said.
    const take: Inbox["take"] = (ids) =>
      looking.withPermit(
        Effect.gen(function* () {
          const found = (yield* file.read).items.filter(({ id }) => ids.includes(id))
          const wentOn: Array<string> = []
          for (const { id, of } of found) {
            const kept = of._tag === "Session" ? yield* said(of.session) : null
            if (kept === null) continue
            const { turns, read = 0 } = yield* kept.read
            // Never read, it was judged by its title: all of it goes.
            if (read === 0 || read >= turns.length) continue
            yield* kept.write({ version: 1, turns: turns.slice(read) })
            wentOn.push(id)
          }
          yield* drop(ids.filter((id) => !wentOn.includes(id)))
          return { taken: found.map(({ id }) => id), wentOn }
        }),
      )

    return {
      now: rows,
      changes: Stream.mapEffect(SubscriptionRef.changes(revision), () => rows),
      look,
      find: (id) =>
        Effect.map(file.read, (state) => state.items.find((one) => one.id === id) ?? null),
      read: (item) =>
        Effect.gen(function* () {
          const { of } = item
          if (of._tag === "Target") {
            const { text, trust } = yield* readTarget(of.ref).pipe(
              Effect.provideService(Catalog, catalog),
            )
            return { text: yield* redactor.scrub(text), trust }
          }
          if (of._tag === "Note") {
            const about = of.about.length === 0 ? "" : `\n\nabout: ${of.about.join(", ")}`
            return { text: `${of.text}${about}`, trust: item.outside ? "outside" : "own" }
          }
          if (yield* isLeftOut(of)) {
            yield* drop([item.id])
            return yield* Effect.fail({
              message:
                "The person leaves this session's folder out: it was taken out of the inbox.",
            })
          }
          const kept = yield* said(of.session)
          const turns =
            kept === null
              ? []
              : (yield* kept.update((held) => ({ ...held, read: held.turns.length }))).turns
          if (turns.length === 0) {
            return yield* Effect.fail({
              message: "Nothing of this session is left to read: take it out with knowledge_done.",
            })
          }
          return {
            text: turns
              .map(({ who, text }) => `${who === "me" ? "The person" : "Claude"}:\n${text}`)
              .join("\n\n"),
            trust: item.outside ? "outside" : "own",
          }
        }),
      keep: ({ text, about, session, outside }) =>
        Effect.gen(function* () {
          const state = yield* file.read
          if (state.items.filter(({ what }) => what === "note").length >= NOTES_AT_MOST)
            return false
          const now = yield* Clock.currentTimeMillis
          const [clean, ...refs] = yield* Effect.forEach([text.trim(), ...about], redactor.scrub)
          const words = clean ?? ""
          const item: WaitingItem = {
            id: `note:${newDraftId(now, yield* Random.next)}`,
            what: "note",
            title: titleOfNote(words),
            at: now,
            outside,
            of: { _tag: "Note", text: words, about: refs, session },
          }
          yield* change((held) => ({ ...held, items: bounded([...held.items, item]) }))
          yield* tell(item, (yield* file.read).items.length, keyOf(item))
          return true
        }),
      take,
      skip: (id) => looking.withPermit(drop([id])),
      remind: Effect.gen(function* () {
        const { items } = yield* file.read
        const [first] = items
        if (first === undefined) return
        yield* tell(first, items.length)
      }),
      neverTake: (id) =>
        change((state) =>
          state.taken[id]?.at === NEVER.at
            ? state
            : { ...state, taken: { ...state.taken, [id]: NEVER } },
        ),
      isOwn: ({ id, run }) =>
        Effect.flatMap(file.read, ({ taken }) =>
          taken[id]?.at === NEVER.at ? Effect.succeed(true) : isKeepersRun(run),
        ),
      isLeftOut,
    }
  })

/** How long a session that is gone is remembered, should it be opened again. */
const KEPT_MS = 30 * 24 * 60 * 60_000

const TITLE_AT_MOST = 80

const titleOfNote = (text: string): string => {
  const line = text.split("\n", 1)[0] ?? ""
  return line.length <= TITLE_AT_MOST ? line : `${line.slice(0, TITLE_AT_MOST - 1).trimEnd()}…`
}

/** `items` without the oldest past the bound; a note is never dropped. */
const bounded = (items: ReadonlyArray<WaitingItem>): ReadonlyArray<WaitingItem> => {
  let over = items.length - ITEMS_AT_MOST
  return over <= 0
    ? items
    : items.filter(({ what }) => {
        if (what === "note" || over <= 0) return true
        over -= 1
        return false
      })
}
