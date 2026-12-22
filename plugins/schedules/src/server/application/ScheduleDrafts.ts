import type { DraftFile, DraftSummary, Refused } from "@daive/sdk/contracts"
import { type Drafts, makeDrafts, PluginContext } from "@daive/sdk/server"
import { Clock, Context, Effect, FileSystem, Layer, Path, Stream } from "effect"
import { type ScheduleDocument, textOf } from "../../shared/document.ts"
import { scheduleRoute } from "../../shared/routes.ts"
import type { ScheduleDraftState, ScheduleEntry } from "../../shared/rpcs.ts"
import { entryOf } from "./ScheduleStore.ts"
import { localZone } from "./zone.ts"

/** The file of a schedule in its draft's folder. */
export const DRAFT_FILE = "schedule.json"

/** The folder of the drafts, under the plugin's data folder (`.daive/`, never in git). */
export const DRAFTS_FOLDER = "drafts"

/**
 * Where a conversation goes on once its draft is a schedule: an empty folder of the plugin's data,
 * never the project's `schedules/`. An author edits the folder it is in without asking, and the
 * file of a schedule that is on here runs: from there, a change of it asks me.
 */
export const CREATED_FOLDER = "created"

/** The kind of the author's sessions, in their origin: those about a draft follow it. */
export const AUTHOR_KIND = "author"

/** Its title for the list of drafts, from `schedule.json` as it stands (half written, maybe). */
export const draftWordsOf = (
  files: ReadonlyArray<DraftFile>,
): { readonly title: string | null; readonly detail: string | null } => {
  const none = { title: null, detail: null }
  const text = files.find((one) => one.path === DRAFT_FILE)?.content
  if (text === undefined) return none
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== "object" || parsed === null || !("label" in parsed)) return none
    const label = typeof parsed.label === "string" ? parsed.label.trim() : ""
    return { title: label === "" ? null : label, detail: null }
  } catch {
    return none
  }
}

/**
 * The drafts of new schedules: a folder `<data>/drafts/<id>/` holding `schedule.json`, made by my
 * first change of a new schedule (or my first message to Claude about it), written by the editor
 * and by Claude. Nothing of a draft runs: it is no file of the project, no rule reads it. It
 * becomes a schedule once, by « Create the schedule » (`promote`).
 */
export class ScheduleDrafts extends Context.Service<
  ScheduleDrafts,
  {
    readonly drafts: Drafts
    readonly changes: Stream.Stream<ReadonlyArray<DraftSummary>>
    /** Makes the draft `id`, or gives the one already there as it is. */
    readonly create: (input: {
      readonly id: string
      readonly document: ScheduleDocument
      readonly origin: string | null
    }) => Effect.Effect<ScheduleEntry, Refused>
    readonly watch: (id: string) => Stream.Stream<ScheduleDraftState, Refused>
    readonly write: (
      id: string,
      document: ScheduleDocument,
      base: string | null,
    ) => Effect.Effect<ScheduleEntry, Refused>
    readonly discard: (id: string) => Effect.Effect<void, Refused>
    /** `save` makes the schedule; the draft then goes, and its conversations name what it became. */
    readonly promote: (
      id: string,
      save: Effect.Effect<ScheduleEntry, Refused>,
    ) => Effect.Effect<ScheduleEntry, Refused>
    /** The draft's `schedule.json`, read now, as an entry; `Refused` when there is no such draft. */
    readonly entry: (id: string) => Effect.Effect<ScheduleEntry, Refused>
  }
>()("@daive/plugin-schedules/ScheduleDrafts") {
  static readonly layer = Layer.effect(
    ScheduleDrafts,
    Effect.gen(function* () {
      const context = yield* PluginContext
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const drafts = yield* makeDrafts({
        root: path.join(context.dataDirectory, DRAFTS_FOLDER),
        authorKind: AUTHOR_KIND,
        summaryOf: draftWordsOf,
        follows: (file) => file === DRAFT_FILE,
      })

      const entryIn = (folder: string, files: ReadonlyArray<DraftFile>) =>
        Effect.gen(function* () {
          return entryOf(
            path.basename(DRAFT_FILE, ".json"),
            files.find((one) => one.path === DRAFT_FILE)?.content ?? "",
            path.join(folder, DRAFT_FILE),
            yield* localZone,
            yield* Clock.currentTimeMillis,
          )
        })

      const create = Effect.fn("schedules.ScheduleDrafts.create")(function* (input: {
        readonly id: string
        readonly document: ScheduleDocument
        readonly origin: string | null
      }) {
        const made = yield* drafts.create({
          id: input.id,
          files: [{ path: DRAFT_FILE, content: textOf(input.document) }],
          origin: input.origin,
        })
        return yield* entryIn(made.folder, made.files)
      })

      const watch = (id: string): Stream.Stream<ScheduleDraftState, Refused> =>
        drafts.watch(id).pipe(
          Stream.mapEffect(
            (event): Effect.Effect<ScheduleDraftState> =>
              event._tag === "Gone"
                ? Effect.succeed({ _tag: "Gone", savedAs: event.savedAs })
                : Effect.map(entryIn(event.folder, event.files), (entry) => ({
                    _tag: "Draft",
                    entry,
                  })),
          ),
        )

      const entry = Effect.fn("schedules.ScheduleDrafts.entry")(function* (id: string) {
        const read = yield* drafts.read(id)
        return yield* entryIn(read.folder, read.files)
      })

      const write = Effect.fn("schedules.ScheduleDrafts.write")(function* (
        id: string,
        document: ScheduleDocument,
        base: string | null,
      ) {
        yield* drafts.write(id, DRAFT_FILE, textOf(document), base)
        return yield* entry(id)
      })

      const discard = Effect.fn("schedules.ScheduleDrafts.discard")(function* (id: string) {
        yield* drafts.discard(id)
      })

      const promote = Effect.fn("schedules.ScheduleDrafts.promote")(function* (
        id: string,
        save: Effect.Effect<ScheduleEntry, Refused>,
      ) {
        const cwd = path.join(context.dataDirectory, CREATED_FOLDER)
        yield* fs.makeDirectory(cwd, { recursive: true }).pipe(Effect.ignore)
        const { entry } = yield* drafts.promote(id, () =>
          Effect.map(save, (entry) => ({
            entry,
            savedAs: entry.name,
            cwd,
            label: entry.name,
            href: scheduleRoute(entry.name),
            title: entry.document?.label.trim() || entry.name,
          })),
        )
        return entry
      })

      return ScheduleDrafts.of({
        drafts,
        changes: drafts.changes,
        create,
        watch,
        write,
        discard,
        promote,
        entry,
      })
    }),
  )
}
