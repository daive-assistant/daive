import {
  type DraftFile,
  type DraftSummary,
  fingerprint,
  type Refused,
  type SchemaDocument,
  type SchemaDraftState,
  type SchemaEntry,
  schemaFileText,
} from "@daive/sdk/contracts"
import { type Drafts, draftsOf } from "@daive/sdk/server"
import { Context, Effect, Layer, Path, Stream } from "effect"
import { Home } from "../../platform/index.ts"
import { draftEntryOf, draftWordsOf, schemaRoute } from "../domain/entry.ts"
import { SchemaStore } from "./SchemaStore.ts"

/** The file of a schema in its draft's folder. */
export const DRAFT_FILE = "schema.json"

/** The author's sessions, in their origin: `core` opens them, of this kind. */
export const AUTHOR_OWNER = "core"
export const AUTHOR_KIND = "schema"

/** The folder of the drafts in the home (`.daive/`, never in git). */
const DRAFTS_FOLDER = "schema-drafts"

const textIn = (files: ReadonlyArray<DraftFile>) =>
  files.find((one) => one.path === DRAFT_FILE)?.content

/**
 * The drafts of new schemas: a folder each in the home, holding `schema.json`, made by my first
 * change of a new schema or my first message to Claude about it, saved once into my schemas, where
 * its author follows it.
 */
export class SchemaDrafts extends Context.Service<
  SchemaDrafts,
  {
    readonly changes: Stream.Stream<ReadonlyArray<DraftSummary>>
    /** Makes the draft `id`, or gives the one already there as it is. */
    readonly create: (input: {
      readonly id: string
      readonly document: SchemaDocument
      readonly origin: string | null
    }) => Effect.Effect<{ readonly id: string; readonly entry: SchemaEntry }, Refused>
    readonly watch: (id: string) => Stream.Stream<SchemaDraftState, Refused>
    readonly write: (
      id: string,
      document: SchemaDocument,
      base: string | null,
    ) => Effect.Effect<SchemaEntry, Refused>
    readonly discard: (id: string) => Effect.Effect<void, Refused>
    readonly promote: (id: string, document: SchemaDocument) => Effect.Effect<SchemaEntry, Refused>
    /** The draft's file, read now. */
    readonly entry: (id: string) => Effect.Effect<SchemaEntry, Refused>
    readonly folderOf: Drafts["folderOf"]
  }
>()("@daive/core/server/schemas/SchemaDrafts") {
  static readonly layer = Layer.effect(
    SchemaDrafts,
    Effect.gen(function* () {
      const path = yield* Path.Path
      const store = yield* SchemaStore
      const home = yield* Home
      const drafts = yield* draftsOf(AUTHOR_OWNER, {
        root: path.join(home.directory, DRAFTS_FOLDER),
        authorKind: AUTHOR_KIND,
        summaryOf: (files) => draftWordsOf(textIn(files)),
        follows: (file) => file === DRAFT_FILE,
      })

      const entryIn = (folder: string, files: ReadonlyArray<DraftFile>): SchemaEntry => {
        const text = textIn(files) ?? ""
        return draftEntryOf(text, {
          file: path.join(folder, DRAFT_FILE),
          digest: fingerprint(text),
        })
      }
      const entry = Effect.fn("schemas.SchemaDrafts.entry")(function* (id: string) {
        const read = yield* drafts.read(id)
        return entryIn(read.folder, read.files)
      })

      return SchemaDrafts.of({
        changes: drafts.changes,
        folderOf: Effect.fn("schemas.SchemaDrafts.folderOf")(function* (id) {
          return yield* drafts.folderOf(id)
        }),
        entry,
        create: Effect.fn("schemas.SchemaDrafts.create")(function* ({ id, document, origin }) {
          const made = yield* drafts.create({
            id,
            files: [{ path: DRAFT_FILE, content: schemaFileText(document) }],
            origin,
          })
          return { id: made.id, entry: entryIn(made.folder, made.files) }
        }),
        watch: (id) =>
          Stream.map(
            drafts.watch(id),
            (event): SchemaDraftState =>
              event._tag === "Gone"
                ? { _tag: "Gone", savedAs: event.savedAs }
                : { _tag: "Draft", id, entry: entryIn(event.folder, event.files) },
          ),
        write: Effect.fn("schemas.SchemaDrafts.write")(function* (id, document, base) {
          yield* drafts.write(id, DRAFT_FILE, schemaFileText(document), base)
          return yield* entry(id)
        }),
        discard: Effect.fn("schemas.SchemaDrafts.discard")(function* (id) {
          yield* drafts.discard(id)
        }),
        promote: Effect.fn("schemas.SchemaDrafts.promote")(function* (id, document) {
          const { saved } = yield* drafts.promote(id, () =>
            Effect.map(store.save(document, null, null), (saved) => ({
              saved,
              savedAs: saved.name,
              cwd: store.folder,
              label: saved.name,
              href: schemaRoute(saved.name),
              title: document.label.trim(),
            })),
          )
          return saved
        }),
      })
    }),
  )
}
