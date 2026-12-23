import {
  issueOf,
  type NamedSchema,
  Refused,
  SCHEMA_NAME,
  SchemaDocument,
  type SchemaEntry,
  SchemasMessages,
  schemaIssues,
  type Text,
} from "@daive/sdk/contracts"
import {
  type AuthoredFile,
  type AuthoredFileRefused,
  type AuthoredFolder,
  authoredFilesAt,
} from "@daive/sdk/server"
import { Context, Effect, Layer, Semaphore, Stream } from "effect"
import { Home } from "../../platform/index.ts"
import { entryOf, namedOf, unreadableEntry } from "../domain/entry.ts"

const ofFile = ({ id, value, file, digest }: AuthoredFile<SchemaDocument>): SchemaEntry =>
  entryOf(id, value, { file, digest })

const entriesOf = (folder: AuthoredFolder<SchemaDocument>): ReadonlyArray<SchemaEntry> =>
  [
    ...folder.files.map(ofFile),
    ...folder.unreadable.map(({ id, file, reason }) =>
      unreadableEntry(id, reason, { file, digest: "" }),
    ),
  ].toSorted((a, b) => a.name.localeCompare(b.name))

const refused = (message: Text) => new Refused({ message })

/**
 * The schemas I write, one JSON file each in the project (`<project>/schemas/<name>.json`, in git):
 * the file is the truth, read again as soon as it changes, and one that does not read is listed
 * with why and never written over. What uses a schema refers to it: a save here changes the shape of
 * its inputs and outputs at once, and what no longer fits is told (`unfitUsesOf`).
 */
export class SchemaStore extends Context.Service<
  SchemaStore,
  {
    /** The folder of the files (it may not exist yet). */
    readonly folder: string
    readonly entries: Stream.Stream<ReadonlyArray<SchemaEntry>>
    readonly current: Effect.Effect<ReadonlyArray<SchemaEntry>>
    /** Those the catalog lists: the ones without a problem. */
    readonly named: Stream.Stream<ReadonlyArray<NamedSchema>>
    /** `previous`: the name it had, whose file goes when it was renamed. `base`: see `SaveSchema`. */
    readonly save: (
      document: SchemaDocument,
      previous: string | null,
      base: string | null,
    ) => Effect.Effect<SchemaEntry, Refused>
    readonly remove: (name: string) => Effect.Effect<void, Refused>
  }
>()("@daive/core/server/schemas/SchemaStore") {
  static readonly layer = Layer.effect(
    SchemaStore,
    Effect.gen(function* () {
      const files = yield* authoredFilesAt((yield* Home).schemas, {
        schema: SchemaDocument,
        version: 1,
        id: SCHEMA_NAME,
      })
      const saving = yield* Semaphore.make(1)
      const entries = Stream.map(files.changes, entriesOf)
      const current = Effect.map(files.current, entriesOf)

      const refusedFile = ({ id, reason, detail }: AuthoredFileRefused) =>
        refused(
          reason === "missing"
            ? SchemasMessages.text("refused.unknown", { name: id })
            : reason === "unreadable"
              ? SchemasMessages.text("refused.unreadable", { name: id })
              : SchemasMessages.text("refused.write", { reason: detail }),
        )

      const save = Effect.fn("schemas.SchemaStore.save")(
        function* (document: SchemaDocument, previous: string | null, base: string | null) {
          const issues = schemaIssues(document)
          if (issues.length > 0) {
            return yield* new Refused({ message: SchemasMessages.text("refused.invalid"), issues })
          }
          const { name } = document
          const all = yield* current
          const before = previous === null ? undefined : all.find((one) => one.name === previous)
          if (previous !== null && before === undefined) {
            return yield* refused(SchemasMessages.text("refused.unknown", { name: previous }))
          }
          if (before !== undefined && base !== null && before.digest !== base) {
            return yield* refused(SchemasMessages.text("refused.changed"))
          }
          if (name !== previous && all.some((one) => one.name === name)) {
            return yield* new Refused({
              message: SchemasMessages.text("refused.invalid"),
              issues: [issueOf(SchemasMessages.text("issue.nameTaken", { name }), "name")],
            })
          }
          const saved = yield* files.write(name, document)
          if (previous !== null && previous !== name) yield* files.remove(previous)
          return ofFile(saved)
        },
        Effect.catchTag("AuthoredFileRefused", (cause) => Effect.fail(refusedFile(cause))),
        saving.withPermit,
      )

      return SchemaStore.of({
        folder: files.folder,
        entries,
        current,
        named: Stream.map(entries, namedOf),
        save,
        remove: Effect.fn("schemas.SchemaStore.remove")(function* (name: string) {
          yield* files.remove(name).pipe(Effect.mapError(refusedFile))
        }, saving.withPermit),
      })
    }),
  )
}
