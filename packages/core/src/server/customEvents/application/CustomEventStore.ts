import {
  CUSTOM_EVENT_NAME,
  CustomEventDocument,
  type CustomEventEntry,
  CustomEventsMessages,
  customEventIssues,
  followSchemas,
  issueOf,
  type NamedSchema,
  Refused,
  type Text,
} from "@daive/sdk/contracts"
import {
  type AuthoredFile,
  type AuthoredFileRefused,
  type AuthoredFolder,
  authoredFilesAt,
} from "@daive/sdk/server"
import { Context, Effect, Layer, Semaphore, Stream, SubscriptionRef } from "effect"
import { EventKinds } from "../../events/index.ts"
import { Home } from "../../platform/index.ts"
import { SchemaStore } from "../../schemas/index.ts"
import { entryOf, kindsOf, unreadableEntry } from "../domain/entry.ts"

type Schemas = ReadonlyArray<NamedSchema>

/** A file as an entry, its data as the schemas it refers to are now. */
const ofFile = (
  { id, value, file, digest }: AuthoredFile<CustomEventDocument>,
  schemas: Schemas,
): CustomEventEntry =>
  entryOf(id, { ...value, data: followSchemas(value.data, schemas) }, { file, digest })

const entriesOf = (
  folder: AuthoredFolder<CustomEventDocument>,
  schemas: Schemas,
): ReadonlyArray<CustomEventEntry> =>
  [
    ...folder.files.map((one) => ofFile(one, schemas)),
    ...folder.unreadable.map(({ id, file, reason }) =>
      unreadableEntry(id, reason, { file, digest: "" }),
    ),
  ].toSorted((a, b) => a.name.localeCompare(b.name))

const refused = (message: Text) => new Refused({ message })

/**
 * The events I write, one JSON file each in the project (`<project>/events/<name>.json`, in git):
 * the file is the truth, read again as soon as it changes, and one that does not read is listed
 * with why and never written over. Those without a problem are kinds of event like any other
 * (`EventKinds.custom`): checked when they are recorded, listed, picked by an automation.
 */
export class CustomEventStore extends Context.Service<
  CustomEventStore,
  {
    /** The folder of the files (it may not exist yet). */
    readonly folder: string
    readonly entries: Stream.Stream<ReadonlyArray<CustomEventEntry>>
    readonly current: Effect.Effect<ReadonlyArray<CustomEventEntry>>
    /** `previous`: the name it had, whose file goes when it was renamed. `base`: see `SaveCustomEvent`. */
    readonly save: (
      document: CustomEventDocument,
      previous: string | null,
      base: string | null,
    ) => Effect.Effect<CustomEventEntry, Refused>
    readonly remove: (name: string) => Effect.Effect<void, Refused>
  }
>()("@daive/core/server/customEvents/CustomEventStore") {
  static readonly layer = Layer.effect(
    CustomEventStore,
    Effect.gen(function* () {
      const kinds = yield* EventKinds
      const files = yield* authoredFilesAt((yield* Home).customEvents, {
        schema: CustomEventDocument,
        version: 1,
        id: CUSTOM_EVENT_NAME,
      })
      const schemas = yield* SubscriptionRef.make<Schemas>([])
      yield* (yield* SchemaStore).named.pipe(
        Stream.runForEach((all) => SubscriptionRef.set(schemas, all)),
        Effect.forkScoped,
      )
      const saving = yield* Semaphore.make(1)
      const entries = Stream.zipLatest(files.changes, SubscriptionRef.changes(schemas)).pipe(
        Stream.map(([folder, known]) => entriesOf(folder, known)),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      )
      const current = Effect.zipWith(files.current, SubscriptionRef.get(schemas), entriesOf)

      // Declared before anything reads the kinds, then at each change; a save of mine tells its own
      // at once, so that what I just wrote can be recorded.
      const declare = Effect.flatMap(current, (all) => kinds.custom(kindsOf(all)))
      yield* declare
      yield* entries.pipe(
        // Read again, not taken from the stream: a save may have declared a newer one meanwhile.
        Stream.runForEach(() => declare),
        Effect.forkScoped,
      )

      const refusedFile = ({ id, reason, detail }: AuthoredFileRefused) =>
        refused(
          reason === "missing"
            ? CustomEventsMessages.text("refused.unknown", { name: id })
            : reason === "unreadable"
              ? CustomEventsMessages.text("refused.unreadable", { name: id })
              : CustomEventsMessages.text("refused.write", { reason: detail }),
        )

      const save = Effect.fn("customEvents.CustomEventStore.save")(
        function* (document: CustomEventDocument, previous: string | null, base: string | null) {
          const issues = customEventIssues(document)
          if (issues.length > 0) {
            return yield* new Refused({
              message: CustomEventsMessages.text("refused.invalid"),
              issues,
            })
          }
          const { name } = document
          const all = yield* current
          const before = previous === null ? undefined : all.find((one) => one.name === previous)
          if (previous !== null && before === undefined) {
            return yield* refused(CustomEventsMessages.text("refused.unknown", { name: previous }))
          }
          if (before !== undefined && base !== null && before.digest !== base) {
            return yield* refused(CustomEventsMessages.text("refused.changed"))
          }
          if (name !== previous && all.some((one) => one.name === name)) {
            return yield* new Refused({
              message: CustomEventsMessages.text("refused.invalid"),
              issues: [issueOf(CustomEventsMessages.text("issue.nameTaken", { name }), "name")],
            })
          }
          const saved = yield* files.write(name, document)
          if (previous !== null && previous !== name) yield* files.remove(previous)
          yield* declare
          return ofFile(saved, yield* SubscriptionRef.get(schemas))
        },
        Effect.catchTag("AuthoredFileRefused", (cause) => Effect.fail(refusedFile(cause))),
        saving.withPermit,
      )

      return CustomEventStore.of({
        folder: files.folder,
        entries,
        current,
        save,
        remove: Effect.fn("customEvents.CustomEventStore.remove")(function* (name: string) {
          yield* files.remove(name).pipe(Effect.mapError(refusedFile))
          yield* declare
        }, saving.withPermit),
      })
    }),
  )
}
