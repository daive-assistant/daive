import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Path,
  Random,
  Schema,
  type Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import {
  type DraftFile,
  type DraftFolderEvent,
  DraftMessages,
  type DraftSummary,
  draftLabelOf,
  fingerprint,
  isDraftId,
  isUnderWay,
  newDraftId,
  Refused,
  type SessionSummary,
  type Text,
} from "../contracts/index.ts"
import { writeAtomically } from "./Files.ts"
import { PluginContext } from "./index.ts"
import { Sessions } from "./Sessions.ts"

/** Daive's own files in a draft (its meta), never followed, never copied when it is saved. */
export const DRAFT_DAIVE_FOLDER = ".daive"
const META_FILE = `${DRAFT_DAIVE_FOLDER}/draft.json`

const DraftMeta = Schema.Struct({
  version: Schema.Literal(1),
  createdAt: Schema.Number,
  origin: Schema.NullOr(Schema.String),
})
const decodeMeta = Schema.decodeUnknownOption(Schema.fromJsonString(DraftMeta))
const encodeMeta = Schema.encodeSync(DraftMeta)

/** What a followed draft gives at most: its first files, each up to a size. */
const LIMITS = { files: 64, bytes: 512 * 1024 } as const

/** How often a draft (and the list) is read again when the watcher misses a change. */
const FOLLOW_POLL = "1 second"
const LIST_POLL = "3 seconds"

/** The digest of a file's text, as a write names its `base`: `fingerprint` of the text. */
export const draftFileDigest = (content: string): string => fingerprint(content)

/**
 * Whether `path` may be a file of a draft: relative, inside it, not one of Daive's own. Pure, for
 * the tests and every plugin that writes one from what the web sends.
 */
export const isDraftPath = (path: string): boolean => {
  if (path === "" || path.startsWith("/") || path.includes("\\") || path.includes("\0"))
    return false
  const parts = path.split("/")
  return (
    parts.every((part) => part !== "" && part !== "." && part !== "..") && parts[0] !== ".daive"
  )
}

/** Whether a draft's file is followed by default: not in a dot folder nor `node_modules`. */
export const followedByDefault = (path: string): boolean =>
  path
    .split("/")
    .slice(0, -1)
    .every((part) => !part.startsWith(".") && part !== "node_modules")

/** How the drafts of one editor are kept (`makeDrafts`). */
export interface DraftsSpec {
  /** The folder holding them, one folder each (`<plugin data>/drafts`); made if missing. */
  readonly root: string
  /**
   * The origin's `kind` of the plugin's author sessions (`AuthorSpec.kind`): those about a draft
   * (label `draftLabelOf(id)`) follow it to where it is saved.
   */
  readonly authorKind: string
  /** Its title and one line for the list, read from its files. */
  readonly summaryOf?: (files: ReadonlyArray<DraftFile>) => {
    readonly title: string | null
    readonly detail: string | null
  }
  /** Which files the editor follows; `followedByDefault` without it. */
  readonly follows?: (path: string) => boolean
}

/** What a draft holds now. */
export interface DraftSnapshot {
  readonly id: string
  readonly folder: string
  readonly files: ReadonlyArray<DraftFile>
  readonly digest: string
  readonly changedAt: number
}

/** Where a draft went on its first save, as its plugin's `save` says it (`Drafts.promote`). */
export interface DraftPromotion {
  /** The key it is saved under: what its followers' `Gone` says. */
  readonly savedAs: string
  /**
   * Where its folder moves, whole, without Daive's own files (a thing kept as a folder): absent
   * when the save copied what it needed (into a file of its own) and the draft just goes.
   */
  readonly moveTo?: string | undefined
  /** The folder its author sessions go on in (it exists once the draft moved). */
  readonly cwd: string
  /** Their origin's label and link from now on: the thing's own. */
  readonly label: string
  readonly href?: string | undefined
  /** Their name from now on, the thing's own title; unchanged without. */
  readonly title?: string | undefined
}

/** What makes a new draft. */
export interface NewDraft {
  /**
   * Its id, when the caller chose it (`newDraftId`): made once, however often it is asked. A draft
   * already there is given as it is, its files untouched, so that an editor asking again (an
   * answer lost, two changes at once) never makes two. One of its own without.
   */
  readonly id?: string | undefined
  /** The files it starts with, written after the copy. */
  readonly files: ReadonlyArray<DraftFile>
  /** A folder copied into it first (a copy of a thing kept as a folder), without its dot folders. */
  readonly copyFrom?: string | undefined
  /** What it was made from, in the plugin's words (`template:review`), for the list. */
  readonly origin?: string | null | undefined
}

/** The drafts of one editor of a plugin: made, listed, followed, written, thrown away, saved. */
export interface Drafts {
  readonly root: string
  /** The drafts, the latest change first. */
  readonly list: Effect.Effect<ReadonlyArray<DraftSummary>>
  /** The drafts, at once and on every change. */
  readonly changes: Stream.Stream<ReadonlyArray<DraftSummary>>
  readonly create: (draft: NewDraft) => Effect.Effect<DraftSnapshot, Refused>
  /** The folder of the draft `id`; `Refused` when there is none. */
  readonly folderOf: (id: string) => Effect.Effect<string, Refused>
  readonly read: (id: string) => Effect.Effect<DraftSnapshot, Refused>
  /** Its files, at once and on every change; `Gone` last once it is saved or thrown away. */
  readonly watch: (id: string) => Stream.Stream<DraftFolderEvent, Refused>
  /**
   * Writes the file `path` of the draft `id`. `base`: the digest of the file the editor read
   * (`draftFileDigest`), refused (`changed`) when the file says something else now; `null` writes
   * over whatever is there ("Keep mine"). Returns the file's new digest.
   */
  readonly write: (
    id: string,
    path: string,
    content: string,
    base: string | null,
  ) => Effect.Effect<string, Refused>
  readonly discard: (id: string) => Effect.Effect<void, Refused>
  /** The plugin's author sessions about the draft `id`, held now. */
  readonly authors: (id: string) => Effect.Effect<ReadonlyArray<SessionSummary>>
  /**
   * Saves the draft `id` for the first time: `save` reads it and keeps it where the thing lives
   * (a file, a folder named after it) and says where it went; then the draft goes (or moves to
   * `moveTo`) and its author sessions follow (`OwnSession.relocate`, with the thing's label and
   * link): the conversation goes on there. Refused while one of them is in a turn (it writes in
   * the folder that moves). A session that cannot follow is logged; the save stands. `save` may
   * say more than the promotion (the thing it stored): `promote` gives it back as it is.
   */
  readonly promote: <A extends DraftPromotion, E>(
    id: string,
    save: (draft: DraftSnapshot) => Effect.Effect<A, E>,
  ) => Effect.Effect<A, E | Refused>
  /** The key the draft `id` was saved as while this Daive runs; `null` when it was not. */
  readonly savedAs: (id: string) => string | null
}

const refused = (message: Text) => new Refused({ message })

/**
 * The draft whose save runs in this fiber: the plugin's `save` may still write in it (its last
 * words), without waiting for the change that holds it.
 */
const Saving = Context.Reference<string | null>("@daive/sdk/server/Drafts/Saving", {
  defaultValue: () => null,
})

/** The drafts of one editor of this plugin (`draftsOf`). */
export const makeDrafts = (
  spec: DraftsSpec,
): Effect.Effect<
  Drafts,
  never,
  FileSystem.FileSystem | Path.Path | Sessions | PluginContext | Scope.Scope
> => Effect.flatMap(PluginContext, ({ manifest }) => draftsOf(manifest.id, spec))

/**
 * The drafts of one editor, one folder each under `spec.root`: made from a starter,
 * listed on the editor's list page, followed live (Claude writes there), written by the editor,
 * thrown away, or saved once and moved where the thing lives, its author sessions following.
 * Built once in the layer of `owner` (the `plugin` of its author sessions), for as long as it is
 * loaded.
 */
export const draftsOf = (
  owner: string,
  spec: DraftsSpec,
): Effect.Effect<Drafts, never, FileSystem.FileSystem | Path.Path | Sessions | Scope.Scope> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const sessions = yield* Sessions
    const root = spec.root
    const follows = spec.follows ?? followedByDefault
    yield* fs.makeDirectory(root, { recursive: true }).pipe(Effect.ignore)
    /** The drafts gone while this Daive runs: saved under a key, or thrown away (`null`). */
    const saved = new Map<string, string | null>()
    /**
     * One change of a draft's folder at a time: a write that comes during a save or a discard
     * would make the folder again once it went, and the draft would come back. The plugin's own
     * `save` writes without waiting (`Saving`).
     */
    const changing = yield* Semaphore.make(1)

    const dirOf = (id: string) => path.join(root, id)
    const isFolder = (dir: string) =>
      fs.stat(dir).pipe(
        Effect.map((info) => info.type === "Directory"),
        Effect.orElseSucceed(() => false),
      )
    const readText = (file: string) =>
      fs.readFileString(file).pipe(Effect.orElseSucceed((): string | null => null))
    const writeFailed = (error: { readonly message: string }) =>
      refused(DraftMessages.text("writeFailed", { reason: error.message }))

    /** Its followed files and their latest change, recursively, Daive's own and dot folders aside. */
    const filesIn = (dir: string) =>
      Effect.gen(function* () {
        const found: Array<DraftFile> = []
        let changedAt = 0
        const visit = (relative: string): Effect.Effect<void> =>
          Effect.gen(function* () {
            const entries = yield* fs
              .readDirectory(relative === "" ? dir : path.join(dir, relative))
              .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
            for (const entry of entries.toSorted()) {
              if (found.length >= LIMITS.files) return
              if (relative === "" && entry === DRAFT_DAIVE_FOLDER) continue
              const inFolder = relative === "" ? entry : `${relative}/${entry}`
              const full = path.join(dir, inFolder)
              const info = yield* fs.stat(full).pipe(Effect.orElseSucceed(() => null))
              if (info === null) continue
              if (info.mtime._tag === "Some")
                changedAt = Math.max(changedAt, info.mtime.value.getTime())
              if (info.type === "Directory") {
                if (!entry.startsWith(".") && entry !== "node_modules") yield* visit(inFolder)
              } else if (
                info.type === "File" &&
                !entry.startsWith(".") &&
                follows(inFolder) &&
                Number(info.size) <= LIMITS.bytes
              ) {
                const content = yield* readText(full)
                if (content !== null) found.push({ path: inFolder, content })
              }
            }
          })
        yield* visit("")
        return { files: found, changedAt }
      })

    const snapshotOf = (id: string, dir: string) =>
      Effect.map(
        filesIn(dir),
        ({ files, changedAt }): DraftSnapshot => ({
          id,
          folder: dir,
          files,
          digest: fingerprint(files.map((one) => [one.path, one.content])),
          changedAt,
        }),
      )

    const summaryOf = (id: string) =>
      Effect.gen(function* () {
        const dir = dirOf(id)
        if (!isDraftId(id) || !(yield* isFolder(dir))) return null
        const meta = decodeMeta((yield* readText(path.join(dir, META_FILE))) ?? "")
        const snapshot = yield* snapshotOf(id, dir)
        const words = spec.summaryOf?.(snapshot.files) ?? { title: null, detail: null }
        const summary: DraftSummary = {
          id,
          title: words.title,
          detail: words.detail,
          origin: meta._tag === "Some" ? meta.value.origin : null,
          createdAt: meta._tag === "Some" ? meta.value.createdAt : snapshot.changedAt,
          changedAt: snapshot.changedAt,
        }
        return summary
      })

    const readAll = Effect.gen(function* () {
      const entries = yield* fs
        .readDirectory(root)
        .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
      const found = yield* Effect.forEach(entries.filter(isDraftId), summaryOf)
      return found
        .flatMap((one) => (one === null ? [] : [one]))
        .toSorted((a, b) => b.changedAt - a.changedAt || a.id.localeCompare(b.id))
    })

    const listed = yield* SubscriptionRef.make<ReadonlyArray<DraftSummary>>(yield* readAll)
    const refresh = Effect.gen(function* () {
      const next = yield* readAll
      const before = yield* SubscriptionRef.get(listed)
      if (JSON.stringify(before) !== JSON.stringify(next)) yield* SubscriptionRef.set(listed, next)
    })
    yield* Stream.merge(
      fs.watch(root, { recursive: true }).pipe(
        Stream.as(undefined),
        Stream.catch(() => Stream.empty),
      ),
      Stream.tick(LIST_POLL),
    ).pipe(
      Stream.debounce("120 millis"),
      Stream.runForEach(() => refresh),
      Effect.catchCause((cause) => Effect.logWarning("A plugin's drafts' watcher stopped", cause)),
      Effect.forkScoped,
    )

    const folderOf = (id: string) =>
      Effect.gen(function* () {
        const dir = dirOf(id)
        if (!isDraftId(id) || !(yield* isFolder(dir))) {
          return yield* refused(DraftMessages.text("unknown", { id }))
        }
        return dir
      })

    const write = (file: string, text: string) =>
      Effect.gen(function* () {
        yield* fs.makeDirectory(path.dirname(file), { recursive: true })
        yield* writeAtomically(file, text)
      }).pipe(Effect.provideService(FileSystem.FileSystem, fs), Effect.mapError(writeFailed))

    const create = Effect.fn("sdk.Drafts.create")(function* (draft: NewDraft) {
      const now = yield* Clock.currentTimeMillis
      const id = draft.id ?? newDraftId(now, yield* Random.next)
      if (!isDraftId(id)) return yield* refused(DraftMessages.text("unknown", { id }))
      const dir = dirOf(id)
      for (const one of draft.files) {
        if (!isDraftPath(one.path)) {
          return yield* refused(DraftMessages.text("badPath", { path: one.path }))
        }
      }
      const making = Effect.gen(function* () {
        yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.mapError(writeFailed))
        if (draft.copyFrom !== undefined) {
          const from = draft.copyFrom
          for (const entry of yield* fs.readDirectory(from).pipe(Effect.mapError(writeFailed))) {
            if (entry.startsWith(".")) continue
            yield* fs
              .copy(path.join(from, entry), path.join(dir, entry))
              .pipe(Effect.mapError(writeFailed))
          }
        }
        for (const one of draft.files) yield* write(path.join(dir, one.path), one.content)
        yield* write(
          path.join(dir, META_FILE),
          `${JSON.stringify(
            encodeMeta({ version: 1, createdAt: now, origin: draft.origin ?? null }),
            null,
            2,
          )}\n`,
        )
      }).pipe(
        Effect.tapError(() => fs.remove(dir, { recursive: true, force: true }).pipe(Effect.ignore)),
      )
      yield* changing.withPermit(
        Effect.gen(function* () {
          // Gone already (saved, thrown away): asked again late, it does not come back.
          if (saved.has(id)) return yield* refused(DraftMessages.text("unknown", { id }))
          // Whole or not at all: one cut short would be given later as the draft already there.
          if (!(yield* isFolder(dir))) yield* Effect.uninterruptible(making)
        }),
      )
      yield* refresh
      return yield* snapshotOf(id, dir)
    })

    const read = Effect.fn("sdk.Drafts.read")(function* (id: string) {
      return yield* snapshotOf(id, yield* folderOf(id))
    })

    const watch = (id: string): Stream.Stream<DraftFolderEvent, Refused> =>
      Stream.unwrap(
        Effect.gen(function* () {
          if (saved.has(id)) {
            return Stream.succeed<DraftFolderEvent>({
              _tag: "Gone",
              savedAs: saved.get(id) ?? null,
            })
          }
          const dir = yield* folderOf(id)
          const changed = fs.watch(dir, { recursive: true }).pipe(
            Stream.as(undefined),
            Stream.catch(() => Stream.empty),
            Stream.debounce("50 millis"),
          )
          return Stream.concat(
            Stream.make(undefined),
            Stream.merge(changed, Stream.tick(FOLLOW_POLL)),
          ).pipe(
            Stream.mapEffect(() =>
              Effect.gen(function* () {
                if (!(yield* isFolder(dir))) {
                  const gone: DraftFolderEvent = { _tag: "Gone", savedAs: saved.get(id) ?? null }
                  return gone
                }
                const snapshot = yield* snapshotOf(id, dir)
                const files: DraftFolderEvent = {
                  _tag: "Files",
                  folder: dir,
                  files: snapshot.files,
                  digest: snapshot.digest,
                  changedAt: snapshot.changedAt,
                }
                return files
              }),
            ),
            Stream.changesWith((a, b) =>
              a._tag === "Files" && b._tag === "Files"
                ? a.digest === b.digest
                : a._tag === b._tag && JSON.stringify(a) === JSON.stringify(b),
            ),
            Stream.takeUntil((event) => event._tag === "Gone"),
          )
        }),
      )

    const writeFile = Effect.fn("sdk.Drafts.write")(function* (
      id: string,
      file: string,
      content: string,
      base: string | null,
    ) {
      const writing = Effect.gen(function* () {
        const dir = yield* folderOf(id)
        if (!isDraftPath(file)) {
          return yield* refused(DraftMessages.text("badPath", { path: file }))
        }
        const full = path.join(dir, file)
        if (base !== null) {
          const now = yield* readText(full)
          if (now !== null && draftFileDigest(now) !== base) {
            return yield* refused(DraftMessages.text("changed"))
          }
        }
        yield* write(full, content)
        return draftFileDigest(content)
      })
      return yield* (yield* Saving) === id ? writing : changing.withPermit(writing)
    })

    const discard = Effect.fn("sdk.Drafts.discard")(function* (id: string) {
      yield* changing.withPermit(
        Effect.gen(function* () {
          const dir = yield* folderOf(id)
          yield* fs.remove(dir, { recursive: true }).pipe(Effect.mapError(writeFailed))
          saved.set(id, null)
        }),
      )
      yield* refresh
    })

    const authors = Effect.fn("sdk.Drafts.authors")(function* (id: string) {
      return (yield* sessions.list).filter(
        (one) =>
          one.origin?.plugin === owner &&
          one.origin.kind === spec.authorKind &&
          one.origin.label === draftLabelOf(id),
      )
    })

    const promote = <A extends DraftPromotion, E>(
      id: string,
      save: (draft: DraftSnapshot) => Effect.Effect<A, E>,
    ): Effect.Effect<A, E | Refused> =>
      Effect.gen(function* () {
        const dir = yield* folderOf(id)
        const held = yield* authors(id)
        // Its folder moves: a session writing in it would write where it no longer is.
        if (held.some((one) => isUnderWay(one.status))) {
          return yield* refused(DraftMessages.text("authorBusy"))
        }
        const done = yield* save(yield* snapshotOf(id, dir)).pipe(Effect.provideService(Saving, id))
        // Known before the folder goes: whoever follows it sees it gone under its key.
        saved.set(id, done.savedAs)
        if (done.moveTo === undefined) {
          yield* fs.remove(dir, { recursive: true }).pipe(Effect.ignore)
        } else {
          const to = done.moveTo
          yield* fs.makeDirectory(path.dirname(to), { recursive: true }).pipe(Effect.ignore)
          yield* fs.rename(dir, to).pipe(
            // Another disk (a workspace elsewhere): copied, then the draft goes.
            Effect.catch(() =>
              Effect.andThen(fs.copy(dir, to), fs.remove(dir, { recursive: true })),
            ),
            Effect.mapError(writeFailed),
            Effect.tapError(() => Effect.sync(() => saved.delete(id))),
          )
          yield* fs
            .remove(path.join(to, DRAFT_DAIVE_FOLDER), { recursive: true, force: true })
            .pipe(Effect.ignore)
        }
        for (const author of held) {
          yield* sessions
            .own(author.id)
            .pipe(
              Effect.flatMap((own) =>
                own.relocate(done.cwd, {
                  label: done.label,
                  ...(done.href === undefined ? {} : { href: done.href }),
                  ...(done.title === undefined ? {} : { title: done.title }),
                }),
              ),
            )
            .pipe(
              Effect.catch((error) =>
                Effect.logWarning("An author's session did not follow its draft", error),
              ),
            )
        }
        yield* refresh
        return done
      }).pipe(
        (moving) => changing.withPermit(moving),
        Effect.withSpan("sdk.Drafts.promote", { attributes: { draft: id } }),
      )

    return {
      root,
      list: SubscriptionRef.get(listed),
      changes: SubscriptionRef.changes(listed),
      create,
      folderOf: Effect.fn("sdk.Drafts.folderOf")(folderOf),
      read,
      watch,
      write: writeFile,
      discard,
      authors,
      promote,
      savedAs: (id) => saved.get(id) ?? null,
    }
  })
