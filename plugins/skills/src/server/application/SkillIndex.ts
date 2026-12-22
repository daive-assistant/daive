import { Refused, type Text, type Workspace } from "@daive/sdk/contracts"
import { ChildEnv, PluginContext, Workspaces } from "@daive/sdk/server"
import {
  Context,
  Effect,
  FiberMap,
  FileSystem,
  Layer,
  Option,
  Path,
  Queue,
  Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { SkillsMessages } from "../../messages.ts"
import {
  type PlaceFailure,
  placeKey,
  SKILL_FILE,
  type SkillFile,
  type SkillIndexState,
  type SkillPlace,
  type SkillSummary,
  SYNCED_FOLDER,
  samePlace,
} from "../../shared/skill.ts"
import {
  type ClaudePlugin,
  installedPlugins,
  jsonOf,
  pluginNameOfId,
} from "../domain/claudePlugins.ts"
import { digestOf } from "../domain/digest.ts"
import { readSkill } from "../domain/frontmatter.ts"
import {
  byFileOrder,
  bySkillOrder,
  isInside,
  type SummaryInput,
  summaryOf,
  tilde,
  withShadowing,
} from "../domain/summary.ts"

/** Folders a skill may hold that are not its own files. */
const SKIPPED: ReadonlySet<string> = new Set(["node_modules"])
/** How often every place is read again besides its watcher, which may lose an event. */
const POLL = "15 seconds"
/** How deep and how many files a skill's folder is listed. */
export const FILES_DEPTH = 5
export const FILES_MAX = 500

/** A place the index reads: its skills folder. */
export interface PlaceRoot {
  readonly place: SkillPlace
  readonly placeName: string | null
  /** The skills folder of the place, absolute. */
  readonly root: string
  /** For a plugin's place: the Claude Code plugin's name, which starts its commands. */
  readonly pluginName: string | null
  /** For a workspace's place: the workspace's real folder, which nothing read of it may leave. */
  readonly within: string | null
  /** Why nothing is written there, when nothing is. */
  readonly readOnly: Text | null
}

/** A skill the index found, with where it lies on disk. */
export interface Indexed {
  readonly summary: SkillSummary
  readonly root: PlaceRoot
  /** `<root>/<folder>`: the entry, maybe a link. */
  readonly entry: string
  /** The folder to read: where the link leads, or the entry. */
  readonly directory: string
}

/** What the index holds now. */
export interface Snapshot {
  readonly state: SkillIndexState
  readonly indexed: ReadonlyArray<Indexed>
  readonly roots: ReadonlyArray<PlaceRoot>
  /** The real paths a linked skill may lead to and still be written: the Claude folder, the workspaces. */
  readonly writableRoots: ReadonlyArray<string>
}

const reasonOf = (error: unknown): string =>
  typeof error === "object" &&
  error !== null &&
  "message" in error &&
  typeof error.message === "string"
    ? error.message
    : String(error)

const PluginJson = Schema.fromJsonString(Schema.Struct({ name: Schema.optionalKey(Schema.String) }))

/**
 * Every skill Claude Code finds for me: mine, each available workspace's, those of the Claude Code
 * plugins I installed. Read at start, again on every change of their folders (watched, and every
 * few seconds), on every change of the workspaces, and on "Refresh".
 */
export class SkillIndex extends Context.Service<
  SkillIndex,
  {
    readonly changes: Stream.Stream<SkillIndexState>
    readonly current: Effect.Effect<Snapshot>
    /** Reads every place again, and gives what it found. */
    readonly refresh: Effect.Effect<Snapshot>
    /** Lists the files of a skill's folder: links listed, never followed. */
    readonly filesOf: (
      directory: string,
    ) => Effect.Effect<{ readonly files: ReadonlyArray<SkillFile>; readonly more: number }>
    /**
     * The `SKILL.md` of the skill's folder `directory` of `root`: refused, with why, when it does
     * not read, or leads out of the workspace it is in.
     */
    readonly readText: (root: PlaceRoot, directory: string) => Effect.Effect<string, Refused>
    /** The home, as `~` stands for it. */
    readonly home: string | null
  }
>()("@daive/plugin-skills/SkillIndex") {
  static readonly layer = Layer.effect(
    SkillIndex,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const workspaces = yield* Workspaces
      const childEnv = yield* ChildEnv
      const home = childEnv.forClaudeCode.HOME ?? null
      const claudeFolder = context.claudeDirectory

      const known = yield* SubscriptionRef.make<ReadonlyArray<Workspace>>(yield* workspaces.list)

      const real = (file: string) =>
        fs.realPath(file).pipe(Effect.orElseSucceed(() => path.resolve(file)))

      /** The nearest folder of `file` that exists, `file` itself when it does. */
      const nearest = (file: string): Effect.Effect<string> =>
        Effect.flatMap(fs.exists(file).pipe(Effect.orElseSucceed(() => false)), (exists) => {
          const parent = path.dirname(file)
          return exists || parent === file ? Effect.succeed(file) : nearest(parent)
        })

      const pluginNameOf = (plugin: ClaudePlugin) =>
        fs.readFileString(path.join(plugin.directory, ".claude-plugin", "plugin.json")).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(PluginJson)),
          Effect.map((json) => json.name ?? pluginNameOfId(plugin.id)),
          Effect.orElseSucceed(() => pluginNameOfId(plugin.id)),
        )

      /** The Claude Code plugins I installed, as Claude Code lists them now. */
      const pluginsNow = Effect.gen(function* () {
        if (claudeFolder === null) return []
        const read = (file: string) =>
          fs.readFileString(path.join(claudeFolder, file)).pipe(
            Effect.map(jsonOf),
            Effect.orElseSucceed(() => null),
          )
        return installedPlugins(
          yield* read("plugins/installed_plugins.json"),
          yield* read("settings.json"),
        )
      })

      const rootsNow = Effect.gen(function* () {
        const roots: Array<PlaceRoot> = []
        if (claudeFolder !== null) {
          roots.push({
            place: { _tag: "Mine" },
            placeName: null,
            root: path.join(claudeFolder, "skills"),
            pluginName: null,
            within: null,
            readOnly: null,
          })
        }
        for (const workspace of yield* SubscriptionRef.get(known)) {
          if (!workspace.available) continue
          const root = path.join(workspace.path, ".claude", "skills")
          const within = yield* real(workspace.path)
          // A repository may hold a link in place of its skills folder: nothing is written past it.
          const at = yield* real(yield* nearest(root))
          roots.push({
            place: { _tag: "Workspace", workspace: workspace.id },
            placeName: workspace.name,
            root,
            pluginName: null,
            within,
            readOnly: isInside(at, within)
              ? null
              : SkillsMessages.text("readOnly.linkOutside", { target: tilde(at, home) }),
          })
        }
        for (const plugin of yield* pluginsNow) {
          const name = yield* pluginNameOf(plugin)
          roots.push({
            place: { _tag: "Plugin", plugin: plugin.id },
            placeName: name,
            root: path.join(plugin.directory, "skills"),
            pluginName: name,
            within: null,
            readOnly: SkillsMessages.text("readOnly.plugin", { plugin: name }),
          })
        }
        return roots
      })

      const writableRootsNow = Effect.gen(function* () {
        const roots: Array<string> = []
        if (claudeFolder !== null) roots.push(yield* real(claudeFolder))
        for (const workspace of yield* SubscriptionRef.get(known)) {
          if (workspace.available) roots.push(yield* real(workspace.path))
        }
        return roots
      })

      /** The files under `directory`, relative to it: hidden ones and dependencies left out. */
      const filesOf = (directory: string) =>
        Effect.gen(function* () {
          const files: Array<SkillFile> = []
          let more = 0
          const walk = (relative: string, depth: number): Effect.Effect<void> =>
            Effect.gen(function* () {
              const names = yield* fs
                .readDirectory(path.join(directory, relative))
                .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
              for (const name of names.toSorted()) {
                if (name.startsWith(".") || SKIPPED.has(name)) continue
                const file = relative === "" ? name : `${relative}/${name}`
                const info = yield* Effect.option(fs.lstat(path.join(directory, file)))
                if (Option.isNone(info)) continue
                if (files.length >= FILES_MAX) {
                  more++
                  continue
                }
                if (info.value.type === "SymbolicLink") {
                  const target = yield* Effect.option(fs.readLink(path.join(directory, file)))
                  files.push({
                    path: file,
                    kind: "link",
                    size: null,
                    linkTarget: Option.getOrNull(target),
                  })
                } else if (info.value.type === "Directory") {
                  files.push({ path: file, kind: "folder", size: null, linkTarget: null })
                  if (depth < FILES_DEPTH) yield* walk(file, depth + 1)
                } else {
                  files.push({
                    path: file,
                    kind: "file",
                    size: Number(info.value.size),
                    linkTarget: null,
                  })
                }
              }
            })
          yield* walk("", 1)
          return { files: files.toSorted(byFileOrder), more }
        })

      const readOnlyOf = (root: PlaceRoot, synced: boolean): Text | null =>
        root.readOnly ?? (synced ? SkillsMessages.text("readOnly.synced") : null)

      /** Where the `SKILL.md` of `directory` leads when it is a link, `null` when it is none. */
      const fileLinkOf = (directory: string) =>
        Effect.gen(function* () {
          const file = path.join(directory, SKILL_FILE)
          const info = yield* Effect.option(fs.lstat(file))
          return Option.isSome(info) && info.value.type === "SymbolicLink"
            ? yield* real(file)
            : null
        })

      const readText = Effect.fn("skills.SkillIndex.readText")(function* (
        root: PlaceRoot,
        directory: string,
      ) {
        const target = yield* fileLinkOf(directory)
        // What a repository links to outside of itself is not its skill: maybe a file of mine.
        if (target !== null && root.within !== null && !isInside(target, root.within)) {
          return yield* new Refused({
            message: SkillsMessages.text("issue.fileLinkOutside", { target: tilde(target, home) }),
          })
        }
        return yield* fs.readFileString(path.join(directory, SKILL_FILE)).pipe(
          Effect.mapError(
            (cause) =>
              new Refused({
                message: SkillsMessages.text("issue.unreadable", { reason: cause.message }),
              }),
          ),
        )
      })

      /** The skill at `<root>/<folder>`, or nothing when it is no skill. */
      const readEntry = (
        root: PlaceRoot,
        folder: string,
        synced: boolean,
        writableRoots: ReadonlyArray<string>,
      ) =>
        Effect.gen(function* () {
          const entry = path.join(root.root, folder)
          const info = yield* Effect.option(fs.lstat(entry))
          if (Option.isNone(info)) return null
          const base: Omit<
            SummaryInput,
            "read" | "problem" | "digest" | "updatedAt" | "files" | "fileCount"
          > = {
            place: root.place,
            placeName: root.placeName,
            folder,
            synced,
            pluginName: root.pluginName,
            path: tilde(entry, home),
            linkTarget: null,
            readOnly: readOnlyOf(root, synced),
          }
          let directory = entry
          let linkTarget: string | null = null
          let readOnly = base.readOnly
          if (info.value.type === "SymbolicLink") {
            const written = yield* fs.readLink(entry).pipe(Effect.orElseSucceed(() => "?"))
            const resolved = yield* Effect.option(fs.realPath(entry))
            if (Option.isNone(resolved)) {
              const summary = summaryOf({
                ...base,
                linkTarget: written,
                read: null,
                problem: SkillsMessages.text("issue.brokenLink", { target: written }),
                digest: null,
                updatedAt: null,
                files: [],
                fileCount: 0,
              })
              return { summary, root, entry, directory: entry } satisfies Indexed
            }
            directory = resolved.value
            linkTarget = tilde(directory, home)
            if (readOnly === null && !writableRoots.some((one) => isInside(directory, one))) {
              readOnly = SkillsMessages.text("readOnly.linkOutside", { target: linkTarget })
            }
          }
          const stat = yield* Effect.option(fs.stat(directory))
          if (Option.isNone(stat) || stat.value.type !== "Directory") return null
          const skillFile = path.join(directory, SKILL_FILE)
          if (!(yield* fs.exists(skillFile).pipe(Effect.orElseSucceed(() => false)))) return null
          const fileLink = yield* fileLinkOf(directory)
          if (readOnly === null && fileLink !== null) {
            readOnly = SkillsMessages.text("readOnly.fileLink", { target: tilde(fileLink, home) })
          }
          const text = yield* Effect.result(readText(root, directory))
          const fileInfo = yield* Effect.option(fs.stat(skillFile))
          const updatedAt = Option.match(fileInfo, {
            onNone: () => null,
            onSome: (one) => Option.getOrNull(Option.map(one.mtime, (date) => date.getTime())),
          })
          const { files, more } = yield* filesOf(directory)
          const summary = summaryOf({
            ...base,
            linkTarget,
            readOnly,
            read: text._tag === "Success" ? readSkill(text.success) : null,
            problem: text._tag === "Success" ? null : text.failure.message,
            digest: text._tag === "Success" ? digestOf(text.success) : null,
            updatedAt,
            files,
            fileCount: files.filter((one) => one.kind !== "folder").length + more,
          })
          return { summary, root, entry, directory } satisfies Indexed
        })

      const readPlace = (root: PlaceRoot, writableRoots: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const failure = (reason: string): PlaceFailure => ({
            place: root.place,
            placeName: root.placeName,
            message: SkillsMessages.text("failure.place", {
              place: root.placeName ?? "~",
              reason,
            }),
          })
          if (!(yield* fs.exists(root.root).pipe(Effect.orElseSucceed(() => false)))) {
            return { indexed: [] as ReadonlyArray<Indexed>, failure: null }
          }
          const names = yield* Effect.result(fs.readDirectory(root.root))
          if (names._tag === "Failure") {
            return { indexed: [], failure: failure(reasonOf(names.failure)) }
          }
          const indexed: Array<Indexed> = []
          for (const name of names.success.toSorted()) {
            if (name.startsWith(".")) continue
            if (root.place._tag === "Mine" && name === SYNCED_FOLDER) {
              const synced = yield* fs
                .readDirectory(path.join(root.root, name))
                .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
              for (const child of synced.toSorted()) {
                if (child.startsWith(".")) continue
                const one = yield* readEntry(root, `${name}/${child}`, true, writableRoots)
                if (one !== null) indexed.push(one)
              }
              continue
            }
            const one = yield* readEntry(root, name, false, writableRoots)
            if (one !== null) indexed.push(one)
          }
          return { indexed, failure: null }
        })

      const readAll = Effect.gen(function* () {
        const roots = yield* rootsNow
        const writableRoots = yield* writableRootsNow
        const read = yield* Effect.forEach(roots, (root) => readPlace(root, writableRoots), {
          concurrency: 4,
        })
        const indexed = read.flatMap((one) => one.indexed)
        const shadowed = withShadowing(indexed.map((one) => one.summary))
        const all = indexed
          .map((one, index) => ({ ...one, summary: shadowed[index] ?? one.summary }))
          .toSorted((a, b) => bySkillOrder(a.summary, b.summary))
        return {
          state: {
            skills: all.map((one) => one.summary),
            places: roots
              .filter((one) => one.place._tag !== "Plugin")
              .map((one) => ({ place: one.place, placeName: one.placeName })),
            failures: read.flatMap((one) => (one.failure === null ? [] : [one.failure])),
            claudeFolder: claudeFolder === null ? null : tilde(claudeFolder, home),
          },
          indexed: all,
          roots,
          writableRoots,
        } satisfies Snapshot
      })

      const snapshot = yield* SubscriptionRef.make<Snapshot>(yield* readAll)
      const lock = yield* Semaphore.make(1)
      const reload = lock.withPermits(1)(
        Effect.flatMap(readAll, (next) => Effect.as(SubscriptionRef.set(snapshot, next), next)),
      )

      // A change in a watched folder or of the workspaces: read again once it settles.
      const signals = yield* Queue.sliding<void>(1)
      yield* Stream.fromQueue(signals).pipe(
        Stream.debounce("150 millis"),
        Stream.runForEach(() => reload),
        Effect.forkScoped,
      )
      const signal = Queue.offer(signals, undefined)

      /**
       * Watches `root` recursively while it exists; while it does not, its nearest folder that
       * does, until something changes there. Each change of `root` is a signal, not what else
       * changes in the folder above it.
       */
      const watchRoot = (root: string) =>
        Effect.forever(
          Effect.gen(function* () {
            const watched = yield* nearest(root)
            const exists = watched === root
            yield* fs.watch(watched, { recursive: exists }).pipe(
              exists ? (stream) => stream : Stream.take(1),
              Stream.runForEach(() => (exists ? signal : Effect.void)),
              Effect.catchCause(() => Effect.void),
            )
            if (exists || (yield* nearest(root)) === root) yield* signal
            yield* Effect.sleep(exists ? "5 seconds" : "500 millis")
          }),
        )

      const watchers = yield* FiberMap.make<string>()
      const watched = new Set<string>()
      const rewatch = Effect.gen(function* () {
        const roots = new Set((yield* rootsNow).map((one) => one.root))
        for (const key of [...watched]) {
          if (roots.has(key)) continue
          watched.delete(key)
          yield* FiberMap.remove(watchers, key)
        }
        for (const root of roots) {
          if (watched.has(root)) continue
          watched.add(root)
          yield* FiberMap.run(watchers, root, watchRoot(root))
        }
      })
      yield* rewatch
      // A plugin installed since is watched too.
      yield* Effect.andThen(rewatch, signal).pipe(
        Effect.delay(POLL),
        Effect.forever,
        Effect.forkScoped,
      )

      yield* workspaces.changes.pipe(
        Stream.runForEach((all) =>
          Effect.gen(function* () {
            yield* SubscriptionRef.set(known, all)
            yield* rewatch
            yield* signal
          }),
        ),
        Effect.forkScoped,
      )
      return SkillIndex.of({
        changes: SubscriptionRef.changes(snapshot).pipe(
          Stream.map((one) => one.state),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        ),
        current: SubscriptionRef.get(snapshot),
        refresh: Effect.withSpan(reload, "skills.SkillIndex.refresh"),
        filesOf,
        readText,
        home,
      })
    }),
  )
}

/** The skill of `place` in `folder`, as the index holds it. */
export const findIndexed = (
  snapshot: Snapshot,
  place: SkillPlace,
  folder: string,
): Indexed | undefined =>
  snapshot.indexed.find(
    (one) => samePlace(one.summary.place, place) && one.summary.folder === folder,
  )

/** The root of `place`, as the index reads it. */
export const rootOfPlace = (snapshot: Snapshot, place: SkillPlace): PlaceRoot | undefined =>
  snapshot.roots.find((one) => placeKey(one.place) === placeKey(place))
