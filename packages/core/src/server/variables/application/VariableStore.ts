import { createHash } from "node:crypto"
import {
  followSchemas,
  issueOf,
  type NamedSchema,
  type ProjectVariable,
  Refused,
  type Text,
  VARIABLE_NAME,
  Value,
  VariableDocument,
  type VariableEntry,
  VariablesMessages,
  variableContent,
  variableIssues,
} from "@daive/sdk/contracts"
import { type AuthoredFileRefused, type AuthoredFolder, authoredFilesAt } from "@daive/sdk/server"
import { Clock, Context, Effect, Layer, Schema, Semaphore, Stream, SubscriptionRef } from "effect"
import { Home } from "../../platform/index.ts"
import {
  type ContentDigest,
  entryOf,
  unreadableEntry,
  usableOf,
  type VariableApproval,
} from "../domain/entry.ts"
import { SchemasNow } from "../ports/SchemasNow.ts"

export const VARIABLE_APPROVALS_FILE_NAME = "variable-approvals.json"

/**
 * `variable-approvals.json` v1: each variable as I last saved or approved it on this machine,
 * never in a file of the project. Losing it makes each variable ask for my approval again.
 */
const ApprovalsFile = Schema.Struct({
  version: Schema.Literal(1),
  variables: Schema.Record(
    Schema.String,
    Schema.Struct({ digest: Schema.String, value: Value, at: Schema.Number }),
  ),
})
type ApprovalsFile = typeof ApprovalsFile.Type

const NONE: ApprovalsFile = { version: 1, variables: {} }

const contentDigest: ContentDigest = (document) =>
  createHash("sha256").update(variableContent(document)).digest("hex")

type Approvals = Readonly<Record<string, VariableApproval>>

const approvalIn = (approvals: Approvals, name: string): VariableApproval | undefined =>
  Object.hasOwn(approvals, name) ? approvals[name] : undefined

/** `document` with its type as the schemas it refers to are now. */
const followed = (
  document: VariableDocument,
  schemas: ReadonlyArray<NamedSchema>,
): VariableDocument => ({ ...document, type: followSchemas(document.type, schemas) })

const entriesOf = (
  folder: AuthoredFolder<VariableDocument>,
  approvals: Approvals,
  schemas: ReadonlyArray<NamedSchema>,
): ReadonlyArray<VariableEntry> =>
  [
    ...folder.files.map(({ id, value, file, digest }) =>
      entryOf(
        id,
        followed(value, schemas),
        { file, digest },
        approvalIn(approvals, id),
        contentDigest,
      ),
    ),
    ...folder.unreadable.map(({ id, file, reason }) =>
      unreadableEntry(id, reason, { file, digest: "" }, approvalIn(approvals, id)),
    ),
  ].toSorted((a, b) => a.name.localeCompare(b.name))

const refused = (message: Text) => new Refused({ message })

/**
 * The variables of the project, one JSON file each (`<project>/variables/<name>.json`, in git): the
 * file is the truth, read again as soon as it changes, and one that does not read is listed with
 * why and never written over. A type that refers to a schema of the project follows it: a value it
 * no longer takes is a problem of the variable.
 *
 * Whether each is as I approved it on this machine is kept in the home. Only a gesture of mine in
 * Daive approves one (`save`, `approve`), and no plugin, script or session reaches either: a value
 * a `git pull` or a hand edit brings is not approved, and what uses it asks me again. Undone, the
 * approval holds again.
 */
export class VariableStore extends Context.Service<
  VariableStore,
  {
    /** The folder of the files (it may not exist yet). */
    readonly folder: string
    readonly entries: Stream.Stream<ReadonlyArray<VariableEntry>>
    readonly current: Effect.Effect<ReadonlyArray<VariableEntry>>
    /** Those the catalog lists: the ones without a problem. */
    readonly usable: Stream.Stream<ReadonlyArray<ProjectVariable>>
    /** `previous`: the name it had, whose file goes when it was renamed. `base`: see `SaveVariable`. */
    readonly save: (
      document: VariableDocument,
      previous: string | null,
      base: string | null,
    ) => Effect.Effect<VariableEntry, Refused>
    readonly remove: (name: string) => Effect.Effect<void, Refused>
    readonly approve: (name: string, base: string) => Effect.Effect<void, Refused>
  }
>()("@daive/core/server/variables/VariableStore") {
  static readonly layer = Layer.effect(
    VariableStore,
    Effect.gen(function* () {
      const home = yield* Home
      const files = yield* authoredFilesAt(home.variables, {
        schema: VariableDocument,
        version: 1,
        id: VARIABLE_NAME,
      })
      const kept = yield* home.file(VARIABLE_APPROVALS_FILE_NAME, {
        schema: ApprovalsFile,
        version: 1,
        empty: NONE,
        mode: 0o600,
      })
      const schemas = yield* SubscriptionRef.make<ReadonlyArray<NamedSchema>>([])
      yield* (yield* SchemasNow).changes.pipe(
        Stream.runForEach((all) => SubscriptionRef.set(schemas, all)),
        Effect.forkScoped,
      )
      const saving = yield* Semaphore.make(1)
      const approvals = yield* SubscriptionRef.make<Approvals>((yield* kept.read).variables)
      // What a save is about to write: approved from the moment its file changes, so that no
      // reader ever sees my own save as a change I did not approve.
      const coming = yield* SubscriptionRef.make<Approvals>({})

      const judge = (
        folder: AuthoredFolder<VariableDocument>,
        held: Approvals,
        next: Approvals,
        known: ReadonlyArray<NamedSchema>,
      ): ReadonlyArray<VariableEntry> => {
        const now = entriesOf(folder, held, known)
        const later = entriesOf(folder, next, known)
        return now.map((entry, index) => {
          const saved = later[index]
          return saved?.approved === true ? saved : entry
        })
      }

      const entries = Stream.zipLatestAll(
        files.changes,
        SubscriptionRef.changes(approvals),
        SubscriptionRef.changes(coming),
        SubscriptionRef.changes(schemas),
      ).pipe(
        Stream.map(([folder, held, next, known]) => judge(folder, held, next, known)),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      )
      const current = Effect.gen(function* () {
        return entriesOf(
          yield* files.current,
          yield* SubscriptionRef.get(approvals),
          yield* SubscriptionRef.get(schemas),
        )
      })

      const approved = Effect.fnUntraced(function* (
        document: VariableDocument,
        without: string | null,
      ) {
        const at = yield* Clock.currentTimeMillis
        const approval = { digest: contentDigest(document), value: document.value, at }
        const next = yield* kept.update((all) => ({
          ...all,
          variables: {
            ...Object.fromEntries(Object.entries(all.variables).filter(([one]) => one !== without)),
            [document.name]: approval,
          },
        }))
        yield* SubscriptionRef.set(approvals, next.variables)
      })

      const refusedFile = ({ id, reason, detail }: AuthoredFileRefused) =>
        refused(
          reason === "missing"
            ? VariablesMessages.text("refused.unknown", { name: id })
            : reason === "unreadable"
              ? VariablesMessages.text("refused.unreadable", { name: id })
              : VariablesMessages.text("refused.write", { reason: detail }),
        )

      const save = Effect.fn("variables.VariableStore.save")(
        function* (document: VariableDocument, previous: string | null, base: string | null) {
          const { name } = document
          const all = yield* current
          const before = previous === null ? undefined : all.find((one) => one.name === previous)
          if (previous !== null && before === undefined) {
            return yield* refused(VariablesMessages.text("refused.unknown", { name: previous }))
          }
          if (before !== undefined && base !== null && before.digest !== base) {
            return yield* refused(VariablesMessages.text("refused.changed"))
          }
          // Two names a Mac keeps in one file are one name, the variable's own old one included.
          const taken =
            name === previous
              ? undefined
              : all.find((one) => one.name.toLowerCase() === name.toLowerCase())
          const issues = [
            ...variableIssues(followed(document, yield* SubscriptionRef.get(schemas))),
            ...(taken === undefined
              ? []
              : [issueOf(VariablesMessages.text("issue.nameTaken", { name: taken.name }), "name")]),
          ]
          if (issues.length > 0) {
            return yield* new Refused({
              message: VariablesMessages.text("refused.invalid"),
              issues,
            })
          }
          const approval = { digest: contentDigest(document), value: document.value }
          yield* SubscriptionRef.set(coming, { [name]: approval })
          const saved = yield* files.write(name, document)
          yield* approved(document, previous === name ? null : previous)
          if (previous !== null && previous !== name) yield* files.remove(previous)
          return entryOf(
            name,
            followed(saved.value, yield* SubscriptionRef.get(schemas)),
            { file: saved.file, digest: saved.digest },
            approval,
            contentDigest,
          )
        },
        Effect.catchTag("AuthoredFileRefused", (cause) => Effect.fail(refusedFile(cause))),
        Effect.ensuring(SubscriptionRef.set(coming, {})),
        saving.withPermit,
      )

      return VariableStore.of({
        folder: files.folder,
        entries,
        current,
        usable: Stream.map(entries, (all) => usableOf(all, contentDigest)),
        save,
        remove: Effect.fn("variables.VariableStore.remove")(function* (name: string) {
          yield* files.remove(name).pipe(Effect.mapError(refusedFile))
        }, saving.withPermit),
        approve: Effect.fn("variables.VariableStore.approve")(function* (
          name: string,
          base: string,
        ) {
          const entry = (yield* current).find((one) => one.name === name)
          if (entry === undefined) {
            return yield* refused(VariablesMessages.text("refused.unknown", { name }))
          }
          if (entry.digest !== base) {
            return yield* refused(VariablesMessages.text("refused.changed"))
          }
          if (entry.document === null || entry.issues.length > 0) {
            return yield* new Refused({
              message: VariablesMessages.text("refused.invalid"),
              issues: entry.issues,
            })
          }
          yield* approved(entry.document, null)
        }, saving.withPermit),
      })
    }),
  )
}
