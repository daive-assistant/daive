import {
  type CustomEventDocument,
  type CustomEventDraftState,
  type CustomEventEntry,
  customEventFileText,
  customEventRoute,
  type DraftFile,
  type DraftSummary,
  fingerprint,
  type Refused,
} from "@daive/sdk/contracts"
import { type Drafts, draftsOf } from "@daive/sdk/server"
import { Context, Effect, Layer, Path, Stream } from "effect"
import { Home } from "../../platform/index.ts"
import { draftEntryOf, draftWordsOf } from "../domain/entry.ts"
import { CustomEventStore } from "./CustomEventStore.ts"

/** The file of an event in its draft's folder. */
export const DRAFT_FILE = "event.json"

/** The author's sessions, in their origin: `core` opens them, of this kind. */
export const AUTHOR_OWNER = "core"
export const AUTHOR_KIND = "event"

/** The folder of the drafts in the home (`.daive/`, never in git). */
const DRAFTS_FOLDER = "event-drafts"

const textIn = (files: ReadonlyArray<DraftFile>) =>
  files.find((one) => one.path === DRAFT_FILE)?.content

/**
 * The drafts of new events: a folder each in the home, holding `event.json`, made by my first
 * change of a new event or my first message to Claude about it, saved once into my events, where
 * its author follows it.
 */
export class CustomEventDrafts extends Context.Service<
  CustomEventDrafts,
  {
    readonly changes: Stream.Stream<ReadonlyArray<DraftSummary>>
    /** Makes the draft `id`, or gives the one already there as it is. */
    readonly create: (input: {
      readonly id: string
      readonly document: CustomEventDocument
      readonly origin: string | null
    }) => Effect.Effect<{ readonly id: string; readonly entry: CustomEventEntry }, Refused>
    readonly watch: (id: string) => Stream.Stream<CustomEventDraftState, Refused>
    readonly write: (
      id: string,
      document: CustomEventDocument,
      base: string | null,
    ) => Effect.Effect<CustomEventEntry, Refused>
    readonly discard: (id: string) => Effect.Effect<void, Refused>
    readonly promote: (
      id: string,
      document: CustomEventDocument,
    ) => Effect.Effect<CustomEventEntry, Refused>
    /** The draft's file, read now. */
    readonly entry: (id: string) => Effect.Effect<CustomEventEntry, Refused>
    readonly folderOf: Drafts["folderOf"]
  }
>()("@daive/core/server/customEvents/CustomEventDrafts") {
  static readonly layer = Layer.effect(
    CustomEventDrafts,
    Effect.gen(function* () {
      const path = yield* Path.Path
      const store = yield* CustomEventStore
      const home = yield* Home
      const drafts = yield* draftsOf(AUTHOR_OWNER, {
        root: path.join(home.directory, DRAFTS_FOLDER),
        authorKind: AUTHOR_KIND,
        summaryOf: (files) => draftWordsOf(textIn(files)),
        follows: (file) => file === DRAFT_FILE,
      })

      const entryIn = (folder: string, files: ReadonlyArray<DraftFile>): CustomEventEntry => {
        const text = textIn(files) ?? ""
        return draftEntryOf(text, {
          file: path.join(folder, DRAFT_FILE),
          digest: fingerprint(text),
        })
      }
      const entry = Effect.fn("customEvents.CustomEventDrafts.entry")(function* (id: string) {
        const read = yield* drafts.read(id)
        return entryIn(read.folder, read.files)
      })

      return CustomEventDrafts.of({
        changes: drafts.changes,
        folderOf: Effect.fn("customEvents.CustomEventDrafts.folderOf")(function* (id) {
          return yield* drafts.folderOf(id)
        }),
        entry,
        create: Effect.fn("customEvents.CustomEventDrafts.create")(function* ({
          id,
          document,
          origin,
        }) {
          const made = yield* drafts.create({
            id,
            files: [{ path: DRAFT_FILE, content: customEventFileText(document) }],
            origin,
          })
          return { id: made.id, entry: entryIn(made.folder, made.files) }
        }),
        watch: (id) =>
          Stream.map(
            drafts.watch(id),
            (event): CustomEventDraftState =>
              event._tag === "Gone"
                ? { _tag: "Gone", savedAs: event.savedAs }
                : { _tag: "Draft", id, entry: entryIn(event.folder, event.files) },
          ),
        write: Effect.fn("customEvents.CustomEventDrafts.write")(function* (id, document, base) {
          yield* drafts.write(id, DRAFT_FILE, customEventFileText(document), base)
          return yield* entry(id)
        }),
        discard: Effect.fn("customEvents.CustomEventDrafts.discard")(function* (id) {
          yield* drafts.discard(id)
        }),
        promote: Effect.fn("customEvents.CustomEventDrafts.promote")(function* (id, document) {
          const { saved } = yield* drafts.promote(id, () =>
            Effect.map(store.save(document, null, null), (saved) => ({
              saved,
              savedAs: saved.name,
              cwd: store.folder,
              label: saved.name,
              href: customEventRoute(saved.name),
              title: document.label.trim(),
            })),
          )
          return saved
        }),
      })
    }),
  )
}
